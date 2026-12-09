/**
 * Finanza (30/11/2026): conti e movimenti bancari, fatture dei fornitori, scadenzario e riconciliazione.
 * Prende il posto di Sibill dentro la dashboard. Tabelle: migrazione 0067. Regole pure (e test) in `$lib/finanza/`.
 * Regola della sezione, come per il Marketing: non si inventa un numero. Un saldo e' quello letto dalla banca oppure
 * quello ricostruito dai movimenti caricati, e la pagina dice quale dei due e fino a che giorno.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { leggiEstratto, tabellaDaCsv, type Estratto, type Movimento } from '$lib/finanza/estratto';
import { leggiFatturaPassiva, xmlDaFile, type FatturaPassiva } from '$lib/finanza/fattura-passiva';
import type { Scadenza } from '$lib/finanza/riconcilia';
import { isRiba } from '$lib/dashboard/fatture';
import { getInvoice, setInvoicePaymentStatus, syncInvoicePayments } from './fatture';
import { tabellaMancante, oggiItalia } from './note-credito';
import { leggiXlsx, leggiZip } from './unzip';

type DB = SupabaseClient;
export { tabellaMancante, oggiItalia };
export const MIGRAZIONE_MANCANTE = 'La sezione Finanza non è ancora attiva: va eseguita la migrazione 0067_finanza.sql su Supabase.';
const r2 = (v: number) => Math.round(v * 100) / 100;

export interface Conto { id: string; name: string; bank: string | null; iban: string | null; opening_balance: number; opening_date: string | null; provider: string | null; consent_expires_at: string | null; provider_balance: number | null; provider_balance_at: string | null; synced_at: string | null; sync_error: string | null; active: boolean; saldo: number; saldo_fonte: 'banca' | 'movimenti'; saldo_al: string | null; movimenti: number; da_riconciliare: number }
export interface MovimentoRow { id: string; account_id: string; booked_on: string; value_on: string | null; amount: number; description: string; counterparty: string | null; status: 'da_riconciliare' | 'riconciliato' | 'senza_documento'; category: string | null; note: string | null; source: string }
export interface ScadenzaAperta extends Scadenza { method: string | null; invoice_id?: string; seq?: number; supplier_payment_id?: string; supplier_invoice_id?: string; riba?: boolean }

/** Conti con il saldo: quello della banca se c'e' il collegamento, altrimenti saldo iniziale + movimenti caricati */
export async function loadConti(db: DB): Promise<{ conti: Conto[]; errore?: string }> {
	const [{ data: conti, error }, { data: somme }] = await Promise.all([
		db.from('bank_accounts').select('*').order('created_at'),
		db.from('bank_account_summary').select('*')
	]);
	if (error) return { conti: [], errore: tabellaMancante(error) ? MIGRAZIONE_MANCANTE : error.message };
	const perConto = new Map((somme ?? []).map((s) => [s.account_id as string, s]));
	return {
		conti: (conti ?? []).map((c) => {
			const s = perConto.get(c.id);
			const banca = c.provider_balance != null;
			return { ...c, opening_balance: Number(c.opening_balance), provider_balance: banca ? Number(c.provider_balance) : null, saldo: banca ? Number(c.provider_balance) : r2(Number(s?.balance ?? c.opening_balance)), saldo_fonte: banca ? 'banca' : 'movimenti', saldo_al: banca ? c.provider_balance_at : (s?.last_booked_on ?? c.opening_date), movimenti: Number(s?.movements ?? 0), da_riconciliare: Number(s?.to_reconcile ?? 0) } as Conto;
		})
	};
}

