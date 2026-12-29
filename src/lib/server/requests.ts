import type { SupabaseClient } from '@supabase/supabase-js';
import type { Lang } from '$lib/i18n';
import { t, perLingua } from '$lib/traduzioni';
import { createTicket } from './helpdesk';
import { KIND_CLIENTE, type TicketKind } from '$lib/dashboard/helpdesk';
import { sendEmail } from './email';
import { OWNER_EMAIL, ownerNotifyEmail, aziendeReceivedEmail } from './email-templates';
import { pushStaff } from './push';

/** Salva una richiesta dai form del sito (aziende, supporto, resi) con eventuale allegato. */
export async function saveRequest(
	supabase: SupabaseClient,
	kind: 'aziende' | 'support' | 'reso',
	f: FormData,
	fields: { name?: string; company?: string; email: string; phone?: string; order_number?: string; message: string },
	origin = 'https://stickerprint.it',
	/** lingua del sito da cui arriva il modulo: email di ricevuta nella lingua del cliente */
	lang: Lang = 'it',
	/** categoria scelta dal cliente nel modulo del servizio clienti; se manca o non è fra quelle offerte vale «domanda» */
	categoria?: string
): Promise<{ ok: true } | { ok: false; error: string }> {
	const m = (k: string, params?: Record<string, string>) => t(perLingua(lang), `pagine.richieste.${k}`, params);
	if (!fields.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fields.email)) return { ok: false, error: m('emailNonValida') };
	if (!fields.message || fields.message.trim().length < 5) return { ok: false, error: m('messaggioCorto') };
	let file_path: string | null = null;
	const file = f.get('file');
	if (file instanceof File && file.size > 0) {
		if (file.size > 25 * 1024 * 1024) return { ok: false, error: m('fileTroppoGrande') };
		const ext = (file.name.split('.').pop() ?? 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
		file_path = `${kind}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
		const { error } = await supabase.storage.from('requests').upload(file_path, file, { contentType: file.type || undefined });
		if (error) return { ok: false, error: m('allegatoNonCaricato', { errore: error.message }) };
	}
	// supporto e resi vivono nell'helpdesk (ticket con conversazione); le richieste aziendali nel percorso preventivi
	if (kind !== 'aziende') {
		const scelta: TicketKind = KIND_CLIENTE.includes(categoria as TicketKind) ? (categoria as TicketKind) : 'domanda';
		const r = await createTicket(supabase, kind === 'reso' ? 'reso' : scelta, { ...fields, file_path }, origin, lang);
		return r.ok ? { ok: true } : { ok: false, error: r.error };
	}
	/* la lingua del modulo resta sulla richiesta (colonna `lang`, migrazione 0065; finche' non c'e' si salva senza) */
	let { error } = await supabase.from('contact_requests').insert({ kind, ...fields, file_path, lang });
	if (error && /lang/.test(error.message)) ({ error } = await supabase.from('contact_requests').insert({ kind, ...fields, file_path }));
	if (error) return { ok: false, error: m('nonSalvata') };
	await Promise.all([
		sendEmail({ to: fields.email, ...aziendeReceivedEmail({ name: fields.name, company: fields.company }, lang) }),
		sendEmail({ to: OWNER_EMAIL, ...ownerNotifyEmail({ title: `Nuova richiesta aziendale da ${fields.company || fields.name || fields.email}`, lines: [`${fields.name ?? ''} · ${fields.email}${fields.phone ? ' · ' + fields.phone : ''}`, fields.message.slice(0, 300)], href: `${origin}/dashboard/aziende/richieste` }) }),
		pushStaff({ title: `Richiesta aziendale: ${fields.company || fields.name || fields.email}`, body: fields.message.slice(0, 120), url: '/dashboard/aziende/richieste', tag: 'aziende' })
	]);
	return { ok: true };
}
