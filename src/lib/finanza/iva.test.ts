import { describe, expect, it } from 'vitest';
import { giornoLavorativo, liquidazione, scadenzaTrimestre, trimestreAttuale, trimestreDi, type DocIva } from './iva';

const doc = (tipo: DocIva['tipo'], date: string, net: number, vat = Math.round(net * 22) / 100): DocIva => ({ tipo, date, number: `${tipo}-${date}`, name: 'X', net, vat });

describe('IVA trimestrale', () => {
	it('scadenze: 16/5, 20/8, 16/11 e 16/3 dell’anno dopo, mai di sabato o domenica', () => {
		expect(scadenzaTrimestre(2026, 1)).toBe('2026-05-18'); // il 16 maggio 2026 e' sabato
		expect(scadenzaTrimestre(2026, 2)).toBe('2026-08-20');
		expect(scadenzaTrimestre(2026, 3)).toBe('2026-11-16');
		expect(scadenzaTrimestre(2026, 4)).toBe('2027-03-16');
		expect(giornoLavorativo('2026-12-13')).toBe('2026-12-14');
		expect(trimestreDi('2026-09-30')).toBe(3);
		expect(trimestreDi('2026-10-01')).toBe(4);
	});

	it('debito meno credito, con l’1% di interessi; le note di credito tolgono', () => {
		const t = liquidazione(2026, [doc('vendita', '2026-01-10', 1000), doc('vendita', '2026-03-31', 500), doc('nota_credito', '2026-02-01', 100), doc('acquisto', '2026-02-15', 400), doc('acquisto', '2026-04-01', 999)], '2026-04-10');
		expect(t[0].imponibileVendite).toBe(1400);
		expect(t[0].ivaDebito).toBe(308);
		expect(t[0].ivaCredito).toBe(88);
		expect(t[0].saldo).toBe(220);
		expect(t[0].interessi).toBe(2.2);
		expect(t[0].daVersare).toBe(222.2);
		expect(t[0].stato).toBe('da_versare');
		expect(t[1].stato).toBe('in_corso');
		expect(t[2].stato).toBe('futuro');
		expect(trimestreAttuale(t).n).toBe(1);
	});

	it('un credito passa al trimestre dopo, e la nota di credito del fornitore (negativa) lo riduce', () => {
		const t = liquidazione(2026, [doc('acquisto', '2026-01-10', 1000), doc('acquisto', '2026-01-20', -100), doc('vendita', '2026-05-10', 2000)], '2026-12-09');
		expect(t[0].saldo).toBe(-198);
		expect(t[0].daVersare).toBe(0);
		expect(t[0].creditoDaRiportare).toBe(198);
		expect(t[1].creditoPrecedente).toBe(198);
		expect(t[1].saldo).toBe(242);
		expect(t[2].creditoPrecedente).toBe(0);
		expect(t[0].stato).toBe('chiuso');
		expect(trimestreAttuale(t).n).toBe(4);
	});

	it('fino a 25,82 € non si versa: il debito si somma al trimestre dopo', () => {
		const t = liquidazione(2026, [doc('vendita', '2026-02-01', 100), doc('vendita', '2026-05-01', 1000)], '2026-12-09');
		expect(t[0].saldo).toBe(22);
		expect(t[0].daVersare).toBe(0);
		expect(t[0].debitoDaRiportare).toBe(22);
		expect(t[1].saldo).toBe(242);
		expect(t[1].daVersare).toBe(244.42);
	});

	it('il credito dell’anno prima entra solo se viene dato', () => {
		const docs = [doc('vendita', '2026-02-01', 1000)];
		expect(liquidazione(2026, docs, '2026-12-09')[0].saldo).toBe(220);
		expect(liquidazione(2026, docs, '2026-12-09', { creditoIniziale: 300 })[0].creditoDaRiportare).toBe(80);
	});
});
