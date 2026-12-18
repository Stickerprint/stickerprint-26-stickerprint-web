/**
 * Chiusura dell'ordine del sito: fattura, email di conferma, pianificazione della produzione, avviso allo staff.
 * Con il pagamento "test" avviene subito; con Stripe quando arriva la conferma dell'incasso (webhook o ritorno alla pagina Grazie).
 * I dati necessari vengono salvati in checkout_sessions al momento dell'ordine.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { PUBLIC_SITE_URL } from '$env/static/public';
import { klaviyoPlacedOrder } from './klaviyo';
import { buildInvoicePdf, percorsoPdfFattura, type InvoiceLine } from './invoice';
import { sendEmail } from './email';
import { pushStaff } from './push';
import { orderConfirmationEmail, ownerNotifyEmail, OWNER_EMAIL } from './email-templates';
import { estimatedShipDate } from '$lib/utils/shipping';
import { ensurePlan } from './produzione';
import type { OrderRow } from '$lib/dashboard/orders';
import { LOCALES, formatAmount, langOf, localizePath, type Currency, type LocaleCode } from '$lib/i18n';
import { dataIn, t } from '$lib/traduzioni';
import type { Zona } from '$lib/mercati';
import { cancelPaymentIntent, expireCheckoutSession } from './stripe';
import { eur } from './docs';

type DB = SupabaseClient;
export interface CheckoutItem { product: string; productName: string; forma: string; materiale: string; finitura: string | null; w: number; h: number; qty: number; gross: number; previewUrl: string | null }
export interface CheckoutPayload {
	userId: string | null; email: string; firstName: string; lastName: string; payment: string;
	ship: Record<string, string>; bill: Record<string, string>;
	numbers: string[]; invoiceLines: InvoiceLine[]; emailLines: InvoiceLine[]; items: CheckoutItem[];
	/** righe nella lingua del cliente per la SUA email di conferma (emailLines resta in italiano: avviso allo staff e push) */
	customerLines?: InvoiceLine[];
	productsNet: number; expressNet: number; discount: number; discountCode: string | null; creditUsed: number;
	vatAmount: number; totalGross: number; toPay: number; express: boolean; autoProof: boolean[];
	/** lingua e valuta del cliente (dal 21/10/2026): toPayCurrency e' quanto ha pagato nella sua valuta, vatRate l'IVA applicata (0 fuori UE) */
	locale?: LocaleCode; currency?: Currency; fxRate?: number; vatRate?: number; zona?: Zona; toPayCurrency?: number;
	/** esito del controllo VIES della partita IVA (aziende UE): valido = fattura senza IVA, natura N3.2 */
	vies?: { valido: boolean; verificato: boolean; nome: string | null } | null;
}
/** Etichetta del metodo nei documenti */
export const PAYMENT_NAME: Record<string, string> = { paypal: 'PayPal', stripe: 'Carta di credito (Stripe)', wallet: 'Apple Pay / Google Pay (Stripe)', credito: 'Credito Stickerprint', test: 'Test' };

function toBase64(bytes: Uint8Array): string {
	let bin = '';
	for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(bin);
}
const r2 = (v: number) => Math.round(v * 100) / 100;

