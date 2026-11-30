import { error, fail, redirect } from '@sveltejs/kit';
import { aliquotaFattura } from '$lib/server/invoice';
import { getInvoice, type InvoiceRow } from '$lib/server/fatture';
import { MIGRAZIONE_MANCANTE, componiNota, creaNotaDiCredito, getNota, linguaNota, oggiItalia, righeStorno, salvaNota, stornatoFinora, tabellaMancante, r2, type CreditNoteRow, type NcLine, type RefundRow } from '$lib/server/note-credito';
import { isAdmin, operatorName } from '$lib/server/produzione';
import { avvisaCliente, pagamentiRimborsabili, rimborsiDi } from '$lib/server/rimborsi';
import type { Actions, PageServerLoad } from './$types';

type Locals = App.Locals;
/** le azioni dei form non passano dal controllo del layout: qui si verifica che chi scrive sia dello staff */
async function staff(locals: Locals): Promise<boolean> {
	if (!locals.user) return false;
	const { data } = await locals.supabase.from('profiles').select('role').eq('id', locals.user.id).maybeSingle();
	return data?.role === 'admin' || data?.role === 'staff';
}
const riassunto = (inv: InvoiceRow) => ({ id: inv.id, number: inv.number, issued_at: inv.issued_at, amount_gross: Number(inv.amount_gross), checkout_group: inv.checkout_group, order_numbers: inv.order_numbers ?? [], xml: !!(inv as unknown as { xml_generated_at?: string | null }).xml_generated_at });

export const load: PageServerLoad = async ({ params, url, locals: { supabase, user } }) => {
	const { error: manca } = await supabase.from('credit_notes').select('id').limit(1);
	const vuota = { pronta: true, nuova: params.id === 'nuova', nota: null as CreditNoteRow | null, inv: null as ReturnType<typeof riassunto> | null, cercato: '', stornato: 0, residuo: 0, piene: [] as NcLine[], rimborsi: [] as RefundRow[], pagamenti: [] as Awaited<ReturnType<typeof pagamentiRimborsabili>>['pagamenti'], copiaCliente: null as { lang: string; valuta: string } | null, admin: false, rimborsoDaCollegare: null as string | null, avviso: null as string | null };
	if (tabellaMancante(manca)) return { ...vuota, pronta: false, avviso: MIGRAZIONE_MANCANTE };
	const admin = await isAdmin(supabase, user);

	if (params.id === 'nuova') {
		const fid = url.searchParams.get('fattura') ?? '';
		const numero = (url.searchParams.get('numero') ?? '').trim().toUpperCase();
		let inv: InvoiceRow | null = /^[0-9a-f-]{36}$/.test(fid) ? await getInvoice(supabase, fid) : null;
		if (!inv && numero) { const { data } = await supabase.from('invoices').select('*').eq('number', numero).order('issued_at', { ascending: false }).limit(1).maybeSingle(); inv = (data as InvoiceRow | null) ?? null; }
		if (!inv) return { ...vuota, admin, cercato: numero, avviso: numero || fid ? `Nessuna fattura trovata${numero ? ` con il numero ${numero}` : ''}.` : null };
		const stornato = await stornatoFinora(supabase, inv.id);
		const residuo = r2(Number(inv.amount_gross) - stornato);
		/* dal registro dei rimborsi («＋ Crea»): la nota nasce per l'importo di quel rimborso e gli resta collegata */
		const rid = url.searchParams.get('rimborso') ?? '';
		let rimborso: RefundRow | null = null;
		if (/^[0-9a-f-]{36}$/.test(rid)) { const { data } = await supabase.from('refunds').select('*').eq('id', rid).is('credit_note_id', null).maybeSingle(); rimborso = (data as RefundRow | null) ?? null; }
		const c = componiNota(inv, { lordo: rimborso ? Number(rimborso.amount) : null, giaStornato: stornato });
		const rate = aliquotaFattura(inv.vat_rate);
		const bozza = { id: '', number: '', issued_at: oggiItalia() < inv.issued_at ? inv.issued_at : oggiItalia(), invoice_id: inv.id, invoice_number: inv.number, invoice_date: inv.issued_at, user_id: inv.user_id, email: inv.email, billing: inv.billing ?? {}, lines: 'error' in c ? [] : c.lines, reason: rimborso?.reason ?? null, subtotal_net: 'error' in c ? 0 : c.subtotal, vat_rate: rate, natura: inv.natura ?? null, vat_amount: 'error' in c ? 0 : c.vat, amount_gross: 'error' in c ? 0 : c.gross, currency: inv.currency ?? 'EUR', order_numbers: inv.order_numbers ?? [], checkout_group: inv.checkout_group, token: '', xml_generated_at: null, sent_at: null, created_by: null, created_at: '', updated_at: null } satisfies CreditNoteRow;
		return { ...vuota, admin, nota: bozza as CreditNoteRow, inv: riassunto(inv), stornato, residuo, piene: righeStorno({ lines: (inv.lines ?? []) as NcLine[], express_net: inv.express_net }), rimborsoDaCollegare: rimborso?.id ?? null, avviso: 'error' in c ? c.error : null };
	}

	const nota = await getNota(supabase, params.id);
	if (!nota) error(404, 'Nota di credito non trovata');
	const inv = nota.invoice_id ? await getInvoice(supabase, nota.invoice_id) : null;
	const stornato = inv ? await stornatoFinora(supabase, inv.id, nota.id) : 0;
	const [lingua, rimb, pag] = await Promise.all([
		linguaNota(supabase, nota),
		rimborsiDi(supabase, { creditNoteId: nota.id }),
		inv ? pagamentiRimborsabili(supabase, { invoice: inv }) : Promise.resolve({ pagamenti: [] as Awaited<ReturnType<typeof pagamentiRimborsabili>>['pagamenti'] })
	]);
	const copiaCliente = lingua.lang !== 'it' || lingua.pagato ? { lang: lingua.lang, valuta: lingua.pagato?.currency ?? 'EUR' } : null;
	return { ...vuota, admin, nota, inv: inv ? riassunto(inv) : null, stornato, residuo: inv ? r2(Number(inv.amount_gross) - stornato) : Number(nota.amount_gross), piene: inv ? righeStorno({ lines: (inv.lines ?? []) as NcLine[], express_net: inv.express_net }) : [], rimborsi: rimb, pagamenti: pag.pagamenti, copiaCliente };
};

