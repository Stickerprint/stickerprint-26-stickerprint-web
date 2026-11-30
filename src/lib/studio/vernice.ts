/**
 * Stickerprint Studio — verniciatura UV lucida (Mattia, 30/11/2026).
 *
 * Con «Inserisci verniciatura UV» la Roland stende la vernice lucida RDG_GLOSS su tutto il pezzo
 * e un po' oltre: il livello e' la sagoma di taglio allargata di `mm` per lato, cosi' anche con lo
 * scarto del taglio il bordo dell'adesivo resta sempre verniciato.
 *
 * L'allargamento si fa su una griglia (robusto con qualunque sagoma, buchi e piu' adesivi su un
 * foglio): si riempie il tracciato (pari-dispari, come il PDF), si allarga con la distanza
 * euclidea esatta, si segue il bordo e lo si riadatta con poche curve (fit.ts), come gli altri
 * tracciati dello Studio. Il risultato sta SEMPRE almeno `mm` fuori dal taglio (si allarga di
 * qualche decimo in piu' per coprire la griglia e la lisciatura), mai dentro.
 */
import { parsePath } from './path';
import { samplePath, fitPathD, type P } from './fit';
import { anelli, area, semplifica } from './contorno';

/** quanto esce la vernice oltre il taglio, per lato (mm): «oltre 1 mm» */
export const VERNICE_MM = 1.5;
/** sotto questo valore la vernice non si allarga (Mattia: almeno 1 mm per lato) */
export const VERNICE_MIN = 1;

/** lato massimo della griglia (celle): oltre, le celle si allargano */
const MAX_CELLE = 2500;
/** scarto massimo della curva dal bordo della griglia (mm) */
const TOL_FIT = 0.05;

export interface Vernice {
	/** tracciato SVG del livello RDG_GLOSS (mm, stesso sistema del tracciato di taglio) */
	d: string;
	nodi: number;
	/** quanto esce per lato (mm) */
	mm: number;
}

/** trasformata della distanza 1D (Felzenszwalb-Huttenlocher) su distanze al quadrato */
function edt1(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
	let k = 0;
	v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
	for (let q = 1; q < n; q++) {
		if (f[q] === Infinity) continue;
		if (f[v[k]] === Infinity) { v[k] = q; z[k] = -Infinity; z[k + 1] = Infinity; continue; }
		let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
		while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
		k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
	}
	if (f[v[0]] === Infinity) { d.fill(Infinity, 0, n); return; }
	k = 0;
	for (let q = 0; q < n; q++) {
		while (z[k + 1] < q) k++;
		d[q] = (q - v[k]) ** 2 + f[v[k]];
	}
}

/** riempie i contorni sulla griglia (pari-dispari, centro della cella) */
function riempi(polys: P[][], gw: number, gh: number, x0: number, y0: number, c: number): Uint8Array {
	const bin = new Uint8Array(gw * gh);
	const xs: number[] = [];
	for (let j = 0; j < gh; j++) {
		const y = y0 + (j + 0.5) * c;
		xs.length = 0;
		for (const poly of polys)
			for (let i = 0, n = poly.length; i < n; i++) {
				const a = poly[i], b = poly[(i + 1) % n];
				if ((a[1] <= y) !== (b[1] <= y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
			}
		xs.sort((p, q) => p - q);
		for (let i = 0; i + 1 < xs.length; i += 2) {
			const i0 = Math.max(0, Math.ceil((xs[i] - x0) / c - 0.5)), i1 = Math.min(gw - 1, Math.floor((xs[i + 1] - x0) / c - 0.5));
			for (let x = i0; x <= i1; x++) bin[j * gw + x] = 1;
		}
	}
	return bin;
}

/** il livello di vernice: la sagoma di taglio `pathD` allargata di `mm` per lato */
export function verniceUV(pathD: string, mm = VERNICE_MM): Vernice | null {
	const r = Math.max(VERNICE_MIN, mm);
	const polys = samplePath(parsePath(pathD), 0.05);
	if (!polys.length) return null;
	let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
	for (const p of polys) for (const [x, y] of p) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
	if (!(bx1 > bx0 && by1 > by0)) return null;
	/* celle da 0,1 mm (piu' grandi solo su lavori enormi) */
	const pad = r + 1;
	const c = Math.max(0.1, Math.max(bx1 - bx0, by1 - by0, 1) / (MAX_CELLE - (2 * pad) / 0.1));
	const x0 = bx0 - pad, y0 = by0 - pad;
	const gw = Math.ceil((bx1 - bx0 + 2 * pad) / c), gh = Math.ceil((by1 - by0 + 2 * pad) / c);
	const pieno = riempi(polys, gw, gh, x0, y0, c);
	/* distanza euclidea (in celle, al quadrato) di ogni cella dal pezzo, prima per colonne poi per righe */
	const n = Math.max(gw, gh);
	const f = new Float64Array(n), dd = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
	const D = new Float32Array(gw * gh);
	for (let i = 0; i < gw * gh; i++) D[i] = pieno[i] ? 0 : Infinity;
	for (let x = 0; x < gw; x++) {
		for (let y = 0; y < gh; y++) f[y] = D[y * gw + x];
		edt1(f, gh, dd, v, z);
		for (let y = 0; y < gh; y++) D[y * gw + x] = dd[y];
	}
	for (let y = 0; y < gh; y++) {
		for (let x = 0; x < gw; x++) f[x] = D[y * gw + x];
		edt1(f, gw, dd, v, z);
		for (let x = 0; x < gw; x++) D[y * gw + x] = dd[x];
	}
	/* si allarga un filo in piu' (una cella e la lisciatura): la vernice non deve mai stare sotto `r` */
	const R = (r + c + TOL_FIT) / c;
	const largo = new Uint8Array(gw * gh);
	for (let i = 0; i < gw * gh; i++) if (D[i] <= R * R) largo[i] = 1;
	const loops = anelli(largo, gw, gh).filter((l) => Math.abs(area(l)) * c * c > 0.05);
	if (!loops.length) return null;
	const rings: P[][] = loops.map((l) => semplifica(l.map(([x, y]) => [x0 + x * c, y0 + y * c] as P), c * 0.6));
	const fit = fitPathD(rings, { tolerance: TOL_FIT, smooth: c, cornerDeg: 55, straight: { tol: TOL_FIT, minLen: 2 } });
	if (!fit.d) return null;
	return { d: fit.d, nodi: fit.nodes, mm: r };
}
