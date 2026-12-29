/**
 * Helpdesk: ticket (supporto, resi, lamentele) con conversazione via email e pagina pubblica per il cliente.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { localizePath, type Lang } from '$lib/i18n';
import { linguaContatto } from './lingua-db';
import { perLingua, t as tradotto } from '$lib/traduzioni';
import { adminClient } from './admin';
import { sendEmail } from './email';
import { OWNER_EMAIL, ownerNotifyEmail, ticketReceivedEmail, ticketReplyEmail } from './email-templates';
import { pushStaff } from './push';
import { groupOrders, type OrderGroup, type OrderRow } from '$lib/dashboard/orders';

export * from '$lib/dashboard/helpdesk';
import { OPEN_TICKET, TICKET_KIND, TICKET_STATUS, type Ticket, type TicketKind, type TicketMessage, type TicketStatus, type ReplyTemplate, type TicketFile } from '$lib/dashboard/helpdesk';
type DB = SupabaseClient;

/** Nuovo ticket dai moduli pubblici (supporto, reso): salva, avvisa il cliente con il link e lo staff */
export async function createTicket(db: DB, kind: TicketKind, f: { name?: string; email: string; phone?: string; order_number?: string; message: string; file_path?: string | null }, origin: string, lang: Lang = 'it'): Promise<{ ok: true; number: string } | { ok: false; error: string }> {
	const admin = adminClient() ?? db;
	const subject = f.message.trim().split('\n')[0].slice(0, 80);
	const row: { kind: TicketKind; name: string | null; email: string; phone: string | null; order_number: string | null; subject: string } = { kind, name: f.name?.trim() || null, email: f.email.trim().toLowerCase(), phone: f.phone?.trim() || null, order_number: f.order_number?.trim() || null, subject };
	/* la lingua del modulo resta sul ticket: le risposte dello staff partiranno in quella (colonna `lang`, migrazione 0065;
	   finche' non c'e' si salva senza) */
	let { data: t, error } = await admin.from('tickets').insert({ ...row, lang }).select('*').single();
	if (error && /lang/.test(error.message)) ({ data: t, error } = await admin.from('tickets').insert(row).select('*').single());
	/* «preventivo» entra nel database con la migrazione 0068: finché manca, la richiesta si salva come domanda
	   con «[Preventivo]» davanti all'oggetto, così non si perde e si riconosce */
	if (error && kind === 'preventivo' && /check|violates/i.test(error.message)) {
		row.kind = 'domanda'; row.subject = `[Preventivo] ${subject}`.slice(0, 80);
		({ data: t, error } = await admin.from('tickets').insert({ ...row, lang }).select('*').single());
	}
	if (error || !t) {
		// senza chiave di servizio la RLS non lascia rileggere: si inserisce alla cieca
		const { error: e2 } = await db.from('tickets').insert(row);
		if (e2) return { ok: false, error: tradotto(perLingua(lang), 'account.errori.richiestaNonSalvata') };
		return { ok: true, number: '' };
	}
	const ticket = t as Ticket;
	await admin.from('ticket_messages').insert({ ticket_id: ticket.id, direction: 'in', author: ticket.name ?? ticket.email, body: f.message.trim(), file_path: f.file_path ?? null });
	const href = `${origin}${localizePath(`/assistenza/${ticket.token}`, perLingua(lang))}`;
	await Promise.all([
		sendEmail({ to: ticket.email, ...ticketReceivedEmail({ name: ticket.name, number: ticket.number, href }, lang) }),
		sendEmail({ to: OWNER_EMAIL, ...ownerNotifyEmail({ title: `Nuova richiesta ${ticket.number} (${TICKET_KIND[kind].label})`, lines: [`${ticket.name ?? ''} · ${ticket.email}`, ticket.order_number ? `Ordine ${ticket.order_number}` : 'Nessun ordine indicato', f.message.slice(0, 300)], href: `${origin}/dashboard/supporto/ticket/${ticket.id}` }) }),
		pushStaff({ title: `Richiesta ${ticket.number}: ${TICKET_KIND[kind].label}`, body: `${ticket.name ?? ticket.email}: ${subject}`, url: `/dashboard/supporto/ticket/${ticket.id}`, tag: `ticket-${ticket.id}` })
	]);
	return { ok: true, number: ticket.number };
}

