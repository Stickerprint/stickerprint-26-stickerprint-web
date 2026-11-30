import { describe, expect, it } from 'vitest';
import { data, importo, leggiEstratto, tabellaDaCsv } from './estratto';
import { categoriaProposta, numeroInCausale, proponi, proponiTutti, type Scadenza } from './riconcilia';
import { leggiFatturaPassiva, xmlDaFile } from './fattura-passiva';

describe('estratto conto', () => {
	it('importi scritti in tutti i modi', () => {
		expect(importo('1.234,56')).toBe(1234.56);
		expect(importo('-1234.56')).toBe(-1234.56);
		expect(importo('1,234.56')).toBe(1234.56);
		expect(importo('€ 12,00')).toBe(12);
		expect(importo('12,00-')).toBe(-12);
		expect(importo('+ 1.000')).toBe(1000);
		expect(importo('12.5')).toBe(12.5);
		expect(importo('')).toBeNull();
		expect(importo('n.d.')).toBeNull();
	});
	it('date italiane, ISO e di Excel', () => {
		expect(data('31/12/2026')).toBe('2026-12-31');
		expect(data('01-02-26')).toBe('2026-02-01');
		expect(data('2026-11-30T00:00:00')).toBe('2026-11-30');
		expect(data(46356)).toBe('2026-11-30');
		expect(data('31/02/2026')).toBeNull();
		expect(data('Saldo')).toBeNull();
	});
	it('CSV con righe di testa, punto e virgola e colonna importo', () => {
		const csv = 'Conto;IT00X\nSaldo al 30/11;1.000,00\n\nData contabile;Data valuta;Importo;Descrizione operazione\n28/11/2026;28/11/2026;"1.220,00";"BONIFICO A VOSTRO FAVORE; ROSSI SRL FATT 123"\n29/11/2026;29/11/2026;-7,50;COMMISSIONI\n';
		const e = leggiEstratto(tabellaDaCsv(csv));
		expect(e.errore).toBeUndefined();
		expect(e.movimenti).toHaveLength(2);
		expect(e.movimenti[0]).toMatchObject({ booked_on: '2026-11-28', amount: 1220, description: 'BONIFICO A VOSTRO FAVORE; ROSSI SRL FATT 123' });
		expect(e.movimenti[1].amount).toBe(-7.5);
	});
	it('colonne dare e avere; due movimenti identici restano due; le righe illeggibili si contano', () => {
		const csv = 'Data,Valuta,Dare,Avere,Causale\n01/11/2026,01/11/2026,"3,00",,BAR\n01/11/2026,01/11/2026,"3,00",,BAR\n02/11/2026,02/11/2026,,"100,00",VERSAMENTO\nxx,,,"5,00",BOH\n';
		const e = leggiEstratto(tabellaDaCsv(csv));
		expect(e.movimenti.map((m) => m.amount)).toEqual([-3, -3, 100]);
		expect(new Set(e.movimenti.map((m) => m.dedupe_key)).size).toBe(3);
		expect(e.scartate).toHaveLength(1);
	});
	it('senza colonne riconoscibili lo dice, non inventa', () => {
		expect(leggiEstratto(tabellaDaCsv('a;b;c\n1;2;3\n')).errore).toMatch(/colonne/);
	});
});

