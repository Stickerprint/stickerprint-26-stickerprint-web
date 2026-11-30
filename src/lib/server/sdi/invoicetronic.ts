/**
 * Invoicetronic: intermediario per lo SDI (invio dell'XML FatturaPA, esiti, fatture ricevute).
 * API REST, autenticazione Basic con la chiave come nome utente e password vuota. La chiave decide l'ambiente:
 * `ik_test_…` = prova (niente arriva allo SDI vero), `ik_live_…` = reale. Endpoint e campi dall'SDK ufficiale (OpenAPI 1.20).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '$env/dynamic/private';

export interface ItSend { id: number; identifier?: string | null; file_name?: string | null; latest_state?: string | null; date_sent?: string | null }
export interface ItUpdate { id: number; send_id: number; state: string; description?: string | null; last_update?: string | null; message_id?: string | null; errors?: { code?: string | null; description?: string | null; hint?: string | null }[] | null }
export interface ItReceive { id: number; identifier?: string | null; file_name?: string | null; payload?: string | null; encoding?: string | null; prestatore?: string | null; nome_prestatore?: string | null; date_sent?: string | null }
export interface ItStatus { operation_left?: number; signature_left?: number }

export class ErroreSdi extends Error { constructor(message: string, public status: number) { super(message); } }

export const chiave = () => (env.INVOICETRONIC_API_KEY ?? '').trim();
export const configurato = () => !!chiave();
export const ambiente = (): 'prova' | 'reale' | null => (configurato() ? (chiave().startsWith('ik_test_') ? 'prova' : 'reale') : null);
const base = () => (env.INVOICETRONIC_API_URL || 'https://api.invoicetronic.com/v1').replace(/\/$/, '');

/** Errore dell'API (application/problem+json) in una frase leggibile */
function leggiErrore(status: number, testo: string): string {
	try {
		const j = JSON.parse(testo) as { title?: string; detail?: string; errors?: Record<string, string[] | string> | { description?: string }[] };
		const dettagli = Array.isArray(j.errors) ? j.errors.map((e) => e.description).filter(Boolean) : Object.entries(j.errors ?? {}).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`);
		const frase = [j.title, j.detail, ...dettagli].filter(Boolean).join(' · ');
		if (frase) return frase;
	} catch { /* non era JSON */ }
	if (status === 401 || status === 403) return 'Chiave Invoicetronic non valida o senza permessi.';
	if (status === 402) return 'Crediti Invoicetronic finiti: vanno ricaricati dal loro pannello.';
	if (status === 429) return 'Troppe richieste a Invoicetronic: riprova tra un minuto.';
	return testo.slice(0, 300) || `Invoicetronic ha risposto ${status}.`;
}

async function chiama<T>(metodo: string, percorso: string, o: { query?: Record<string, string | number | boolean | undefined>; body?: string; headers?: Record<string, string> } = {}): Promise<T> {
	if (!configurato()) throw new ErroreSdi('Invoicetronic non è collegato: manca INVOICETRONIC_API_KEY.', 0);
	const url = new URL(base() + percorso);
	for (const [k, v] of Object.entries(o.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
	let r: Response;
	try {
		r = await fetch(url, { method: metodo, body: o.body, headers: { Authorization: `Basic ${Buffer.from(`${chiave()}:`).toString('base64')}`, Accept: 'application/json', ...o.headers }, signal: AbortSignal.timeout(25000) });
	} catch (e) { throw new ErroreSdi(`Invoicetronic non risponde (${e instanceof Error ? e.message : 'rete'}).`, 0); }
	const testo = await r.text();
	if (!r.ok) throw new ErroreSdi(leggiErrore(r.status, testo), r.status);
	return (testo ? JSON.parse(testo) : null) as T;
}

/** Invia un XML FatturaPA. `chiaveUnica` rende l'invio ripetibile senza doppioni per 24 ore (stessa chiave = stessa risposta). */
export const inviaXml = (xml: string, chiaveUnica: string) => chiama<ItSend>('POST', '/send/xml', { body: xml, query: { validate: true }, headers: { 'Content-Type': 'application/xml', 'Idempotency-Key': chiaveUnica.slice(0, 255) } });
export const notifiche = (sendId: number | string) => chiama<ItUpdate[]>('GET', '/update', { query: { send_id: sendId, page_size: 200, sort: 'last_update' } });
export const ricevute = (dal: string, page = 1) => chiama<ItReceive[]>('GET', '/receive', { query: { date_sent_from: dal, page, page_size: 200, sort: '-id' } });
export const ricevuta = (id: number) => chiama<ItReceive>('GET', `/receive/${id}`, { query: { include_payload: true } });
export const stato = () => chiama<ItStatus>('GET', '/status');

/** Firma del webhook: header `Invoicetronic-Signature: t=<unix>,v1=<hex>`, HMAC-SHA256 del segreto su "<t>.<corpo>"; vale 5 minuti */
export function firmaValida(header: string | null, corpo: string, segreto: string, adesso = Date.now()): boolean {
	const t = header?.match(/(?:^|,)\s*t=(\d+)/)?.[1], v1 = header?.match(/(?:^|,)\s*v1=([0-9a-f]+)/i)?.[1];
	if (!t || !v1 || !segreto || Math.abs(adesso / 1000 - Number(t)) > 300) return false;
	const attesa = createHmac('sha256', segreto).update(`${t}.${corpo}`).digest();
	const avuta = Buffer.from(v1, 'hex');
	return avuta.length === attesa.length && timingSafeEqual(avuta, attesa);
}
