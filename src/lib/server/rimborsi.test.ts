/**
 * Note di credito e rimborsi con il database VERO (migrazioni applicate su Postgres embedded, compresa la 0066) e con
 * Stripe e PayPal finti (`fetch` sostituito): da questi test non parte nessun rimborso reale.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { env } from '$env/dynamic/private';
import { fakeClient, freshDb, setUser } from '$lib/production/testdb';
import { centesimiDaRimborsare, rigaParziale, type RefundRow } from '$lib/dashboard/note-credito';
import { getInvoice, type InvoiceRow } from './fatture';
import { componiNota, creaNotaDiCredito, getNota, noteDellaFattura, pdfNota, salvaNota, xmlNota } from './note-credito';
import { avvisaCliente, eseguiRimborso, notaPerRimborso, ordineRimborsato, pagamentiRimborsabili, rimborsiPerOrdine } from './rimborsi';
import { cambiaStato } from './ordini-gruppo';
import { rimborsatoDelTutto } from '$lib/dashboard/note-credito';

let pg: PGlite; let db: ReturnType<typeof fakeClient>;
const ADMIN = '11111111-1111-1111-1111-111111111111';
let n = 0;
const BILL = { first_name: 'Anna', last_name: 'Rossi', street: 'Via Roma 1', zip: '20100', city: 'Milano', province: 'MI', country: 'IT', fiscal_code: 'RSSNNA80A41F205X' };

/** un ordine del sito pagato online con la sua fattura, come lo lascia il checkout: SP00718 → 21,18 + 8,20 di spedizione, 35,84 € */
async function ordine(o: { provider?: 'stripe' | 'paypal' | 'manuale'; ref?: string | null; lordo?: number; righe?: [string, number, number][]; currency?: string; pagatoValuta?: number; fx?: number; locale?: string; paese?: string; rate?: number } = {}) {
	const i = ++n;
	const group = `g-rimb-${i}`, number = `SPT${String(i).padStart(4, '0')}`, inv = `SPFT${String(i).padStart(4, '0')}`;
	const righe = o.righe ?? [['Etichette in fogli sagomato Argento 70×31 mm', 15, 21.18], ['Spedizione', 1, 8.2]];
	const rate = o.rate ?? 0.22;
	const netto = Math.round(righe.reduce((s, r) => s + r[2], 0) * 100) / 100;
	const lordo = o.lordo ?? Math.round(netto * (1 + rate) * 100) / 100;
	const provider = o.provider ?? 'stripe';
	const ref = o.ref === undefined ? (provider === 'stripe' ? `pi_test_${i}` : provider === 'paypal' ? `CAP${i}` : null) : o.ref;
	const bill = { ...BILL, country: o.paese ?? 'IT' };
	await pg.query(`insert into public.orders (user_id, number, product_slug, product_name, forma, materiale, finitura, width_mm, height_mm, qty, total_net, total_gross, status, payment_status, channel, checkout_group, customer_name, email, created_at, billing, locale, currency, fx_rate, total_paid_currency)
		values ('${ADMIN}', '${number}', 'etichette', 'Etichette', 'sagomato', 'argento', 'nessuna', 70, 31, 15, ${netto}, ${lordo}, 'in_produzione', 'paid', 'ecommerce', '${group}', 'Anna Rossi', 'anna@example.com', now(), '${JSON.stringify(bill)}'::jsonb, '${o.locale ?? 'it'}', '${o.currency ?? 'EUR'}', ${o.fx ?? 1}, ${o.pagatoValuta ?? lordo})`);
	await pg.query(`insert into public.order_payments (checkout_group, seq, method, due, amount, upfront, status, paid_at, provider, provider_ref)
		values ('${group}', 1, '${provider === 'paypal' ? 'PayPal' : provider === 'stripe' ? 'Carta di credito (Stripe)' : 'Bonifico bancario'}', current_date, ${lordo}, true, 'pagato', now(), ${provider === 'manuale' ? `'manuale'` : `'${provider}'`}, ${ref ? `'${ref}'` : 'null'})`);
	const lines = righe.map(([description, qty, total_net]) => ({ code: null, description, qty, unit_net: Math.round((total_net / qty) * 10000) / 10000, total_net }));
	await pg.query(`insert into public.invoices (user_id, number, issued_at, amount_gross, email, billing, lines, subtotal_net, discount_net, express_net, credit_used, vat_amount, payment_method, paid_at, checkout_group, order_numbers, vat_rate, natura, currency)
		values ('${ADMIN}', '${inv}', current_date, ${lordo}, 'anna@example.com', '${JSON.stringify(bill)}'::jsonb, '${JSON.stringify(lines).replace(/'/g, "''")}'::jsonb, ${netto}, 0, 0, 0, ${Math.round((lordo - netto) * 100) / 100}, '${provider === 'manuale' ? 'Bonifico bancario' : provider}', now(), '${group}', ARRAY['${number}'], ${rate}, ${rate === 0 ? `'N3.1'` : 'null'}, '${o.currency ?? 'EUR'}')`);
	const fattura = (await pg.query<{ id: string }>(`select id from public.invoices where number = '${inv}'`)).rows[0].id;
	return { group, number, inv, fattura, lordo, ref };
}

