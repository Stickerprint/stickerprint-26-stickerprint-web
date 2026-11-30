import { describe, it, expect } from 'vitest';
import { verniceUV, VERNICE_MIN } from './vernice';
import { parsePath } from './path';
import { samplePath } from './fit';

/** distanza di un punto dal contorno di un cerchio di centro c e raggio r */
const daCerchio = (p: [number, number], c: [number, number], r: number) => Math.hypot(p[0] - c[0], p[1] - c[1]) - r;

const punti = (d: string) => samplePath(parsePath(d), 0.1).flat();

describe('verniceUV', () => {
	it('un cerchio di 20 mm: la vernice esce fra 1,5 e 1,85 mm su tutto il giro', () => {
		const d = 'M0 10 C0 4.477 4.477 0 10 0 C15.523 0 20 4.477 20 10 C20 15.523 15.523 20 10 20 C4.477 20 0 15.523 0 10 Z';
		const v = verniceUV(d, 1.5);
		expect(v).not.toBeNull();
		const ds = punti(v!.d).map((p) => daCerchio(p, [10, 10], 10));
		expect(Math.min(...ds)).toBeGreaterThanOrEqual(1.5);
		expect(Math.max(...ds)).toBeLessThanOrEqual(1.85);
	});

	it('un quadrato: i lati escono del margine e gli angoli diventano tondi', () => {
		const v = verniceUV('M0 0 L30 0 L30 30 L0 30 Z', 1.5)!;
		const pts = punti(v.d);
		const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
		expect(Math.min(...xs)).toBeLessThanOrEqual(-1.5);
		expect(Math.min(...xs)).toBeGreaterThan(-1.85);
		expect(Math.max(...ys)).toBeGreaterThanOrEqual(31.5);
		/* nessun punto del livello sta dentro il quadrato allargato di 1,5 mm (la vernice copre tutto) */
		for (const [x, y] of pts) {
			const dx = Math.max(0 - x, 0, x - 30), dy = Math.max(0 - y, 0, y - 30);
			expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(1.5 - 1e-6);
		}
	});

	it('mai meno di 1 mm per lato, anche se si chiede meno', () => {
		const v = verniceUV('M0 0 L10 0 L10 10 L0 10 Z', 0.3)!;
		expect(v.mm).toBe(VERNICE_MIN);
		const xs = punti(v.d).map((p) => p[0]);
		expect(Math.min(...xs)).toBeLessThanOrEqual(-1);
	});

	it('due adesivi vicini (foglio): le due vernici si uniscono in una sola zona', () => {
		const v = verniceUV('M0 0 L10 0 L10 10 L0 10 Z M12 0 L22 0 L22 10 L12 10 Z', 1.5)!;
		expect(v.d.match(/M/g)!.length).toBe(1);
	});

	it('tracciato vuoto: niente vernice', () => {
		expect(verniceUV('', 1.5)).toBeNull();
	});
});

describe('verniciatura UV nel PDF', () => {
	/* PNG 1×1 trasparente, come grafica finta */
	const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

	it('con la base di bianco: ci sono RDG_WHITE e RDG_GLOSS, la pagina si allarga quanto la vernice', async () => {
		const { buildPdf, singleStrip } = await import('./pdf');
		const pathD = 'M0 0 L30 0 L30 20 L0 20 Z';
		const v = verniceUV(pathD, 1.5)!;
		const art = { png, cutW: 30, cutH: 20, bleed: 1, pathD, whiteD: 'M0.1 0.1 L29.9 0.1 L29.9 19.9 L0.1 19.9 Z', verniceD: v.d, verniceMm: v.mm };
		const pagina = singleStrip(art);
		expect(pagina.w).toBe(30 + 2 * 2);
		expect(pagina.pieces[0].x).toBe(2);
		const bytes = await buildPdf({ title: 'prova', arts: [art], pages: [pagina], pieceCut: 'CutContour' });
		const txt = new TextDecoder('latin1').decode(bytes);
		expect(txt).toContain('/RDG_WHITE');
		expect(txt).toContain('/RDG_GLOSS');
		expect(txt).toContain('/VerniceUV');
		expect(txt).toContain('/Bianco');
	});

	it('senza vernice il file resta com\'era: niente gruppo VerniceUV e pagina col solo abbondanza', async () => {
		const { buildPdf, singleStrip } = await import('./pdf');
		const art = { png, cutW: 30, cutH: 20, bleed: 1, pathD: 'M0 0 L30 0 L30 20 L0 20 Z' };
		const pagina = singleStrip(art);
		expect(pagina.w).toBe(32);
		const txt = new TextDecoder('latin1').decode(await buildPdf({ title: 'prova', arts: [art], pages: [pagina], pieceCut: 'CutContour' }));
		expect(txt).not.toContain('/VerniceUV');
	});
});
