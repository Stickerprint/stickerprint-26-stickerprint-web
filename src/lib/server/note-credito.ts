/**
 * Note di credito (Mattia, 30/11/2026): documento TD04 che storna in tutto o in parte una fattura gia' emessa.
 * Numerazione NDC00001… (contatore dell'anno), XML per lo SDI dallo stesso generatore delle fatture, PDF dallo stesso
 * disegno della fattura. I dati salvati sono sempre in euro e in italiano, come per le fatture; la copia del cliente
 * esce nella sua lingua e, se aveva pagato in dollari, in dollari (regola del 26/11/2026, $lib/lingua-cliente).
 * Tabella `credit_notes`: migrazione 0066.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Currency, Lang, LocaleCode } from '$lib/i18n';
import { perLingua, t as tradotto } from '$lib/traduzioni';
import { righePulite, righeStorno, rigaParziale, totaliNota, r2, type CreditNoteRow, type NcLine, type RefundRow } from '$lib/dashboard/note-credito';
import { buildFatturaPaXml } from './fatturapa';
import { aliquotaFattura, buildInvoicePdf, type InvoiceData } from './invoice';
import { linguaFattura, type InvoiceRow } from './fatture';
export * from '$lib/dashboard/note-credito';

type DB = SupabaseClient;
/** messaggio unico quando manca la migrazione: la pagina lo mostra al posto dell'elenco */
export const MIGRAZIONE_MANCANTE = 'Le note di credito non sono ancora attive: va eseguita la migrazione 0066_note_di_credito_rimborsi.sql su Supabase.';
/** la tabella non esiste ancora (migrazione non eseguita): PostgREST risponde con questi codici */
export const tabellaMancante = (e: { code?: string; message?: string } | null | undefined) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /could not find the table|does not exist|schema cache/i.test(e.message ?? ''));
/** oggi in Italia (YYYY-MM-DD): la data del documento non deve dipendere dal fuso del server */
export const oggiItalia = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
const dataIt = (d: string) => d.split('-').reverse().join('/');
const euro = (v: number) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' }).format(v);

export async function getNota(db: DB, id: string): Promise<CreditNoteRow | null> {
	if (!/^[0-9a-f-]{36}$/.test(id)) return null;
	const { data } = await db.from('credit_notes').select('*').eq('id', id).maybeSingle();
	return (data as CreditNoteRow | null) ?? null;
}
/** Le note gia' emesse su una fattura (dalla piu' vecchia). Senza la tabella: nessuna. */
export async function noteDellaFattura(db: DB, invoiceId: string): Promise<CreditNoteRow[]> {
	const { data, error } = await db.from('credit_notes').select('*').eq('invoice_id', invoiceId).order('number');
	return error ? [] : ((data ?? []) as CreditNoteRow[]);
}
/** Quanto e' gia' stato stornato di una fattura (IVA inclusa), senza contare la nota `tranne` (quella che si sta modificando) */
export async function stornatoFinora(db: DB, invoiceId: string, tranne?: string | null): Promise<number> {
	const note = await noteDellaFattura(db, invoiceId);
	return r2(note.filter((n) => n.id !== tranne).reduce((s, n) => s + Number(n.amount_gross), 0));
}

/**
 * Righe e totali di una nota a partire da cio' che lo staff ha scelto:
 *  - `lines`: righe scritte a mano (editor);
 *  - `lordo`: un importo IVA inclusa (rimborso parziale) → una riga sola con l'imponibile scorporato;
 *  - niente: storno di tutto quello che resta della fattura.
 * Lo storno totale di una fattura mai stornata copia righe, IVA e totale della fattura: i due documenti si annullano al centesimo.
 */
