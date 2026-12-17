import { describe, expect, it } from 'vitest';
import { apriFogli, fogliPossibili, gruppoDi, montaGiornata, scegliFoglio, type StrisciaG, type Unita } from './giornata';
import { SHEET_FRAMES } from './graphtec';
import { SHEET_RULES } from './layout';

const O = { pageW: 712, maxH: 450, frames: SHEET_FRAMES, gapBlocchi: 10 };
const tipo = (x: object) => gruppoDi({ prodotto: 'adesivi-personalizzati', materiale: 'bianco', finitura: 'nessuna', base: false, ...x });

/** ogni pezzo c'e', sta dentro i margini e nessuno tocca il vicino */
function controlla(u: Unita[], s: StrisciaG[], maxH: number) {
	const conta = u.map(() => 0);
	for (const p of s) {
		expect(p.h).toBeLessThanOrEqual(maxH + 0.05);
		const r = p.blocchi.flatMap((b) => b.posti.map((q) => { conta[b.u]++; return { x: q.x, y: q.y, w: q.rot ? u[b.u].h : u[b.u].w, h: q.rot ? u[b.u].w : u[b.u].h }; }));
		for (const a of r) { expect(a.x).toBeGreaterThanOrEqual(4 - 1e-6); expect(a.x + a.w).toBeLessThanOrEqual(712 - 4 + 1e-6); expect(a.y + a.h).toBeLessThanOrEqual(p.h); }
		for (let i = 0; i < r.length; i++) for (let k = i + 1; k < r.length; k++) {
			const a = r[i], b = r[k];
			const dx = Math.max(a.x - b.x - b.w, b.x - a.x - a.w), dy = Math.max(a.y - b.y - b.h, b.y - a.y - a.h);
			expect(Math.max(dx, dy)).toBeGreaterThanOrEqual(8 - 0.01);
		}
	}
	expect(conta).toEqual(u.map((x) => x.qty));
}

describe('gruppi', () => {
	it('il bianco si divide per laminazione, gli altri materiali anche per nome', () => {
		expect(tipo({ finitura: 'lucida' }).cartella).toBe('Laminazione lucida');
		expect(tipo({ finitura: 'opaca' }).cartella).toBe('Laminazione opaca');
		expect(tipo({}).cartella).toBe('Senza laminazione');
		expect(tipo({ materiale: 'glitterato', finitura: 'lucida' }).cartella).toBe('Glitter - laminazione lucida');
		expect(tipo({ materiale: 'oro', base: true }).cartella).toBe('Oro con base di bianco - senza laminazione');
	});
	it('etichette e personalizzati sullo stesso materiale vanno insieme, i resinati in una cartella sola con un PDF per materiale', () => {
		expect(tipo({ prodotto: 'etichette', finitura: 'lucida' }).key).toBe(tipo({ finitura: 'lucida' }).key);
		const a = tipo({ prodotto: 'adesivi-resinati' }), b = tipo({ prodotto: 'adesivi-resinati', materiale: 'oro' });
		expect(a.cartella).toBe(b.cartella);
		expect(a.key).not.toBe(b.key);
	});
});

