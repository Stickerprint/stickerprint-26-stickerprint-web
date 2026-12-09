import { describe, expect, it } from 'vitest';
import { imponibileAnno, ordiniAnno, tacche } from './andamento';
import type { DocIva } from './iva';

const doc = (tipo: DocIva['tipo'], date: string, net: number): DocIva => ({ tipo, date, number: 'x', name: 'x', net, vat: 0 });
const riga = (id: string, gruppo: string | null, channel: string, created_at: string, total_net: number, discount_amount: number | null = 0) => ({ id, checkout_group: gruppo, channel, created_at, total_net, discount_amount });

describe('andamento', () => {
	it('imponibile: ricavi meno note di credito, costi dai fornitori, altri anni fuori', () => {
		const a = imponibileAnno(2026, [doc('vendita', '2026-01-10', 1000), doc('nota_credito', '2026-01-20', 100), doc('acquisto', '2026-01-05', 400), doc('acquisto', '2026-03-05', -50), doc('vendita', '2025-12-31', 999)]);
		expect(a.mesi[0]).toEqual({ ricavi: 900, costi: 400 });
		expect(a.mesi[2]).toEqual({ ricavi: 0, costi: -50 });
		expect([a.ricavi, a.costi, a.differenza]).toEqual([900, 350, 550]);
	});

	it('ordini: un checkout e\' un ordine solo, vale listino meno sconto, diviso tra sito e manuali', () => {
		const o = ordiniAnno(2026, [riga('1', 'g1', 'ecommerce', '2026-02-03T10:00:00Z', 50, 5), riga('2', 'g1', 'ecommerce', '2026-02-03T10:00:00Z', 30), riga('3', null, 'manuale', '2026-02-10T10:00:00Z', 400, null), riga('4', null, 'manuale', '2026-05-10T10:00:00Z', 100)]);
		expect(o.mesi[1]).toEqual({ sito: 75, manuali: 400, nSito: 1, nManuali: 1 });
		expect([o.sito, o.manuali, o.nSito, o.nManuali]).toEqual([75, 500, 1, 2]);
	});

	it('ordini: il mese e\' quello italiano', () => {
		const o = ordiniAnno(2026, [riga('1', null, 'ecommerce', '2026-06-30T22:30:00Z', 10), riga('2', null, 'ecommerce', '2025-12-31T23:30:00Z', 20)]);
		expect(o.mesi[6].sito).toBe(10);
		expect(o.mesi[0].sito).toBe(20);
	});

	it('tacche tonde che coprono il massimo', () => {
		expect(tacche(24500)).toEqual([0, 5000, 10000, 15000, 20000, 25000]);
		expect(tacche(870)).toEqual([0, 200, 400, 600, 800, 1000]);
		expect(tacche(0)).toEqual([0, 1]);
	});
});
