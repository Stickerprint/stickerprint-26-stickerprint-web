/* LA GRAFICA RIAPERTA E' QUELLA APPROVATA? (SP00773, 16/12/2026)
   Lo Studio diceva "identico" guardando solo il tracciato di taglio: su un tondo il tracciato e' sempre lo stesso
   cerchio, anche con la grafica ingrandita fuori dal taglio. Qui si confronta il DISEGNO: l'istantanea del motore e
   la prova approvata escono dalla stessa vista, quindi si sovrappongono. Due misure:
   - FORME (luminosita' meno la sua sfocatura): correlazione da -1 a 1. Su 57 ordini veri: stessa grafica sopra 0,9,
     grafica spostata o ingrandita sotto 0,75 (spesso vicino a 0);
   - COLORI: quota di pezzo con un colore diverso. I riflessi della lamina si muovono da un'istantanea all'altra e
     schiariscono la grafica: una differenza che si spiega con un velo bianco non conta (fino a VELO). Un bordo o uno
     sfondo di un altro colore invece si', ed e' l'errore che le forme da sole non vedono (SP00715). */
export const PROVA_UGUALE = 0.85;
/** oltre questa quota di pezzo con un altro colore la prova non e' la stessa */
export const COLORE_DIVERSO = 0.03;
/** oltre questa quota di contorno con un altro colore il bordo non e' quello approvato */
export const BORDO_DIVERSO = 0.2;

export interface Istantanea { png: string | null; cut?: { x: number; y: number; w: number; h: number } | null; shape?: string | null; /** tracciato di taglio in mm e la sua larghezza: serve a controllare il colore del bordo */ pathD?: string | null; cutW?: number }
/** forma: somiglianza del disegno (null = entrambe le immagini sono piatte); colore: quota di pezzo con un altro colore */
export interface Voti { forma: number | null; colore: number; /** quota del contorno con un altro colore (bordo) */ bordo?: number }
export type Esito = 'si' | 'no' | 'colore' | 'nd';

export const esito = (v: Voti | null): Esito => (!v ? 'nd' : v.forma !== null && v.forma < PROVA_UGUALE ? 'no' : v.colore > COLORE_DIVERSO || (v.bordo ?? 0) > BORDO_DIVERSO ? 'colore' : 'si');
/** un numero solo, per scegliere fra piu' tentativi: piu' alto = piu' simile alla prova */
export const voto = (v: Voti | null): number => (v ? (v.forma ?? 1) - v.colore - (v.bordo ?? 0) * 0.3 : -2);

const N = 128, C = 64;
/** quanto un riflesso puo' schiarire la grafica (0-1) */
const VELO = 0.5;
/** differenza di colore (0-255, canale peggiore) da cui un punto e' di un altro colore */
const SCARTO = 24;
/** quanto il velo di un punto puo' staccarsi da quello dei dintorni (0-255) */
const SALTO = 60;

async function disegno(src: Blob): Promise<HTMLCanvasElement> {
	const im = await createImageBitmap(src);
	const c = document.createElement('canvas');
	c.width = im.width; c.height = im.height;
	const g = c.getContext('2d')!;
	g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
	g.drawImage(im, 0, 0);
	return c;
}

type Rgb = [Float32Array, Float32Array, Float32Array];
/** colori del riquadro, NxN, media vera dei pixel */
function celle(c: HTMLCanvasElement, x: number, y: number, w: number, h: number): Rgb {
	const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
	const iw = Math.max(1, Math.min(c.width - x0, Math.round(w))), ih = Math.max(1, Math.min(c.height - y0, Math.round(h)));
	const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(x0, y0, iw, ih).data;
	const out: Rgb = [new Float32Array(N * N), new Float32Array(N * N), new Float32Array(N * N)], cnt = new Float32Array(N * N);
	/* immagini piu' piccole di N: si legge il pixel piu' vicino; piu' grandi: media di quelli che cadono nella cella */
	if (iw < N || ih < N) {
		for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
			const p = (Math.min(ih - 1, Math.floor(((j + 0.5) / N) * ih)) * iw + Math.min(iw - 1, Math.floor(((i + 0.5) / N) * iw))) * 4;
			for (let k = 0; k < 3; k++) out[k][j * N + i] = d[p + k];
		}
		return out;
	}
	for (let j = 0; j < ih; j++) { const r = Math.floor((j / ih) * N) * N;
		for (let i = 0; i < iw; i++) { const p = (j * iw + i) * 4, q = r + Math.floor((i / iw) * N);
			out[0][q] += d[p]; out[1][q] += d[p + 1]; out[2][q] += d[p + 2]; cnt[q]++; } }
	for (let q = 0; q < N * N; q++) for (let k = 0; k < 3; k++) out[k][q] /= cnt[q] || 1;
	return out;
}

