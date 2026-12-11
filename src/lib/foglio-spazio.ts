/**
 * Spazio degli adesivi sui fogli composti (Mattia, 11/12/2026, ordine SP00762):
 * - ogni sagoma di taglio resta ad almeno MARGINE_FOGLIO mm dal bordo del foglio;
 * - due sagome non si toccano mai: fra l'una e l'altra restano almeno `stacco` mm.
 *
 * Le sagome si leggono come maschere (bitmap a `res` px/mm) centrate sul centro dell'adesivo,
 * gia' ruotate: dal tracciato di taglio quando c'e' (esatto), altrimenti dall'alfa del PNG.
 * Lo usano il configuratore dei fogli (SheetBuilder: non lascia mettere un adesivo dove non va)
 * e lo Studio (ordini vecchi: sposta chi si sovrappone e allarga il foglio).
 * Solo nel browser (canvas).
 */

/** distanza minima fra la sagoma di taglio e il bordo del foglio (mm) */
export const MARGINE_FOGLIO = 5;

export interface Maschera {
	/** px per mm */
	res: number;
	/** origine della bitmap rispetto al centro dell'adesivo (mm) */
	ox: number;
	oy: number;
	W: number;
	H: number;
	bits: Uint8Array;
	/** estremi della sagoma rispetto al centro (mm) */
	minX: number;
	maxX: number;
	minY: number;
	maxY: number;
	/** punti del contorno (mm, rispetto al centro) */
	bordo: Float32Array;
}

function daCanvas(c: HTMLCanvasElement, res: number, ox: number, oy: number): Maschera | null {
	const g = c.getContext('2d', { willReadFrequently: true });
	if (!g) return null;
	const W = c.width, H = c.height, d = g.getImageData(0, 0, W, H).data;
	const bits = new Uint8Array(W * H);
	let x0 = W, y0 = H, x1 = -1, y1 = -1;
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 64) { bits[y * W + x] = 1; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
	if (x1 < 0) return null;
	const b: number[] = [];
	for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
		const i = y * W + x;
		if (!bits[i]) continue;
		if (x === 0 || y === 0 || x === W - 1 || y === H - 1 || !bits[i - 1] || !bits[i + 1] || !bits[i - W] || !bits[i + W]) b.push(ox + (x + 0.5) / res, oy + (y + 0.5) / res);
	}
	return { res, ox, oy, W, H, bits, minX: ox + x0 / res, maxX: ox + (x1 + 1) / res, minY: oy + y0 / res, maxY: oy + (y1 + 1) / res, bordo: Float32Array.from(b) };
}

function tela(w: number, h: number, rot: number, res: number, allarga: number) {
	const r = (rot * Math.PI) / 180, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
	const bw = w * c + h * s + 2 * allarga + 2, bh = w * s + h * c + 2 * allarga + 2;
	const cv = document.createElement('canvas');
	cv.width = Math.max(1, Math.ceil(bw * res)); cv.height = Math.max(1, Math.ceil(bh * res));
	const g = cv.getContext('2d', { willReadFrequently: true });
	if (!g) return null;
	/* centro dell'adesivo al centro della tela, in mm, ruotato in senso orario come sul foglio */
	g.setTransform(res, 0, 0, res, cv.width / 2, cv.height / 2);
	g.rotate(r);
	return { cv, g, ox: -cv.width / 2 / res, oy: -cv.height / 2 / res };
}

/** maschera dal tracciato di taglio (mm nel riquadro w×h), allargata di `allarga` mm tutto attorno */
export function mascheraTracciato(pathD: string, w: number, h: number, rot: number, res = 2, allarga = 0): Maschera | null {
	const t = tela(w, h, rot, res, allarga);
	if (!t) return null;
	const { cv, g, ox, oy } = t;
	g.translate(-w / 2, -h / 2);
	let p: Path2D;
	try { p = new Path2D(pathD); } catch { return null; }
	g.fillStyle = '#000'; g.fill(p);
	if (allarga > 0) { g.lineWidth = 2 * allarga; g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = '#000'; g.stroke(p); }
	return daCanvas(cv, res, ox, oy);
}

/** maschera dall'alfa dell'immagine dell'adesivo (w×h mm), allargata di `allarga` mm: quando il tracciato non c'e' ancora */
export function mascheraImmagine(img: CanvasImageSource, w: number, h: number, rot: number, res = 2, allarga = 0): Maschera | null {
	const t = tela(w, h, rot, res, allarga);
	if (!t) return null;
	const { cv, g, ox, oy } = t;
	const passi = allarga > 0 ? 16 : 1;
	for (let k = 0; k < passi; k++) {
		const a = (k / passi) * 2 * Math.PI, dx = allarga > 0 ? Math.cos(a) * allarga : 0, dy = allarga > 0 ? Math.sin(a) * allarga : 0;
		g.drawImage(img, -w / 2 + dx, -h / 2 + dy, w, h);
	}
	if (allarga > 0) g.drawImage(img, -w / 2, -h / 2, w, h);
	return daCanvas(cv, res, ox, oy);
}