/** File dell'home banking (CSV o .xlsx) -> movimenti letti, senza salvare: la pagina mostra l'anteprima */
export function leggiFileEstratto(nome: string, bytes: Uint8Array): Estratto {
	try {
		if (/\.xlsx$/i.test(nome) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) return leggiEstratto(leggiXlsx(bytes));
		if (/\.xls$/i.test(nome)) return { movimenti: [], scartate: [], colonne: {}, errore: 'Il vecchio formato .xls non si legge: dall’home banking scegli CSV o Excel (.xlsx).' };
		/* i CSV delle banche italiane sono spesso in windows-1252: se l'UTF-8 non regge si rilegge cosi' */
		let testo: string;
		try { testo = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { testo = new TextDecoder('windows-1252').decode(bytes); }
		return leggiEstratto(tabellaDaCsv(testo));
	} catch (e) { return { movimenti: [], scartate: [], colonne: {}, errore: e instanceof Error ? e.message : 'File non leggibile.' }; }
}

/** Salva i movimenti: quelli gia' presenti (stessa chiave) non si raddoppiano. Torna quanti sono nuovi. */
export async function importaMovimenti(db: DB, accountId: string, movimenti: Movimento[], source = 'file'): Promise<{ nuovi: number; gia: number; errore?: string }> {
	let nuovi = 0;
	for (let i = 0; i < movimenti.length; i += 400) {
		const blocco = movimenti.slice(i, i + 400).map((m) => ({ ...m, account_id: accountId, source }));
		const { data, error } = await db.from('bank_transactions').upsert(blocco, { onConflict: 'account_id,dedupe_key', ignoreDuplicates: true }).select('id');
		if (error) return { nuovi, gia: 0, errore: error.message };
		nuovi += data?.length ?? 0;
	}
	return { nuovi, gia: movimenti.length - nuovi };
}

/* ---------- scadenze aperte ---------- */

const nomeCliente = (b: Record<string, string> | null) => (b?.company || `${b?.first_name ?? ''} ${b?.last_name ?? ''}`).trim() || '—';

/** Scadenze ancora da incassare delle nostre fatture. Le fatture pagate al checkout (carta, PayPal, credito) non compaiono. */
export async function scadenzeAttive(db: DB): Promise<ScadenzaAperta[]> {
	const { data: fatture } = await db.from('invoices').select('id, number, issued_at, amount_gross, billing, payment_method, payment_terms').is('paid_at', null).not('payment_method', 'in', '(stripe,paypal,test,credito)').order('issued_at').limit(2000);
	const lista = fatture ?? [];
	if (!lista.length) return [];
	const righe: { invoice_id: string; seq: number; method: string; xml_code: string | null; due: string; amount: number; status: string }[] = [];
	for (let i = 0; i < lista.length; i += 200) {
		const { data } = await db.from('invoice_payments').select('invoice_id, seq, method, xml_code, due, amount, status').in('invoice_id', lista.slice(i, i + 200).map((f) => f.id));
		righe.push(...((data ?? []) as typeof righe));
	}
	const out: ScadenzaAperta[] = [];
	for (const f of lista) {
		const sue = righe.filter((r) => r.invoice_id === f.id);
		/* fattura mai aperta in dashboard: le scadenze non sono ancora righe, si leggono dai termini come fa syncInvoicePayments */
		const termini = sue.length ? sue : ((f.payment_terms as { method: string; due: string; amount: number; xml_code?: string }[] | null)?.length ? (f.payment_terms as { method: string; due: string; amount: number; xml_code?: string }[]) : [{ method: f.payment_method || 'Bonifico bancario', due: f.issued_at, amount: Number(f.amount_gross), xml_code: 'MP05' }]).map((t, i) => ({ invoice_id: f.id, seq: i + 1, method: t.method, xml_code: t.xml_code ?? null, due: t.due, amount: Number(t.amount), status: 'da_pagare' }));
		for (const t of termini) if (t.status === 'da_pagare') out.push({ key: `a:${f.id}:${t.seq}`, kind: 'attiva', invoice_id: f.id, seq: t.seq, amount: Number(t.amount), due: t.due, number: f.number, name: nomeCliente(f.billing), vat: (f.billing as Record<string, string> | null)?.vat ?? null, issued_at: f.issued_at, method: t.method, riba: isRiba(t.method, t.xml_code) });
	}
	return out.sort((a, b) => a.due.localeCompare(b.due));
}

/** Scadenze ancora da pagare ai fornitori (le note di credito dei fornitori restano in elenco con il segno meno) */
export async function scadenzePassive(db: DB): Promise<ScadenzaAperta[]> {
	const { data } = await db.from('supplier_invoice_payments').select('id, seq, due, amount, method, supplier_invoice:supplier_invoices!inner(id, supplier_name, supplier_vat, number, issued_at)').eq('status', 'da_pagare').order('due').limit(2000);
	return ((data ?? []) as unknown as { id: string; seq: number; due: string; amount: number; method: string | null; supplier_invoice: { id: string; supplier_name: string; supplier_vat: string | null; number: string; issued_at: string } }[]).map((p) => ({ key: `p:${p.id}`, kind: 'passiva' as const, supplier_payment_id: p.id, supplier_invoice_id: p.supplier_invoice.id, seq: p.seq, amount: Number(p.amount), due: p.due, number: p.supplier_invoice.number, name: p.supplier_invoice.supplier_name, vat: p.supplier_invoice.supplier_vat, issued_at: p.supplier_invoice.issued_at, method: p.method }));
}

/* ---------- riconciliazione ---------- */

async function chiudiPassiva(db: DB, paymentId: string, quando: string | null, nota: string | null) {
	const { data: p } = await db.from('supplier_invoice_payments').update(quando ? { status: 'pagato', paid_at: `${quando}T12:00:00Z`, note: nota } : { status: 'da_pagare', paid_at: null, note: null }).eq('id', paymentId).select('supplier_invoice_id').maybeSingle();
	if (!p) return;
	const { data: tutte } = await db.from('supplier_invoice_payments').select('status').eq('supplier_invoice_id', p.supplier_invoice_id);
	const saldata = (tutte ?? []).length > 0 && (tutte ?? []).every((x) => x.status !== 'da_pagare');
	await db.from('supplier_invoices').update({ paid_at: saldata ? `${quando ?? oggiItalia()}T12:00:00Z` : null }).eq('id', p.supplier_invoice_id);
}
/** Segna pagata (o riapre) a mano una scadenza di un fornitore, senza movimento bancario */
export const segnaPassiva = (db: DB, paymentId: string, pagata: boolean, operator: string | null) => chiudiPassiva(db, paymentId, pagata ? oggiItalia() : null, pagata && operator ? `segnata da ${operator}` : null);

/** Il movimento chiude le scadenze indicate (chiavi `a:<fattura>:<rata>` o `p:<scadenza fornitore>`) */
export async function riconcilia(db: DB, txId: string, keys: string[], operator: string | null): Promise<string | null> {
	const { data: tx } = await db.from('bank_transactions').select('id, amount, booked_on, status').eq('id', txId).maybeSingle();
	if (!tx) return 'Movimento non trovato.';
	if (tx.status !== 'da_riconciliare') return 'Il movimento è già stato lavorato: annulla prima la riconciliazione.';
	if (!keys.length) return 'Nessuna scadenza scelta.';
	const tipo = Number(tx.amount) > 0 ? 'a' : 'p';
	if (keys.some((k) => !k.startsWith(`${tipo}:`))) return Number(tx.amount) > 0 ? 'Un’entrata chiude solo scadenze delle nostre fatture.' : 'Un’uscita chiude solo scadenze dei fornitori.';
	const nota = `riconciliata con il movimento del ${tx.booked_on.split('-').reverse().join('/')}`;
	for (const key of keys) {
		const [, a, b] = key.split(':');
		if (tipo === 'a') {
			const inv = await getInvoice(db, a);
			if (!inv) return 'Fattura non trovata.';
			const righe = await syncInvoicePayments(db, inv);
			const riga = righe.find((r) => r.seq === Number(b));
			if (!riga) return `La fattura ${inv.number} non ha la rata ${b}.`;
			if (riga.status === 'pagato') return `La rata ${b} della fattura ${inv.number} risulta già pagata.`;
			const err = await setInvoicePaymentStatus(db, a, Number(b), 'pagato', operator, `banca:${txId}`, 'banca');
			if (err) return err;
			await db.from('invoice_payments').update({ paid_at: `${tx.booked_on}T12:00:00Z`, note: nota }).eq('invoice_id', a).eq('seq', Number(b));
			const { error } = await db.from('bank_reconciliations').insert({ transaction_id: txId, kind: 'attiva', invoice_id: a, invoice_seq: Number(b), amount: Number(riga.amount), created_by: operator });
			if (error) return error.message;
		} else {
			const { data: p } = await db.from('supplier_invoice_payments').select('id, amount, status').eq('id', a).maybeSingle();
			if (!p) return 'Scadenza del fornitore non trovata.';
			if (p.status === 'pagato') return 'La scadenza del fornitore risulta già pagata.';
			await chiudiPassiva(db, a, tx.booked_on, nota);
			const { error } = await db.from('bank_reconciliations').insert({ transaction_id: txId, kind: 'passiva', supplier_payment_id: a, amount: Number(p.amount), created_by: operator });
			if (error) return error.message;
		}
	}
	await db.from('bank_transactions').update({ status: 'riconciliato', category: null, reconciled_at: new Date().toISOString(), reconciled_by: operator }).eq('id', txId);
	return null;
}

/** Movimento senza fattura dietro (commissioni, stipendi, F24, accrediti Stripe…): prende una categoria */
export async function senzaDocumento(db: DB, txId: string, category: string, note: string | null, operator: string | null): Promise<string | null> {
	const { error } = await db.from('bank_transactions').update({ status: 'senza_documento', category, note: note || null, reconciled_at: new Date().toISOString(), reconciled_by: operator }).eq('id', txId).eq('status', 'da_riconciliare');
	return error?.message ?? null;
}

/** Torna indietro: le scadenze chiuse dal movimento si riaprono, il movimento torna da riconciliare */
export async function annullaRiconciliazione(db: DB, txId: string): Promise<string | null> {
	const { data: recs } = await db.from('bank_reconciliations').select('*').eq('transaction_id', txId);
	for (const r of recs ?? []) {
		if (r.kind === 'attiva' && r.invoice_id) await setInvoicePaymentStatus(db, r.invoice_id, r.invoice_seq, 'da_pagare', null);
		if (r.kind === 'passiva' && r.supplier_payment_id) await chiudiPassiva(db, r.supplier_payment_id, null, null);
	}
	await db.from('bank_reconciliations').delete().eq('transaction_id', txId);
	const { error } = await db.from('bank_transactions').update({ status: 'da_riconciliare', category: null, reconciled_at: null, reconciled_by: null }).eq('id', txId);
	return error?.message ?? null;
}

/* ---------- fatture dei fornitori ---------- */

export interface EsitoImport { file: string; esito: 'nuova' | 'gia_presente' | 'errore'; testo: string }

/** Salva una fattura letta da XML (con le sue scadenze e il file nel bucket). Una fattura gia' presente non si tocca. */
export async function salvaFatturaPassiva(db: DB, f: FatturaPassiva, o: { xml?: string; source?: string; sdi_id?: string | null } = {}): Promise<'nuova' | 'gia_presente' | string> {
	let dup = db.from('supplier_invoices').select('id').eq('number', f.number).eq('issued_at', f.issued_at);
	dup = f.supplier_vat ? dup.eq('supplier_vat', f.supplier_vat) : dup.is('supplier_vat', null).eq('supplier_name', f.supplier_name);
	const { data: gia, error: e0 } = await dup.limit(1);
	if (e0) return tabellaMancante(e0) ? MIGRAZIONE_MANCANTE : e0.message;
	if (gia?.length) return 'gia_presente';
	let xml_path: string | null = null;
	if (o.xml) {
		const pulito = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60);
		xml_path = `${f.issued_at.slice(0, 4)}/${pulito(f.supplier_vat ?? f.supplier_name)}_${pulito(f.number)}_${f.issued_at}.xml`;
		const { error } = await db.storage.from('supplier-invoices').upload(xml_path, new TextEncoder().encode(o.xml), { contentType: 'application/xml', upsert: true });
		if (error) xml_path = null;
	}
	const { data: nuova, error } = await db.from('supplier_invoices').insert({ supplier_name: f.supplier_name, supplier_vat: f.supplier_vat, number: f.number, issued_at: f.issued_at, doc_type: f.doc_type, net: f.net, vat: f.vat, gross: f.gross, description: f.description, source: o.source ?? 'file', sdi_id: o.sdi_id ?? null, xml_path }).select('id').single();
	if (error) return error.code === '23505' ? 'gia_presente' : error.message;
	const { error: e2 } = await db.from('supplier_invoice_payments').insert(f.scadenze.map((s) => ({ supplier_invoice_id: nuova.id, seq: s.seq, due: s.due, amount: s.amount, method: s.method, iban: s.iban })));
	return e2 ? e2.message : 'nuova';
}