/** Stripe e PayPal finti: registra le chiamate e risponde come i veri */
interface Chiamata { url: string; method: string; body: string; headers: Record<string, string> }
function fornitori(o: { incassatoCents?: number; rimborsatoCents?: number; valuta?: string; stripeErrore?: string; statoRimborso?: string; paypalImporto?: string; paypalValuta?: string } = {}) {
	const chiamate: Chiamata[] = [];
	vi.stubGlobal('fetch', async (url: string | URL, init: { method?: string; body?: string; headers?: Record<string, string> } = {}) => {
		const u = String(url);
		chiamate.push({ url: u, method: init.method ?? 'GET', body: String(init.body ?? ''), headers: init.headers ?? {} });
		const json = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status, headers: { 'content-type': 'application/json' } });
		if (u.includes('api.stripe.com/v1/payment_intents/')) return json({ id: u.split('/payment_intents/')[1].split('?')[0], currency: o.valuta ?? 'eur', amount: o.incassatoCents ?? 3584, amount_received: o.incassatoCents ?? 3584, latest_charge: { amount_refunded: o.rimborsatoCents ?? 0, payment_method_details: { type: 'card', card: { brand: 'visa', last4: '4242' } } } });
		if (u.endsWith('api.stripe.com/v1/refunds')) {
			if (o.stripeErrore) return json({ error: { message: o.stripeErrore } }, 400);
			const p = new URLSearchParams(String(init.body));
			return json({ id: `re_${chiamate.length}`, status: o.statoRimborso ?? 'succeeded', amount: Number(p.get('amount')), currency: o.valuta ?? 'eur' });
		}
		if (u.includes('/v1/oauth2/token')) return json({ access_token: 'finto', expires_in: 3600 });
		if (/\/v2\/payments\/captures\/[^/]+$/.test(u)) return json({ id: u.split('/captures/')[1], status: 'COMPLETED', amount: { value: o.paypalImporto ?? '35.84', currency_code: o.paypalValuta ?? 'EUR' } });
		if (u.endsWith('/refund')) return json({ id: 'RIMB1', status: 'COMPLETED' }, 201);
		return json({ error: { message: `chiamata non prevista: ${u}` } }, 500);
	});
	return chiamate;
}
const rimborsiStripe = (c: Chiamata[]) => c.filter((x) => x.url.endsWith('/v1/refunds'));
const riga = async (id: string) => (await pg.query<RefundRow>(`select * from public.refunds where id = '${id}'`)).rows[0];

