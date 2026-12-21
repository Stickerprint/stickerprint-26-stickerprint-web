import { describe, it, expect } from 'vitest';
import { angoliVivi, smussa } from './smussa';

/* Il taglio del 98599_AFMN_110pz (21/12/2026): ovale con la linguetta in basso. Coordinate PDF
   (punti, y in su) portate in millimetri con la y in giu', come le legge lo Studio. Prima della
   linguetta c'e' un moncone di 0,03 mm che faceva da secondo spigolo attaccato al primo. */
const PT = 25.4 / 72;
const pdf: (string | number)[][] = [
	['M', 0, 0], ['L', 0, 0.68], ['L', 0, 3.129],
	['C', 0, 4.695, 1.293, 5.965, 2.887, 5.965], ['C', 4.478, 5.965, 5.771, 4.695, 5.771, 3.129],
	['L', 5.771, 0.617], ['L', 5.771, 0], ['L', 5.771, -0.031],
	['C', 49.105, 1.174, 83.789, 30.529, 83.789, 66.564], ['C', 83.789, 103.365, 47.619, 133.197, 3.002, 133.197],
	['C', -41.617, 133.197, -77.787, 103.365, -77.787, 66.564], ['C', -77.787, 30.617, -43.272, 1.314, -0.082, -0.02],
	['L', 0, 0], ['Z']
];
const d = pdf
	.map(([c, ...n]) => c + ' ' + (n as number[]).map((v, i) => (i % 2 ? (60 - v) * PT : (v + 80) * PT).toFixed(4)).join(' '))
	.join(' ');

/** distanza minima di un punto dal tracciato campionato */
function campiona(path: string): [number, number][] {
	const el = path.match(/[MLCZ][^MLCZ]*/g)!;
	const out: [number, number][] = [];
	let p: [number, number] = [0, 0];
	for (const s of el) {
		const n = s.slice(1).trim().split(/\s+/).filter(Boolean).map(Number);
		if (s[0] === 'M' || s[0] === 'L') { p = [n[0], n[1]]; out.push(p); }
		else if (s[0] === 'C') {
			const [a, b, c, e] = [p, [n[0], n[1]], [n[2], n[3]], [n[4], n[5]]] as [number, number][];
			for (let i = 1; i <= 50; i++) {
				const u = i / 50, v = 1 - u;
				out.push([
					v * v * v * a[0] + 3 * v * v * u * b[0] + 3 * v * u * u * c[0] + u * u * u * e[0],
					v * v * v * a[1] + 3 * v * v * u * b[1] + 3 * v * u * u * c[1] + u * u * u * e[1]
				]);
			}
			p = e;
		}
	}
	return out;
}
const lontano = (path: string, x: number, y: number) =>
	Math.min(...campiona(path).map(([a, b]) => Math.hypot(a - x, b - y)));

describe('smussa: spigoli attaccati', () => {
	it('il moncone accanto allo spigolo non conta come un secondo angolo', () => {
		const v = angoliVivi(d);
		expect(v.length).toBe(2);
		for (const a of v) expect(a.max).toBeGreaterThan(0.5);
	});

	it('a 2 mm si stondano TUTTI E DUE gli angoli della linguetta, non solo il destro', () => {
		const s = smussa(d, 2);
		const sx: [number, number] = [80 * PT, 60 * PT], dx: [number, number] = [(80 + 5.771) * PT, 60 * PT];
		// il vertice vivo non sta piu' sul tracciato: il raccordo gli passa a distanza
		expect(lontano(s, ...sx)).toBeGreaterThan(0.3);
		expect(lontano(s, ...dx)).toBeGreaterThan(0.3);
		// e i due lati si comportano allo stesso modo
		expect(Math.abs(lontano(s, ...sx) - lontano(s, ...dx))).toBeLessThan(0.15);
	});
});
