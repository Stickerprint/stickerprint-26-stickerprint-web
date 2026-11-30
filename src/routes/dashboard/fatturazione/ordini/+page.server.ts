import { fail } from '@sveltejs/kit';
import { groupOrders, ORDER_STATUS, type OrderRow } from '$lib/dashboard/orders';
import { ensurePlan, operatorName } from '$lib/server/produzione';
import { righeDelGruppo, aggiornaGruppo, cambiaStato, rimborsato } from '$lib/server/ordini-gruppo';
import { rimborsiPerOrdine } from '$lib/server/rimborsi';
import { ORDINE_RIMBORSATO } from '$lib/dashboard/note-credito';
import { inviaRichiestaRecensione } from '$lib/server/recensioni';
import { leggiTutto } from '$lib/server/leggi-tutto';
import { fatturaDaOrdini, fatturaDi, ordiniFatturati } from '$lib/server/fattura-da-ordini';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals: { supabase } }) => {
	// anno di riferimento: si può tornare indietro agli anni precedenti
	const year = Number(url.searchParams.get('anno')) || new Date().getFullYear();
	/* gli ordini e-commerce compaiono solo a pagamento riuscito: quelli fermi al passo del pagamento (carrelli abbandonati su Stripe/PayPal) restano fuori dall'elenco */
	/* a pagine: oltre le 1.000 righe di una lettura sparivano dall'elenco e dai totali gli ordini piu' vecchi dell'anno */
	const { data } = await leggiTutto<OrderRow>((i, f) => supabase.from('orders').select('*', { count: 'exact' }).gte('created_at', `${year}-01-01`).lt('created_at', `${year + 1}-01-01`).or('channel.neq.ecommerce,status.neq.attesa_pagamento').order('created_at', { ascending: false }).order('id').range(i, f));
	const { data: first } = await supabase.from('orders').select('created_at').order('created_at', { ascending: true }).limit(1).maybeSingle();
	const firstYear = first ? new Date(first.created_at).getFullYear() : year;
	/* per ogni ordine, la fattura che lo copre: chi non ne ha si puo' spuntare per «Genera fattura da ordini» */
	const groups = groupOrders(data);
	const fatt = await ordiniFatturati(supabase);
	const fatturati: Record<string, string> = {};
	for (const g of groups) { const n = fatturaDi(g, fatt); if (n) fatturati[g.key] = n; }
	/* rimborsi: l'ordine rimborsato per intero mostra «Rimborsato NDC…» al posto dello stato */
	const tutti = await rimborsiPerOrdine(supabase);
	const rimborsi: typeof tutti = {};
	for (const g of groups) if (tutti[g.key]) rimborsi[g.key] = tutti[g.key];
	return { groups, fatturati, rimborsi, year, years: Array.from({ length: Math.max(1, new Date().getFullYear() - Math.min(firstYear, new Date().getFullYear() - 2) + 1) }, (_, i) => new Date().getFullYear() - i) };
};

/* La "chiave" di un ordine e' il checkout_group, ma gli ordini che non ce l'hanno (manuali e quelli
   vecchi) sono identificati dall'id della riga: le azioni devono cercare in tutti e due i modi,
   altrimenti rispondono "ordine non trovato". */
export const actions: Actions = {
	/** «Genera fattura da ordini» (Mattia, 25/11/2026): un'unica fattura per gli ordini spuntati dello stesso cliente */
	fattura: async ({ request, locals: { supabase } }) => {
		const keys = String((await request.formData()).get('groups') ?? '').split(',').filter(Boolean);
		const r = await fatturaDaOrdini(supabase, keys);
		if (!r.ok) return fail(400, { error: r.error });
		return { ok: true, fattura: { id: r.id, number: r.number, ordini: r.ordini, ddt: r.ddt, metodoAnagrafica: r.metodoAnagrafica, pagata: r.pagata } };
	},
	/** "Inizia produzione": l'ordine entra nella coda (stato in produzione, prima lavorazione stampa, piano delle lavorazioni creato) */
	produzione: async ({ request, locals: { supabase, user } }) => {
		const f = await request.formData();
		const key = String(f.get('group') ?? '');
		const rows = await righeDelGruppo(supabase, key);
		if (!rows.length) return fail(404, { error: 'Ordine non trovato.' });
		if (await rimborsato(supabase, key, rows)) return fail(400, { error: ORDINE_RIMBORSATO });
		const daFare = rows.filter((r) => r.status !== 'annullato');
		const { error } = await aggiornaGruppo(supabase, key, { status: 'in_produzione', prod_stage: 'stampa' }, daFare);
		if (error) return fail(400, { error: error.message });
		await ensurePlan(supabase, (await righeDelGruppo(supabase, key)) as OrderRow[], await operatorName(supabase, user));
		return { ok: true, started: groupOrders(rows)[0].number };
	},
	/** manda a mano la richiesta di recensione di un ordine consegnato */
	recensione: async ({ request, url, locals: { supabase } }) => {
		const f = await request.formData();
		const rows = await righeDelGruppo(supabase, String(f.get('group') ?? ''));
		if (!rows.length) return fail(404, { error: 'Ordine non trovato.' });
		if (rows[0].status !== 'consegnato') return fail(400, { error: 'La recensione si chiede solo sugli ordini consegnati.' });
		const r = await inviaRichiestaRecensione(supabase, rows as never, url.origin);
		return r.ok ? { ok: true, message: r.message } : fail(400, { error: r.message });
	},
	/** cambio stato veloce dalla tendina in lista (stessa logica della scheda ordine) */
	stato: async ({ request, locals: { supabase, user } }) => {
		const f = await request.formData();
		const r = await cambiaStato(supabase, user, String(f.get('group') ?? ''), String(f.get('status') ?? ''));
		return r.ok ? { ok: true, message: r.message } : fail(r.code, { error: r.error });
	},
	star: async ({ request, locals: { supabase } }) => {
		const f = await request.formData();
		const key = String(f.get('group') ?? '');
		const rows = await righeDelGruppo(supabase, key);
		if (!rows.length) return fail(404, { error: 'Ordine non trovato.' });
		const { error } = await aggiornaGruppo(supabase, key, { starred: f.get('on') === '1' }, rows);
		if (error) return fail(400, { error: error.message });
		return { ok: true };
	},
	delete: async ({ request, locals: { supabase } }) => {
		const f = await request.formData();
		const rows = await righeDelGruppo(supabase, String(f.get('group') ?? ''));
		if (!rows.length) return fail(404, { error: 'Ordine non trovato.' });
		const { error } = await supabase.from('orders').delete().in('id', rows.map((r) => r.id));
		if (error) return fail(400, { error: error.message });
		return { ok: true };
	}
};