describe('fogli', () => {
	it('resinati: colonne che dividono i 10 aghi e circa A4 quando i fogli sono piu di uno', () => {
		for (const [w, h, q] of [[50, 50, 54], [25, 25, 324], [80, 40, 108], [100, 50, 108], [75, 75, 216], [40, 20, 324]]) {
			const f = scegliFoglio(w, h, q, SHEET_RULES.resinati)!;
			expect(10 % f.cols).toBe(0);
			expect(f.n * f.quanti).toBeGreaterThanOrEqual(q);
			expect(Math.max(f.w, f.h)).toBeLessThanOrEqual(341.6);
			expect(Math.min(f.w, f.h)).toBeLessThanOrEqual(241.6);
		}
	});
	it('poche etichette: un foglio piccolo, non un A4 vuoto', () => {
		const f = scegliFoglio(30, 30, 17, SHEET_RULES.etichette)!;
		expect(f.quanti).toBe(1);
		expect(f.n).toBeLessThanOrEqual(20);
	});
	it('foglio girato: le etichette restano dentro il loro foglio', () => {
		const f = scegliFoglio(60, 20, 20, SHEET_RULES.etichette)!;
		const a = apriFogli({ u: 0, x: 0, y: 0, w: 0, h: 0, posti: [{ x: 100, y: 50, rot: true }] }, { ...f, cutW: 60, cutH: 20 });
		const s = a.sheets[0];
		for (const p of a.pieces) {
			const w = p.rot ? 20 : 60, h = p.rot ? 60 : 20;
			expect(p.x).toBeGreaterThanOrEqual(s.x + 10 - 0.01); expect(p.x + w).toBeLessThanOrEqual(s.x + s.w - 10 + 0.01);
			expect(p.y).toBeGreaterThanOrEqual(s.y + 10 - 0.01); expect(p.y + h).toBeLessThanOrEqual(s.y + s.h - 10 + 0.01);
		}
	});
});

describe('montaggio di piu ordini', () => {
	it('tanti ordini diversi: tutti i pezzi, nessuna sovrapposizione', () => {
		const u: Unita[] = [[80.5, 40, 17], [50, 50, 108], [50, 50, 270], [38.3, 50, 270], [40, 40, 17], [70, 74, 38], [35, 45, 54], [200, 250, 5], [110, 40, 60]].map(([w, h, qty]) => ({ w, h, qty, gap: 8 }));
		const s = montaGiornata(u, O)!.strisce;
		controlla(u, s, 450);
		const area = u.reduce((a, x) => a + x.w * x.h * x.qty, 0), carta = s.reduce((a, x) => a + x.w * x.h, 0);
		expect(area / carta).toBeGreaterThan(0.5);
	});
	it('un ordine grande va su piu strisce, uno solo si monta lo stesso, uno troppo grande no', () => {
		const u = [{ w: 60, h: 60, qty: 400, gap: 8 }, { w: 30, h: 30, qty: 10, gap: 8 }];
		const s = montaGiornata(u, O)!.strisce;
		expect(s.length).toBeGreaterThan(1);
		controlla(u, s, 450);
		expect(montaGiornata([{ w: 50, h: 50, qty: 1, gap: 8 }], O)!.strisce).toHaveLength(1);
		expect(montaGiornata([{ w: 800, h: 500, qty: 1, gap: 8 }], O)).toBeNull();
	});
	it('stesso lavoro, stesso risultato', () => {
		const u = [{ w: 60, h: 40, qty: 33, gap: 8 }, { w: 30, h: 70, qty: 21, gap: 8 }, { w: 90, h: 20, qty: 12, gap: 8 }];
		expect(montaGiornata(u, O)).toEqual(montaGiornata(u, O));
	});
	it('fogli di resinati: la scelta del foglio torna coi pezzi montati e la bobina si riempie', () => {
		const ord = [[50, 50, 54], [100, 30, 54], [40, 20, 54], [100, 50, 108], [25, 25, 324], [80, 40, 108]];
		const fogli = ord.map(([w, h, q]) => fogliPossibili(w, h, q, SHEET_RULES.resinati));
		const u = fogli.map((f): Unita => ({ w: f[0].w, h: f[0].h, qty: f[0].quanti, gap: 10, alt: f.slice(1).map((x) => ({ w: x.w, h: x.h, qty: x.quanti })) }));
		const m = montaGiornata(u, { ...O, maxH: 500 })!;
		const scelti = fogli.map((f, i) => f[m.scelte[i] + 1]);
		controlla(scelti.map((f) => ({ w: f.w, h: f.h, qty: f.quanti, gap: 10 })), m.strisce, 500);
		scelti.forEach((f, i) => { expect(f.n * f.quanti).toBeGreaterThanOrEqual(ord[i][2]); expect(10 % f.cols).toBe(0); });
	});
});
