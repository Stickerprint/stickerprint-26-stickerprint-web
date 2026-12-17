/**
 * Aziende: richieste dal modulo /aziende → preventivo (stessa bozza dell'editor ordini) → ordine.
 * Il preventivo ha un link pubblico con token: il cliente lo accetta con un clic.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { money } from '$lib/dashboard/orders';
import { localizePath, type Lang } from '$lib/i18n';
import { dataCliente, linguaPreventivo } from '$lib/lingua-cliente';
import { linguaContatto } from './lingua-db';
import { perLingua, t as tradotto } from '$lib/traduzioni';
import { draftTotals, emptyDraft, type OrderDraft } from '$lib/dashboard/orderDraft';
import { buildOrderPdf } from './docs';
import { adminClient } from './admin';
import { sendEmail } from './email';
import { OWNER_EMAIL, ownerNotifyEmail, quoteEmail, quoteReminderEmail, quoteReplyEmail, requestReplyEmail } from './email-templates';
import { loadEditorData, saveOrderDraft, upsertContact } from './orders';
import { applyPaymentGate, defaultConfirmEmail, getConfirmation, loadGroup, sendAutoConfirmation, sendConfirmation, syncPayments, upfrontDue } from './conferme';
import { pushStaff } from './push';
import { ensurePlan } from './produzione';
import type { OrderRow } from '$lib/dashboard/orders';

export * from '$lib/dashboard/richieste';
import { QUOTE_STATUS, QUOTE_VALID_DAYS, QUOTE_REMIND_DAYS, REQUEST_STATUS, notaPreventivo, puoDiventareOrdine, type ContactRequest, type Quote, type QuoteMessage, type QuoteStatus } from '$lib/dashboard/richieste';
type DB = SupabaseClient;
export const toB64 = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d: string, n: number) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };

/* ---------- richieste ---------- */
export async function listRequests(db: DB): Promise<ContactRequest[]> {
	const { data } = await db.from('contact_requests').select('*').eq('kind', 'aziende').order('created_at', { ascending: false }).limit(500);
	return (data ?? []) as ContactRequest[];
}
export async function getRequest(db: DB, id: string): Promise<ContactRequest | null> {
	const { data } = await db.from('contact_requests').select('*').eq('id', id).maybeSingle();
	return (data as ContactRequest | null) ?? null;
}
export async function markRequestRead(db: DB, id: string) { await db.from('contact_requests').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null); }
export async function setRequestStatus(db: DB, id: string, status: string) {
	if (!(status in REQUEST_STATUS)) return 'Stato non valido.';
	const { error } = await db.from('contact_requests').update({ status }).eq('id', id);
	return error?.message ?? null;
}
/** Allegato di una risposta: sta nel bucket requests, cartella aziende/out/<id richiesta>/ */
export interface RequestFile { path: string; name: string; size?: number; type?: string }
export interface RequestMessage { id: string; request_id: string; direction: 'out' | 'note'; author: string | null; body: string; created_at: string; files?: RequestFile[] | null }
/** Storico delle risposte scritte dalla dashboard (tabella request_messages, migrazione 0063): se manca, elenco vuoto */
export async function listRequestMessages(db: DB, id: string): Promise<RequestMessage[]> {
	const { data, error } = await db.from('request_messages').select('*').eq('request_id', id).order('created_at');
	return error ? [] : ((data ?? []) as RequestMessage[]);
}
/** Link firmati (un'ora) agli allegati delle risposte, per la conversazione in dashboard */
export async function signedRequestFiles(db: DB, messages: RequestMessage[]): Promise<Record<string, { name: string; href: string }[]>> {
	const out: Record<string, { name: string; href: string }[]> = {};
	for (const m of messages) for (const f of m.files ?? []) {
		if (!f?.path) continue;
		const { data } = await db.storage.from('requests').createSignedUrl(f.path, 3600, { download: f.name });
		if (data) (out[m.id] ??= []).push({ name: f.name, href: data.signedUrl });
	}
	return out;
}
/** Copia nascosta di ogni risposta scritta dalla scheda di una richiesta aziende (Mattia, 11/11/2026) */
const COPIA_RISPOSTE = 'mattia@stickerprint.it';
/** Oltre questo peso complessivo i file non viaggiano in allegato (limite di Postmark: 10 MB a messaggio): restano i link */
const MAX_ALLEGATI = 8 * 1024 * 1024;
/** Risposta al cliente dalla scheda della richiesta (7/11/2026): email con il testo e la firma dell'operatore, Reply-To la
    nostra casella, cosi' il cliente risponde all'email e la risposta arriva in posta. La richiesta "nuova" passa in lavorazione.
    Dall'11/11/2026: allegati (file veri nell'email fino a 8 MB in tutto, e sempre i link validi 30 giorni) e copia nascosta a Mattia. */
