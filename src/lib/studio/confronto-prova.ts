/* LA GRAFICA RIAPERTA E' QUELLA APPROVATA? (SP00773, 16/12/2026)
   Lo Studio diceva "identico" guardando solo il tracciato di taglio: su un tondo il tracciato e' sempre lo stesso
   cerchio, anche con la grafica ingrandita fuori dal taglio. Qui si confronta il DISEGNO: l'istantanea del motore e
   la prova approvata escono dalla stessa vista, quindi si sovrappongono. Si guardano le forme (immagine meno la sua
   sfocatura), non i colori: finitura, velo opaco e riflessi cambiano da una versione all'altra del motore.
   Risultato: correlazione da -1 a 1. Su 57 ordini veri: stessa grafica sopra 0,9, grafica spostata o ingrandita
   sotto 0,75 (spesso vicino a 0). */
export const PROVA_UGUALE = 0.85;

export interface Istantanea { png: string | null; cut?: { x: number; y: number; w: number; h: number } | null; shape?: string | null }

const N = 128;

async function disegno(src: Blob): Promise<HTMLCanvasElement> {
	const im = await createImageBitmap(src);
	const c = document.createElement('canvas');
	c.width = im.width; c.height = im.height;
	const g = c.getContext('2d')!;
	g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
	g.drawImage(im, 0, 0);
	return c;
}

/** luminosita' del riquadro, NxN, media vera dei pixel */
function grigi(c: HTMLCanvasElement, x: number, y: number, w: number, h: number): Float32Array {
	const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
	const iw = Math.max(1, Math.min(c.width - x0, Math.round(w))), ih = Math.max(1, Math.min(c.height - y0, Math.round(h)));
	const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(x0, y0, iw, ih).data;
	const out = new Float32Array(N * N), cnt = new Float32Array(N * N);
	/* immagini piu' piccole di N: si legge il pixel piu' vicino; piu' grandi: media di quelli che cadono nella cella */
	if (iw < N || ih < N) {
		for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
			const p = (Math.min(ih - 1, Math.floor(((j + 0.5) / N) * ih)) * iw + Math.min(iw - 1, Math.floor(((i + 0.5) / N) * iw))) * 4;
			out[j * N + i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
		}
		return out;
	}
	for (let j = 0; j < ih; j++) { const r = Math.floor((j / ih) * N) * N;
		for (let i = 0; i < iw; i++) { const p = (j * iw + i) * 4, k = r + Math.floor((i / iw) * N);
			out[k] += 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]; cnt[k]++; } }
	for (let k = 0; k < out.length; k++) out[k] /= cnt[k] || 1;
	return out;
}

function media(a: Float32Array, r: number): Float32Array {
	let cur = a;
	for (let giro = 0; giro < 2; giro++) for (const oriz of [true, false]) {
		const o = new Float32Array(N * N);
		for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
			let s = 0, n = 0;
			for (let t = -r; t <= r; t++) { const x = oriz ? i + t : i, y = oriz ? j : j + t; if (x < 0 || y < 0 || x >= N || y >= N) continue; s += cur[y * N + x]; n++; }
			o[j * N + i] = s / n;
		}
		cur = o;
	}
	return cur;
}
const forme = (a: Float32Array) => { const f = media(a, 1), l = media(a, 8); return f.map((v, i) => v - l[i]); };

/** null = non confrontabile (manca l'immagine, o e' impaginata in un altro modo) */
export async function confrontaProva(ist: Istantanea, prova: Blob): Promise<number | null> {
	if (!ist.png || !ist.cut) return null;
	const [e, p] = await Promise.all([fetch(ist.png).then((r) => r.blob()).then(disegno), disegno(prova)]);
	if (Math.abs(e.width / e.height - p.width / p.height) > 0.03) return null;
	const q = 0.06, c = ist.cut, sx = p.width / e.width, sy = p.height / e.height;
	const bx = c.x + c.w * q, by = c.y + c.h * q, bw = c.w * (1 - 2 * q), bh = c.h * (1 - 2 * q);
	const a = forme(grigi(e, bx, by, bw, bh)), b = forme(grigi(p, bx * sx, by * sy, bw * sx, bh * sy));
	const tondo = ist.shape === 'circle' || ist.shape === 'ellipse';
	let best = -1;
	for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
		let n = 0, ma = 0, mb = 0, aa = 0, bb = 0, ab = 0;
		for (let j = 2; j < N - 2; j++) for (let i = 2; i < N - 2; i++) {
			if (tondo && ((i - N / 2) / (N / 2)) ** 2 + ((j - N / 2) / (N / 2)) ** 2 > 0.9) continue;
			const u = a[(j + dy) * N + i + dx], v = b[j * N + i];
			n++; ma += u; mb += v; aa += u * u; bb += v * v; ab += u * v;
		}
		const va = aa - (ma * ma) / n, vb = bb - (mb * mb) / n;
		/* una delle due e' tutta piatta: non c'e' niente da confrontare */
		if (va < n * 0.5 || vb < n * 0.5) return null;
		best = Math.max(best, (ab - (ma * mb) / n) / Math.sqrt(va * vb));
	}
	return best;
}
