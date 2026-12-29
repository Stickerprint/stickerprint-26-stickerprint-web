import { fail } from '@sveltejs/kit';
import { deleteTicket, listTickets, updateTicket, type TicketStatus } from '$lib/server/helpdesk';
import type { Actions, PageServerLoad } from './$types';

/** Casella dell'helpdesk: le richieste più nuove in cima (ultimo messaggio), le più vecchie in fondo */
export const load: PageServerLoad = async ({ locals: { supabase } }) => ({ tickets: await listTickets(supabase) });

/* azioni veloci dalla lista (Mattia, 29/12/2026): cambio di stato ed eliminazione senza aprire la richiesta */
export const actions: Actions = {
	stato: async ({ request, locals: { supabase } }) => {
		const f = await request.formData();
		const id = String(f.get('id') ?? '');
		if (!id) return fail(400, { error: 'Richiesta non trovata.' });
		const e = await updateTicket(supabase, id, { status: String(f.get('status') ?? '') as TicketStatus });
		return e ? fail(400, { error: e }) : { ok: true };
	},
	/** come «Elimina richiesta» nella scheda: via conversazione, note e allegati */
	elimina: async ({ request, locals: { supabase } }) => {
		const id = String((await request.formData()).get('id') ?? '');
		if (!id) return fail(400, { error: 'Richiesta non trovata.' });
		const res = await deleteTicket(supabase, id);
		return res.ok ? { ok: true, eliminata: res.number } : fail(400, { error: res.error });
	}
};
