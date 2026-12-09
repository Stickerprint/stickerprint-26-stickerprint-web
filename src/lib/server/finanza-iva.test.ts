import { describe, expect, it } from 'vitest';
import { fintoDb } from './finto-db';
import { ivaAnno } from './finanza';

const fattura = (n: number, issued_at: string, net: number, extra: object = {}) => ({ id: `f${n}`, number: `SPF${String(n).padStart(5, '0')}`, issued_at, subtotal_net: net, vat_amount: Math.round(net * 22) / 100, natura: null, billing: { company: `Cliente ${n}` }, email: null, ...extra });

describe('ivaAnno', () => {
	it('mette insieme fatture, note di credito e fatture dei fornitori del trimestre giusto', async () => {
		const { db } = fintoDb({
			invoices: [fattura(1, '2026-10-05', 1000), fattura(2, '2026-11-20', 500, { natura: 'N3.1', vat_amount: 0 }), fattura(3, '2025-12-31', 9999), fattura(4, '2026-02-01', 100)],
			credit_notes: [fattura(9, '2026-11-25', 200)],
			supplier_invoices: [{ id: 's1', number: '88', issued_at: '2026-10-10', supplier_name: 'Vinili Nord SRL', net: 300, vat: 66, doc_type: 'TD01' }, { id: 's2', number: '89', issued_at: '2026-10-12', supplier_name: 'Vinili Nord SRL', net: -100, vat: -22, doc_type: 'TD04' }]
		});
		const r = await ivaAnno(db, 2026, '2026-12-09');
		expect(r.errore).toBeNull();
		expect(r.mancanti).toEqual([]);
		const q4 = r.trimestri[3];
		expect(q4.vendite.map((d) => d.number)).toEqual(['SPF00009', 'SPF00002', 'SPF00001']);
		expect(q4.ivaDebito).toBe(176); // 220 − 44 della nota di credito, l'esportazione non ha IVA
		expect(q4.ivaCredito).toBe(44);
		expect(q4.debitoPrecedente).toBe(22); // i 22 € del primo trimestre, sotto il minimo, arrivano fin qui
		expect(q4.daVersare).toBe(155.54);
		expect(q4.vendite[1].nota).toBe('esportazione');
		expect(r.trimestri[0].debitoDaRiportare).toBe(22);
	});

	it('piu\' di mille fatture: le legge tutte', async () => {
		const { db } = fintoDb({ invoices: Array.from({ length: 2300 }, (_, i) => fattura(i, '2026-05-10', 10)), credit_notes: [], supplier_invoices: [] });
		const r = await ivaAnno(db, 2026, '2026-12-09');
		expect(r.trimestri[1].vendite.length).toBe(2300);
		expect(r.trimestri[1].ivaDebito).toBe(5060);
		expect(r.mancanti[0]).toContain('nessuna fattura dei fornitori');
	});
});