export async function replyRequest(db: DB, id: string, body: string, author: string | null, files: RequestFile[] = [], extra: { /** pagina del preventivo allegato: nell'email compare il bottone «Apri il preventivo» */ quoteHref?: string | null } = {}): Promise<{ ok: true; email: string; subject: string } | { ok: false; error: string }> {
	const text = body.trim();
	if (!text) return { ok: false, error: 'Scrivi la risposta.' };
	const r = await getRequest(db, id);
	if (!r) return { ok: false, error: 'Richiesta non trovata.' };
	const store = (adminClient() ?? db).storage.from('requests');
	const links: { name: string; href: string }[] = [];
	const attachments: { name: string; content: string; contentType: string }[] = [];
	let tot = 0;
	for (const f of files) {
		const { data: s } = await store.createSignedUrl(f.path, 30 * 24 * 3600, { download: f.name });
		if (!s) return { ok: false, error: `Allegato non trovato: ${f.name}. Riprova a caricarlo.` };
		links.push({ name: f.name, href: s.signedUrl });
		if ((f.size ?? 0) + tot > MAX_ALLEGATI) continue;
		const { data: blob } = await store.download(f.path);
		if (!blob) continue;
		const bytes = new Uint8Array(await blob.arrayBuffer());
		if (bytes.length + tot > MAX_ALLEGATI) continue;
		let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
		attachments.push({ name: f.name, content: btoa(bin), contentType: f.type || blob.type || 'application/octet-stream' });
		tot += bytes.length;
	}
	/* cornice dell'email nella lingua del cliente: quella del modulo da cui ha scritto, altrimenti del suo ultimo ordine */
	const L = await linguaContatto(adminClient() ?? db, r as { lang?: string | null; email: string });
	const mail = requestReplyEmail({ name: r.name, body: text, author, attachments: links, quoteHref: extra.quoteHref }, L.lang);
	const bcc = r.email.trim().toLowerCase() === COPIA_RISPOSTE ? undefined : COPIA_RISPOSTE;
	const sent = await sendEmail({ to: r.email, subject: mail.subject, html: mail.html, tag: mail.tag, replyTo: OWNER_EMAIL, bcc, attachments: attachments.length ? attachments : undefined, metadata: { request: r.id } });
	if (!sent.ok) return { ok: false, error: sent.error ?? 'Email non inviata.' };
	const nomi = files.length ? `\n📎 ${files.map((f) => f.name).join(', ')}` : '';
	let { error } = await db.from('request_messages').insert({ request_id: id, direction: 'out', author, body: text, ...(files.length ? { files } : {}) });
	/* colonna files non ancora creata (migrazione 0063 da rieseguire): il messaggio resta, con i nomi dei file nel testo */
	if (error && files.length) ({ error } = await db.from('request_messages').insert({ request_id: id, direction: 'out', author, body: text + nomi }));
	/* tabella non ancora creata (migrazione 0063): la risposta resta almeno nelle note interne */
	if (error) {
		const riga = `✉ ${new Date().toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${author ? ' · ' + author : ''}: ${text}${nomi}`;
		await db.from('contact_requests').update({ notes: [r.notes?.trim(), riga].filter(Boolean).join('\n') }).eq('id', id);
	}
	const patch: Record<string, unknown> = { replied_at: new Date().toISOString(), ...(r.status === 'new' ? { status: 'in_progress' } : {}) };
	const { error: e2 } = await db.from('contact_requests').update(patch).eq('id', id);
	if (e2 && r.status === 'new') await db.from('contact_requests').update({ status: 'in_progress' }).eq('id', id); // replied_at manca finche' la 0063 non gira
	return { ok: true, email: r.email, subject: mail.subject };
}
/**
 * PDF del preventivo come allegato di una risposta alla richiesta (17/12/2026): si genera ADESSO dalla bozza salvata
 * (cosi' porta le ultime correzioni), nella lingua del cliente, e finisce nel bucket `requests` insieme agli altri
 * allegati della risposta. Solo preventivi di QUESTA richiesta, ancora da mandare o gia' mandati, con almeno una riga a prezzo.
 */
