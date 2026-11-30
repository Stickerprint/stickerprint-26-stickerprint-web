import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fintoDb } from './finto-db';

vi.mock('$env/dynamic/private', async (vero) => ({ ...(await vero<object>()), env: { INVOICETRONIC_API_KEY: 'ik_test_abc' } }));
const { aggiornaEsiti, inviaFattura, scaricaRicevute } = await import('./sdi');

const fattura = () => ({ id: 'f1', number: 'SPF00500', issued_at: '2026-12-01', email: 'a@b.it', billing: { company: 'Rossi SRL', vat: '01234567890', sdi: 'ABCDEFG', street: 'Via Roma 1', zip: '20100', city: 'Milano', province: 'MI', country: 'IT' }, lines: [{ code: 'ADS', description: 'Adesivi', qty: 100, unit_net: 1, total_net: 100 }], discount_net: 0, express_net: 0, credit_used: 0, vat_amount: 22, amount_gross: 122, payment_method: 'Bonifico', payment_terms: [{ method: 'Bonifico', due: '2026-12-31', amount: 122, xml_code: 'MP05' }], xml_generated_at: null });
const passiva = `<?xml version="1.0"?><p:FatturaElettronica xmlns:p="x"><FatturaElettronicaHeader><CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdCodice>09988770011</IdCodice></IdFiscaleIVA><Anagrafica><Denominazione>Vinili Nord SRL</Denominazione></Anagrafica></DatiAnagrafici></CedentePrestatore></FatturaElettronicaHeader><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD01</TipoDocumento><Data>2026-11-28</Data><Numero>88</Numero><ImportoTotaleDocumento>610.00</ImportoTotaleDocumento></DatiGeneraliDocumento></DatiGenerali><DatiBeniServizi><DatiRiepilogo><ImponibileImporto>500.00</ImponibileImporto><Imposta>110.00</Imposta></DatiRiepilogo></DatiBeniServizi><DatiPagamento><DettaglioPagamento><ModalitaPagamento>MP05</ModalitaPagamento><DataScadenzaPagamento>2026-12-28</DataScadenzaPagamento><ImportoPagamento>610.00</ImportoPagamento></DettaglioPagamento></DatiPagamento></FatturaElettronicaBody></p:FatturaElettronica>`;

/* finto Invoicetronic: risponde alle chiamate e ricorda che cosa gli e' arrivato */
let chiamate: { metodo: string; url: URL; body?: string; headers: Record<string, string> }[] = [];
let esiti: unknown[] = [];
beforeEach(() => {
	chiamate = []; esiti = [];
	vi.stubGlobal('fetch', async (u: URL, o: { method: string; body?: string; headers: Record<string, string> }) => {
		const url = new URL(String(u)); chiamate.push({ metodo: o.method, url, body: o.body, headers: o.headers });
		const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
		if (url.pathname.endsWith('/send/xml')) return ok({ id: 77, identifier: null, file_name: 'IT00000000000_00500.xml' });
		if (url.pathname.endsWith('/update')) return ok(esiti);
		if (url.pathname.endsWith('/receive')) return ok(url.searchParams.get('page') === '1' ? [{ id: 5, identifier: 'SDI-123', file_name: 'IT09988770011_00088.xml.p7m' }] : []);
		if (url.pathname.endsWith('/receive/5')) return ok({ id: 5, identifier: 'SDI-123', encoding: 'Base64', payload: Buffer.from(passiva).toString('base64') });
		return new Response('{"title":"non previsto"}', { status: 404 });
	});
});
afterEach(() => vi.unstubAllGlobals());

describe('SDI: invio', () => {
	it('la fattura parte con il suo XML, viene registrata e bloccata; una seconda volta non parte', async () => {
		const { db, tabelle } = fintoDb({ invoices: [fattura()] });
		const r = await inviaFattura(db, 'f1', 'Mattia');
		expect(r).toEqual({ ok: true, testo: 'SPF00500: inviata.' });
		const c = chiamate[0];
		expect(c.metodo).toBe('POST');
		expect(c.url.href).toBe('https://api.invoicetronic.com/v1/send/xml?validate=true');
		expect(c.headers.Authorization).toBe(`Basic ${Buffer.from('ik_test_abc:').toString('base64')}`);
		expect(c.headers['Idempotency-Key']).toMatch(/^sp-SPF00500-[0-9a-f]{24}$/);
		expect(c.body).toContain('<Numero>SPF00500</Numero>');
		expect(tabelle.sdi_documents[0]).toMatchObject({ invoice_id: 'f1', number: 'SPF00500', provider_id: '77', status: 'inviata', sent_by: 'Mattia' });
		expect(tabelle.invoices[0].xml_generated_at).toBeTruthy();
		expect((await inviaFattura(db, 'f1', 'Mattia')).ok).toBe(false);
		expect(chiamate).toHaveLength(1);
	});
	it('se Invoicetronic rifiuta, niente viene registrato e la fattura resta modificabile', async () => {
		vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ title: 'Validation failed', detail: 'CodiceDestinatario mancante' }), { status: 422 }));
		const { db, tabelle } = fintoDb({ invoices: [fattura()] });
		const r = await inviaFattura(db, 'f1', null);
		expect(r).toEqual({ ok: false, testo: 'SPF00500: Validation failed · CodiceDestinatario mancante' });
		expect(tabelle.sdi_documents ?? []).toHaveLength(0);
		expect(tabelle.invoices[0].xml_generated_at).toBeNull();
	});
});

describe('SDI: esiti', () => {
	it('consegnata resta bloccata; scartata torna modificabile con il motivo e si puo rinviare', async () => {
		const { db, tabelle } = fintoDb({ invoices: [fattura()] });
		await inviaFattura(db, 'f1', null);
		esiti = [{ id: 1, send_id: 77, state: 'Inviato', last_update: '2026-12-01T10:00:00Z' }];
		expect(await aggiornaEsiti(db)).toMatchObject({ controllati: 1, cambiati: 0 });
		esiti = [...esiti, { id: 2, send_id: 77, state: 'Scartato', last_update: '2026-12-01T10:02:00Z', errors: [{ code: '00311', description: 'CodiceDestinatario non valido' }] }];
		expect(await aggiornaEsiti(db)).toMatchObject({ controllati: 1, cambiati: 1 });
		expect(tabelle.sdi_documents[0]).toMatchObject({ status: 'scartata', message: '00311 · CodiceDestinatario non valido' });
		expect(tabelle.sdi_documents[0].events).toHaveLength(3);
		expect(tabelle.invoices[0].xml_generated_at).toBeNull();
		expect((await inviaFattura(db, 'f1', null)).ok).toBe(true);
		expect(tabelle.sdi_documents).toHaveLength(2);
	});
});

describe('SDI: fatture ricevute', () => {
	it('la fattura del fornitore entra con la sua scadenza; scaricata di nuovo non si raddoppia', async () => {
		const { db, tabelle } = fintoDb();
		expect(await scaricaRicevute(db)).toEqual({ nuove: 1, gia: 0, errori: [] });
		expect(tabelle.supplier_invoices[0]).toMatchObject({ supplier_name: 'Vinili Nord SRL', supplier_vat: '09988770011', number: '88', gross: 610, source: 'sdi', sdi_id: 'SDI-123' });
		expect(tabelle.supplier_invoice_payments[0]).toMatchObject({ due: '2026-12-28', amount: 610, status: 'da_pagare' });
		expect(await scaricaRicevute(db)).toEqual({ nuove: 0, gia: 1, errori: [] });
		expect(tabelle.supplier_invoices).toHaveLength(1);
	});
});