describe('riconciliazione', () => {
	const sc = (over: Partial<Scadenza>): Scadenza => ({ key: 'k', kind: 'attiva', amount: 100, due: '2026-11-30', number: 'SPF00123', name: 'Rossi Mario SRL', ...over });
	it('il numero della fattura nella causale, scritto come capita', () => {
		expect(numeroInCausale('SPF00123', 'BONIFICO ROSSI SALDO FATT. 123 DEL 1/11')).toBe(true);
		expect(numeroInCausale('SPF00123', 'bonifico spf00123')).toBe(true);
		expect(numeroInCausale('SPF00123', 'BONIFICO 1230 EURO')).toBe(false);
		expect(numeroInCausale('SPF00123', 'FT 1234')).toBe(false);
		expect(numeroInCausale('45/2026', 'PAGAMENTO FATTURA N. 45/2026')).toBe(true);
	});
	it('importo uguale + numero = sicura; solo importo uguale = proposta ma non sicura', () => {
		const m = { id: 'm', amount: 100, booked_on: '2026-11-28', description: 'BONIFICO DA ROSSI MARIO SRL FATT 123' };
		const p = proponi(m, [sc({ key: 'a' }), sc({ key: 'b', number: 'SPF00999', name: 'Bianchi SPA' })]);
		expect(p[0]).toMatchObject({ keys: ['a'], sicura: true });
		expect(p[1]).toMatchObject({ keys: ['b'], sicura: false });
	});
	it('le entrate non chiudono fatture dei fornitori e viceversa', () => {
		expect(proponi({ id: 'm', amount: -100, booked_on: '2026-11-28', description: 'ROSSI MARIO FATT 123' }, [sc({})])).toEqual([]);
		expect(proponi({ id: 'm', amount: -100, booked_on: '2026-11-28', description: 'ROSSI MARIO FATT 123' }, [sc({ kind: 'passiva' })])[0].sicura).toBe(true);
	});
	it('importo diverso senza numero: niente; con il numero: proposta da guardare', () => {
		expect(proponi({ id: 'm', amount: 98, booked_on: '2026-11-28', description: 'ROSSI MARIO SRL' }, [sc({})])).toEqual([]);
		const p = proponi({ id: 'm', amount: 98, booked_on: '2026-11-28', description: 'ROSSI MARIO SRL SALDO FATTURA 123' }, [sc({})]);
		expect(p[0].sicura).toBe(false);
	});
	it('bonifico cumulativo: piu scadenze dello stesso cliente fanno la somma', () => {
		const p = proponi({ id: 'm', amount: 350, booked_on: '2026-11-28', description: 'BONIFICO ROSSI MARIO SRL SALDO FATTURE' }, [sc({ key: 'a', amount: 100, number: 'SPF00001' }), sc({ key: 'b', amount: 250, number: 'SPF00002' }), sc({ key: 'c', amount: 70, number: 'SPF00003' })]);
		expect(p[0].keys.sort()).toEqual(['a', 'b']);
		expect(p[0].sicura).toBe(false);
	});
	it('due movimenti per la stessa scadenza: nessuno dei due e sicuro', () => {
		const ms = [1, 2].map((i) => ({ id: `m${i}`, amount: 100, booked_on: '2026-11-28', description: 'ROSSI MARIO SRL FATT 123' }));
		const tutte = proponiTutti(ms, [sc({})]);
		expect(tutte.get('m1')![0].sicura).toBe(false);
		expect(tutte.get('m2')![0].sicura).toBe(false);
	});
	it('due rate uguali della stessa fattura: sicura la prima che scade', () => {
		const p = proponi({ id: 'm', amount: 100, booked_on: '2026-11-28', description: 'ROSSI MARIO SRL RATA FATT 123' }, [sc({ key: 'r2', due: '2026-12-31' }), sc({ key: 'r1', due: '2026-11-30' })]);
		expect(p.map((x) => [x.keys[0], x.sicura])).toEqual([['r1', true], ['r2', false]]);
	});
	it('categorie proposte dalla causale', () => {
		expect(categoriaProposta({ description: 'ACCREDITO STRIPE TECHNOLOGY' })).toBe('Accredito Stripe');
		expect(categoriaProposta({ description: 'DELEGA F24 TELEMATICA' })).toBe('Imposte e contributi (F24)');
		expect(categoriaProposta({ description: 'BONIFICO ROSSI' })).toBeNull();
	});
});