/** media mobile in due giri, n×n */
function media(a: Float32Array, r: number, n = N): Float32Array {
	let cur = a;
	for (let giro = 0; giro < 2; giro++) for (const oriz of [true, false]) {
		const o = new Float32Array(n * n);
		for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
			let s = 0, q = 0;
			for (let t = -r; t <= r; t++) { const x = oriz ? i + t : i, y = oriz ? j : j + t; if (x < 0 || y < 0 || x >= n || y >= n) continue; s += cur[y * n + x]; q++; }
			o[j * n + i] = s / q;
		}
		cur = o;
	}
	return cur;
}
const forme = (c: Rgb) => { const a = c[0].map((v, i) => 0.299 * v + 0.587 * c[1][i] + 0.114 * c[2][i]), f = media(a, 1), l = media(a, 8); return f.map((v, i) => v - l[i]); };
const fuoriTondo = (i: number, j: number, n: number) => ((i - n / 2) / (n / 2)) ** 2 + ((j - n / 2) / (n / 2)) ** 2 > 0.9;

/** il riflesso che spiega meglio la differenza fra due colori: un velo bianco k (0-1) steso sul primo, e quanto resta
    diverso tolto quello. k negativo = il velo e' sul secondo */
function riflesso(a: number[], b: number[]): { k: number; resto: number } {
	const prova = (s: number[], t: number[]) => {
		let num = 0, den = 0;
		for (let c = 0; c < 3; c++) { const q = 255 - s[c]; num += q * (t[c] - s[c]); den += q * q; }
		const k = den > 0 ? Math.max(0, Math.min(VELO, num / den)) : 0;
		return { k, resto: Math.max(...[0, 1, 2].map((c) => Math.abs(s[c] + k * (255 - s[c]) - t[c]))) };
	};
	const p = prova(a, b), q = prova(b, a);
	return p.resto <= q.resto ? p : { k: -q.k, resto: q.resto };
}

function voti(a: Rgb, b: Rgb, tondo: boolean): Voti {
	const fa = forme(a), fb = forme(b);
	let best = -1, piattaA = false, piattaB = false, sx = 0, sy = 0;
	for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
		let n = 0, ma = 0, mb = 0, aa = 0, bb = 0, ab = 0;
		for (let j = 2; j < N - 2; j++) for (let i = 2; i < N - 2; i++) {
			if (tondo && fuoriTondo(i, j, N)) continue;
			const u = fa[(j + dy) * N + i + dx], v = fb[j * N + i];
			n++; ma += u; mb += v; aa += u * u; bb += v * v; ab += u * v;
		}
		const va = aa - (ma * ma) / n, vb = bb - (mb * mb) / n;
		if (!dx && !dy) { piattaA = va < n * 0.5; piattaB = vb < n * 0.5; }
		const v = va > 0 && vb > 0 ? (ab - (ma * mb) / n) / Math.sqrt(va * vb) : -1;
		if (v > best) { best = v; sx = dx; sy = dy; }
	}
	/* colori: celle da mezzo riquadro, sfocate quel tanto che basta, con una cella di tolleranza sul posto */
	const dim = (c: Rgb, dx: number, dy: number): Rgb => c.map((q) => {
		const o = new Float32Array(C * C);
		for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) { let s = 0;
			for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) s += q[Math.max(0, Math.min(N - 1, j * 2 + v + dy)) * N + Math.max(0, Math.min(N - 1, i * 2 + u + dx))];
			o[j * C + i] = s / 4; }
		return media(o, 1, C);
	}) as Rgb;
	const ca = dim(a, sx, sy), cb = dim(b, 0, 0);
	const K = new Float32Array(C * C).fill(NaN), RE = new Float32Array(C * C);
	for (let j = 1; j < C - 1; j++) for (let i = 1; i < C - 1; i++) {
		if (tondo && fuoriTondo(i, j, C)) continue;
		const p = j * C + i, u = [ca[0][p], ca[1][p], ca[2][p]];
		let m = { k: 0, resto: 999 };
		/* a parita' di resto vince la cella con meno velo: quella giusta di solito e' li' accanto */
		for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const q = (j + y) * C + i + x, n = riflesso(u, [cb[0][q], cb[1][q], cb[2][q]]);
			if (n.resto + Math.abs(n.k) * 40 < m.resto + Math.abs(m.k) * 40) m = n; }
		K[p] = m.k; RE[p] = m.resto;
	}
	/* un riflesso e' largo e sfumato: il suo velo cambia poco da una cella all'altra. Se una striscia sottile ha un velo
	   tutto suo non e' un riflesso, e' un altro colore (bordo nero diventato grigio o verde scuro) */
	let tot = 0, div = 0;
	for (let j = 1; j < C - 1; j++) for (let i = 1; i < C - 1; i++) {
		const p = j * C + i; if (Number.isNaN(K[p])) continue;
		tot++;
		if (RE[p] > SCARTO) { div++; continue; }
		const v: number[] = [];
		for (let y = -8; y <= 8; y += 2) for (let x = -8; x <= 8; x += 2) { const jj = j + y, ii = i + x; if (jj < 0 || ii < 0 || jj >= C || ii >= C) continue; const k = K[jj * C + ii]; if (!Number.isNaN(k)) v.push(k); }
		v.sort((x, y) => x - y);
		const lum = 255 - (ca[0][p] + ca[1][p] + ca[2][p]) / 3;
		if (Math.abs(K[p] - v[v.length >> 1]) * lum > SALTO) div++;
	}
	/* tutte e due piatte (un colore solo): decidono i colori. Una sola piatta: non e' lo stesso disegno */
	return { forma: piattaA && piattaB ? null : piattaA || piattaB ? 0 : best, colore: div / Math.max(1, tot) };
}