export function componiNota(inv: Pick<InvoiceRow, 'number' | 'lines' | 'express_net' | 'vat_rate' | 'vat_amount' | 'amount_gross' | 'order_numbers'>, o: { lines?: Partial<NcLine>[] | null; lordo?: number | null; giaStornato: number }): { lines: NcLine[]; subtotal: number; vat: number; gross: number; totale: boolean } | { error: string } {
	const rate = aliquotaFattura(inv.vat_rate);
	const fattura = r2(Number(inv.amount_gross));
	const residuo = r2(fattura - o.giaStornato);
	if (residuo <= 0) return { error: `La fattura ${inv.number} è già stornata per intero.` };
	const piene = righeStorno({ lines: (inv.lines ?? []) as NcLine[], express_net: inv.express_net });
	const pieno = totaliNota(piene, rate);
	const ordine = inv.order_numbers?.length ? ` ordine ${inv.order_numbers.join(', ')}` : '';
	let out: { lines: NcLine[]; subtotal: number; vat: number; gross: number };
	if (o.lines) {
		const lines = righePulite(o.lines);
		if (!lines.length) return { error: 'La nota di credito deve avere almeno una riga con quantità e prezzo.' };
		out = { lines, ...totaliNota(lines, rate) };
	} else if (o.lordo != null && r2(o.lordo) < residuo - 0.005) {
		if (r2(o.lordo) <= 0) return { error: "L'importo da stornare deve essere maggiore di zero." };
		out = rigaParziale(o.lordo, rate, `Rimborso parziale${ordine} (fattura ${inv.number})`);
	} else if (o.giaStornato > 0) {
		out = rigaParziale(residuo, rate, `Storno del residuo${ordine} (fattura ${inv.number})`);
	} else out = { lines: piene, ...pieno };
	/* storno totale: stessi numeri della fattura (l'IVA della fattura e' scorporata dall'incassato e puo' differire di un centesimo dal ricalcolo) */
	const totale = o.giaStornato === 0 && Math.abs(out.subtotal - pieno.subtotal) < 0.005;
	if (totale) { out.vat = aliquotaFattura(inv.vat_rate) === 0 ? 0 : r2(Number(inv.vat_amount)); out.gross = fattura; }
	if (out.gross <= 0) return { error: "L'importo da stornare deve essere maggiore di zero." };
	if (out.gross > residuo + 0.01) return { error: `La nota (${euro(out.gross)}) supera quello che resta da stornare sulla fattura ${inv.number}: ${euro(residuo)}${o.giaStornato > 0 ? ` (già stornati ${euro(o.giaStornato)})` : ''}.` };
	return { ...out, totale };
}

/** La data deve stare tra quella della nota con il numero prima e quella con il numero dopo (numeri e date nello stesso ordine) */
async function dataFuoriOrdine(db: DB, number: string | null, issued: string): Promise<string | null> {
	const anno = issued.slice(0, 4);
	const { data } = await db.from('credit_notes').select('number, issued_at').gte('issued_at', `${anno}-01-01`).lte('issued_at', `${anno}-12-31`).order('number');
	const altre = ((data ?? []) as { number: string; issued_at: string }[]).filter((n) => n.number !== number);
	const prima = number ? altre.filter((n) => n.number < number).pop() : altre[altre.length - 1];
	const dopo = number ? altre.find((n) => n.number > number) : undefined;
	if (prima && issued < prima.issued_at) return `La data non può essere prima del ${dataIt(prima.issued_at)}: è la data della nota ${prima.number}, che ha il numero precedente.`;
	if (dopo && issued > dopo.issued_at) return `La data non può essere dopo il ${dataIt(dopo.issued_at)}: è la data della nota ${dopo.number}, che ha il numero successivo.`;
	return null;
}

