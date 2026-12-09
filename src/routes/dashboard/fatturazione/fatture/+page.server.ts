import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { linguaDaPaese } from '$lib/lingua-cliente';
import { isAdmin } from '$lib/server/produzione';
import { caricaPerPiano, eseguiRetrodata, leggiNumeri, pianoRetrodata, rigeneraPdfFatture } from '$lib/server/fatture-retrodata';

export const load: PageServerLoad = async ({ url, locals: { supabase, user } }) => {
	const year = Number(url.searchParams.get('anno')) || new Date().getFullYear();
	// dal più recente al più vecchio
	const { data } = await supabase.from('invoices').select('id, number, issued_at, amount_gross, subtotal_net, discount_net, express_net, credit_used, vat_amount, email, billing, payment_method, pdf_path, sent_at, checkout_group, user_id, ddt_number, ddt_numbers, xml_generated_at, order_numbers, payment_terms').gte('issued_at', `${year}-01-01`).lt('issued_at', `${year + 1}-01-01`).order('issued_at', { ascending: false }).order('number', { ascending: false });
	/* link firmati dei PDF in UNA chiamata (prima una per fattura: con 136 fatture la pagina impiegava secondi) */
	const paths = (data ?? []).map((i) => i.pdf_path as string | null).filter((p): p is string => !!p);
	const signed = new Map<string, string>();
	if (paths.length) { const { data: s } = await supabase.storage.from('invoices').createSignedUrls(paths, 3600); for (const x of s ?? []) if (x.path && x.signedUrl) signed.set(x.path, x.signedUrl); }
	/* cliente estero: il file salvato e' la copia del cliente (la sua lingua, i dollari se ha pagato in dollari); dall'elenco si
	   apre la nostra, in italiano e in euro, rigenerata dai dati */
	const estera = (b: unknown) => linguaDaPaese((b as Record<string, string> | null)?.country) !== 'it';
	const invoices = (data ?? []).map((inv) => ({ ...inv, pdf: estera(inv.billing) ? `/dashboard/fatturazione/fatture/${inv.id}/pdf` : inv.pdf_path ? (signed.get(inv.pdf_path) ?? null) : null }));
	const years = Array.from({ length: 4 }, (_, i) => new Date().getFullYear() - i);
	return { invoices, year, years, admin: await isAdmin(supabase, user) };
};

export const actions: Actions = {
	/**
	 * Retrodata delle fatture e fa scalare la numerazione delle successive (lavoro di fine mese, vedi fatture-retrodata.ts).
	 * Senza `conferma` mostra solo il piano; con `conferma` lo esegue, ma solo se e' ancora quello mostrato (`impronta`).
	 * Solo amministratore: le azioni dei form non passano dal controllo del layout.
	 */
	retrodata: async ({ request, locals: { supabase, user } }) => {
		if (!(await isAdmin(supabase, user))) return fail(403, { retro: { error: 'Questa azione è riservata all’amministratore.' } });
		const f = await request.formData();
		const numeri = String(f.get('numeri') ?? '').trim(), data = String(f.get('data') ?? '').trim();
		const { fatture, note, error } = await caricaPerPiano(supabase, Number(data.slice(0, 4)) || new Date().getFullYear());
		if (error) return fail(500, { retro: { error, numeri, data } });
		const piano = pianoRetrodata(fatture, leggiNumeri(numeri), data, note);
		if (!piano.ok) return fail(400, { retro: { error: piano.error, numeri, data } });
		if (f.get('conferma') !== '1') return { retro: { piano, numeri, data } };
		if (String(f.get('impronta') ?? '') !== piano.impronta) return fail(409, { retro: { error: 'Nel frattempo le fatture sono cambiate: ricontrolla il piano qui sotto e conferma di nuovo.', piano, numeri, data } });
		const esito = await eseguiRetrodata(supabase, piano.righe);
		if (!esito.ok) return fail(500, { retro: { error: esito.error, numeri, data } });
		const pdf = await rigeneraPdfFatture(supabase, piano.righe.map((r) => r.id));
		return { retro: { fatto: { righe: piano.righe, pdf }, numeri, data } };
	},
	/** Solo i PDF salvati, per le fatture indicate: serve se dopo una rinumerazione qualcuno non e' stato rigenerato */
	rigeneraPdf: async ({ request, locals: { supabase, user } }) => {
		if (!(await isAdmin(supabase, user))) return fail(403, { retro: { error: 'Questa azione è riservata all’amministratore.' } });
		const ids = String((await request.formData()).get('ids') ?? '').split(',').filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 200);
		return { retro: { pdf: await rigeneraPdfFatture(supabase, ids) } };
	}
};