export async function savePendingCheckout(db: DB, group: string, payload: CheckoutPayload, provider: string, extra: { locale?: string; currency?: string } = {}): Promise<string | null> {
	let { error } = await db.from('checkout_sessions').insert({ checkout_group: group, provider, payload, status: 'pending', ...extra });
	/* colonne locale/currency non ancora create (migrazione 0059): si salva senza */
	if (error && /locale|currency/.test(error.message)) ({ error } = await db.from('checkout_sessions').insert({ checkout_group: group, provider, payload, status: 'pending' }));
	return error?.message ?? null;
}
export async function setCheckoutSession(db: DB, group: string, sessionId: string) { await db.from('checkout_sessions').update({ session_id: sessionId }).eq('checkout_group', group); }
export async function readCheckout(db: DB, group: string): Promise<{ payload: CheckoutPayload; status: string } | null> {
	const { data } = await db.from('checkout_sessions').select('payload, status').eq('checkout_group', group).maybeSingle();
	return data ? { payload: data.payload as CheckoutPayload, status: String(data.status) } : null;
}
/** Pagamento annullato dal cliente: gli ordini in attesa spariscono, il carrello resta nel browser */
export async function cancelPendingCheckout(db: DB, group: string): Promise<void> {
	const { data } = await db.from('checkout_sessions').update({ status: 'cancelled' }).eq('checkout_group', group).eq('status', 'pending').select('checkout_group, provider, session_id');
	if (!data?.length) return;
	if (data[0].provider === 'stripe' && data[0].session_id) { const sid = String(data[0].session_id); if (sid.startsWith('pi_')) await cancelPaymentIntent(sid); else await expireCheckoutSession(sid); }
	await db.from('order_payments').delete().eq('checkout_group', group);
	await db.from('orders').delete().eq('checkout_group', group).eq('status', 'attesa_pagamento');
}
/** Il checkout online e' ancora aperto? (una cassa chiusa o scaduta non deve piu' incassare) */
export async function checkoutPending(db: DB, group: string): Promise<boolean> {
	const { data } = await db.from('checkout_sessions').select('status').eq('checkout_group', group).maybeSingle();
	return data?.status === 'pending';
}
/** Tentativi abbandonati (cassa aperta e mai pagata da piu' di 24 ore): gli ordini in attesa spariscono, come per un annullamento */
export async function expireStaleCheckouts(db: DB): Promise<number> {
	const limit = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
	const { data } = await db.from('checkout_sessions').select('checkout_group').eq('status', 'pending').lt('created_at', limit).limit(50);
	for (const r of data ?? []) await cancelPendingCheckout(db, String(r.checkout_group));
	return data?.length ?? 0;
}

/**
 * Chiude l'ordine una volta sola (la riga passa da pending a done in modo atomico):
 * credito e codice sconto usati, fattura con PDF, ordini in produzione, email al cliente, avviso allo staff.
 */