/** File caricati dalla pagina: XML, .p7m o uno zip che ne contiene tanti */
export async function importaFatturePassive(db: DB, files: { name: string; bytes: Uint8Array }[]): Promise<EsitoImport[]> {
	const singoli: { name: string; bytes: Uint8Array }[] = [];
	const esiti: EsitoImport[] = [];
	for (const f of files) {
		if (/\.zip$/i.test(f.name)) {
			try { for (const [nome, bytes] of leggiZip(f.bytes)) if (/\.(xml|p7m)$/i.test(nome) && !/metadato|_MT_/i.test(nome)) singoli.push({ name: nome.split('/').pop()!, bytes }); }
			catch (e) { esiti.push({ file: f.name, esito: 'errore', testo: e instanceof Error ? e.message : 'zip non leggibile' }); }
		} else singoli.push(f);
	}
	for (const f of singoli) {
		try {
			const xml = xmlDaFile(f.bytes);
			if (!xml) { esiti.push({ file: f.name, esito: 'errore', testo: 'non contiene una fattura elettronica' }); continue; }
			for (const fatt of leggiFatturaPassiva(xml)) {
				const r = await salvaFatturaPassiva(db, fatt, { xml });
				const chi = `${fatt.supplier_name} · ${fatt.number} del ${fatt.issued_at.split('-').reverse().join('/')}`;
				if (r === 'nuova') esiti.push({ file: f.name, esito: 'nuova', testo: `${chi}${fatt.scadenza_presunta ? ' · scadenza non scritta nell’XML: messa alla data della fattura' : ''}` });
				else if (r === 'gia_presente') esiti.push({ file: f.name, esito: 'gia_presente', testo: chi });
				else esiti.push({ file: f.name, esito: 'errore', testo: r });
			}
		} catch (e) { esiti.push({ file: f.name, esito: 'errore', testo: e instanceof Error ? e.message : 'file non leggibile' }); }
	}
	return esiti;
}