export async function allegatoPreventivo(db: DB, requestId: string, quoteId: string, origin: string): Promise<{ ok: true; file: RequestFile; q: Quote; href: string } | { ok: false; error: string }> {
	const q = /^[0-9a-f-]{36}$/.test(quoteId) ? await getQuote(db, quoteId) : null;
	if (!q || q.request_id !== requestId) return { ok: false, error: 'Preventivo da allegare non trovato tra quelli di questa richiesta.' };
	if (q.status !== 'bozza' && q.status !== 'inviato') return { ok: false, error: `Il preventivo ${q.number} è ${QUOTE_STATUS[q.status]?.label.toLowerCase() ?? q.status}: non si può più mandare da qui.` };
	if (!q.draft.items.some((i) => Number(i.qty) > 0) || !(Number(q.total_gross) > 0)) return { ok: false, error: `Il preventivo ${q.number} è ancora vuoto o a zero: compila righe e prezzi prima di allegarlo.` };
	const L = linguaPreventivo(q.draft);
	const pdf = await quotePdf(q, L.lang);
	const path = `aziende/out/${requestId}/${Date.now()}-preventivo-${q.number.toLowerCase().replace(/[^a-z0-9]/g, '')}.pdf`;
	const { error } = await (adminClient() ?? db).storage.from('requests').upload(path, pdf, { contentType: 'application/pdf' });
	if (error) return { ok: false, error: `PDF del preventivo non salvato: ${error.message}` };
	return { ok: true, q, href: `${origin}${localizePath(`/preventivo/${q.token}`, L.locale)}`, file: { path, name: `Preventivo ${q.number}${q.version > 1 ? ` rev ${q.version}` : ''}.pdf`, size: pdf.length, type: 'application/pdf' } };
}
/** Toglie dal bucket requests i file che nessun'altra richiesta o ticket usa piu' (serve la chiave di servizio: lo staff non puo' cancellare dallo storage) */
export async function removeRequestFiles(db: DB, paths: (string | null | undefined)[]) {
	const admin = adminClient();
	const uniche = [...new Set(paths.filter((p): p is string => !!p))];
	if (!admin || !uniche.length) return;
	const libere: string[] = [];
	for (const p of uniche) {
		const [{ count: a }, { count: b }] = await Promise.all([
			db.from('contact_requests').select('id', { count: 'exact', head: true }).eq('file_path', p),
			db.from('ticket_messages').select('id', { count: 'exact', head: true }).eq('file_path', p)
		]);
		if (!a && !b) libere.push(p);
	}
	if (libere.length) await admin.storage.from('requests').remove(libere).catch(() => null);
}
/** Elimina una richiesta aziende (Mattia, 11/11/2026): via la richiesta, le risposte scritte e i loro allegati.
    I preventivi gia' creati restano in Preventivi, solo scollegati dalla richiesta. */
export async function deleteRequest(db: DB, id: string): Promise<{ ok: true; name: string; quotes: number } | { ok: false; error: string }> {
	const r = await getRequest(db, id);
	if (!r || r.kind !== 'aziende') return { ok: false, error: 'Richiesta non trovata.' };
	const messages = await listRequestMessages(db, id);
	const { count } = await db.from('quotes').select('id', { count: 'exact', head: true }).eq('request_id', id);
	const { data, error } = await db.from('contact_requests').delete().eq('id', id).select('id');
	if (error) return { ok: false, error: `Richiesta non eliminata: ${error.message}` };
	if (!data?.length) return { ok: false, error: 'Richiesta non eliminata.' };
	await removeRequestFiles(db, [r.file_path, ...messages.flatMap((m) => (m.files ?? []).map((f) => f.path))]);
	return { ok: true, name: r.company || r.name || r.email, quotes: count ?? 0 };
}
export async function setRequestNotes(db: DB, id: string, notes: string) {
	const { error } = await db.from('contact_requests').update({ notes: notes.trim() || null }).eq('id', id);
	return error?.message ?? null;
}
/** Il richiedente entra in anagrafica (o si aggancia a un contatto con la stessa email) */
export async function linkRequestContact(db: DB, r: ContactRequest): Promise<{ id: string | null; error?: string }> {
	const [fn, ...ln] = (r.name ?? '').split(' ');
	const res = await upsertContact(db, { name: r.company || r.name || r.email, first_name: fn ?? '', last_name: ln.join(' '), address: '', city: '', cap: '', province: '', country: 'IT', piva: '', cf: '', sdi: '', pec: '', email: r.email, phone: r.phone ?? '' }, r.contact_id);
	if (res.id) await db.from('contact_requests').update({ contact_id: res.id }).eq('id', r.id);
	return res;
}
/** Bozza di preventivo precompilata dalla richiesta */
export function draftFromRequest(r: ContactRequest): OrderDraft {
	const d = emptyDraft();
	const [fn, ...ln] = (r.name ?? '').split(' ');
	d.customer = { ...d.customer, name: r.company || r.name || '', first_name: fn ?? '', last_name: ln.join(' '), email: r.email, phone: r.phone ?? '' };
	d.contact_id = r.contact_id;
	d.notes = `Richiesta dal sito: ${r.message}`.slice(0, 600);
	d.items = [];
	return d;
}

/* ---------- preventivi ---------- */
/** La numerazione dei preventivi continua quella che l'azienda usava prima (Mattia, 25/09/2026):
 *  dopo i preventivi di prova si riparte da 581, e il numero NON si azzera a inizio anno. */
