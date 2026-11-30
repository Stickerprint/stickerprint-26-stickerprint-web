import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { annullaRiconciliazione, importaMovimenti, leggiFileEstratto, loadConti, riconcilia, scadenzeAttive, scadenzePassive, senzaDocumento, type MovimentoRow } from '$lib/server/finanza';
import { CATEGORIE, categoriaProposta, proponiTutti, type Proposta } from '$lib/finanza/riconcilia';
import { operatorName } from '$lib/server/produzione';

const STATI = ['da_riconciliare', 'riconciliato', 'senza_documento', 'tutti'] as const;

async function daLavorare(supabase: App.Locals['supabase'], limite = 500) {
	const { data } = await supabase.from('bank_transactions').select('id, amount, booked_on, description, counterparty').eq('status', 'da_riconciliare').order('booked_on', { ascending: false }).limit(limite);
	return (data ?? []).map((m) => ({ ...m, amount: Number(m.amount) }));
}

export const load: PageServerLoad = async ({ url, locals: { supabase } }) => {
	const { conti, errore } = await loadConti(supabase);
	const stato = (STATI as readonly string[]).includes(url.searchParams.get('stato') ?? '') ? (url.searchParams.get('stato') as (typeof STATI)[number]) : 'da_riconciliare';
	const conto = url.searchParams.get('conto') ?? '', mese = /^\d{4}-\d{2}$/.test(url.searchParams.get('mese') ?? '') ? url.searchParams.get('mese')! : '', q = (url.searchParams.get('q') ?? '').trim();
	const filtri = { stato, conto, mese, q };
	if (errore) return { errore, conti: [], movimenti: [], proposte: {} as Record<string, { proposte: Proposta[]; categoria: string | null }>, scadenze: [], chiusi: {} as Record<string, string[]>, categorie: CATEGORIE, filtri, troppi: false };
	let query = supabase.from('bank_transactions').select('id, account_id, booked_on, value_on, amount, description, counterparty, status, category, note, source').order('booked_on', { ascending: false }).order('created_at').limit(301);
	if (stato !== 'tutti') query = query.eq('status', stato);
	if (conto) query = query.eq('account_id', conto);
	if (mese) { const [a, m] = mese.split('-').map(Number); query = query.gte('booked_on', `${mese}-01`).lt('booked_on', m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, '0')}-01`); }
	if (q) query = query.ilike('description', `%${q.replace(/[%_,()]/g, ' ')}%`);
	const { data: righe } = await query;
	const tutti = ((righe ?? []) as MovimentoRow[]).map((m) => ({ ...m, amount: Number(m.amount) }));
	const movimenti = tutti.slice(0, 300);
	const aperti = movimenti.filter((m) => m.status === 'da_riconciliare');
	const [attive, passive] = aperti.length ? await Promise.all([scadenzeAttive(supabase), scadenzePassive(supabase)]) : [[], []];
	const scadenze = [...attive, ...passive.filter((p) => p.amount > 0)];
	const proposte: Record<string, { proposte: Proposta[]; categoria: string | null }> = Object.fromEntries([...proponiTutti(aperti, scadenze)].map(([id, p]) => [id, { proposte: p, categoria: p.length ? null : categoriaProposta(aperti.find((m) => m.id === id)!) }]));
	/* che cosa hanno chiuso i movimenti gia' riconciliati */
	const fatti = movimenti.filter((m) => m.status === 'riconciliato').map((m) => m.id);
	const chiusi: Record<string, string[]> = {};
	if (fatti.length) {
		const { data: recs } = await supabase.from('bank_reconciliations').select('transaction_id, kind, amount, invoice:invoices(number), supplier_payment:supplier_invoice_payments(supplier_invoice:supplier_invoices(number, supplier_name))').in('transaction_id', fatti);
		for (const r of (recs ?? []) as unknown as { transaction_id: string; kind: string; invoice: { number: string } | null; supplier_payment: { supplier_invoice: { number: string; supplier_name: string } | null } | null }[]) {
			const testo = r.kind === 'attiva' ? `fattura ${r.invoice?.number ?? '—'}` : `${r.supplier_payment?.supplier_invoice?.supplier_name ?? 'fornitore'} · ${r.supplier_payment?.supplier_invoice?.number ?? '—'}`;
			(chiusi[r.transaction_id] ??= []).push(testo);
		}
	}
	return { errore: null, conti, movimenti, proposte, scadenze: scadenze.map((s) => ({ key: s.key, kind: s.kind, amount: s.amount, due: s.due, number: s.number, name: s.name })), chiusi, categorie: CATEGORIE, filtri, troppi: tutti.length > 300 };
};

export const actions: Actions = {
	/** Estratto conto dell'home banking: prima l'anteprima (niente si salva), poi con `conferma` si caricano i movimenti */
	carica: async ({ request, locals: { supabase } }) => {
		const form = await request.formData();
		const conto = String(form.get('conto') ?? ''), file = form.get('file');
		if (!conto) return fail(400, { carica: { errore: 'Scegli il conto a cui appartiene l’estratto.' } });
		if (!(file instanceof File) || !file.size) return fail(400, { carica: { errore: 'Scegli il file scaricato dall’home banking (CSV o Excel .xlsx).' } });
		const letto = leggiFileEstratto(file.name, new Uint8Array(await file.arrayBuffer()));
		if (letto.errore) return fail(400, { carica: { errore: letto.errore } });
		const m = letto.movimenti;
		const date = m.map((x) => x.booked_on).sort();
		const base = { file: file.name, n: m.length, dal: date[0] ?? null, al: date[date.length - 1] ?? null, entrate: m.filter((x) => x.amount > 0).reduce((a, x) => a + x.amount, 0), uscite: m.filter((x) => x.amount < 0).reduce((a, x) => a + x.amount, 0), colonne: letto.colonne, scartate: letto.scartate.slice(0, 20), nScartate: letto.scartate.length };
		if (!form.get('conferma')) return { carica: { ...base, anteprima: m.slice(0, 6) } };
		const esito = await importaMovimenti(supabase, conto, m);
		if (esito.errore) return fail(500, { carica: { errore: esito.errore } });
		return { carica: { ...base, caricati: esito.nuovi, gia: esito.gia } };
	},
	riconcilia: async ({ request, locals: { supabase, user } }) => {
		const form = await request.formData();
		const err = await riconcilia(supabase, String(form.get('tx')), form.getAll('key').map(String), await operatorName(supabase, user));
		return err ? fail(400, { errore: err }) : { ok: 'Movimento riconciliato.' };
	},
	/** Conferma in blocco le sole proposte sicure: importo identico e numero della fattura o nome nella causale */
	sicure: async ({ locals: { supabase, user } }) => {
		const aperti = await daLavorare(supabase);
		const [attive, passive] = await Promise.all([scadenzeAttive(supabase), scadenzePassive(supabase)]);
		const operatore = await operatorName(supabase, user);
		let fatte = 0; const errori: string[] = [];
		for (const [id, p] of proponiTutti(aperti, [...attive, ...passive.filter((x) => x.amount > 0)])) {
			const s = p.find((x) => x.sicura);
			if (!s) continue;
			const err = await riconcilia(supabase, id, s.keys, operatore);
			if (err) errori.push(err); else fatte++;
		}
		return { ok: `${fatte} ${fatte === 1 ? 'movimento riconciliato' : 'movimenti riconciliati'}.${errori.length ? ` ${errori.length} non riusciti: ${errori[0]}` : ''}` };
	},
	categoria: async ({ request, locals: { supabase, user } }) => {
		const form = await request.formData();
		const categoria = String(form.get('categoria') ?? '');
		if (!(CATEGORIE as readonly string[]).includes(categoria)) return fail(400, { errore: 'Scegli una categoria.' });
		const err = await senzaDocumento(supabase, String(form.get('tx')), categoria, String(form.get('nota') ?? '').trim() || null, await operatorName(supabase, user));
		return err ? fail(400, { errore: err }) : { ok: 'Movimento archiviato senza documento.' };
	},
	annulla: async ({ request, locals: { supabase } }) => {
		const err = await annullaRiconciliazione(supabase, String((await request.formData()).get('tx')));
		return err ? fail(400, { errore: err }) : { ok: 'Riconciliazione annullata: il movimento è di nuovo da lavorare.' };
	}
};
