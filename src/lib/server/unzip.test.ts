import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { buildXlsx } from './xlsx';
import { buildZip } from './zip';
import { leggiXlsx, leggiZip } from './unzip';
import { leggiEstratto } from '$lib/finanza/estratto';

describe('lettura di zip e xlsx', () => {
	it('uno zip scritto da noi si rilegge', () => {
		const z = leggiZip(buildZip([['a.xml', '<a/>'], ['cartella/b.xml', 'ciao']]));
		expect([...z.keys()]).toEqual(['a.xml', 'cartella/b.xml']);
		expect(new TextDecoder().decode(z.get('cartella/b.xml'))).toBe('ciao');
	});
	it('uno zip compresso (deflate) si rilegge', () => {
		const dati = new TextEncoder().encode('<x>' + 'abc'.repeat(500) + '</x>'), comp = deflateRawSync(dati), nome = new TextEncoder().encode('f.xml');
		const loc = new Uint8Array(30 + nome.length + comp.length), lv = new DataView(loc.buffer);
		lv.setUint32(0, 0x04034b50, true); lv.setUint16(8, 8, true); lv.setUint32(18, comp.length, true); lv.setUint32(22, dati.length, true); lv.setUint16(26, nome.length, true); loc.set(nome, 30); loc.set(comp, 30 + nome.length);
		const cen = new Uint8Array(46 + nome.length), cv = new DataView(cen.buffer);
		cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, 8, true); cv.setUint32(20, comp.length, true); cv.setUint32(24, dati.length, true); cv.setUint16(28, nome.length, true); cen.set(nome, 46);
		const fine = new Uint8Array(22), fv = new DataView(fine.buffer);
		fv.setUint32(0, 0x06054b50, true); fv.setUint16(8, 1, true); fv.setUint16(10, 1, true); fv.setUint32(12, cen.length, true); fv.setUint32(16, loc.length, true);
		expect(leggiZip(new Uint8Array([...loc, ...cen, ...fine])).get('f.xml')).toEqual(dati);
		expect(() => leggiZip(new TextEncoder().encode('non sono uno zip, proprio no'))).toThrow(/zip/);
	});
	it('un estratto conto in Excel diventa movimenti', () => {
		const tab = leggiXlsx(buildXlsx('Movimenti', [['Data', 'Valuta', 'Importo', 'Descrizione'], ['28/11/2026', '28/11/2026', 1220.5, 'BONIFICO ROSSI & C.'], ['29/11/2026', '29/11/2026', -7.5, 'COMMISSIONI']]));
		const e = leggiEstratto(tab);
		expect(e.errore).toBeUndefined();
		expect(e.movimenti.map((m) => [m.booked_on, m.amount, m.description])).toEqual([['2026-11-28', 1220.5, 'BONIFICO ROSSI & C.'], ['2026-11-29', -7.5, 'COMMISSIONI']]);
	});
});