export const SEQ_BASE = 580;
async function nextQuoteNumber(db: DB): Promise<{ year: number; seq: number; number: string }> {
	const year = new Date().getFullYear();
	const { data } = await db.from('quotes').select('seq').order('seq', { ascending: false }).limit(1).maybeSingle();
	const seq = Math.max(Number(data?.seq) || 0, SEQ_BASE) + 1;
	return { year, seq, number: `SPP${String(seq).padStart(5, '0')}` };
}

/** Cancella un preventivo sbagliato. Non si cancella quello gia' diventato ordine. */
export async function deleteQuote(db: DB, id: string): Promise<{ ok: boolean; message: string }> {
	const q = await getQuote(db, id);
	if (!q) return { ok: false, message: 'Preventivo non trovato.' };
	if (q.status === 'ordinato' || q.order_group) return { ok: false, message: `Il preventivo ${q.number} è già diventato un ordine: non si può cancellare.` };
	await db.from('contact_requests').update({ quote_id: null }).eq('quote_id', id);
	const { error } = await db.from('quotes').delete().eq('id', id);
	if (error) return { ok: false, message: error.message };
	return { ok: true, message: `Preventivo ${q.number} cancellato.` };
}
export async function listQuotes(db: DB, year: number): Promise<Quote[]> {
	// i preventivi inviati oltre la validita' diventano scaduti
	await db.from('quotes').update({ status: 'scaduto' }).eq('status', 'inviato').lt('valid_until', today());
	const { data } = await db.from('quotes').select('*').eq('year', year).order('seq', { ascending: false });
	return (data ?? []) as Quote[];
}
export async function getQuote(db: DB, id: string): Promise<Quote | null> {
	const { data } = await db.from('quotes').select('*').eq('id', id).maybeSingle();
	return (data as Quote | null) ?? null;
}
export async function getQuoteByToken(db: DB, token: string): Promise<Quote | null> {
	if (!/^[0-9a-f-]{36}$/.test(token)) return null;
	const { data } = await db.from('quotes').select('*').eq('token', token).maybeSingle();
	return (data as Quote | null) ?? null;
}
/** Crea (id null) o aggiorna un preventivo: la bozza e' quella dell'editor ordini */
export async function saveQuote(db: DB, d: OrderDraft, id: string | null, extra: { request_id?: string | null } = {}): Promise<{ id: string; number: string; error?: string }> {
	const name = (d.customer.name || [d.customer.first_name, d.customer.last_name].filter(Boolean).join(' ')).trim();
	if (!name) return { id: id ?? '', number: '', error: 'Inserisci almeno il nome del cliente.' };
	const t = draftTotals(d);
	const patch = { draft: d, contact_id: d.contact_id || null, total_net: t.net, total_gross: t.tot, updated_at: new Date().toISOString() };
	if (id) {
		const { data, error } = await db.from('quotes').update(patch).eq('id', id).select('id, number').single();
		return { id, number: data?.number ?? '', error: error?.message };
	}
	for (let attempt = 0; attempt < 3; attempt++) {
		const n = await nextQuoteNumber(db);
		const { data, error } = await db.from('quotes').insert({ ...patch, ...n, request_id: extra.request_id ?? null, valid_until: addDays(today(), QUOTE_VALID_DAYS) }).select('id, number').single();
		if (!error && data) {
			if (extra.request_id) await db.from('contact_requests').update({ quote_id: data.id, status: 'in_progress' }).eq('id', extra.request_id).in('status', ['new', 'in_progress']);
			return { id: data.id, number: data.number };
		}
		if (error?.code !== '23505') return { id: '', number: '', error: error?.message };
	}
	return { id: '', number: '', error: 'Numero di preventivo non disponibile, riprova.' };
}
export async function setQuoteValidity(db: DB, id: string, day: string) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 'Data non valida.';
	const { error } = await db.from('quotes').update({ valid_until: day, updated_at: new Date().toISOString() }).eq('id', id);
	return error?.message ?? null;
}
/** PDF del preventivo; `lang`: lingua del cliente per le etichette (dalla pagina pubblica), in dashboard italiano */
export async function quotePdf(q: Quote, lang: Lang = 'it'): Promise<Uint8Array> {
	const d = q.draft; const c = d.customer; const t = draftTotals(d);
	const lordi = d.price_type === 'lordi';
	const billing = { company: c.name, first_name: c.first_name, last_name: c.last_name, street: c.address, city: c.city, zip: c.cap, province: c.province, country: c.country, vat: c.piva };
	const sh = d.ship_same !== false ? billing : { company: d.shipping.name || c.name, first_name: '', last_name: '', street: d.shipping.address, city: d.shipping.city, zip: d.shipping.cap, province: d.shipping.province, country: d.shipping.country, vat: '' };
	return buildOrderPdf({
		kind: 'preventivo', valid_until: q.valid_until, lead_time: d.lead_time?.trim() || null, number: q.number + (q.version > 1 ? ` rev. ${q.version}` : ''), numbers: [q.number], issued_at: q.created_at, customer: billing, shipping: sh, email: c.email || null,
		lines: d.items.filter((i) => Number(i.qty) > 0).map((i) => { const unit = lordi ? Number(i.price) / 1.22 : Number(i.price); return { code: i.code ? String(i.code).toUpperCase() : null, description: String(i.description ?? '').trim(), qty: Number(i.qty), unit_net: unit, total_net: Math.round(unit * Number(i.qty) * 100) / 100 }; }),
		subtotal_net: t.net, vat_amount: t.iva, total_gross: t.tot, payment_method: [...new Set((d.terms ?? []).map((x) => x.method))].join(' + ') || '', payment_terms: (d.terms ?? []).map((x) => ({ due: x.due, amount: x.amount, method: x.method })),
		shipping_method: d.ship_method, delivery_date: d.ship_date || null, notes: d.notes?.replace(/^Richiesta dal sito:.*$/s, '') || null
	}, lang);
}
/** Il preventivo e' partito (dal popup «Invia» o come PDF allegato alla risposta di una richiesta): stato, data, testo
 *  mandato, scadenza, sollecito automatico; la richiesta collegata passa a «Preventivo inviato». */
