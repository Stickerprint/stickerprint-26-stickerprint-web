import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { aggiornaEsiti, configurato, inviaFattura, inviaNota, scaricaRicevute, statoCollegamento, type SdiDoc } from '$lib/server/sdi';
import { MIGRAZIONE_MANCANTE, tabellaMancante } from '$lib/server/finanza';
import { operatorName } from '$lib/server/produzione';
import type { Config } from '@sveltejs/adapter-vercel';

export const config: Config = { maxDuration: 60 };
const nome = (b: Record<string, string> | null) => (b?.company || `${b?.first_name ?? ''} ${b?.last_name ?? ''}`).trim() || '—';

export const load: PageServerLoad = async ({ locals: { supabase } }) => {
	const { data: docs, error } = await supabase.from('sdi_documents').select('*').order('sent_at', { ascending: false }).limit(200);
	if (error) return { errore: tabellaMancante(error) ? MIGRAZIONE_MANCANTE : error.message, collegamento: { stato: 'non_collegato' as const }, daInviare: [], inviati: [], ricevute: [] };
	const [collegamento, { data: fatture }, { data: note }, { data: ricevute }] = await Promise.all([
		statoCollegamento(),
		supabase.from('invoices').select('id, number, issued_at, amount_gross, billing').is('xml_generated_at', null).order('issued_at', { ascending: false }).order('number', { ascending: false }).limit(200),
		supabase.from('credit_notes').select('id, number, issued_at, amount_gross, billing').is('xml_generated_at', null).order('issued_at', { ascending: false }).limit(100),
		supabase.from('supplier_invoices').select('id, supplier_name, number, issued_at, gross, created_at').eq('source', 'sdi').order('created_at', { ascending: false }).limit(8)
	]);
	const daInviare = [
		...(fatture ?? []).map((f) => ({ key: `f:${f.id}`, tipo: 'Fattura', id: f.id, number: f.number, issued_at: f.issued_at, amount: Number(f.amount_gross), name: nome(f.billing), href: `/dashboard/fatturazione/fatture/${f.id}` })),
		...(note ?? []).map((n) => ({ key: `n:${n.id}`, tipo: 'Nota di credito', id: n.id, number: n.number, issued_at: n.issued_at, amount: -Number(n.amount_gross), name: nome(n.billing), href: `/dashboard/fatturazione/note-di-credito/${n.id}` }))
	].sort((a, b) => b.issued_at.localeCompare(a.issued_at) || b.number.localeCompare(a.number));
	return { errore: null, collegamento, daInviare, inviati: (docs ?? []) as SdiDoc[], ricevute: (ricevute ?? []).map((r) => ({ ...r, gross: Number(r.gross) })) };
};

export const actions: Actions = {
	invia: async ({ request, locals: { supabase, user } }) => {
		if (!configurato()) return fail(400, { errore: 'Lo SDI non è ancora collegato.' });
		const chiavi = (await request.formData()).getAll('key').map(String);
		if (!chiavi.length) return fail(400, { errore: 'Scegli almeno un documento da inviare.' });
		const operatore = await operatorName(supabase, user);
		const esiti: { ok: boolean; testo: string }[] = [];
		/* uno alla volta e in ordine di numero: lo SDI vuole i numeri in fila */
		for (const k of chiavi.slice(0, 40)) { const [t, id] = k.split(':'); esiti.push(t === 'n' ? await inviaNota(supabase, id, operatore) : await inviaFattura(supabase, id, operatore)); }
		return { esiti, saltate: Math.max(0, chiavi.length - 40) };
	},
	aggiorna: async ({ locals: { supabase } }) => {
		const r = await aggiornaEsiti(supabase);
		return r.errore ? fail(502, { errore: r.errore }) : { ok: r.controllati ? `${r.controllati} in attesa di esito controllate, ${r.cambiati} con novità.` : 'Nessun documento in attesa di esito.' };
	},
	ricevi: async ({ locals: { supabase } }) => {
		const r = await scaricaRicevute(supabase, 90);
		if (r.errore) return fail(502, { errore: r.errore });
		return { ok: `${r.nuove} ${r.nuove === 1 ? 'fattura nuova' : 'fatture nuove'} dai fornitori, ${r.gia} già presenti.${r.errori.length ? ` Non lette: ${r.errori.slice(0, 5).join('; ')}` : ''}` };
	}
};
