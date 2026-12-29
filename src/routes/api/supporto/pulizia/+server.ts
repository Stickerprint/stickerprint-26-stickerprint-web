import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { adminClient } from '$lib/server/admin';
import { deleteTicket } from '$lib/server/helpdesk';
import { leggiTutto } from '$lib/server/leggi-tutto';
import { pulizia, type Ticket } from '$lib/dashboard/helpdesk';
import type { RequestHandler } from './$types';

/**
 * Cron giornaliero (04:45 UTC) della pulizia delle richieste di aiuto (Mattia, 29/12/2026). Regole in `pulizia`:
 *  - «in attesa del cliente» da 10 giorni senza risposta → «chiuse», cioè fra le concluse (al cliente non parte nessuna email);
 *  - concluse (risolte o chiuse) da 12 mesi → cancellate con conversazione e allegati (`deleteTicket`, come il cestino della dashboard).
 * `?prova=1` conta soltanto e non tocca nulla.
 */
export const GET: RequestHandler = async ({ request, url }) => {
	const auth = request.headers.get('authorization') ?? '';
	const ok = (env.CRON_SECRET && auth === `Bearer ${env.CRON_SECRET}`) || (env.INTERNAL_API_KEY && request.headers.get('x-internal-key') === env.INTERNAL_API_KEY);
	if (!ok) return json({ error: 'unauthorized' }, { status: 401 });
	const db = adminClient();
	if (!db) return json({ skipped: 'SUPABASE_SERVICE_ROLE_KEY mancante' });

	type Riga = Pick<Ticket, 'id' | 'status' | 'last_message_at' | 'updated_at' | 'closed_at'>;
	const { data, error: letto } = await leggiTutto<Riga>((i, f) => db.from('tickets').select('id, status, last_message_at, updated_at, closed_at', { count: 'exact' }).in('status', ['attesa_cliente', 'risolto', 'chiuso']).order('id').range(i, f));
	if (letto) return json({ error: `richieste non lette: ${letto.message}` }, { status: 500 });
	const { daChiudere, daEliminare } = pulizia(data);
	if (url.searchParams.get('prova') === '1') return json({ prova: true, daChiudere: daChiudere.length, daEliminare: daEliminare.length });

	let chiuse = 0, eliminate = 0;
	const errori: string[] = [];
	const ora = new Date().toISOString();
	for (let i = 0; i < daChiudere.length; i += 100) {
		const gruppo = daChiudere.slice(i, i + 100);
		/* lo stato si ricontrolla nella scrittura: una richiesta a cui il cliente ha appena riscritto non si chiude */
		const { data: fatte, error } = await db.from('tickets').update({ status: 'chiuso', closed_at: ora, updated_at: ora, unread: false }).in('id', gruppo).eq('status', 'attesa_cliente').select('id');
		if (error) errori.push(error.message); else chiuse += fatte?.length ?? 0;
	}
	for (const id of daEliminare) {
		const r = await deleteTicket(db, id);
		if (r.ok) eliminate++; else errori.push(r.error);
	}
	if (chiuse || eliminate || errori.length) console.log(`[supporto/pulizia] chiuse ${chiuse}, eliminate ${eliminate}${errori.length ? `, errori: ${errori.slice(0, 3).join(' | ')}` : ''}`);
	return json({ chiuse, eliminate, errori: errori.slice(0, 5) });
};
