import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { statoDa, statoFinale } from './sdi-stati';

describe('stati dello SDI', () => {
	it('ogni stato dello SDI ha il suo', () => {
		expect(statoDa('Inviato')).toBe('inviata');
		expect(statoDa('Consegnato')).toBe('consegnata');
		expect(statoDa('NonConsegnato')).toBe('non_recapitata');
		expect(statoDa('Scartato')).toBe('scartata');
		expect(statoDa('Boh')).toBeNull();
	});
	it('conta l ultimo esito; un «Inviato» arrivato dopo non lo cancella', () => {
		expect(statoFinale([{ state: 'Inviato', last_update: '2026-12-01T10:00:00Z' }])?.status).toBe('inviata');
		expect(statoFinale([{ state: 'Consegnato', last_update: '2026-12-01T10:05:00Z' }, { state: 'Inviato', last_update: '2026-12-01T10:06:00Z' }])?.status).toBe('consegnata');
		expect(statoFinale([])).toBeNull();
	});
	it('lo scarto porta il motivo dello SDI', () => {
		const f = statoFinale([{ state: 'Inviato', last_update: '1' }, { state: 'Scartato', last_update: '2', errors: [{ code: '00404', description: 'Fattura duplicata', hint: 'Controlla il numero' }] }]);
		expect(f).toEqual({ status: 'scartata', message: '00404 · Fattura duplicata · Controlla il numero' });
	});
});

describe('firma del webhook', async () => {
	const { firmaValida } = await import('$lib/server/sdi/invoicetronic');
	const segreto = 'whsec_prova', corpo = '{"id":1}', ora = 1_800_000_000_000, t = String(ora / 1000);
	const firma = (c: string, s = segreto) => `t=${t},v1=${createHmac('sha256', s).update(`${t}.${c}`).digest('hex')}`;
	it('buona firma passa; corpo cambiato, segreto sbagliato o avviso vecchio no', () => {
		expect(firmaValida(firma(corpo), corpo, segreto, ora)).toBe(true);
		expect(firmaValida(firma(corpo), '{"id":2}', segreto, ora)).toBe(false);
		expect(firmaValida(firma(corpo, 'altro'), corpo, segreto, ora)).toBe(false);
		expect(firmaValida(firma(corpo), corpo, segreto, ora + 6 * 60000)).toBe(false);
		expect(firmaValida(null, corpo, segreto, ora)).toBe(false);
		expect(firmaValida(firma(corpo), corpo, '', ora)).toBe(false);
	});
});