export async function markQuoteSent(db: DB, q: Pick<Quote, 'id' | 'valid_until' | 'request_id'>, o: { subject: string; message: string; sender: string | null; autoRemind: boolean }) {
	const now = new Date().toISOString();
	await db.from('quotes').update({ status: 'inviato', sent_at: now, valid_until: q.valid_until ?? addDays(today(), QUOTE_VALID_DAYS), sent_subject: o.subject.trim(), sent_message: o.message.trim(), sender_name: o.sender, auto_remind: o.autoRemind, reminded_at: null, updated_at: now }).eq('id', q.id);
	if (q.request_id) await db.from('contact_requests').update({ status: 'quoted' }).eq('id', q.request_id).in('status', ['new', 'in_progress']);
}
/** Invia il preventivo: email scritta dallo staff con il solo bottone "Apri il preventivo" (niente allegato) */
export async function sendQuote(db: DB, id: string, origin: string, o: { to?: string | null; cc?: string | null; subject: string; message: string; sender: string | null; autoRemind: boolean }): Promise<{ ok: boolean; message: string }> {
	const q = await getQuote(db, id);
	if (!q) return { ok: false, message: 'Preventivo non trovato.' };
	const email = (o.to || q.draft.customer.email || '').trim().toLowerCase();
	if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, message: 'Indirizzo email del cliente non valido.' };
	if (!q.draft.items.some((i) => Number(i.qty) > 0)) return { ok: false, message: 'Aggiungi almeno un articolo.' };
	if (!o.subject.trim() || !o.message.trim()) return { ok: false, message: 'Oggetto e testo dell\'email sono obbligatori.' };
	const validUntil = q.valid_until ?? addDays(today(), QUOTE_VALID_DAYS);
	/* cornice dell'email, scadenza e pagina nella lingua del cliente (paese in anagrafica); il testo proposto e' gia' in lingua */
	const L = linguaPreventivo(q.draft);
	const mail = quoteEmail({ subject: o.subject.trim(), message: o.message.trim(), senderName: o.sender, number: q.number, validUntil: dataCliente(validUntil, L.lang), href: `${origin}${localizePath(`/preventivo/${q.token}`, L.locale)}` }, L.lang);
	const cc = (o.cc || '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^@]+@[^@]+\.[^@]+$/.test(x));
	const r = await sendEmail({ to: [email, ...cc], ...mail, metadata: { quote: q.number } });
	if (!r.ok) return { ok: false, message: r.error ?? 'Email non inviata.' };
	await markQuoteSent(db, q, { subject: o.subject, message: o.message, sender: o.sender, autoRemind: o.autoRemind });
	return { ok: true, message: r.skipped ? 'Postmark non configurato: email simulata.' : `Preventivo inviato a ${email}${cc.length ? ` (copia a ${cc.join(', ')})` : ''}.` };
}
export async function remindQuote(db: DB, id: string, origin: string): Promise<{ ok: boolean; message: string }> {
	const q = await getQuote(db, id);
	if (!q || q.status !== 'inviato') return { ok: false, message: 'Solo i preventivi inviati si possono sollecitare.' };
	const L = linguaPreventivo(q.draft);
	const mail = quoteReminderEmail({ name: q.draft.customer.first_name || q.draft.customer.name, number: q.number, validUntil: dataCliente(q.valid_until, L.lang), href: `${origin}${localizePath(`/preventivo/${q.token}`, L.locale)}`, senderName: q.sender_name }, L.lang);
	const r = await sendEmail({ to: q.draft.customer.email, ...mail });
	if (!r.ok) return { ok: false, message: r.error ?? 'Email non inviata.' };
	await db.from('quotes').update({ reminded_at: new Date().toISOString() }).eq('id', id);
	return { ok: true, message: 'Sollecito inviato.' };
}
/** Sollecito automatico: inviati da QUOTE_REMIND_DAYS giorni, senza risposta ne' domande, con il promemoria attivo */
let lastAutoRemind = 0;
export async function remindDueQuotes(db: DB, origin: string, force = false): Promise<string[]> {
	if (!force && Date.now() - lastAutoRemind < 20 * 60 * 1000) return [];
	lastAutoRemind = Date.now();
	const since = new Date(Date.now() - QUOTE_REMIND_DAYS * 864e5).toISOString();
	const { data } = await db.from('quotes').select('id, number').eq('status', 'inviato').eq('auto_remind', true).is('reminded_at', null).lt('sent_at', since);
	const sent: string[] = [];
	for (const q of data ?? []) {
		const { count } = await db.from('quote_messages').select('id', { count: 'exact', head: true }).eq('quote_id', q.id).eq('direction', 'in');
		if (count) continue; // ha scritto: se ne occupa lo staff
		const r = await remindQuote(db, q.id, origin);
		if (r.ok) sent.push(q.number);
	}
	return sent;
}