/**
 * IL BORDO: una striscia di uno o due millimetri pesa troppo poco sul pezzo intero perche' il controllo dei colori la
 * veda (bordo nero diventato verde scuro, 16/12/2026). Si cammina lungo il taglio, poco dentro, e si confronta il colore
 * punto per punto. Restituisce la quota di contorno con un altro colore.
 */
function bordoDiverso(e: HTMLCanvasElement, p: HTMLCanvasElement, cut: { x: number; y: number; w: number }, pathD: string, cutW: number): number {
	const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', pathD);
	const L = path.getTotalLength(); if (!(L > 0)) return 0;
	const dentro = new Path2D(pathD), test = document.createElement('canvas').getContext('2d')!;
	const ppm = cut.w / cutW, sx = p.width / e.width, sy = p.height / e.height;
	const de = e.getContext('2d')!.getImageData(0, 0, e.width, e.height).data, dp = p.getContext('2d')!.getImageData(0, 0, p.width, p.height).data;
	/* media di un quadratino di ~0,3 mm */
	const colore = (d: Uint8ClampedArray, W: number, H: number, x: number, y: number, r: number) => {
		let n = 0; const o = [0, 0, 0];
		for (let j = Math.max(0, Math.round(y - r)); j <= Math.min(H - 1, Math.round(y + r)); j++) for (let i = Math.max(0, Math.round(x - r)); i <= Math.min(W - 1, Math.round(x + r)); i++) { const q = (j * W + i) * 4; o[0] += d[q]; o[1] += d[q + 1]; o[2] += d[q + 2]; n++; }
		return o.map((v) => v / Math.max(1, n));
	};
	const raggio = Math.max(0.5, 0.15 * ppm), PUNTI = 300;
	let tot = 0, div = 0;
	for (let i = 0; i < PUNTI; i++) {
		const a = path.getPointAtLength((L * i) / PUNTI), b = path.getPointAtLength((L * i) / PUNTI + L / 2000), l = Math.hypot(b.x - a.x, b.y - a.y);
		if (!l) continue;
		let nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l;
		if (!test.isPointInPath(dentro, a.x + nx * 0.9, a.y + ny * 0.9)) { nx = -nx; ny = -ny; }
		let meglio = 999;
		for (const q of [0.9, 1.1, 1.3]) {
			const X = cut.x + (a.x + nx * q) * ppm, Y = cut.y + (a.y + ny * q) * ppm, u = colore(de, e.width, e.height, X, Y, raggio);
			for (const t of [-0.25, 0, 0.25]) meglio = Math.min(meglio, riflesso(u, colore(dp, p.width, p.height, (X + nx * t * ppm) * sx, (Y + ny * t * ppm) * sy, raggio * sx)).resto);
		}
		tot++; if (meglio > SCARTO) div++;
	}
	return tot ? div / tot : 0;
}

