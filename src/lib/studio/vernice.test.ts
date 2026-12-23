import { describe, it, expect } from 'vitest';
import { verniceUV } from './vernice';
import { parsePath } from './path';
import { samplePath, type P } from './fit';

/** distanza di un punto dal bordo di una spezzata chiusa, e se ci sta dentro */
function dist(p: P, poly: P[]) {
	let best = Infinity, dentro = false;
	for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
		const [ax, ay] = poly[j], [bx, by] = poly[i];
		const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
		const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L));
		best = Math.min(best, Math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy));
		if ((ay > p[1]) !== (by > p[1]) && p[0] < ax + ((p[1] - ay) / (by - ay)) * dx) dentro = !dentro;
	}
	return { best, dentro };
}

function controlla(taglio: string) {
	const v = verniceUV(taglio);
	expect(v.d).not.toBe('');
	const cut = samplePath(parsePath(taglio), 0.05)[0];
	const pts = samplePath(parsePath(v.d), 0.1).flat();
	let min = Infinity, max = 0;
	for (const p of pts) {
		const { best, dentro } = dist(p, cut);
		expect(dentro).toBe(false);
		min = Math.min(min, best); max = Math.max(max, best);
	}
	return { min, max, nodes: v.nodes };
}

describe('verniciatura UV: la sagoma di taglio allargata di 1 mm per lato', () => {
	it('quadrato 30×30', () => {
		const r = controlla('M0 0 L30 0 L30 30 L0 30 Z');
		expect(r.min).toBeGreaterThan(0.99);
		expect(r.max).toBeLessThan(1.13);
	});
	it('tondo da 25 mm', () => {
		const r = controlla('M0 12.5 A12.5 12.5 0 1 1 25 12.5 A12.5 12.5 0 1 1 0 12.5 Z');
		expect(r.min).toBeGreaterThan(0.99);
		expect(r.max).toBeLessThan(1.13);
	});
	it('sagomato con una rientranza a V', () => {
		const r = controlla('M0 0 L40 0 L40 30 L20 12 L0 30 Z');
		expect(r.min).toBeGreaterThan(0.99);
		expect(r.max).toBeLessThan(1.13);
	});
	it('pezzo grande (300 mm) senza esplodere', () => {
		const r = controlla('M0 0 L300 0 L300 120 L0 120 Z');
		expect(r.min).toBeGreaterThan(0.99);
		expect(r.max).toBeLessThan(1.13);
	});
});

describe('file singolo con la verniciatura UV', () => {
	it('la pagina si allarga quanto la vernice, senza vernice resta solo l\'abbondanza', async () => {
		const { singleStrip } = await import('./pdf');
		const base = { cutW: 30, cutH: 20, bleed: 1, pathD: 'M0 0 L30 0 L30 20 L0 20 Z' };
		expect(singleStrip(base).w).toBe(32);
		const p = singleStrip({ ...base, verniceMm: 1.5 });
		expect(p.w).toBe(34);
		expect(p.pieces[0].x).toBe(2);
	});
});
