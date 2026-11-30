import { fail } from '@sveltejs/kit';
import { getInvoice } from '$lib/server/fatture';
import { MIGRAZIONE_MANCANTE, getNota, tabellaMancante, type CreditNoteRow, type RefundRow } from '$lib/server/note-credito';
import { isAdmin, operatorName } from '$lib/server/produzione';
import { avvisaCliente, eseguiRimborso, notaPerRimborso } from '$lib/server/rimborsi';
import type { Actions, PageServerLoad } from './$types';

/** Note di credito dell'anno (dalla piu' recente) e, sotto, i rimborsi dell'anno. */
export const load: PageServerLoad = async ({ url, locals: { supabase, user } }) => {
	const year = Number(url.searchParams.get('anno')) || new Date().getFullYear();
	const years = Array.from({ length: 4 }, (_, i) => new Date().getFullYear() - i);
	const { data, error } = await supabase.from('credit_notes').select('*').gte('issued_at', `${year}-01-01`).lt('issued_at', `${year + 1}-01-01`).order('issued_at', { ascending: false }).order('number', { ascending: false });
	if (tabellaMancante(error)) return { pronta: false, avviso: MIGRAZIONE_MANCANTE, note: [] as CreditNoteRow[], rimborsi: [] as RefundRow[], year, years, admin: false };
	const { data: rimborsi } = await supabase.from('refunds').select('*').gte('created_at', `${year}-01-01`).lt('created_at', `${year + 1}-01-01`).order('created_at', { ascending: false });
	return { pronta: true, avviso: null, note: (data ?? []) as CreditNoteRow[], rimborsi: (rimborsi ?? []) as RefundRow[], year, years, admin: await isAdmin(supabase, user) };
};

export const actions: Actions = {
	/**
	 * Rimborso dal popup (scheda ordine o scheda della nota). Solo amministratori: le azioni dei form non passano dal
	 * controllo del layout, quindi il ruolo si verifica qui. Con Stripe e PayPal il denaro parte davvero.
	 */
	rimborsa: async ({ request, locals }) => {
		const db = locals.supabase;
		if (!(await isAdmin(db, locals.user))) return fail(403, { error: 'Solo un amministratore può disporre un rimborso.' });
		const f = await request.formData();
		if (f.get('conferma') !== 'si') return fail(400, { error: 'Manca la conferma: spunta la casella prima di rimborsare.' });
		const importo = Number(String(f.get('importo') ?? '').replace(',', '.'));
		const group = String(f.get('group') ?? '').trim() || null;
		const fattura = String(f.get('fattura') ?? '').trim() || null;
		const notaId = String(f.get('nota_id') ?? '').trim() || null;
		const motivo = String(f.get('motivo') ?? '').trim().slice(0, 180) || null;
		const operator = await operatorName(db, locals.user);
		const notaEsistente = notaId ? await getNota(db, notaId) : null;
		if (notaId && !notaEsistente) return fail(400, { error: 'Nota di credito non trovata.' });
		const esito = await eseguiRimborso(db, { group, invoiceId: notaEsistente?.invoice_id ?? fattura, chiave: String(f.get('chiave') ?? ''), importo, motivo, operator, creditNoteId: notaEsistente?.id ?? null });
		if (!esito.ok || !esito.refund) return fail(400, { error: esito.message });
		/* il denaro e' partito: da qui in poi niente fa fallire l'azione, i problemi diventano avvisi */
		const avvisi: string[] = [];
		let nota: CreditNoteRow | null = notaEsistente;
		let refund = esito.refund;
		if (!notaEsistente && f.get('nota') === 'si' && fattura) {
			const inv = await getInvoice(db, fattura);
			const r = inv ? await notaPerRimborso(db, refund, inv, { motivo, operator }) : { error: 'fattura non trovata' };
			if (r.nota) { nota = r.nota; refund = { ...refund, credit_note_id: r.nota.id, invoice_id: inv!.id }; }
			else avvisi.push(`⚠️ La nota di credito NON è stata creata (${r.error}). Creala a mano da Fatturazione → Note di credito.`);
		}
		if (f.get('avvisa') === 'si') {
			const m = await avvisaCliente(db, { refund, nota });
			avvisi.push(m.ok ? `✉️ ${m.message}` : `⚠️ Avviso al cliente non inviato: ${m.message}`);
		}
		return { ok: true, message: esito.message, nota: nota && !notaEsistente ? { id: nota.id, number: nota.number } : null, avvisi };
	}
};