export async function listTickets(db: DB): Promise<Ticket[]> {
	const { data } = await db.from('tickets').select('*').order('last_message_at', { ascending: false }).limit(500);
	return (data ?? []) as Ticket[];
}
export async function getTicket(db: DB, id: string): Promise<{ ticket: Ticket; messages: TicketMessage[] } | null> {
	const { data: t } = await db.from('tickets').select('*').eq('id', id).maybeSingle();
	if (!t) return null;
	const { data: m } = await db.from('ticket_messages').select('*').eq('ticket_id', id).order('created_at');
	return { ticket: t as Ticket, messages: (m ?? []) as TicketMessage[] };
}
export async function getTicketByToken(db: DB, token: string): Promise<{ ticket: Ticket; messages: TicketMessage[] } | null> {
	if (!/^[0-9a-f-]{36}$/.test(token)) return null;
	const { data: t } = await db.from('tickets').select('*').eq('token', token).maybeSingle();
	if (!t) return null;
	const { data: m } = await db.from('ticket_messages').select('*').eq('ticket_id', t.id).neq('direction', 'note').order('created_at');
	return { ticket: t as Ticket, messages: (m ?? []) as TicketMessage[] };
}
export async function markTicketRead(db: DB, id: string) { await db.from('tickets').update({ unread: false }).eq('id', id).eq('unread', true); }

/** Allegati di un messaggio (file_path storico + files): link firmati, per dashboard, pagina pubblica ed email */
export function messageFiles(m: TicketMessage): TicketFile[] {
	const out: TicketFile[] = [];
	if (m.file_path) out.push({ path: m.file_path, name: m.file_path.split('/').pop() ?? 'allegato' });
	for (const f of m.files ?? []) if (f?.path && !out.some((x) => x.path === f.path)) out.push(f);
	return out;
}
export async function signedFiles(db: DB, messages: TicketMessage[], ttlSec = 3600, download = false): Promise<Record<number, { name: string; href: string }[]>> {
	const out: Record<number, { name: string; href: string }[]> = {};
	for (const m of messages) {
		for (const f of messageFiles(m)) {
			const { data } = await db.storage.from('requests').createSignedUrl(f.path, ttlSec, download ? { download: f.name } : undefined);
			if (data) (out[m.id] ??= []).push({ name: f.name, href: data.signedUrl });
		}
	}
	return out;
}