beforeAll(async () => {
	pg = await freshDb();
	db = fakeClient(pg);
	await pg.query(`insert into auth.users (id, email) values ('${ADMIN}', 'admin@test.it')`);
	await pg.query(`insert into public.profiles (id, email, full_name, role) values ('${ADMIN}', 'admin@test.it', 'Admin', 'admin') on conflict (id) do update set role = 'admin'`);
	await setUser(pg, ADMIN);
	env.STRIPE_SECRET_KEY = 'sk_test_finta';
	env.PAYPAL_CLIENT_ID = 'finto'; env.PAYPAL_SECRET = 'finto'; env.PAYPAL_ENV = 'sandbox';
}, 120000);
afterEach(() => vi.unstubAllGlobals());

describe('conti', () => {
	it('lo scorporo di un importo IVA inclusa torna sempre al totale rimborsato', () => {
		for (const lordo of [10, 10.01, 35.84, 0.05, 99.99, 123.45]) {
			const r = rigaParziale(lordo, 0.22, 'x');
			expect(Math.round((r.subtotal + r.vat) * 100) / 100).toBe(lordo);
			expect(r.gross).toBe(lordo);
		}
		expect(rigaParziale(50, 0, 'x')).toMatchObject({ subtotal: 50, vat: 0, gross: 50 });
	});
	it('in dollari si rimborsa la stessa parte dell’incasso; il residuo si chiude a zero', () => {
		expect(centesimiDaRimborsare({ importoEur: 10, pagatoEur: 87.09, incassatoCents: 10346, rimborsatoCents: 0, valuta: 'usd' })).toEqual({ cents: 1188, tutto: false });
		expect(centesimiDaRimborsare({ importoEur: 87.09, pagatoEur: 87.09, incassatoCents: 10346, rimborsatoCents: 0, valuta: 'usd' })).toEqual({ cents: 10346, tutto: true });
		expect(centesimiDaRimborsare({ importoEur: 77.09, pagatoEur: 87.09, incassatoCents: 10346, rimborsatoCents: 1188, valuta: 'usd' })).toEqual({ cents: 9158, tutto: true });
		expect(centesimiDaRimborsare({ importoEur: 35.84, pagatoEur: 35.84, incassatoCents: 3584, rimborsatoCents: 0, valuta: 'eur' })).toEqual({ cents: 3584, tutto: true });
		expect(centesimiDaRimborsare({ importoEur: 10, pagatoEur: 35.84, incassatoCents: 3584, rimborsatoCents: 0, valuta: 'eur' })).toEqual({ cents: 1000, tutto: false });
	});
});

