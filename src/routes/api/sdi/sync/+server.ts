import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { adminClient } from '$lib/server/admin';
import { aggiornaEsiti, configurato, scaricaRicevute } from '$lib/server/sdi';
import type { RequestHandler } from './$types';
import type { Config } from '@sveltejs/adapter-vercel';

export const config: Config = { maxDuration: 60 };

/** Cron ogni ora: esiti dei documenti inviati e fatture dei fornitori arrivate. Rete di sicurezza del webhook. */
export const GET: RequestHandler = async ({ request }) => {
	const auth = request.headers.get('authorization') ?? '';
	const ok = (env.CRON_SECRET && auth === `Bearer ${env.CRON_SECRET}`) || (env.INTERNAL_API_KEY && request.headers.get('x-internal-key') === env.INTERNAL_API_KEY);
	if (!ok) return json({ error: 'unauthorized' }, { status: 401 });
	if (!configurato()) return json({ skipped: 'INVOICETRONIC_API_KEY mancante' });
	const db = adminClient();
	if (!db) return json({ skipped: 'SUPABASE_SERVICE_ROLE_KEY mancante' });
	return json({ esiti: await aggiornaEsiti(db), ricevute: await scaricaRicevute(db) });
};