/* ---------- pagina del cliente: aperture, PDF, domande ---------- */
export async function trackQuoteOpen(db: DB, q: Quote) {
	await db.from('quotes').update({ opened_count: (q.opened_count ?? 0) + 1, opened_at: new Date().toISOString() }).eq('id', q.id);
}
export async function trackQuotePdf(db: DB, id: string) { await db.from('quotes').update({ pdf_downloaded_at: new Date().toISOString() }).eq('id', id); }
export async function loadQuoteMessages(db: DB, id: string): Promise<QuoteMessage[]> {
	const { data } = await db.from('quote_messages').select('*').eq('quote_id', id).order('created_at');
	return (data ?? []) as QuoteMessage[];
}
/** Domanda del cliente dalla pagina (client di servizio): entra nel preventivo, avvisa lo staff. `lang`: lingua della pagina (messaggi al cliente e testo della richiesta di aggiornamento, che resta nel thread) */
export async function quoteQuestionByToken(db: DB, token: string, body: string, origin: string, kind: 'domanda' | 'aggiornamento' = 'domanda', lang: Lang = 'it'): Promise<string | null> {
	const T = (k: string) => tradotto(perLingua(lang), `account.${k}`);
	const q = await getQuoteByToken(db, token);
	if (!q) return T('errori.preventivoNonTrovato');
	const text = kind === 'aggiornamento' ? `${T('messaggi.chiedeAggiornamento')}${body.trim() ? `: ${body.trim()}` : '.'}` : body.trim();
	if (!text) return T('errori.scriviDomanda');
	await db.from('quote_messages').insert({ quote_id: q.id, direction: 'in', author: q.draft.customer.name, body: text });
	await db.from('quotes').update({ unread: true, updated_at: new Date().toISOString() }).eq('id', q.id);
	await Promise.all([
		sendEmail({ to: OWNER_EMAIL, ...ownerNotifyEmail({ title: `${q.draft.customer.name} ha scritto sul preventivo ${q.number}`, lines: [text.slice(0, 300)], href: `${origin}/dashboard/aziende/preventivi/${q.id}` }) }),
		pushStaff({ title: `Domanda sul preventivo ${q.number}`, body: text.slice(0, 120), url: `/dashboard/aziende/preventivi/${q.id}`, tag: `quote-${q.id}` })
	]);
	return null;
}
/** Risposta dello staff: messaggio + email con lo stesso link */
export async function replyQuote(db: DB, id: string, body: string, author: string | null, origin: string): Promise<string | null> {
	if (!body.trim()) return 'Scrivi la risposta.';
	const q = await getQuote(db, id);
	if (!q) return 'Preventivo non trovato.';
	await db.from('quote_messages').insert({ quote_id: id, direction: 'out', author, body: body.trim() });
	const L = linguaPreventivo(q.draft);
	const r = await sendEmail({ to: q.draft.customer.email, ...quoteReplyEmail({ name: q.draft.customer.first_name || q.draft.customer.name, number: q.number, body: body.trim(), author, href: `${origin}${localizePath(`/preventivo/${q.token}`, L.locale)}` }, L.lang) });
	if (!r.ok) return r.error ?? 'Email non inviata.';
	await db.from('quotes').update({ unread: false, updated_at: new Date().toISOString() }).eq('id', id);
	return null;
}
export async function markQuoteRead(db: DB, id: string) { await db.from('quotes').update({ unread: false }).eq('id', id).eq('unread', true); }

