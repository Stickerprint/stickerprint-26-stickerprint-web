import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { MIGRAZIONE_MANCANTE, oggiItalia, scadenzeAttive, scadenzePassive, segnaPassiva, tabellaMancante } from '$lib/server/finanza';
import { operatorName } from '$lib/server/produzione';

export const load: PageServerLoad = async ({ url, locals: { supabase } }) => {
	const vista = url.searchParams.get('vista') === 'pagamenti' ? 'pagamenti' : 'incassi';
	const { error } = await supabase.from('supplier_invoice_payments').select('id', { head: true, count: 'exact' }).limit(1);
	if (error && tabellaMancante(error)) return { errore: MIGRAZIONE_MANCANTE, vista, oggi: oggiItalia(), scadenze: [] };
	const scadenze = vista === 'incassi' ? await scadenzeAttive(supabase) : await scadenzePassive(supabase);
	return { errore: null, vista, oggi: oggiItalia(), scadenze };
};

export const actions: Actions = {
	/** Pagamento a un fornitore fatto fuori dai conti caricati (contanti, carta, RiBa non ancora in estratto): si segna a mano */
	pagata: async ({ request, locals: { supabase, user } }) => {
		const id = String((await request.formData()).get('id') ?? '');
		if (!id) return fail(400, { errore: 'Scadenza non indicata.' });
		await segnaPassiva(supabase, id, true, await operatorName(supabase, user));
		return { ok: 'Scadenza segnata come pagata.' };
	}
};
