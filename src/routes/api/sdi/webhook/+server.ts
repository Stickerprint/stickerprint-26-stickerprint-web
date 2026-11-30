import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { adminClient } from '$lib/server/admin';
import { aggiornaEsiti, scaricaRicevute } from '$lib/server/sdi';
import { firmaValida } from '$lib/server/sdi/invoicetronic';
import { pushStaff } from '$lib/server/push';
import type { RequestHandler } from './$types';
import type { Config } from '@sveltejs/adapter-vercel';

export const config: Config = { maxDuration: 60 };

/**
 * Webhook di Invoicetronic (eventi `update.add` e `receive.add`): arriva un esito o una fattura di un fornitore.
 * Il contenuto dell'avviso non si usa: verificata la firma, si rileggono esiti e ricevute dall'API (cosi' un avviso
 * ripetuto o fuori ordine non fa danni).
 */
export const POST: RequestHandler = async ({ request }) => {
	const corpo = await request.text();
	const segreto = env.INVOICETRONIC_WEBHOOK_SECRET ?? '';
	if (!firmaValida(request.headers.get('invoicetronic-signature'), corpo, segreto)) return json({ error: 'firma non valida' }, { status: 401 });
	const db = adminClient();
	if (!db) return json({ error: 'SUPABASE_SERVICE_ROLE_KEY mancante' }, { status: 503 });
	const [esiti, ricevute] = [await aggiornaEsiti(db), await scaricaRicevute(db)];
	if (ricevute.nuove) pushStaff({ title: `${ricevute.nuove} ${ricevute.nuove === 1 ? 'fattura ricevuta' : 'fatture ricevute'} dallo SDI`, body: 'Sono in Fatture fornitori, con le scadenze nello scadenzario.', url: '/dashboard/finanza/fornitori', tag: 'sdi-ricevute' });
	if (esiti.errore || ricevute.errore) return json({ esiti, ricevute }, { status: 500 });
	return json({ esiti, ricevute });
};