/** Nuova versione: copia in bozza con lo stesso numero (rev. 2, 3…); la precedente resta in archivio */
export async function newQuoteVersion(db: DB, id: string): Promise<{ id: string | null; error?: string }> {
	const q = await getQuote(db, id);
	if (!q) return { id: null, error: 'Preventivo non trovato.' };
	const { data: last } = await db.from('quotes').select('version').eq('year', q.year).eq('seq', q.seq).order('version', { ascending: false }).limit(1).maybeSingle();
	const version = (Number(last?.version) || q.version) + 1;
	const { data, error } = await db.from('quotes').insert({ year: q.year, seq: q.seq, number: q.number, version, parent_id: q.id, request_id: q.request_id, contact_id: q.contact_id, draft: q.draft, total_net: q.total_net, total_gross: q.total_gross, valid_until: addDays(today(), QUOTE_VALID_DAYS) }).select('id').single();
	if (error) return { id: null, error: error.message };
	if (q.status === 'inviato' || q.status === 'bozza') await db.from('quotes').update({ status: q.status === 'bozza' ? 'rifiutato' : 'scaduto', rejected_reason: `Sostituito dalla rev. ${version}`, updated_at: new Date().toISOString() }).eq('id', q.id);
	return { id: data?.id ?? null };
}
export async function setQuoteStatus(db: DB, id: string, status: QuoteStatus, reason?: string | null) {
	const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
	if (status === 'rifiutato') patch.rejected_reason = reason ?? null;
	if (status === 'accettato') { patch.accepted_at = new Date().toISOString(); patch.accepted_by = reason ?? 'staff'; }
	const { error } = await db.from('quotes').update(patch).eq('id', id);
	if (!error) {
		const q = await getQuote(db, id);
		if (q?.request_id && status === 'rifiutato') await db.from('contact_requests').update({ status: 'lost' }).eq('id', q.request_id);
	}
	return error?.message ?? null;
}
/** Accettazione dal link pubblico (client di servizio): stato, avviso allo staff, conferma al cliente. `lang`: lingua della pagina del preventivo (messaggi, email di conferma automatica, lingua salvata sull'ordine) */
export async function acceptQuoteByToken(db: DB, token: string, who: string, origin: string, lang: Lang = 'it'): Promise<{ ok: boolean; message: string; orderNumber?: string | null; due?: number; confToken?: string | null }> {
	const T = (k: string) => tradotto(perLingua(lang), `account.${k}`);
	const q = await getQuoteByToken(db, token);
	if (!q) return { ok: false, message: T('errori.preventivoNonTrovato') };
	if (q.status === 'accettato' || q.status === 'ordinato') return { ok: true, message: T('messaggi.preventivoGiaConfermato') };
	if (q.status !== 'inviato') return { ok: false, message: T('errori.preventivoNonValido') };
	await db.from('quotes').update({ status: 'accettato', accepted_at: new Date().toISOString(), accepted_by: who || q.draft.customer.email, updated_at: new Date().toISOString() }).eq('id', q.id);
	const owner = ownerNotifyEmail({ title: `Preventivo ${q.number} accettato da ${q.draft.customer.name}`, lines: [`Totale ${money(Number(q.total_gross))} IVA inclusa`, `Cliente: ${q.draft.customer.name} · ${q.draft.customer.email}`, 'L’ordine è stato creato in automatico e il cliente ha ricevuto la conferma d’ordine.'], href: `${origin}/dashboard/aziende/preventivi/${q.id}` });
	/* l'ordine nasce subito e il cliente riceve la conferma d'ordine automatica (con l'anticipo da pagare, se c'e') */
	/* `confToken`: la pagina dell'ordine. Dopo la conferma il cliente ci viene portato per pagare, oppure al
	   ringraziamento se non c'e' niente da pagare subito (flusso unico, Mattia 25/11/2026) */
	let orderNumber: string | null = null, due = 0, confToken: string | null = null;
	try {
		const made = await orderFromQuote(db, q.id, false, origin, lang);
		if (made.group) {
			const r = await sendAutoConfirmation(db, made.group, origin, { quoteNumber: q.number, senderName: q.sender_name ?? null }, lang);
			orderNumber = r.number ?? made.number;
			/* senza email del cliente la conferma non parte, ma l'anticipo da pagare c'e' lo stesso */
			due = r.ok ? r.due : upfrontDue(await syncPayments(db, made.group));
			confToken = (await getConfirmation(db, made.group))?.token ?? null;
		}
	} catch (e) { console.error('[preventivo] ordine automatico', e); }
	await Promise.all([
		sendEmail({ to: OWNER_EMAIL, ...owner }),
		pushStaff({ title: `Preventivo ${q.number} accettato`, body: `${q.draft.customer.name} · ${money(Number(q.total_gross))}${orderNumber ? ` · ordine ${orderNumber}` : ''}`, url: orderNumber ? `/dashboard/fatturazione/ordini` : `/dashboard/aziende/preventivi/${q.id}`, tag: `quote-${q.id}` })
	]);
	return { ok: true, message: T('messaggi.preventivoConfermato'), orderNumber, due, confToken };
}
export async function rejectQuoteByToken(db: DB, token: string, reason: string, lang: Lang = 'it'): Promise<{ ok: boolean; message: string }> {
	const T = (k: string) => tradotto(perLingua(lang), `account.${k}`);
	const q = await getQuoteByToken(db, token);
	if (!q) return { ok: false, message: T('errori.preventivoNonTrovato') };
	if (q.status !== 'inviato') return { ok: false, message: T('errori.preventivoNonModificabile') };
	await db.from('quotes').update({ status: 'rifiutato', rejected_reason: reason.trim() || 'Rifiutato dal cliente', updated_at: new Date().toISOString() }).eq('id', q.id);
	if (q.request_id) await db.from('contact_requests').update({ status: 'lost' }).eq('id', q.request_id);
	await sendEmail({ to: OWNER_EMAIL, ...ownerNotifyEmail({ title: `Preventivo ${q.number} rifiutato`, lines: [`Cliente: ${q.draft.customer.name}`, `Motivo: ${reason.trim() || '—'}`] }) });
	return { ok: true, message: T('messaggi.rispostaRegistrata') };
}
/** Da preventivo a ordine manuale (entra in produzione a lavorazioni). Dal 25/11/2026 non serve piu' che sia
 *  "accettato": lo staff lo trasforma in ordine anche da bozza, inviato o scaduto (vedi puoDiventareOrdine), e
 *  l'ordine porta nelle note "Collegato al preventivo SPP…". `lang`: lingua del cliente (accettazione dalla pagina pubblica) salvata sull'ordine */