describe('rimborso su Stripe (caso SP00718: 35,84 € con carta)', () => {
	it('rimborso totale: parte una volta sola, per l’importo giusto, e la nota di credito annulla la fattura al centesimo', async () => {
		const o = await ordine();
		const c = fornitori();
		const prima = await pagamentiRimborsabili(db, { group: o.group });
		expect(prima.pagamenti).toHaveLength(1);
		expect(prima.pagamenti[0]).toMatchObject({ provider: 'stripe', ref: o.ref, pagato: 35.84, rimborsato: 0, residuo: 35.84 });

		const esito = await eseguiRimborso(db, { group: o.group, invoiceId: o.fattura, chiave: prima.pagamenti[0].chiave, importo: 35.84, motivo: 'Rimborso richiesto dal cliente', operator: 'Admin' });
		expect(esito.ok).toBe(true);
		const chi = rimborsiStripe(c);
		expect(chi).toHaveLength(1);
		const corpo = new URLSearchParams(chi[0].body);
		expect(corpo.get('payment_intent')).toBe(o.ref);
		expect(corpo.get('amount')).toBe('3584');
		expect(chi[0].headers['Idempotency-Key']).toBe(`rimborso-${esito.refund!.id}`);
		expect(await riga(esito.refund!.id)).toMatchObject({ status: 'eseguito', provider: 'stripe', payment_ref: o.ref, amount: 35.84, currency: 'EUR', amount_currency: 35.84, order_numbers: [o.number], operator: 'Admin' });

		/* secondo tentativo: niente da rimborsare, Stripe non viene nemmeno chiamato */
		const dopo = await pagamentiRimborsabili(db, { group: o.group });
		expect(dopo.pagamenti[0]).toMatchObject({ rimborsato: 35.84, residuo: 0 });
		const bis = await eseguiRimborso(db, { group: o.group, chiave: prima.pagamenti[0].chiave, importo: 35.84, operator: 'Admin' });
		expect(bis.ok).toBe(false);
		expect(rimborsiStripe(c)).toHaveLength(1);

		const inv = (await getInvoice(db, o.fattura)) as InvoiceRow;
		const r = await notaPerRimborso(db, esito.refund!, inv, { motivo: 'Rimborso richiesto dal cliente', operator: 'Admin' });
		expect(r.error).toBeUndefined();
		expect(r.nota).toMatchObject({ invoice_number: o.inv, subtotal_net: 29.38, vat_amount: 6.46, amount_gross: 35.84, reason: 'Rimborso richiesto dal cliente', checkout_group: o.group });
		expect(r.nota!.number).toMatch(/^NDC\d{5}$/);
		expect(r.nota!.lines).toHaveLength(2);
		expect((await riga(esito.refund!.id)).credit_note_id).toBe(r.nota!.id);

		/* XML per lo SDI: TD04, importi positivi, riferimento alla fattura, niente pagamento */
		const { xml, filename } = xmlNota(r.nota!);
		expect(xml).toContain('<TipoDocumento>TD04</TipoDocumento>');
		expect(xml).toContain(`<DatiFattureCollegate><IdDocumento>${o.inv}</IdDocumento><Data>${inv.issued_at}</Data></DatiFattureCollegate>`);
		expect(xml).toContain('<ImportoTotaleDocumento>35.84</ImportoTotaleDocumento>');
		expect(xml).toContain('<ImponibileImporto>29.38</ImponibileImporto><Imposta>6.46</Imposta>');
		expect(xml).not.toContain('<DatiPagamento>');
		expect(xml).not.toMatch(/>-\d/); // nessun importo negativo: e' il tipo di documento a dire che e' uno storno
		expect(xml.indexOf('</DatiGeneraliDocumento>')).toBeLessThan(xml.indexOf('<DatiFattureCollegate>'));
		expect(xml).toMatch(/<Causale>Nota di credito a storno della fattura SPFT\d{4} del \d{2}\/\d{2}\/\d{4}<\/Causale><Causale>Rimborso richiesto dal cliente<\/Causale><Causale>Ordine SPT\d{4}<\/Causale>/);
		expect(filename).toMatch(/_N\d{4}\.xml$/);

		/* la fattura e' stornata per intero: una seconda nota non nasce */
		const altra = await creaNotaDiCredito(db, { invoice: inv, operator: 'Admin' });
		expect(altra.nota).toBeUndefined();
		expect(altra.error).toContain('già stornata per intero');

		/* PDF: la nostra copia e quella del cliente si generano; l'avviso al cliente non manda email vere (Postmark non configurato) */
		expect((await pdfNota(db, r.nota!, { interna: true })).bytes.length).toBeGreaterThan(1000);
		const avviso = await avvisaCliente(db, { refund: await riga(esito.refund!.id), nota: r.nota });
		expect(avviso).toMatchObject({ ok: true });
		expect((await getNota(db, r.nota!.id))!.sent_at).toBeTruthy();
	});

	it('rimborso parziale e poi il resto: due note, una riga sola ciascuna, la somma torna alla fattura', async () => {
		const o = await ordine();
		const c = fornitori();
		const chiave = (await pagamentiRimborsabili(db, { group: o.group })).pagamenti[0].chiave;
		const inv = (await getInvoice(db, o.fattura)) as InvoiceRow;

		const a = await eseguiRimborso(db, { group: o.group, invoiceId: o.fattura, chiave, importo: 10, operator: 'Admin' });
		expect(a.ok).toBe(true);
		expect(new URLSearchParams(rimborsiStripe(c)[0].body).get('amount')).toBe('1000');
		const na = await notaPerRimborso(db, a.refund!, inv, { operator: 'Admin' });
		expect(na.nota).toMatchObject({ subtotal_net: 8.2, vat_amount: 1.8, amount_gross: 10 });
		expect(na.nota!.lines).toHaveLength(1);
		expect(na.nota!.lines[0].description).toContain('Rimborso parziale');

		/* troppo: restano 25,84 */
		const troppo = await eseguiRimborso(db, { group: o.group, chiave, importo: 30, operator: 'Admin' });
		expect(troppo.ok).toBe(false);
		expect(troppo.message).toContain('25,84');
		expect(rimborsiStripe(c)).toHaveLength(1);

		vi.unstubAllGlobals();
		const c2 = fornitori({ rimborsatoCents: 1000 });
		const b = await eseguiRimborso(db, { group: o.group, invoiceId: o.fattura, chiave, importo: 25.84, operator: 'Admin' });
		expect(b.ok).toBe(true);
		expect(new URLSearchParams(rimborsiStripe(c2)[0].body).get('amount')).toBe('2584');
		const nb = await notaPerRimborso(db, b.refund!, inv, { operator: 'Admin' });
		expect(nb.nota).toMatchObject({ amount_gross: 25.84 });
		expect(nb.nota!.number > na.nota!.number).toBe(true);
		const note = await noteDellaFattura(db, o.fattura);
		expect(Math.round(note.reduce((s, x) => s + Number(x.amount_gross), 0) * 100) / 100).toBe(35.84);
	});

	it('se Stripe rifiuta, il rimborso resta segnato come non riuscito e l’incasso resta tutto rimborsabile', async () => {
		const o = await ordine();
		fornitori({ stripeErrore: 'Insufficient funds in your Stripe balance' });
		const chiave = (await pagamentiRimborsabili(db, { group: o.group })).pagamenti[0].chiave;
		const esito = await eseguiRimborso(db, { group: o.group, chiave, importo: 35.84, operator: 'Admin' });
		expect(esito.ok).toBe(false);
		expect(esito.message).toContain('Insufficient funds');
		expect(await riga(esito.refund!.id)).toMatchObject({ status: 'fallito', refund_ref: null });
		expect((await pagamentiRimborsabili(db, { group: o.group })).pagamenti[0]).toMatchObject({ rimborsato: 0, residuo: 35.84 });
	});

	it('se una parte è già stata rimborsata da Stripe, non chiede più di quel che resta', async () => {
		const o = await ordine();
		const c = fornitori({ rimborsatoCents: 3000 });
		const chiave = (await pagamentiRimborsabili(db, { group: o.group })).pagamenti[0].chiave;
		const esito = await eseguiRimborso(db, { group: o.group, chiave, importo: 35.84, operator: 'Admin' });
		expect(esito.ok).toBe(false);
		expect(esito.message).toContain('restano da rimborsare 5.84 EUR');
		expect(rimborsiStripe(c)).toHaveLength(0);
	});

	it('un rimborso già in corso sullo stesso pagamento ferma il secondo (doppio clic)', async () => {
		const o = await ordine();
		const c = fornitori();
		await pg.query(`insert into public.refunds (checkout_group, provider, payment_ref, amount, status) values ('${o.group}', 'stripe', '${o.ref}', 5, 'in_corso')`);
		const chiave = (await pagamentiRimborsabili(db, { group: o.group })).pagamenti[0].chiave;
		const esito = await eseguiRimborso(db, { group: o.group, chiave, importo: 10, operator: 'Admin' });
		expect(esito.ok).toBe(false);
		expect(esito.message).toContain('già un rimborso in corso');
		expect(rimborsiStripe(c)).toHaveLength(0);
		/* rimasto appeso da più di 15 minuti: non blocca più */
		await pg.query(`update public.refunds set created_at = now() - interval '20 minutes' where payment_ref = '${o.ref}' and amount = 5`);
		const poi = await eseguiRimborso(db, { group: o.group, chiave, importo: 10, operator: 'Admin' });
		expect(poi.ok).toBe(true);
		expect(rimborsiStripe(c)).toHaveLength(1);
	});

	it('ordine pagato in dollari: il rimborso parte in dollari, in proporzione', async () => {
		const o = await ordine({ righe: [['Stickers', 100, 87.09]], rate: 0, lordo: 87.09, currency: 'USD', pagatoValuta: 103.46, fx: 1.188, locale: 'us', paese: 'US' });
		const c = fornitori({ incassatoCents: 10346, valuta: 'usd' });
		const chiave = (await pagamentiRimborsabili(db, { group: o.group })).pagamenti[0].chiave;
		const a = await eseguiRimborso(db, { group: o.group, invoiceId: o.fattura, chiave, importo: 10, operator: 'Admin' });
		expect(a.ok).toBe(true);
		expect(new URLSearchParams(rimborsiStripe(c)[0].body).get('amount')).toBe('1188');
		expect(await riga(a.refund!.id)).toMatchObject({ amount: 10, currency: 'USD', amount_currency: 11.88 });
		/* nota di credito: registrata in euro, senza IVA come la fattura; la copia del cliente esce in inglese */
		const inv = (await getInvoice(db, o.fattura)) as InvoiceRow;
		const r = await notaPerRimborso(db, a.refund!, inv, { operator: 'Admin' });
		expect(r.nota).toMatchObject({ subtotal_net: 10, vat_amount: 0, amount_gross: 10, vat_rate: 0, natura: 'N3.1', currency: 'USD' });
		const { xml } = xmlNota(r.nota!);
		expect(xml).toContain('<Divisa>EUR</Divisa>');
		expect(xml).toContain('<Natura>N3.1</Natura>');
		expect(xml).toContain('<CodiceDestinatario>XXXXXXX</CodiceDestinatario>');
		const cliente = await pdfNota(db, r.nota!);
		expect(cliente.lang).toBe('en');
		expect(cliente.nome).toBe(`Credit-note-${r.nota!.number}.pdf`);
	});
});