/* ---------- numeri della panoramica ---------- */

export function riepilogoScadenze(s: ScadenzaAperta[], oggi = oggiItalia()) {
	const tra = (g: number) => new Date(Date.parse(`${oggi}T12:00:00Z`) + g * 86400000).toISOString().slice(0, 10);
	const somma = (l: ScadenzaAperta[]) => r2(l.reduce((a, x) => a + x.amount, 0));
	const scadute = s.filter((x) => x.due < oggi), sette = s.filter((x) => x.due >= oggi && x.due <= tra(7)), trenta = s.filter((x) => x.due >= oggi && x.due <= tra(30));
	return { totale: somma(s), n: s.length, scaduto: somma(scadute), nScaduto: scadute.length, sette: somma(sette), nSette: sette.length, trenta: somma(trenta), nTrenta: trenta.length };
}

/* ---------- IVA ---------- */
import { liquidazione, type DocIva, type Trimestre } from '$lib/finanza/iva';

/** tutte le righe di una lettura, a blocchi da 1000 (PostgREST non ne da' di piu' per volta) */
async function tutte<T>(leggi: (da: number, a: number) => PromiseLike<{ data: T[] | null; error: { code?: string; message?: string } | null }>): Promise<{ righe: T[]; error: { code?: string; message?: string } | null }> {
	const righe: T[] = [];
	for (let da = 0; ; da += 1000) {
		const { data, error } = await leggi(da, da + 999);
		if (error) return { righe, error };
		righe.push(...(data ?? []));
		if ((data ?? []).length < 1000) return { righe, error: null };
	}
}
const NATURA: Record<string, string> = { 'N3.1': 'esportazione', 'N3.2': 'cessione UE' };
const nomeDi = (b: Record<string, string> | null, email: string | null) => b?.company || [b?.first_name, b?.last_name].filter(Boolean).join(' ') || email || '—';