/** Carica gli allegati della risposta dello staff nel bucket requests (max 25 MB l'uno, 5 file) */
export async function uploadStaffFiles(db: DB, ticketId: string, files: File[]): Promise<{ ok: true; files: TicketFile[] } | { ok: false; error: string }> {
	const out: TicketFile[] = [];
	for (const file of files.filter((f) => f instanceof File && f.size > 0).slice(0, 5)) {
		if (file.size > 25 * 1024 * 1024) return { ok: false, error: `${file.name} supera i 25 MB.` };
		const ext = (file.name.split('.').pop() ?? 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
		const path = `support/out/${ticketId}/${Date.now()}-${crypto.randomUUID().slice(0, 6)}.${ext}`;
		const { error } = await (adminClient() ?? db).storage.from('requests').upload(path, file, { contentType: file.type || undefined });
		if (error) return { ok: false, error: `Allegato non caricato: ${error.message}` };
		out.push({ path, name: file.name, size: file.size, type: file.type || undefined });
	}
	return { ok: true, files: out };
}

/** Risposta dello staff: messaggio in uscita + email al cliente con il link alla conversazione (e gli allegati) */
export async function replyTicket(db: DB, id: string, body: string, author: string | null, origin: string, nextStatus: TicketStatus = 'attesa_cliente', files: TicketFile[] = []): Promise<string | null> {
	if (!body.trim()) return 'Scrivi la risposta.';
	const c = await getTicket(db, id);
	if (!c) return 'Ticket non trovato.';
	await db.from('ticket_messages').insert({ ticket_id: id, direction: 'out', author, body: body.trim(), file_path: files[0]?.path ?? null, files: files.length ? files : null });
	/* allegati: link validi 30 giorni nell'email e, se stanno nei 8 MB complessivi, anche il file stesso in allegato */
	const store = (adminClient() ?? db).storage.from('requests');
	const links: { name: string; href: string }[] = [];
	const attachments: { name: string; content: string; contentType: string }[] = [];
	let tot = 0;
	for (const f of files) {
		const { data: s } = await store.createSignedUrl(f.path, 30 * 24 * 3600, { download: f.name });
		if (s) links.push({ name: f.name, href: s.signedUrl });
		if ((f.size ?? 0) + tot <= 8 * 1024 * 1024) {
			const { data: blob } = await store.download(f.path);
			if (blob) { const bytes = new Uint8Array(await blob.arrayBuffer()); let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); attachments.push({ name: f.name, content: btoa(bin), contentType: f.type || blob.type || 'application/octet-stream' }); tot += bytes.length; }
		}
	}
	/* cornice dell'email e pagina della conversazione nella lingua del cliente (il testo lo scrive lo staff) */
	const L = await linguaContatto(adminClient() ?? db, c.ticket as { lang?: string | null; email: string });
	const r = await sendEmail({ to: c.ticket.email, ...ticketReplyEmail({ name: c.ticket.name, number: c.ticket.number, body: body.trim(), author, href: `${origin}${localizePath(`/assistenza/${c.ticket.token}`, L.locale)}`, attachments: links }, L.lang), attachments: attachments.length ? attachments : undefined });
	if (!r.ok) return r.error ?? 'Email non inviata.';
	await db.from('tickets').update({ status: nextStatus, unread: false, last_message_at: new Date().toISOString(), updated_at: new Date().toISOString(), assigned: c.ticket.assigned ?? author, closed_at: nextStatus === 'chiuso' ? new Date().toISOString() : null }).eq('id', id);
	return null;
}
/** Elimina un ticket (Mattia, 11/11/2026): via la conversazione, le note e gli allegati; la pagina del cliente smette di funzionare */
export async function deleteTicket(db: DB, id: string): Promise<{ ok: true; number: string } | { ok: false; error: string }> {
	const c = await getTicket(db, id);
	if (!c) return { ok: false, error: 'Richiesta non trovata.' };
	const paths = c.messages.flatMap((m) => messageFiles(m).map((f) => f.path));
	const { data, error } = await db.from('tickets').delete().eq('id', id).select('id');
	if (error) return { ok: false, error: `Richiesta non eliminata: ${error.message}` };
	if (!data?.length) return { ok: false, error: 'Richiesta non eliminata.' };
	/* la riga del vecchio modulo da cui era nato il ticket (migrazione 0034): via anche quella, non si vede da nessuna parte */
	await db.from('contact_requests').delete().eq('ticket_id', id).neq('kind', 'aziende');
	const { removeRequestFiles } = await import('./richieste');
	await removeRequestFiles(db, paths);
	return { ok: true, number: c.ticket.number };
}
export async function noteTicket(db: DB, id: string, body: string, author: string | null): Promise<string | null> {
	if (!body.trim()) return 'Nota vuota.';
	const { error } = await db.from('ticket_messages').insert({ ticket_id: id, direction: 'note', author, body: body.trim() });
	return error?.message ?? null;
}
export async function updateTicket(db: DB, id: string, patch: Partial<Pick<Ticket, 'status' | 'kind' | 'complaint_reason' | 'order_number' | 'assigned'>>): Promise<string | null> {
	if (patch.status && !(patch.status in TICKET_STATUS)) return 'Stato non valido.';
	if (patch.kind && !(patch.kind in TICKET_KIND)) return 'Tipo non valido.';
	const p: Record<string, unknown> = { ...patch, updated_at: new Date().toISOString() };
	if (patch.status === 'chiuso' || patch.status === 'risolto') p.closed_at = new Date().toISOString();
	if (patch.status && !['chiuso', 'risolto'].includes(patch.status)) p.closed_at = null;
	/* messa a mano in attesa, risolta o chiusa: non aspetta più una nostra risposta (via il pallino blu e le ore di attesa) */
	if (patch.status && ['attesa_cliente', 'risolto', 'chiuso'].includes(patch.status)) p.unread = false;
	const { error } = await db.from('tickets').update(p).eq('id', id);
	/* «Preventivo» è una categoria nuova: il database la accetta dopo la migrazione 0068 */
	if (error && patch.kind === 'preventivo' && /check|violates/i.test(error.message)) return 'La categoria «Preventivo» si potrà usare dopo la migrazione 0068 (supabase/migrations).';
	return error?.message ?? null;
}
/** Risposta del cliente dalla pagina pubblica (client di servizio): il ticket torna a noi. `lang`: lingua della pagina per i messaggi al cliente */
export async function customerReply(db: DB, token: string, body: string, filePath: string | null, origin: string, lang: Lang = 'it'): Promise<string | null> {
	const T = (k: string) => tradotto(perLingua(lang), `account.${k}`);
	if (!body.trim() && !filePath) return T('errori.scriviMessaggio');
	const c = await getTicketByToken(db, token);
	if (!c) return T('errori.richiestaNonTrovata');
	await db.from('ticket_messages').insert({ ticket_id: c.ticket.id, direction: 'in', author: c.ticket.name ?? c.ticket.email, body: body.trim() || T('messaggi.allegato'), file_path: filePath });
	const status: TicketStatus = c.ticket.status === 'chiuso' || c.ticket.status === 'risolto' || c.ticket.status === 'attesa_cliente' ? 'in_carico' : c.ticket.status;
	await db.from('tickets').update({ status, unread: true, last_message_at: new Date().toISOString(), updated_at: new Date().toISOString(), closed_at: null }).eq('id', c.ticket.id);
	await Promise.all([
		sendEmail({ to: OWNER_EMAIL, ...ownerNotifyEmail({ title: `${c.ticket.name ?? c.ticket.email} ha risposto sulla richiesta ${c.ticket.number}`, lines: [body.trim().slice(0, 300) || 'Allegato'], href: `${origin}/dashboard/supporto/ticket/${c.ticket.id}` }) }),
		pushStaff({ title: `Risposta su ${c.ticket.number}`, body: body.trim().slice(0, 120) || 'Allegato', url: `/dashboard/supporto/ticket/${c.ticket.id}`, tag: `ticket-${c.ticket.id}` })
	]);
	return null;
}