export async function orderFromQuote(db: DB, id: string, sendMail: boolean, origin: string, lang: Lang = 'it'): Promise<{ group: string | null; number: string | null; message: string }> {
	const q = await getQuote(db, id);
	if (!q) return { group: null, number: null, message: 'Preventivo non trovato.' };
	if (q.order_group) return { group: q.order_group, number: null, message: 'Ordine già creato.' };
	if (!puoDiventareOrdine(q)) return { group: null, number: null, message: `Il preventivo ${q.number} è ${(QUOTE_STATUS[q.status]?.label ?? q.status).toLowerCase()}${q.rejected_reason ? ` (${q.rejected_reason})` : ''}: non si può trasformare in ordine.` };
	const ed = await loadEditorData(db);
	const d: OrderDraft = { ...q.draft, date: today(), notes: [notaPreventivo(q), q.draft.notes].filter(Boolean).join(' · ') };
	const r = await saveOrderDraft(db, d, null, ed);
	if (r.error) return { group: null, number: null, message: r.error };
	/* trasformato dallo staff senza passare da "accettato": resta scritto quando e da chi */
	const ora = new Date().toISOString();
	await db.from('quotes').update({ status: 'ordinato', order_group: r.group, updated_at: ora, ...(q.accepted_at ? {} : { accepted_at: ora, accepted_by: 'staff (trasformato in ordine)' }) }).eq('id', id);
	if (lang !== 'it') await db.from('orders').update({ locale: perLingua(lang) }).eq('checkout_group', r.group);
	if (q.request_id) await db.from('contact_requests').update({ status: 'won' }).eq('id', q.request_id);
	const { data: rows } = await db.from('orders').select('*').eq('checkout_group', r.group);
	await ensurePlan(db, (rows ?? []) as OrderRow[]);
	let message = 'Conferma non inviata (scelta dello staff).';
	if (sendMail) {
		const g = await loadGroup(db, r.group);
		const payments = await syncPayments(db, r.group);
		if (g) { const def = defaultConfirmEmail(g, payments, q.sender_name ?? null); const m = await sendConfirmation(db, r.group, origin, { subject: def.subject, message: def.body, sender: q.sender_name ?? null }); message = m.message; }
	} else await applyPaymentGate(db, r.group);
	return { group: r.group, number: r.numbers[0], message };
}

/** contatori del menu: richieste nuove + preventivi inviati senza risposta da QUOTE_REMIND_DAYS giorni */
export async function aziendeCounts(db: DB): Promise<{ nuove: number; daSollecitare: number }> {
	const since = new Date(Date.now() - QUOTE_REMIND_DAYS * 864e5).toISOString();
	const [{ count: nuove }, { count: sol }, { count: unread }] = await Promise.all([
		db.from('contact_requests').select('id', { count: 'exact', head: true }).eq('kind', 'aziende').eq('status', 'new'),
		db.from('quotes').select('id', { count: 'exact', head: true }).eq('status', 'inviato').lt('sent_at', since).is('reminded_at', null).eq('auto_remind', false),
		db.from('quotes').select('id', { count: 'exact', head: true }).eq('unread', true)
	]);
	return { nuove: nuove ?? 0, daSollecitare: (sol ?? 0) + (unread ?? 0) };
}