/** Crea la nota di credito su una fattura: prende il numero dal contatore e registra la riga. Non manda niente a nessuno. */
export async function creaNotaDiCredito(db: DB, o: { invoice: InvoiceRow; lines?: Partial<NcLine>[] | null; lordo?: number | null; reason?: string | null; issued_at?: string | null; operator?: string | null }): Promise<{ nota?: CreditNoteRow; error?: string }> {
	const inv = o.invoice;
	const { error: manca } = await db.from('credit_notes').select('id').limit(1);
	if (tabellaMancante(manca)) return { error: MIGRAZIONE_MANCANTE };
	const c = componiNota(inv, { lines: o.lines, lordo: o.lordo, giaStornato: await stornatoFinora(db, inv.id) });
	if ('error' in c) return { error: c.error };
	const issued = /^\d{4}-\d{2}-\d{2}$/.test(o.issued_at ?? '') ? (o.issued_at as string) : oggiItalia();
	if (issued < inv.issued_at) return { error: `La nota di credito non può avere una data precedente alla fattura che storna (${dataIt(inv.issued_at)}).` };
	const fuori = await dataFuoriOrdine(db, null, issued);
	if (fuori) return { error: fuori };
	const { data: num, error: en } = await db.rpc('next_credit_note_number');
	if (en || !num) return { error: en && tabellaMancante(en) ? MIGRAZIONE_MANCANTE : `Numero della nota di credito non disponibile${en ? `: ${en.message}` : ''}.` };
	const row = {
		number: num as string, issued_at: issued, invoice_id: inv.id, invoice_number: inv.number, invoice_date: inv.issued_at, user_id: inv.user_id, email: inv.email,
		billing: inv.billing ?? {}, lines: c.lines, reason: (o.reason ?? '').trim() || null, subtotal_net: c.subtotal, vat_rate: aliquotaFattura(inv.vat_rate), natura: inv.natura ?? null,
		vat_amount: c.vat, amount_gross: c.gross, currency: inv.currency ?? 'EUR', order_numbers: inv.order_numbers ?? [], checkout_group: inv.checkout_group, created_by: o.operator ?? null
	};
	const { data, error } = await db.from('credit_notes').insert(row).select('*').single();
	if (error || !data) return { error: error?.message ?? 'Nota di credito non registrata.' };
	return { nota: data as CreditNoteRow };
}

/** Modifica di una nota non ancora mandata allo SDI: righe, motivo e data. Il numero e la fattura stornata non cambiano. */
export async function salvaNota(db: DB, nota: CreditNoteRow, inv: InvoiceRow | null, e: { lines: Partial<NcLine>[]; reason: string; issued_at: string }): Promise<string | null> {
	if (nota.xml_generated_at) return 'XML già generato: la nota di credito non si può più modificare.';
	const lines = righePulite(e.lines);
	if (!lines.length) return 'La nota di credito deve avere almeno una riga con quantità e prezzo.';
	const rate = Number(nota.vat_rate);
	let tot = totaliNota(lines, rate);
	if (inv) {
		const c = componiNota(inv, { lines, giaStornato: await stornatoFinora(db, inv.id, nota.id) });
		if ('error' in c) return c.error;
		tot = { subtotal: c.subtotal, vat: c.vat, gross: c.gross };
	}
	const issued = /^\d{4}-\d{2}-\d{2}$/.test(e.issued_at ?? '') ? e.issued_at : nota.issued_at;
	if (issued < nota.invoice_date) return `La nota di credito non può avere una data precedente alla fattura che storna (${dataIt(nota.invoice_date)}).`;
	if (issued.slice(0, 4) !== nota.issued_at.slice(0, 4)) return "La data deve restare nello stesso anno: il numero della nota appartiene alla numerazione di quell'anno.";
	const fuori = await dataFuoriOrdine(db, nota.number, issued);
	if (fuori) return fuori;
	const { error } = await db.from('credit_notes').update({ lines, reason: (e.reason ?? '').trim() || null, issued_at: issued, subtotal_net: tot.subtotal, vat_amount: tot.vat, amount_gross: tot.gross, updated_at: new Date().toISOString() }).eq('id', nota.id).is('xml_generated_at', null);
	return error ? error.message : null;
}