describe('altri metodi', () => {
	it('PayPal: rimborso intero senza importo, parziale con importo', async () => {
		const o = await ordine({ provider: 'paypal' });
		const c = fornitori();
		const chiave = (await pagamentiRimborsabili(db, { group: o.group })).pagamenti[0].chiave;
		const a = await eseguiRimborso(db, { group: o.group, chiave, importo: 10, operator: 'Admin' });
		expect(a.ok).toBe(true);
		const chiamata = c.find((x) => x.url.endsWith(`/v2/payments/captures/${o.ref}/refund`))!;
		expect(JSON.parse(chiamata.body).amount).toEqual({ value: '10.00', currency_code: 'EUR' });
		expect(chiamata.headers['PayPal-Request-Id']).toBe(`rimborso-${a.refund!.id}`);
		expect(await riga(a.refund!.id)).toMatchObject({ status: 'eseguito', provider: 'paypal', refund_ref: 'RIMB1', amount: 10 });

		const o2 = await ordine({ provider: 'paypal' });
		const c2 = fornitori();
		const chiave2 = (await pagamentiRimborsabili(db, { group: o2.group })).pagamenti[0].chiave;
		expect((await eseguiRimborso(db, { group: o2.group, chiave: chiave2, importo: 35.84, operator: 'Admin' })).ok).toBe(true);
		expect(JSON.parse(c2.find((x) => x.url.endsWith('/refund'))!.body).amount).toBeUndefined();
	});

	it('bonifico: si registra soltanto, nessuna chiamata verso l’esterno', async () => {
		const o = await ordine({ provider: 'manuale' });
		const c = fornitori();
		const { pagamenti } = await pagamentiRimborsabili(db, { group: o.group });
		expect(pagamenti).toHaveLength(1);
		expect(pagamenti[0]).toMatchObject({ provider: 'manuale', ref: null });
		const esito = await eseguiRimborso(db, { group: o.group, chiave: pagamenti[0].chiave, importo: 35.84, operator: 'Admin' });
		expect(esito.ok).toBe(true);
		expect(esito.message).toContain('da qui non parte niente');
		expect(c).toHaveLength(0);
		expect((await pagamentiRimborsabili(db, { group: o.group })).pagamenti[0].residuo).toBe(0);
	});

	it('dalla fattura si trovano gli stessi incassi dell’ordine, senza contarli due volte', async () => {
		const o = await ordine();
		/* la riga-specchio che la scheda fattura crea per gli ordini pagati al checkout */
		await pg.query(`insert into public.invoice_payments (invoice_id, seq, method, due, amount, status, paid_at, provider, note) values ('${o.fattura}', 1, 'Carta di credito (Stripe)', current_date, 35.84, 'pagato', now(), 'stripe', 'pagata al checkout')`);
		const inv = (await getInvoice(db, o.fattura)) as InvoiceRow;
		const { pagamenti } = await pagamentiRimborsabili(db, { invoice: inv });
		expect(pagamenti).toHaveLength(1);
		expect(pagamenti[0]).toMatchObject({ provider: 'stripe', ref: o.ref, pagato: 35.84 });
	});
});