describe('fattura del fornitore', () => {
	const xml = (corpo: string) => `<?xml version="1.0" encoding="UTF-8"?><p:FatturaElettronica xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2" versione="FPR12"><FatturaElettronicaHeader><CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>01234567890</IdCodice></IdFiscaleIVA><Anagrafica><Denominazione>Carta &amp; Vinile S.r.l.</Denominazione></Anagrafica></DatiAnagrafici></CedentePrestatore></FatturaElettronicaHeader>${corpo}</p:FatturaElettronica>`;
	const corpo = (tipo: string, pag: string) => `<FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>${tipo}</TipoDocumento><Divisa>EUR</Divisa><Data>2026-11-20</Data><Numero>A/77</Numero><ImportoTotaleDocumento>1220.00</ImportoTotaleDocumento></DatiGeneraliDocumento></DatiGenerali><DatiBeniServizi><DettaglioLinee><Descrizione>Bobine vinile</Descrizione></DettaglioLinee><DatiRiepilogo><AliquotaIVA>22.00</AliquotaIVA><ImponibileImporto>1000.00</ImponibileImporto><Imposta>220.00</Imposta></DatiRiepilogo></DatiBeniServizi>${pag}</FatturaElettronicaBody>`;
	const rate = '<DatiPagamento><DettaglioPagamento><ModalitaPagamento>MP05</ModalitaPagamento><DataScadenzaPagamento>2026-12-31</DataScadenzaPagamento><ImportoPagamento>610.00</ImportoPagamento><IBAN>IT60X0542811101000000123456</IBAN></DettaglioPagamento><DettaglioPagamento><ModalitaPagamento>MP05</ModalitaPagamento><DataScadenzaPagamento>2027-01-31</DataScadenzaPagamento><ImportoPagamento>610.00</ImportoPagamento></DettaglioPagamento></DatiPagamento>';
	it('fornitore, totali e scadenze', () => {
		const [f] = leggiFatturaPassiva(xml(corpo('TD01', rate)));
		expect(f).toMatchObject({ supplier_name: 'Carta & Vinile S.r.l.', supplier_vat: '01234567890', number: 'A/77', issued_at: '2026-11-20', net: 1000, vat: 220, gross: 1220, description: 'Bobine vinile', scadenza_presunta: false });
		expect(f.scadenze.map((s) => [s.due, s.amount])).toEqual([['2026-12-31', 610], ['2027-01-31', 610]]);
	});
	it('senza scadenze: una sola, alla data della fattura, e lo dice', () => {
		const [f] = leggiFatturaPassiva(xml(corpo('TD01', '')));
		expect(f.scadenze).toEqual([{ seq: 1, due: '2026-11-20', amount: 1220, method: null, iban: null }]);
		expect(f.scadenza_presunta).toBe(true);
	});
	it('nota di credito del fornitore: importi negativi', () => {
		const [f] = leggiFatturaPassiva(xml(corpo('TD04', '')));
		expect(f.gross).toBe(-1220);
		expect(f.scadenze[0].amount).toBe(-1220);
	});
	it('un lotto ha piu fatture; un file qualsiasi viene rifiutato', () => {
		expect(leggiFatturaPassiva(xml(corpo('TD01', '') + corpo('TD01', rate)))).toHaveLength(2);
		expect(() => leggiFatturaPassiva('<html></html>')).toThrow(/non è una fattura/);
	});
	it('.p7m: l XML esce dalla busta, anche spezzato in blocchi', () => {
		const testo = xml(corpo('TD01', rate));
		const bytes = new TextEncoder().encode(testo);
		const meta = Math.floor(bytes.length / 2);
		const busta = new Uint8Array([0x30, 0x80, 0x06, 0x09, 0x04, 0x82, 0x03, 0xe8, ...bytes.subarray(0, meta), 0x04, 0x82, 0x01, 0x10, ...bytes.subarray(meta), 0x00, 0x00, 0xa0, 0x82]);
		const fuori = xmlDaFile(busta);
		expect(fuori).toBe(testo);
		expect(leggiFatturaPassiva(fuori!)[0].number).toBe('A/77');
		expect(xmlDaFile(new TextEncoder().encode(btoa(String.fromCharCode(...busta))))).toBe(testo);
		expect(xmlDaFile(new TextEncoder().encode('ciao'))).toBeNull();
	});
});