/* ---------- documenti ---------- */
const METODO_RIMBORSO: Record<string, string> = { stripe: 'Carta di credito (Stripe)', paypal: 'PayPal', manuale: 'Bonifico bancario' };
/** rimborsi riusciti collegati alla nota (per scrivere sul PDF come e' tornato il denaro) */
async function rimborsiDellaNota(db: DB, id: string): Promise<RefundRow[]> {
	const { data, error } = await db.from('refunds').select('*').eq('credit_note_id', id).in('status', ['eseguito', 'in_attesa']).order('created_at');
	return error ? [] : ((data ?? []) as RefundRow[]);
}
/** Lingua del cliente e, se aveva pagato la fattura in un'altra valuta, quanto vale la nota in quella valuta (stessa proporzione dell'incasso) */
export async function linguaNota(db: DB, nota: CreditNoteRow): Promise<{ lang: Lang; locale: LocaleCode; pagato: { currency: Currency; amount: number } | null }> {
	type Fatt = { currency: string | null; amount_gross: number };
	const fattura: Fatt | null = nota.invoice_id ? (((await db.from('invoices').select('currency, amount_gross').eq('id', nota.invoice_id).maybeSingle()).data as Fatt | null) ?? null) : null;
	const l = await linguaFattura(db, { order_numbers: nota.order_numbers, billing: nota.billing, currency: fattura?.currency ?? nota.currency, amount_gross: fattura ? Number(fattura.amount_gross) : null });
	const lordoFattura = Number(fattura?.amount_gross ?? 0);
	const pagato = l.pagato && lordoFattura > 0 ? { currency: l.pagato.currency, amount: r2((Number(nota.amount_gross) * l.pagato.amount) / lordoFattura) } : null;
	return { lang: l.lang, locale: l.locale, pagato };
}
/** Dati del PDF. `interna` = la nostra copia: italiano ed euro, come l'XML per lo SDI. Senza, la copia del cliente. */
export async function datiPdfNota(db: DB, nota: CreditNoteRow, interna = false): Promise<InvoiceData> {
	const l = interna ? { lang: 'it' as Lang, pagato: null } : await linguaNota(db, nota);
	const rimborsi = await rimborsiDellaNota(db, nota.id);
	const metodi = [...new Set(rimborsi.map((r) => METODO_RIMBORSO[r.provider] ?? r.provider))];
	return {
		number: nota.number, issued_at: nota.issued_at, email: nota.email ?? '', billing: nota.billing ?? {}, lines: nota.lines ?? [],
		vat_rate: Number(nota.vat_rate), natura: nota.natura ?? null, lang: l.lang, paid_currency: l.pagato,
		subtotal_net: Number(nota.subtotal_net), discount_net: 0, express_net: 0, credit_used: 0, vat_amount: Number(nota.vat_amount),
		total_gross: Number(nota.amount_gross), to_pay: Number(nota.amount_gross), payment_method: '', orders: nota.order_numbers ?? [], payment_terms: [], ddt_numbers: [], notes: null,
		credit_note: { invoice: nota.invoice_number, invoice_date: nota.invoice_date, reason: nota.reason, refund: metodi.length === 1 ? metodi[0] : null }
	};
}
export async function pdfNota(db: DB, nota: CreditNoteRow, o: { interna?: boolean } = {}): Promise<{ bytes: Uint8Array; nome: string; lang: Lang; locale: LocaleCode }> {
	const dati = await datiPdfNota(db, nota, !!o.interna);
	const lang = dati.lang ?? 'it';
	return { bytes: await buildInvoicePdf(dati), nome: tradotto(perLingua(lang), 'documenti.notaCredito.file', { n: nota.number }), lang, locale: perLingua(lang) };
}
/**
 * XML per lo SDI (TD04). Il progressivo del file e' "N" + le ultime 4 cifre del numero (IT…_N0001.xml): le fatture usano
 * le 5 cifre del loro numero (IT…_00001.xml) e due file con lo stesso nome verrebbero rifiutati.
 */
export function xmlNota(nota: CreditNoteRow): { xml: string; filename: string } {
	const progressivo = `N${String(nota.number).replace(/\D/g, '').slice(-4).padStart(4, '0')}`;
	return buildFatturaPaXml({
		tipo: 'TD04', collegate: [{ number: nota.invoice_number, date: nota.invoice_date }], motivo: nota.reason,
		number: nota.number, issued_at: nota.issued_at, email: nota.email, billing: nota.billing ?? {},
		lines: (nota.lines ?? []).map((l) => ({ description: l.description, qty: Number(l.qty), unit_net: Number(l.unit_net), total_net: Number(l.total_net) })),
		discount_net: 0, express_net: 0, credit_used: 0, vat_amount: Number(nota.vat_amount), amount_gross: Number(nota.amount_gross), payment_method: null,
		order_numbers: nota.order_numbers, vat_rate: Number(nota.vat_rate), natura: nota.natura ?? null
	}, progressivo);
}