describe('note di credito senza rimborso', () => {
	it('storno a mano: righe scelte, limite sul residuo, modifica finché non c’è l’XML', async () => {
		const o = await ordine({ provider: 'manuale' });
		const inv = (await getInvoice(db, o.fattura)) as InvoiceRow;
		expect(componiNota(inv, { giaStornato: 0 })).toMatchObject({ subtotal: 29.38, vat: 6.46, gross: 35.84, totale: true });
		const troppo = await creaNotaDiCredito(db, { invoice: inv, lines: [{ description: 'Errore', qty: 1, unit_net: 100 }], operator: 'Admin' });
		expect(troppo.error).toContain('supera quello che resta da stornare');
		const r = await creaNotaDiCredito(db, { invoice: inv, lines: [{ description: 'Spedizione fatturata per errore', qty: 1, unit_net: 8.2 }], reason: 'Errore di fatturazione', operator: 'Admin' });
		expect(r.nota).toMatchObject({ subtotal_net: 8.2, vat_amount: 1.8, amount_gross: 10 });
		/* una data prima della fattura non passa */
		expect(await salvaNota(db, r.nota!, inv, { lines: r.nota!.lines, reason: '', issued_at: '2020-01-01' })).toContain('precedente alla fattura');
		expect(await salvaNota(db, r.nota!, inv, { lines: [{ description: 'Spedizione', qty: 1, unit_net: 4.1 }], reason: 'Metà spedizione', issued_at: r.nota!.issued_at })).toBeNull();
		expect(await getNota(db, r.nota!.id)).toMatchObject({ subtotal_net: 4.1, vat_amount: 0.9, amount_gross: 5, reason: 'Metà spedizione' });
		await pg.query(`update public.credit_notes set xml_generated_at = now() where id = '${r.nota!.id}'`);
		expect(await salvaNota(db, (await getNota(db, r.nota!.id))!, inv, { lines: r.nota!.lines, reason: '', issued_at: r.nota!.issued_at })).toContain('non si può più modificare');
	});
});