export interface IvaAnno { anno: number; trimestri: Trimestre[]; /** tutti i documenti dell'anno, per i grafici della Panoramica */ docs: DocIva[]; errore: string | null; /** perche' un pezzo del conto manca (mai un numero inventato) */ mancanti: string[] }

/** Liquidazione trimestrale dell'anno: fatture e note di credito emesse, fatture dei fornitori caricate o arrivate dallo SDI */
export async function ivaAnno(db: DB, anno: number, oggi = oggiItalia()): Promise<IvaAnno> {
	const da = `${anno}-01-01`, a = `${anno}-12-31`;
	type Emessa = { number: string; issued_at: string; subtotal_net: number; vat_amount: number; natura: string | null; billing: Record<string, string> | null; email: string | null };
	type Passiva = { number: string; issued_at: string; supplier_name: string; net: number; vat: number; doc_type: string };
	const colonne = 'number, issued_at, subtotal_net, vat_amount, natura, billing, email';
	const [fatture, note, fornitori] = await Promise.all([
		tutte<Emessa>((x, y) => db.from('invoices').select(colonne).gte('issued_at', da).lte('issued_at', a).order('issued_at').order('number').range(x, y)),
		tutte<Emessa>((x, y) => db.from('credit_notes').select(colonne).gte('issued_at', da).lte('issued_at', a).order('issued_at').order('number').range(x, y)),
		tutte<Passiva>((x, y) => db.from('supplier_invoices').select('number, issued_at, supplier_name, net, vat, doc_type').gte('issued_at', da).lte('issued_at', a).order('issued_at').order('number').range(x, y))
	]);
	if (fatture.error) return { anno, trimestri: [], docs: [], errore: `Le fatture emesse non si leggono: ${fatture.error.message}`, mancanti: [] };
	const mancanti: string[] = [];
	if (note.error) mancanti.push(tabellaMancante(note.error) ? 'Le note di credito non sono contate: la loro tabella non è ancora attiva.' : `Le note di credito non sono contate: ${note.error.message}`);
	if (fornitori.error) mancanti.push(tabellaMancante(fornitori.error) ? `L'IVA sugli acquisti manca: ${MIGRAZIONE_MANCANTE}` : `L'IVA sugli acquisti manca: ${fornitori.error.message}`);
	else if (!fornitori.righe.length) mancanti.push(`L'IVA sugli acquisti è zero perché per il ${anno} non c'è nessuna fattura dei fornitori: arrivano dallo SDI oppure si caricano in Fatture fornitori.`);
	const emessa = (tipo: 'vendita' | 'nota_credito') => (f: Emessa): DocIva => ({ tipo, date: f.issued_at, number: f.number, name: nomeDi(f.billing, f.email), net: Number(f.subtotal_net), vat: Number(f.vat_amount), nota: f.natura ? (NATURA[f.natura] ?? f.natura) : null });
	const docs: DocIva[] = [
		...fatture.righe.map(emessa('vendita')),
		...(note.error ? [] : note.righe.map(emessa('nota_credito'))),
		...(fornitori.error ? [] : fornitori.righe.map((f): DocIva => ({ tipo: 'acquisto', date: f.issued_at, number: f.number, name: f.supplier_name, net: Number(f.net), vat: Number(f.vat), nota: f.doc_type === 'TD04' ? 'nota di credito' : null })))
	];
	return { anno, trimestri: liquidazione(anno, docs, oggi), docs, errore: null, mancanti };
}

/* ---------- andamento dell'anno (Panoramica) ---------- */
import { ordiniAnno, type Ordini, type RigaOrdine } from '$lib/finanza/andamento';

/** Ordini dell'anno divisi tra sito e manuali. Come nell'Analisi margini: fuori gli annullati e quelli del sito mai pagati. */
export async function ordiniDellAnno(db: DB, anno: number): Promise<{ ordini: Ordini | null; errore: string | null }> {
	const { righe, error } = await tutte<RigaOrdine>((x, y) => db.from('orders').select('id, checkout_group, channel, created_at, total_net, discount_amount').gte('created_at', `${anno - 1}-12-31`).lt('created_at', `${anno + 1}-01-02`).or('channel.neq.ecommerce,status.neq.attesa_pagamento').neq('status', 'annullato').order('created_at').order('id').range(x, y));
	if (error) return { ordini: null, errore: `Gli ordini non si leggono: ${error.message}` };
	return { ordini: ordiniAnno(anno, righe), errore: null };
}