/** la sagoma `m` messa in (x, y) tocca la sagoma allargata `ma` messa in (xa, ya)? */
export function tocca(ma: Maschera, xa: number, ya: number, m: Maschera, x: number, y: number): boolean {
	if (x + m.maxX <= xa + ma.minX || x + m.minX >= xa + ma.maxX || y + m.maxY <= ya + ma.minY || y + m.minY >= ya + ma.maxY) return false;
	const res = ma.res, dx = x - xa - ma.ox, dy = y - ya - ma.oy;
	const dentro = (px: number, py: number) => {
		const i = Math.floor((px + dx) * res), j = Math.floor((py + dy) * res);
		return i >= 0 && j >= 0 && i < ma.W && j < ma.H && ma.bits[j * ma.W + i] === 1;
	};
	const b = m.bordo;
	for (let k = 0; k < b.length; k += 2) if (dentro(b[k], b[k + 1])) return true;
	/* sagoma tutta dentro l'altra: il bordo non tocca, il centro si' */
	if (dentro((m.minX + m.maxX) / 2, (m.minY + m.maxY) / 2)) return true;
	/* l'altra tutta dentro questa: il suo centro cade nella sagoma */
	const cx = xa + (ma.minX + ma.maxX) / 2 - x - m.ox, cy = ya + (ma.minY + ma.maxY) / 2 - y - m.oy;
	const i = Math.floor(cx * m.res), j = Math.floor(cy * m.res);
	return i >= 0 && j >= 0 && i < m.W && j < m.H && m.bits[j * m.W + i] === 1;
}

/** la sagoma in (x, y) sta ad almeno `margine` mm dal bordo del foglio W×H? */
export function dentroFoglio(m: Maschera, x: number, y: number, W: number, H: number, margine = MARGINE_FOGLIO): boolean {
	const e = 0.01;
	return x + m.minX >= margine - e && y + m.minY >= margine - e && x + m.maxX <= W - margine + e && y + m.maxY <= H - margine + e;
}

/** posizioni da provare attorno a (x, y), dalla piu' vicina: spirale a passi di `passo` mm fino a `raggio` */
export function* attorno(x: number, y: number, raggio: number, passo = 1.5): Generator<[number, number]> {
	yield [x, y];
	for (let r = passo; r <= raggio; r += passo) {
		const n = Math.max(8, Math.round((2 * Math.PI * r) / passo));
		for (let k = 0; k < n; k++) { const a = (k / n) * 2 * Math.PI; yield [x + Math.cos(a) * r, y + Math.sin(a) * r]; }
	}
}

export interface TaglioFoglio { d: string; w: number; h: number; x: number; y: number; rot: number }

/**
 * Ordini gia' fatti (Studio): le sagome che si sovrappongono si allontanano (si sposta la piu'
 * piccola, il meno possibile), poi il foglio si allarga dove una sagoma arriva a meno di
 * `margine` mm dal bordo. Le grafiche non cambiano misura.
 */
export function sistemaFoglio(W: number, H: number, tagli: TaglioFoglio[], opz: { margine?: number; stacco?: number } = {}) {
	const margine = opz.margine ?? MARGINE_FOGLIO, stacco = opz.stacco ?? 1, res = 4;
	const m = tagli.map((t) => mascheraTracciato(t.d, t.w, t.h, t.rot, res, 0));
	const ma = tagli.map((t) => mascheraTracciato(t.d, t.w, t.h, t.rot, res, stacco));
	const pos = tagli.map((t) => ({ x: t.x, y: t.y }));
	const area = (i: number) => m[i]?.bits.reduce((q, v) => q + v, 0) ?? 0;
	const libero = (i: number, x: number, y: number) => {
		const mi = m[i]; if (!mi) return true;
		for (let j = 0; j < tagli.length; j++) { const mj = ma[j]; if (j === i || !mj) continue; if (tocca(mj, pos[j].x, pos[j].y, mi, x, y)) return false; }
		return true;
	};
	const spostati = new Set<number>();
	/* dal piu' piccolo: si sposta lui, il piu' vicino possibile al posto scelto dal cliente */
	const ordine = tagli.map((_, i) => i).sort((a, b) => area(a) - area(b));
	for (let giro = 0; giro < 3; giro++) {
		let fatto = false;
		for (const i of ordine) {
			if (libero(i, pos[i].x, pos[i].y)) continue;
			for (const [x, y] of attorno(pos[i].x, pos[i].y, 60, 0.5)) if (libero(i, x, y)) { pos[i] = { x, y }; spostati.add(i); fatto = true; break; }
		}
		if (!fatto) break;
	}
	const sovrapposti = ordine.filter((i) => !libero(i, pos[i].x, pos[i].y)).length;
	/* il foglio si allarga dove serve: ogni sagoma ad almeno `margine` mm dal bordo */
	let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
	m.forEach((mi, i) => { if (!mi) return; minX = Math.min(minX, pos[i].x + mi.minX); minY = Math.min(minY, pos[i].y + mi.minY); maxX = Math.max(maxX, pos[i].x + mi.maxX); maxY = Math.max(maxY, pos[i].y + mi.maxY); });
	const su = (v: number) => (v > 0.05 ? Math.ceil(v * 2) / 2 : 0);
	const l = Number.isFinite(minX) ? su(margine - minX) : 0, t = Number.isFinite(minY) ? su(margine - minY) : 0;
	const r = Number.isFinite(maxX) ? su(maxX - (W - margine)) : 0, b = Number.isFinite(maxY) ? su(maxY - (H - margine)) : 0;
	return {
		w: W + l + r, h: H + t + b, allargato: { l, t, r, b },
		pos: pos.map((p) => ({ x: p.x + l, y: p.y + t })),
		spostati: spostati.size, sovrapposti,
		cambiato: spostati.size > 0 || l + t + r + b > 0
	};
}