export async function finalizeCheckout(db: DB, group: string, o: { provider: string; ref: string | null }): Promise<{ done: boolean; payload: CheckoutPayload | null; invoice: string | null }> {
	const { data: rows } = await db.from('checkout_sessions').update({ status: 'done', finalized_at: new Date().toISOString() }).eq('checkout_group', group).eq('status', 'pending').select('payload');
	if (!rows?.length) {
		const cur = await readCheckout(db, group);
		return { done: false, payload: cur?.payload ?? null, invoice: null };
	}
	const p = rows[0].payload as CheckoutPayload;
	const paidAt = new Date().toISOString();
	// ordini: pagamento acquisito → subito in produzione (non ci sono piu' prove da inviare o approvare)
	const { data: orders } = await db.from('orders').select('*').eq('checkout_group', group).order('created_at');
	for (const row of (orders ?? []) as OrderRow[]) {
		if (row.status !== 'attesa_pagamento') continue;
		await db.from('orders').update({ status: 'in_produzione', prod_stage: row.product_slug !== 'campioni' ? 'stampa' : null, payment_status: 'paid' }).eq('id', row.id);
	}
	await db.from('orders').update({ payment_status: 'paid' }).eq('checkout_group', group);
	if (o.provider === 'stripe' || o.provider === 'paypal' || o.provider === 'test' || o.provider === 'credit') await db.from('order_payments').update({ status: 'pagato', paid_at: paidAt, provider: o.provider, provider_ref: o.ref, note: o.provider === 'test' ? 'ordine di prova' : o.provider === 'credit' ? 'coperto dal Credito Stickerprint' : 'incassato online' }).eq('checkout_group', group).eq('seq', 1);
	if (p.creditUsed > 0 && p.userId) await db.from('credit_transactions').insert({ user_id: p.userId, amount: -p.creditUsed, kind: 'spend', order_ref: p.numbers[0], note: t(p.locale ?? 'it', 'checkout.ordine.creditoUsato', { numeri: p.numbers.join(', ') }) });
	if (p.discountCode) await db.rpc('discount_code_used', { p_code: p.discountCode });

	klaviyoPlacedOrder({ email: p.email, firstName: p.firstName, lastName: p.lastName, lingua: LOCALES[p.locale ?? 'it'].lang, sito: p.locale ?? 'it', paese: p.ship?.country ?? undefined, orderNumber: p.numbers[0], total: p.toPay, items: p.items.map((l) => ({ productId: `${l.product}_${l.forma}`, productName: `${l.product === 'campioni' ? 'Kit campioni' : l.productName} ${l.forma}`, price: l.gross, quantity: Number(l.qty) })), discountCode: p.discountCode, discountAmount: r2(p.discount * 1.22) }).catch(() => {});

	// fattura: registrata, PDF generato e allegato all'email di conferma
	const { data: invNum } = await db.rpc('next_invoice_number');
	const payTerms = [{ due: paidAt.slice(0, 10), amount: p.toPay, method: PAYMENT_NAME[p.payment] ?? 'Carta di credito (Stripe)', xml_code: 'MP08' }];
	const naturaInv = p.zona === 'us' ? 'N3.1' : p.zona === 'ue' && p.vatRate === 0 ? 'N3.2' : null;
	/* PDF nella lingua del cliente (sito da cui ha ordinato); se ha pagato in dollari TUTTO il documento e' in dollari (regola di Mattia,
	   26/11/2026) e riporta l'importo registrato in euro. I dati salvati sulla fattura restano in euro: dashboard e XML per lo SDI partono da li'. */
	const invoice = { lang: langOf(p.locale ?? 'it'), paid_currency: p.currency && p.currency !== 'EUR' && p.toPayCurrency ? { currency: p.currency, amount: p.toPayCurrency } : null, vat_rate: p.vatRate ?? 0.22, natura: naturaInv, number: (invNum as string) ?? `FT-${Date.now()}`, issued_at: paidAt.slice(0, 10), email: p.email, billing: p.bill, lines: p.invoiceLines, payment_terms: payTerms, subtotal_net: p.productsNet, discount_net: p.discount, discount_code: p.discountCode, express_net: p.expressNet, credit_used: p.creditUsed, vat_amount: p.vatAmount, total_gross: p.totalGross, to_pay: p.toPay, payment_method: p.payment, orders: p.numbers };
	let pdfPath: string | null = null;
	let pdfB64: string | null = null;
	try {
		const bytes = await buildInvoicePdf(invoice);
		pdfB64 = toBase64(bytes);
		const path = percorsoPdfFattura(p.userId ?? 'guest', invoice.number, invoice.issued_at);
		const { error } = await db.storage.from('invoices').upload(path, bytes, { contentType: 'application/pdf', upsert: true });
		if (!error) pdfPath = path;
	} catch (e) {
		console.error('[invoice] pdf', e);
	}
	const firstOrder = (orders ?? [])[0] as { id: string } | undefined;
	/* lingua/valuta della fattura (migrazione 0059): fuori UE niente IVA, natura N3.1 (esportazione). Senza le colonne si registra come prima. */
	const fiscale = { vat_rate: p.vatRate ?? 0.22, natura: naturaInv, currency: p.currency ?? 'EUR' };
	const invRow = { user_id: p.userId, order_id: firstOrder?.id ?? null, number: invoice.number, issued_at: invoice.issued_at, amount_gross: p.toPay, pdf_path: pdfPath, email: p.email, billing: p.bill, lines: p.invoiceLines, payment_terms: payTerms, order_numbers: p.numbers, subtotal_net: p.productsNet, discount_net: p.discount, express_net: p.expressNet, credit_used: p.creditUsed, vat_amount: p.vatAmount, payment_method: p.payment, paid_at: paidAt, checkout_group: group, sent_at: null };
	/* se la fattura non si registra l'ordine si chiude lo stesso, ma lo staff deve saperlo subito: prima finiva solo nei log */
	let fatturaErrore: string | null = null;
	{ let { error } = await db.from('invoices').insert({ ...invRow, ...fiscale }); if (error && /vat_rate|natura|currency/.test(error.message)) ({ error } = await db.from('invoices').insert(invRow)); if (error) { fatturaErrore = error.message; console.error('[invoice] insert', error.message); } }
	if (fatturaErrore) pushStaff({ title: `Fattura NON registrata · ordine ${p.numbers[0]}`, body: `${invoice.number}: ${fatturaErrore}`.slice(0, 180), url: `/dashboard/fatturazione/ordini/${group}`, tag: `fattura-ko-${group}` }).catch((e) => console.error('[push]', e));

	// pianificazione della produzione: lavorazioni con scadenze a ritroso dalla data promessa
	try { const { data: prows } = await db.from('orders').select('*').eq('checkout_group', group); await ensurePlan(db, (prows ?? []) as OrderRow[]); } catch (e) { console.error('pianificazione produzione', e); }

	const origin = PUBLIC_SITE_URL || 'https://stickerprint.it';
	/* totale come lo ha visto il cliente: nella sua valuta e nel formato della sua lingua (in dollari per gli USA) */
	const totaleCliente = formatAmount(p.currency === 'USD' && p.toPayCurrency != null ? p.toPayCurrency : p.toPay, LOCALES[p.locale ?? (p.currency === 'USD' ? 'us' : 'it')]);
	const mail = orderConfirmationEmail({ name: p.firstName, numbers: p.numbers, invoiceNumber: invoice.number, total: totaleCliente, lines: (p.customerLines ?? p.emailLines).map((l, i) => ({ name: l.description, qty: l.qty, preview: p.items[i]?.previewUrl ?? null })), shipDate: dataIn(LOCALES[p.locale ?? 'it'], estimatedShipDate(p.express ? 3 : 5), true), accountUrl: p.userId ? `${origin}${localizePath('/account/ordini', p.locale ?? 'it')}` : null }, LOCALES[p.locale ?? 'it'].lang);
	sendEmail({ to: p.email, ...mail, attachments: pdfB64 ? [{ name: `${invoice.number}.pdf`, content: pdfB64, contentType: 'application/pdf' }] : undefined })
		.then((r) => { if (r.ok && !r.skipped) db.from('invoices').update({ sent_at: new Date().toISOString() }).eq('number', invoice.number).eq('issued_at', invoice.issued_at).then(() => {}); })
		.catch((e) => console.error('[checkout] email', e));
	/* avviso interno via email (oltre alla notifica push): chi ha ordinato, cosa, quanto, e il link alla scheda in dashboard */
	sendEmail({ to: OWNER_EMAIL, ...ownerNotifyEmail({ title: `Nuovo ordine ${p.numbers[0]} · ${eur(p.toPay)}`, lines: [`Cliente: ${p.firstName} ${p.lastName} (${p.email})`, ...p.emailLines.map((l) => `${l.qty} × ${l.description}`), `Pagamento: ${p.payment}${p.express ? ' · express' : ''}`, `Totale incassato: ${eur(p.toPay)}${p.currency === 'USD' && p.toPayCurrency != null ? ` (${totaleCliente} USD, ${p.locale})` : ''} · fattura ${invoice.number}`, ...(fatturaErrore ? [`ATTENZIONE: la fattura ${invoice.number} NON è stata registrata (${fatturaErrore}). Va inserita a mano.`] : [])], href: `${origin}/dashboard/fatturazione/ordini/${encodeURIComponent(group)}` }) }).catch((e) => console.error('[checkout] avviso interno', e));
	pushStaff({ title: `Nuovo ordine ${p.numbers[0]}`, body: `${p.firstName} ${p.lastName} · ${p.emailLines.length} ${p.emailLines.length === 1 ? 'articolo' : 'articoli'} · ${eur(p.toPay)}${o.provider === 'stripe' ? ' · pagato con carta' : o.provider === 'paypal' ? ' · pagato con PayPal' : ''}`, url: `/dashboard/fatturazione/ordini/${group}`, tag: p.numbers[0] }).catch((e) => console.error('[push]', e));
	return { done: true, payload: p, invoice: invoice.number };
}
