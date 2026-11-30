/**
 * Stickerprint Studio — VERNICIATURA UV (Mattia, 30/11/2026).
 * Opzione nostra dello Studio, a discrezione, con o senza base di bianco: una maschera di vernice lucida
 * RDG_GLOSS che copre TUTTA la sagoma di taglio e ne esce di 1 mm per lato ("se la sagoma e' un quadrato la
 * verniciatura deve coprire tutto il quadrato e oltre per 1 mm per lato, idem per i sagomati").
 *
 * Il tracciato e' la sagoma di taglio allargata: si riempie il taglio su una griglia fine, si misura la
 * distanza vera (euclidea) di ogni punto dal pieno, si tiene cio' che sta entro `mm`, se ne segue il bordo e
 * lo si riadatta con poche curve come le altre sagome. Gli angoli vivi diventano archi di raggio `mm`
 * (e' la sagoma allargata davvero di 1 mm in ogni direzione). I buchi del taglio si coprono anche loro.
 */
import { parsePath } from './path';
import { samplePath, fitPathD, type P } from './fit';
import { anelli, area, semplifica } from './contorno';

/** di quanto la vernice esce dal taglio, per lato (mm) */
export const VERNICE_UV_MM = 1;

/** griglia: fino a 20 punti per mm, meno sui pezzi grandi (al massimo ~4000 punti per lato) */
const ppmPer = (dim: number) => Math.max(4, Math.min(20, 4000 / Math.max(1, dim)));

/** distanza euclidea al quadrato dal pieno (Felzenszwalb-Huttenlocher, una riga alla volta) */
function edt1(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
	let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
	for (let q = 1; q < n; q++) {
		let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
		while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
		k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
	}
	k = 0;
	for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
}
function distanza2(pieno: Uint8Array, w: number, h: number): Float64Array {
	const INF = 1e20, D = new Float64Array(w * h), n = Math.max(w, h);
	const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
	for (let i = 0; i < w * h; i++) D[i] = pieno[i] ? 0 : INF;
	for (let x = 0; x < w; x++) {
		for (let y = 0; y < h; y++) f[y] = D[y * w + x];
		edt1(f, h, d, v, z);
		for (let y = 0; y < h; y++) D[y * w + x] = d[y];
	}
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) f[x] = D[y * w + x];
		edt1(f, w, d, v, z);
		for (let x = 0; x < w; x++) D[y * w + x] = d[x];
	}
	return D;
}

/** riempimento pari-dispari delle spezzate (mm) su una griglia: cella piena se il suo centro sta dentro */
function riempi(polys: P[][], w: number, h: number, ppm: number, ox: number, oy: number): Uint8Array {
	const out = new Uint8Array(w * h), xs: number[] = [];
	for (let y = 0; y < h; y++) {
		const Y = oy + (y + 0.5) / ppm;
		xs.length = 0;
		for (const p of polys)
			for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
				const [x1, y1] = p[j], [x2, y2] = p[i];
				if ((y1 > Y) !== (y2 > Y)) xs.push(x1 + ((Y - y1) / (y2 - y1)) * (x2 - x1));
			}
		xs.sort((a, b) => a - b);
		for (let k = 0; k + 1 < xs.length; k += 2) {
			const a = Math.max(0, Math.ceil((xs[k] - ox) * ppm - 0.5)), b = Math.min(w - 1, Math.floor((xs[k + 1] - ox) * ppm - 0.5));
			for (let x = a; x <= b; x++) out[y * w + x] = 1;
		}
	}
	return out;
}

/**
 * Tracciato della verniciatura UV: la sagoma di taglio `pathD` (mm) allargata di `mm` per lato,
 * nello stesso sistema di `pathD`. Torna '' se il taglio e' vuoto.
 */
export function verniceUV(pathD: string, mm = VERNICE_UV_MM): { d: string; nodes: number } {
	const polys = samplePath(parsePath(pathD), 0.05);
	if (!polys.length) return { d: '', nodes: 0 };
	let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
	for (const p of polys) for (const [x, y] of p) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
	const ppm = ppmPer(Math.max(x1 - x0, y1 - y0) + 2 * mm);
	const m = mm + 3 / ppm, ox = x0 - m, oy = y0 - m;
	const w = Math.ceil((x1 - x0 + 2 * m) * ppm), h = Math.ceil((y1 - y0 + 2 * m) * ppm);
	const D = distanza2(riempi(polys, w, h, ppm, ox, oy), w, h);
	/* un cella e mezza in piu' del millimetro: fra scalini della griglia e curve riadattate la vernice non resta
	   mai sotto il millimetro (prove: da 1,02 a 1,11 mm su quadrato, tondo, sagomato e pezzo da 300 mm) */
	const r = mm * ppm + 1.5, r2 = r * r, bin = new Uint8Array(w * h);
	for (let i = 0; i < w * h; i++) if (D[i] <= r2) bin[i] = 1;
	const loops = anelli(bin, w, h);
	if (!loops.length) return { d: '', nodes: 0 };
	/* solo i contorni esterni (stesso verso del piu' grande): i buchi del taglio si verniciano */
	let big = loops[0];
	for (const l of loops) if (Math.abs(area(l)) > Math.abs(area(big))) big = l;
	const verso = Math.sign(area(big));
	const est = loops.filter((l) => Math.sign(area(l)) === verso && Math.abs(area(l)) > 4);
	const cella = 1 / ppm;
	const out = est.map((l) => semplifica(l.map(([x, y]) => [ox + x * cella, oy + y * cella] as P), Math.max(0.02, cella * 0.6)));
	return fitPathD(out, { tolerance: 0.05, smooth: 0.05, cornerDeg: 80, straight: { tol: 0.02, minLen: 1 } });
}
