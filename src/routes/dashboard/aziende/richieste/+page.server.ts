import { fail } from '@sveltejs/kit';
import { deleteRequest, listRequests, setRequestStatus } from '$lib/server/richieste';
import type { Actions, PageServerLoad } from './$types';

/** Coda delle richieste aziendali: nuove in cima, con l'attesa e lo stato del percorso */
export const load: PageServerLoad = async ({ locals: { supabase } }) => {
	const requests = await listRequests(supabase);
	const { data: quotes } = await supabase.from('quotes').select('id, number, status, request_id').not('request_id', 'is', null);
	const quoteByRequest: Record<string, { id: string; number: string; status: string }> = {};
	for (const q of quotes ?? []) if (q.request_id) quoteByRequest[q.request_id] = { id: q.id, number: q.number, status: q.status };
	return { requests, quoteByRequest };
};

/* azioni veloci dalla lista, come nelle richieste di aiuto (Mattia, 29/12/2026): stato a mano e cestino senza aprire la richiesta */
export const actions: Actions = {
	stato: async ({ request, locals: { supabase } }) => {
		const f = await request.formData();
		const id = String(f.get('id') ?? '');
		if (!id) return fail(400, { error: 'Richiesta non trovata.' });
		const e = await setRequestStatus(supabase, id, String(f.get('status') ?? ''));
		return e ? fail(400, { error: e }) : { ok: true };
	},
	/** come «Elimina richiesta» nella scheda: via risposte e allegati; i preventivi già creati restano in Preventivi */
	elimina: async ({ request, locals: { supabase } }) => {
		const id = String((await request.formData()).get('id') ?? '');
		if (!id) return fail(400, { error: 'Richiesta non trovata.' });
		const res = await deleteRequest(supabase, id);
		return res.ok ? { ok: true, eliminata: res.name, preventivi: res.quotes } : fail(400, { error: res.error });
	}
};