/** Contesto per la scheda: ordine citato (con le sue righe) e altri ticket dello stesso cliente */
export async function ticketContext(db: DB, t: Ticket): Promise<{ order: OrderGroup | null; others: Ticket[] }> {
	let order: OrderGroup | null = null;
	const num = (t.order_number ?? '').trim().toUpperCase().replace(/\s+/g, '');
	if (num) {
		const variants = [...new Set([num, num.replace('-', ''), num.replace(/^SP(\d)/, 'SP-$1')])];
		const { data } = await db.from('orders').select('*').in('number', variants);
		if (data?.length) {
			const g = groupOrders(data as OrderRow[])[0];
			const { data: all } = await db.from('orders').select('*').eq('checkout_group', g.key);
			order = groupOrders((all?.length ? all : data) as OrderRow[])[0];
		}
	}
	const { data: others } = await db.from('tickets').select('*').eq('email', t.email).neq('id', t.id).order('created_at', { ascending: false }).limit(10);
	return { order, others: (others ?? []) as Ticket[] };
}

export async function listTemplates(db: DB): Promise<ReplyTemplate[]> {
	const { data } = await db.from('reply_templates').select('*').order('sort').order('title');
	return (data ?? []) as ReplyTemplate[];
}

/** contatori del menu: ticket nuovi + ticket con una risposta del cliente non ancora letta */
export async function supportoCounts(db: DB): Promise<{ daLeggere: number; aperti: number }> {
	const { data } = await db.from('tickets').select('status, unread').in('status', OPEN_TICKET);
	let daLeggere = 0, aperti = 0;
	for (const t of data ?? []) { aperti++; if (t.status === 'nuovo' || t.unread) daLeggere++; }
	return { daLeggere, aperti };
}
