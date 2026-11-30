import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { loadConti } from '$lib/server/finanza';
import { importo } from '$lib/finanza/estratto';

export const load: PageServerLoad = async ({ locals: { supabase } }) => loadConti(supabase);

export const actions: Actions = {
	salva: async ({ request, locals: { supabase } }) => {
		const f = await request.formData();
		const id = String(f.get('id') ?? ''), name = String(f.get('name') ?? '').trim();
		if (!name) return fail(400, { errore: 'Dai un nome al conto.' });
		const saldo = String(f.get('opening_balance') ?? '').trim() ? importo(f.get('opening_balance')) : 0;
		if (saldo == null) return fail(400, { errore: 'Il saldo iniziale non è un importo leggibile (esempio: 12.345,67).' });
		const riga = { name, bank: String(f.get('bank') ?? '').trim() || null, iban: String(f.get('iban') ?? '').replace(/\s/g, '').toUpperCase() || null, opening_balance: saldo, opening_date: String(f.get('opening_date') ?? '') || null, active: f.get('active') !== 'no' };
		const { error } = id ? await supabase.from('bank_accounts').update(riga).eq('id', id) : await supabase.from('bank_accounts').insert(riga);
		return error ? fail(400, { errore: error.message }) : { ok: id ? 'Conto aggiornato.' : 'Conto aggiunto: ora puoi caricare il suo estratto in Movimenti.' };
	}
};