/**
 * null = non confrontabile (manca l'immagine, o la prova e' impaginata in un altro modo). Con `stessaVista` la prova e'
 * uscita di sicuro dal motore: se le proporzioni non tornano non e' un'altra impaginazione, e' un'altra sagoma (SP00708).
 */
export async function confrontaProva(ist: Istantanea, prova: Blob, stessaVista = false): Promise<Voti | null> {
	if (!ist.png) return null;
	const [e, p] = await Promise.all([fetch(ist.png).then((r) => r.blob()).then(disegno), disegno(prova)]);
	if (Math.abs(e.width / e.height - p.width / p.height) > 0.03) return stessaVista && ist.cut ? { forma: 0, colore: 1 } : null;
	/* senza il riquadro del taglio (foglio di etichette) si confronta l'immagine intera */
	const q = ist.cut ? 0.03 : 0, c = ist.cut ?? { x: 0, y: 0, w: e.width, h: e.height }, sx = p.width / e.width, sy = p.height / e.height;
	const bx = c.x + c.w * q, by = c.y + c.h * q, bw = c.w * (1 - 2 * q), bh = c.h * (1 - 2 * q);
	const v = voti(celle(e, bx, by, bw, bh), celle(p, bx * sx, by * sy, bw * sx, bh * sy), !!ist.cut && (ist.shape === 'circle' || ist.shape === 'ellipse'));
	if (ist.cut && ist.pathD && ist.cutW) v.bordo = bordoDiverso(e, p, ist.cut, ist.pathD, ist.cutW);
	return v;
}

/** due riquadri disegnati da chi chiama (i design di un foglio): ognuno riempie un quadrato di lato `lato` */
export function confrontaZona(a: (g: CanvasRenderingContext2D, lato: number) => void, b: (g: CanvasRenderingContext2D, lato: number) => void): Voti {
	const fai = (f: typeof a) => {
		const L = N * 3, c = document.createElement('canvas'); c.width = L; c.height = L;
		const g = c.getContext('2d', { willReadFrequently: true })!;
		g.fillStyle = '#fff'; g.fillRect(0, 0, L, L); f(g, L);
		return celle(c, 0, 0, L, L);
	};
	return voti(fai(a), fai(b), false);
}

/** distanza massima (mm) fra due tracciati di taglio. Sotto TAGLIO_UGUALE e' lo stesso taglio: il contorno ricalcolato
    balla di qualche centesimo di millimetro, meno della lama */
export const TAGLIO_UGUALE = 0.15;
/** la tolleranza cresce un poco con il pezzo: su 340 mm mezzo millimetro non si vede e non si sente */
export const tagliUguali = (mm: number, lato: number) => mm <= Math.max(TAGLIO_UGUALE, lato * 0.002);
export function distanzaTracciati(a?: string | null, b?: string | null): number {
	if (!a || !b) return Infinity;
	if (a === b) return 0;
	const punti = (d: string, n: number) => {
		const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
		p.setAttribute('d', d);
		const L = p.getTotalLength(), o: [number, number][] = [];
		for (let i = 0; i < n; i++) { const q = p.getPointAtLength((L * i) / n); o.push([q.x, q.y]); }
		return { L, o };
	};
	const A = punti(a, 1500), B = punti(b, 1500);
	if (!(A.L > 0) || !(B.L > 0)) return Infinity;
	/* distanza punto-segmento: i punti campionati distano fra loro piu' della tolleranza */
	const lontano = (p: [number, number][], q: [number, number][]) => {
		let peggio = 0;
		for (let i = 0; i < p.length; i += 4) {
			const [x, y] = p[i]; let m = Infinity;
			for (let k = 0; k < q.length; k++) {
				const [x1, y1] = q[k], [x2, y2] = q[(k + 1) % q.length], dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy;
				const t = l > 0 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l)) : 0;
				const d = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2; if (d < m) m = d;
			}
			if (m > peggio) peggio = m;
		}
		return Math.sqrt(peggio);
	};
	return Math.max(lontano(A.o, B.o), lontano(B.o, A.o));
}

export interface Spinta { k: number; dx: number; dy: number }
/**
 * Di quanto (scala attorno al centro del taglio, mm in x e y) va mosso il disegno del motore perche' cada esattamente su
 * quello della prova. Serve ai sagomati ordinati prima del 16/12/2026, che non hanno la posizione salvata: ripreso il
 * taglio approvato, il disegno poteva restare spostato di mezzo millimetro. null = non si capisce, o e' gia' a posto.
 */