describe('colonna Stato: «Rimborsato NDC…» e stato bloccato', () => {
	const stato = async (group: string) => (await pg.query<{ status: string }>(`select status from public.orders where checkout_group = '${group}'`)).rows[0].status;
	it('rimborso totale: l’ordine risulta rimborsato con il numero della nota e lo stato non si cambia più', async () => {
		const o = await ordine();
		fornitori();
		const chiave = (await pagamentiRimborsabili(db, { group: o.group })).pagamenti[0].chiave;
		expect(await rimborsiPerOrdine(db, [o.group])).toEqual({});
		expect(await ordineRimborsato(db, o.group, 35.84)).toBe(false);

		const esito = await eseguiRimborso(db, { group: o.group, invoiceId: o.fattura, chiave, importo: 35.84, operator: 'Admin' });
		const inv = (await getInvoice(db, o.fattura)) as InvoiceRow;
		const r = await notaPerRimborso(db, esito.refund!, inv, { operator: 'Admin' });
		const per = await rimborsiPerOrdine(db, [o.group]);
		expect(per[o.group]).toMatchObject({ importo: 35.84, pagato: 35.84, note: [{ id: r.nota!.id, number: r.nota!.number }] });
		expect(rimborsatoDelTutto(per[o.group], 35.84)).toBe(true);
		/* anche la lettura di tutti i rimborsi (elenco Ordini) lo trova */
		expect((await rimborsiPerOrdine(db))[o.group]?.note[0].number).toBe(r.nota!.number);

		const prima = await stato(o.group);
		const cambio = await cambiaStato(db as never, null, o.group, 'spedito');
		expect(cambio).toMatchObject({ ok: false, code: 400 });
		expect(await stato(o.group)).toBe(prima);
	});
	it('rimborso parziale: lo stato resta modificabile; si blocca quando arriva il resto', async () => {
		const o = await ordine();
		fornitori();
		const chiave = (await pagamentiRimborsabili(db, { group: o.group })).pagamenti[0].chiave;
		await eseguiRimborso(db, { group: o.group, invoiceId: o.fattura, chiave, importo: 10, operator: 'Admin' });
		const per = await rimborsiPerOrdine(db, [o.group]);
		expect(per[o.group]).toMatchObject({ importo: 10, pagato: 35.84, note: [] });
		expect(rimborsatoDelTutto(per[o.group], 35.84)).toBe(false);
		expect(await cambiaStato(db as never, null, o.group, 'in_spedizione')).toMatchObject({ ok: true });
		expect(await stato(o.group)).toBe('in_spedizione');

		vi.unstubAllGlobals();
		fornitori({ rimborsatoCents: 1000 });
		expect((await eseguiRimborso(db, { group: o.group, invoiceId: o.fattura, chiave, importo: 25.84, operator: 'Admin' })).ok).toBe(true);
		expect(await ordineRimborsato(db, o.group, 35.84)).toBe(true);
		expect(await cambiaStato(db as never, null, o.group, 'spedito')).toMatchObject({ ok: false });
		expect(await stato(o.group)).toBe('in_spedizione');
	});
	it('un rimborso non riuscito non blocca niente', async () => {
		const o = await ordine();
		fornitori({ stripeErrore: 'card declined' });
		const chiave = (await pagamentiRimborsabili(db, { group: o.group })).pagamenti[0].chiave;
		expect((await eseguiRimborso(db, { group: o.group, chiave, importo: 35.84, operator: 'Admin' })).ok).toBe(false);
		expect(await ordineRimborsato(db, o.group, 35.84)).toBe(false);
	});
	it('senza incassi registrati sull’ordine vale il totale dell’ordine', () => {
		expect(rimborsatoDelTutto({ importo: 35.84, pagato: 0, note: [] }, 35.84)).toBe(true);
		expect(rimborsatoDelTutto({ importo: 35.83, pagato: 0, note: [] }, 35.84)).toBe(false);
		expect(rimborsatoDelTutto({ importo: 0, pagato: 0, note: [] }, 0)).toBe(false);
		expect(rimborsatoDelTutto(undefined, 35.84)).toBe(false);
	});
});
