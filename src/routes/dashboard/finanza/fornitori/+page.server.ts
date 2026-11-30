import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { importaFatturePassive, MIGRAZIONE_MANCANTE, tabellaMancante } from '$lib/server/finanza';

export const load: PageServerLoad = async ({ url, locals: { supabase } }) => {
	const year = Number(url.searchParams.get('anno')) || new Date().getFullYear();
	const years = Array.from({ length: 4 }, (_, i) => new Date().getFullYear() - i);
	const { data, error } = await supabase.from('supplier_invoices').select('id, supplier_name, supplier_vat, number, issued_at, doc_type, net, vat, gross, description, source, xml_path, paid_at, payments:supplier_invoice_payments(seq, due, amount, status)').gte('issued_at', `${year}-01-01`).lt('issued_at', `${year + 1}-01-01`).order('issued_at', { ascending: false }).limit(1000);
	if (error) return { errore: tabellaMancante(error) ? MIGRAZIONE_MANCANTE : error.message, fatture: [], year, years };
	const paths = (data ?? []).map((f) => f.xml_path as string | null).filter((p): p is string => !!p);
	const firmati = new Map<string, string>();
	if (paths.length) { const { data: s } = await supabase.storage.from('supplier-invoices').createSignedUrls(paths, 3600); for (const x of s ?? []) if (x.path && x.signedUrl) firmati.set(x.path, x.signedUrl); }
	return { errore: null, year, years, fatture: (data ?? []).map((f) => ({ ...f, net: Number(f.net), vat: Number(f.vat), gross: Number(f.gross), xml: f.xml_path ? (firmati.get(f.xml_path) ?? null) : null })) };
};

export const actions: Actions = {
	carica: async ({ request, locals: { supabase } }) => {
		const files = (await request.formData()).getAll('file').filter((f): f is File => f instanceof File && f.size > 0);
		if (!files.length) return fail(400, { errore: 'Scegli almeno un file: XML, .p7m oppure uno zip che li contiene.' });
		const esiti = await importaFatturePassive(supabase, await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
		return { esiti };
	},
	/** Fattura caricata per sbaglio: si toglie solo se nessuna sua scadenza e' gia' pagata */
	elimina: async ({ request, locals: { supabase } }) => {
		const id = String((await request.formData()).get('id') ?? '');
		const { data: pagate } = await supabase.from('supplier_invoice_payments').select('id').eq('supplier_invoice_id', id).eq('status', 'pagato').limit(1);
		if (pagate?.length) return fail(400, { errore: 'Questa fattura ha già una scadenza pagata: annulla prima la riconciliazione in Movimenti.' });
		const { data: f } = await supabase.from('supplier_invoices').delete().eq('id', id).select('xml_path').maybeSingle();
		if (f?.xml_path) await supabase.storage.from('supplier-invoices').remove([f.xml_path]);
		return { ok: 'Fattura tolta.' };
	}
};