export async function allineaDisegno(ist: Istantanea, prova: Blob): Promise<Spinta | null> {
	if (!ist.png || !ist.cut || !ist.pathD || !ist.cutW) return null;
	const [e, p] = await Promise.all([fetch(ist.png).then((r) => r.blob()).then(disegno), disegno(prova)]);
	if (Math.abs(e.width / e.height - p.width / p.height) > 0.03) return null;
	const cut = ist.cut, sx = p.width / e.width, sy = p.height / e.height, M = 420 / Math.max(cut.w, cut.h);
	const W = Math.round(cut.w * M), H = Math.round(cut.h * M), q = W / ist.cutW; /* punti per mm */
	const grigi = (c: HTMLCanvasElement, fx: number, fy: number) => {
		const t = document.createElement('canvas'); t.width = W; t.height = H;
		const g = t.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high';
		g.drawImage(c, cut.x * fx, cut.y * fy, cut.w * fx, cut.h * fy, 0, 0, W, H);
		const d = g.getImageData(0, 0, W, H).data, o = new Float32Array(W * H);
		for (let i = 0; i < o.length; i++) o[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
		return o;
	};
	const A = grigi(e, 1, 1), B = grigi(p, sx, sy);
	/* solo l'interno del taglio: il tratteggio sul contorno sta fermo e falserebbe la misura */
	const m = document.createElement('canvas'); m.width = W; m.height = H;
	const g = m.getContext('2d', { willReadFrequently: true })!, traccia = new Path2D(ist.pathD);
	g.scale(q, q); g.fillStyle = '#fff'; g.fill(traccia); g.globalCompositeOperation = 'destination-out'; g.lineWidth = 2.6; g.stroke(traccia);
	const dm = g.getImageData(0, 0, W, H).data;
	/* bordi del disegno (gradiente): i riflessi sono sfumati e non contano */
	const bordi = (a: Float32Array) => { const o = new Float32Array(W * H); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; o[i] = Math.min(60, Math.hypot(a[i + 1] - a[i - 1], a[i + W] - a[i - W])); } return o; };
	const GA = bordi(A), GB = bordi(B), punti: number[] = [];
	for (let y = 3; y < H - 3; y += 2) for (let x = 3; x < W - 3; x++) if (dm[(y * W + x) * 4 + 3] > 200) punti.push(y * W + x);
	if (punti.length < 500) return null;
	const cx = W / 2, cy = H / 2;
	const punteggio = (k: number, dx: number, dy: number) => {
		let n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
		for (const i of punti) {
			const x = (i % W) - cx, y = ((i / W) | 0) - cy, u = (x - dx) / k + cx, v = (y - dy) / k + cy, iu = Math.floor(u), iv = Math.floor(v);
			if (iu < 1 || iv < 1 || iu >= W - 2 || iv >= H - 2) continue;
			const fu = u - iu, fv = v - iv, j = iv * W + iu;
			const a = (GA[j] * (1 - fu) + GA[j + 1] * fu) * (1 - fv) + (GA[j + W] * (1 - fu) + GA[j + W + 1] * fu) * fv, b = GB[i];
			n++; sa += a; sb += b; aa += a * a; bb += b * b; ab += a * b;
		}
		const va = aa - (sa * sa) / n, vb = bb - (sb * sb) / n;
		return va > 0 && vb > 0 ? (ab - (sa * sb) / n) / Math.sqrt(va * vb) : -1;
	};
	let k = 1, dx = 0, dy = 0; const c0 = punteggio(1, 0, 0); let best = c0;
	/* prima una griglia larga (fino a 1,5 mm), poi passi sempre piu' fini su scala e posizione insieme */
	const R = Math.ceil(1.5 * q); for (const kk of [0.985, 1, 1.015]) for (let y = -R; y <= R; y += 2) for (let x = -R; x <= R; x += 2) { const s = punteggio(kk, x, y); if (s > best) { best = s; k = kk; dx = x; dy = y; } }
	for (let passo = 1.5; passo > 0.1; passo /= 2) for (let giro = 0; giro < 6; giro++) {
		let mosso = false;
		for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const s = punteggio(k + (a * passo * 2) / Math.max(W, H), dx + b * passo, dy + c * passo); if (s > best + 1e-5) { best = s; k += (a * passo * 2) / Math.max(W, H); dx += b * passo; dy += c * passo; mosso = true; } }
		if (!mosso) break;
	}
	if (best < 0.5 || best - c0 < 0.01) return null;
	return { k, dx: dx / q, dy: dy / q };
}