interface Edit { fattura?: string; rimborso?: string | null; issued_at: string; reason: string; lines: Partial<NcLine>[] }

export const actions: Actions = {
	/** Crea la nota (da «nuova») o salva le modifiche (finche' non e' stato generato l'XML) */
	save: async ({ request, params, locals }) => {
		if (!(await staff(locals))) return fail(403, { error: 'Riservato allo staff.' });
		const db = locals.supabase;
		let e: Edit;
		try { e = JSON.parse(String((await request.formData()).get('payload') ?? '')); } catch { return fail(400, { error: 'Dati non leggibili.' }); }
		if (params.id === 'nuova') {
			const inv = e.fattura ? await getInvoice(db, e.fattura) : null;
			if (!inv) return fail(400, { error: 'Fattura da stornare non trovata.' });
			const r = await creaNotaDiCredito(db, { invoice: inv, lines: e.lines, reason: e.reason, issued_at: e.issued_at, operator: await operatorName(db, locals.user) });
			if (!r.nota) return fail(400, { error: r.error ?? 'Nota di credito non creata.' });
			if (e.rimborso && /^[0-9a-f-]{36}$/.test(e.rimborso)) await db.from('refunds').update({ credit_note_id: r.nota.id }).eq('id', e.rimborso).is('credit_note_id', null);
			redirect(303, `/dashboard/fatturazione/note-di-credito/${r.nota.id}?creata=1`);
		}
		const nota = await getNota(db, params.id);
		if (!nota) return fail(404, { error: 'Nota di credito non trovata.' });
		const err = await salvaNota(db, nota, nota.invoice_id ? await getInvoice(db, nota.invoice_id) : null, { lines: e.lines, reason: e.reason, issued_at: e.issued_at });
		return err ? fail(400, { error: err }) : { ok: true, saved: true, message: 'Nota di credito salvata.' };
	},
	/** Email al cliente nella sua lingua con la nota in allegato (e il rimborso, se ce n'e' uno collegato) */
	invia: async ({ params, locals }) => {
		if (!(await staff(locals))) return fail(403, { error: 'Riservato allo staff.' });
		const nota = await getNota(locals.supabase, params.id);
		if (!nota) return fail(404, { error: 'Nota di credito non trovata.' });
		const rimb = (await rimborsiDi(locals.supabase, { creditNoteId: nota.id })).filter((r) => r.status === 'eseguito' || r.status === 'in_attesa');
		const m = await avvisaCliente(locals.supabase, { nota, refund: rimb.length === 1 ? rimb[0] : null });
		return m.ok ? { ok: true, message: m.message } : fail(400, { error: m.message });
	},
	delete: async ({ params, locals }) => {
		if (!(await staff(locals))) return fail(403, { error: 'Riservato allo staff.' });
		const nota = await getNota(locals.supabase, params.id);
		if (!nota) return fail(404, { error: 'Nota di credito non trovata.' });
		if (nota.xml_generated_at) return fail(400, { error: 'XML già generato: la nota di credito non si può eliminare.' });
		const { error: er } = await locals.supabase.from('credit_notes').delete().eq('id', nota.id).is('xml_generated_at', null);
		if (er) return fail(400, { error: er.message });
		redirect(303, '/dashboard/fatturazione/note-di-credito');
	}
};
