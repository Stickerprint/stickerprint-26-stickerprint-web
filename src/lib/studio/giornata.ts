/**
 * Stickerprint Studio — STAMPE DEL GIORNO (Mattia, 17/12/2026).
 *
 * Ogni mattina gli ordini da spedire nei prossimi giorni si dividono per TIPOLOGIA DI STAMPA (stesso materiale e stessa
 * laminazione = stessa bobina, stessa macchina, una passata sola) e ogni tipologia diventa un PDF unico: una pagina per
 * striscia, con piu' ordini montati insieme, e un file di taglio per striscia.
 *
 * Le regole dei fogli e degli stacchi sono quelle dello Studio (layout.ts). Qui c'e' solo: a quale gruppo va un pezzo, quanti
 * fogli servono, e come si dispongono ordini diversi sulla stessa striscia. Modulo puro: niente pagina, niente database.
 */
import { A4, A4_TOL, STRIP_OVERHEAD, type Frame, type Placement, type SheetRules, type Strip } from './layout';

/* ------------------------------------------------------------------ gruppi */

export interface Tipo { prodotto: string; materiale: string; finitura: string | null; base: boolean; cavallotto?: boolean }
export interface Gruppo {
	/** stessa chiave = stesso PDF */
	key: string;
	/** la cartella: dentro possono starci piu' PDF (es. resinati su materiali diversi) */
	cartella: string;
	titolo: string;
}

const MAT: Record<string, string> = { super: 'Super adesivo', olografico: 'Olografico', glitterato: 'Glitter', trasparente: 'Trasparente', argento: 'Argento', oro: 'Oro' };
export const laminazione = (f: string | null) => (/opac/i.test(f ?? '') ? 'Laminazione opaca' : /lucid|gloss/i.test(f ?? '') ? 'Laminazione lucida' : 'Senza laminazione');

/** a quale cartella e a quale PDF va un pezzo. Il bianco e' il materiale di tutti i giorni: non si scrive */
export function gruppoDi(t: Tipo): Gruppo {
	const mat = t.materiale === 'bianco' ? '' : (MAT[t.materiale] ?? t.materiale ?? 'Materiale da indicare');
	const conBase = mat && t.base ? `${mat} con base di bianco` : mat;
	const g = (cartella: string, titolo = cartella): Gruppo => ({ key: titolo.toLowerCase(), cartella, titolo });
	if (t.cavallotto) return g('Cavallotti kit');
	/* resinati e rilievo non si laminano: una cartella sola, un PDF per materiale (la bobina e' un'altra) */
	if (t.prodotto === 'adesivi-resinati') return g('Resinati', `Resinati ${conBase || 'bianco'}`);
	if (t.prodotto === 'adesivi-rilievo') return g('Rilievo', `Rilievo ${conBase || 'bianco'}`);
	if (t.prodotto === 'vetrofanie') return g('Vetrofanie');
	return g(conBase ? `${conBase} - ${laminazione(t.finitura).toLowerCase()}` : laminazione(t.finitura));
}

/* ------------------------------------------------------------------ fogli */

export interface FoglioScelto { cols: number; rows: number; n: number; rot: boolean; w: number; h: number; quanti: number; pieces: Placement[] }

/**
 * Il foglio di un ordine a fogli: TUTTI UGUALI nello stesso lavoro, circa A4, colonne che dividono la testa della
 * resinatrice. Quando basta un foglio solo si fa grande quanto serve (15 etichette non riempiono un A4).
 */
export function fogliPossibili(cutW: number, cutH: number, qty: number, rules: SheetRules, larghezza = 659): FoglioScelto[] {
	const s1 = A4[0] * (1 + A4_TOL), l1 = A4[1] * (1 + A4_TOL), s0 = A4[0] * (1 - A4_TOL), l0 = A4[1] * (1 - A4_TOL);
	type C = FoglioScelto & { testa: boolean; a4: boolean };
	const cands: C[] = [];
	for (const rot of [false, true]) {
		const pw = rot ? cutH : cutW, ph = rot ? cutW : cutH;
		for (let cols = 1; cols * pw <= l1; cols++)
			for (let rows = 1; rows * ph <= l1; rows++) {
				const w = cols * pw + (cols - 1) * rules.gap + 2 * rules.margin, h = rows * ph + (rows - 1) * rules.gap + 2 * rules.margin;
				const s = Math.min(w, h), l = Math.max(w, h);
				if (s > s1 || l > l1) continue;
				const n = cols * rows, pieces: Placement[] = [];
				for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) pieces.push({ x: rules.margin + c * (pw + rules.gap), y: rules.margin + r * (ph + rules.gap), rot });
				cands.push({ cols, rows, n, rot, w, h, quanti: Math.ceil(qty / n), pieces, testa: !rules.testa || rules.testa % cols === 0, a4: s >= s0 && l >= l0 });
			}
	}
	if (!cands.length) return [];
	const conTesta = cands.filter((c) => c.testa), giusti = conTesta.length ? conTesta : cands;
	/* piu' di un foglio: circa A4, se esiste; un foglio solo: piccolo quanto basta */
	const a4 = giusti.filter((c) => c.a4);
	const pool = giusti.filter((c) => c.quanti === 1 || !a4.length || c.a4);
	/* quanta bobina costa: i fogli si affiancano sulla larghezza della striscia, quella che avanza di lato e' persa */
	const costo = (c: C) => Math.min(...[[c.w, c.h], [c.h, c.w]].map(([w, h]) => { const n = Math.max(1, Math.floor((larghezza + 10) / (w + 10))); return c.quanti * (h + 10) * (c.quanti >= n ? larghezza / n : w + 10); }));
	pool.sort((a, b) => costo(a) - costo(b) || a.quanti - b.quanti || a.w + a.h - (b.w + b.h));
	/* poche scelte, ma diverse fra loro: quale conviene lo decide il montaggio, che vede anche gli altri ordini */
	const out: C[] = [];
	for (const c of pool) {
		if (out.length >= 8) break;
		if (costo(c) > costo(pool[0]) * 1.25) break;
		if (!out.some((x) => x.quanti === c.quanti && Math.abs(Math.min(x.w, x.h) - Math.min(c.w, c.h)) < 2 && Math.abs(Math.max(x.w, x.h) - Math.max(c.w, c.h)) < 2)) out.push(c);
	}
	return out;
}
export const scegliFoglio = (cutW: number, cutH: number, qty: number, rules: SheetRules): FoglioScelto | null => fogliPossibili(cutW, cutH, qty, rules)[0] ?? null;

/* ------------------------------------------------------------------ montaggio di tanti ordini */

/** un ordine da montare: il suo pezzo (o il suo foglio) e quanti ne servono */
export interface Unita {
	w: number; h: number; qty: number;
	/** stacco fra i pezzi dello stesso ordine */
	gap: number;
	/** altri modi di fare lo stesso ordine (un foglio di forma diversa): il montaggio sceglie quello che consuma meno */
	alt?: { w: number; h: number; qty: number }[];
}
/** un gruppo di pezzi uguali messi in griglia sulla striscia */
export interface BloccoG { u: number; x: number; y: number; w: number; h: number; posti: Placement[] }
export interface StrisciaG { w: number; h: number; blocchi: BloccoG[] }
/** `scelte` = per ogni ordine, quale alternativa ha vinto (-1 = quella di partenza) */
export interface GiornataMontata { strisce: StrisciaG[]; scelte: number[] }

interface Libero { x: number; y: number; w: number; h: number }
const EPS = 1e-6;
const stanno = (spazio: number, lato: number, gap: number) => (lato > spazio + EPS ? 0 : Math.floor((spazio + gap + EPS) / (lato + gap)));

interface Pagina { liberi: Libero[]; blocchi: BloccoG[]; usata: number }

/** quanti pezzi di `u` si mettono in quello spazio: il blocco che li tiene tutti sprecando meno, oppure le file piene */
function blocco(u: Unita, n: number, l: Libero): { cols: number; rows: number; rot: boolean; n: number; w: number; h: number } | null {
	let best: ReturnType<typeof blocco> = null, voto = Infinity;
	for (const rot of Math.abs(u.w - u.h) < 0.05 ? [false] : [false, true]) {
		const pw = rot ? u.h : u.w, ph = rot ? u.w : u.h;
		const C = Math.min(n, stanno(l.w, pw, u.gap)), R = stanno(l.h, ph, u.gap);
		if (!C || !R) continue;
		const prova = (cols: number, rows: number, k: number) => {
			const w = cols * pw + (cols - 1) * u.gap, h = rows * ph + (rows - 1) * u.gap;
			/* prima quanti pezzi restano fuori, poi lo spreco dentro il blocco e l'altezza */
			const v = (n - k) * 1e6 + (w * h - k * pw * ph) + h * 8;
			if (v < voto) { voto = v; best = { cols, rows, rot, n: k, w, h }; }
		};
		for (let cols = 1; cols <= C; cols++) prova(cols, Math.min(R, Math.ceil(n / cols)), Math.min(n, cols * Math.min(R, Math.ceil(n / cols))));
	}
	return best;
}

function posa(p: Pagina, i: number, u: Unita, k: number, gapB: number, b: NonNullable<ReturnType<typeof blocco>>, quale: number) {
	const l = p.liberi[i], pw = b.rot ? u.h : u.w, ph = b.rot ? u.w : u.h;
	const posti: Placement[] = [];
	for (let r = 0; r < b.rows; r++) for (let c = 0; c < b.cols && posti.length < b.n; c++) posti.push({ x: l.x + c * (pw + u.gap), y: l.y + r * (ph + u.gap), rot: b.rot });
	p.blocchi.push({ u: quale, x: l.x, y: l.y, w: b.w, h: b.h, posti });
	p.usata = Math.max(p.usata, l.y + b.h);
	const dx = l.w - b.w - gapB, dy = l.h - b.h - gapB;
	const nuovi: Libero[] = [];
	/* a destra alto quanto il blocco, sotto largo quanto lo spazio: si lavora per file, come sulla bobina */
	if (dx > 0) nuovi.push({ x: l.x + b.w + gapB, y: l.y, w: dx, h: k ? l.h : b.h });
	if (dy > 0) nuovi.push({ x: l.x, y: l.y + b.h + gapB, w: k ? b.w : l.w, h: dy });
	p.liberi.splice(i, 1, ...nuovi);
}

function monta(unita: Unita[], ordine: number[], W: number, H: number, gapB: number, taglio: number): Pagina[] | null {
	const pagine: Pagina[] = [];
	for (const q of ordine) {
		const u = unita[q];
		let n = u.qty;
		for (let giro = 0; n > 0; giro++) {
			if (giro > 4000) return null;
			/* uno spazio gia' aperto che lo tiene tutto: quello dove avanza meno */
			let meglio: { p: Pagina; i: number; b: NonNullable<ReturnType<typeof blocco>>; v: number } | null = null;
			for (const p of pagine) p.liberi.forEach((l, i) => {
				const b = blocco(u, n, l);
				if (!b || b.n < n) return;
				const alza = Math.max(0, l.y + b.h - p.usata);
				const v = alza * W * 1.2 + (l.w * l.h - b.w * b.h) * 0.05 + l.y;
				if (!meglio || v < meglio.v) meglio = { p, i, b, v };
			});
			const m = meglio as { p: Pagina; i: number; b: NonNullable<ReturnType<typeof blocco>> } | null;
			if (m) { posa(m.p, m.i, u, taglio, gapB, m.b, q); n -= m.b.n; continue; }
			const nuova: Pagina = { liberi: [{ x: 0, y: 0, w: W, h: H }], blocchi: [], usata: 0 };
			const b = blocco(u, n, nuova.liberi[0]);
			if (!b) return null;
			posa(nuova, 0, u, taglio, gapB, b, q);
			pagine.push(nuova);
			n -= b.n;
		}
	}
	return pagine;
}

export interface OpzioniG { pageW: number; maxH: number; frames: Frame[]; gapBlocchi: number }

/**
 * Monta tanti ordini su quante strisce servono, consumando meno bobina possibile (la larghezza e' fissa, conta l'altezza).
 * Si provano molti ordini di posa e si tiene il migliore: sempre gli stessi numeri, quindi lo stesso risultato a ogni giro.
 */
export function montaGiornata(unita: Unita[], o: OpzioniG): GiornataMontata | null {
	let best: GiornataMontata | null = null, costo = Infinity;
	let seme = 7;
	const caso = (n: number) => { seme = (seme * 16807) % 2147483647; return Math.floor((seme / 2147483647) * n); };
	const idx = unita.map((_, i) => i);
	const con = (scelte: number[]) => unita.map((u, i): Unita => (scelte[i] < 0 || !u.alt ? u : { ...u, ...u.alt[scelte[i]] }));
	const per = (us: Unita[], f: (u: Unita) => number) => [...idx].sort((a, b) => f(us[b]) - f(us[a]) || a - b);
	const prova = (us: Unita[], scelte: number[], ord: number[], f: Frame, taglio: number) => {
		const W = o.pageW - 2 * f.margin, p = monta(us, ord, W, o.maxH - 2 * f.marginY, o.gapBlocchi, taglio);
		if (!p) return false;
		const c = p.reduce((a, x) => a + x.usata + 2 * f.marginY + STRIP_OVERHEAD, 0);
		if (c >= costo - EPS) return false;
		costo = c;
		best = {
			scelte: [...scelte],
			strisce: p.map((x) => {
				/* centrato nella larghezza della striscia */
				const largo = Math.max(...x.blocchi.map((b) => b.x + b.w)), dx = f.margin + (W - largo) / 2, dy = f.marginY;
				return {
					w: o.pageW, h: Math.round((x.usata + 2 * f.marginY) * 10) / 10,
					blocchi: x.blocchi.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy, posti: b.posti.map((q) => ({ x: q.x + dx, y: q.y + dy, rot: q.rot })) }))
				};
			})
		};
		return true;
	};
	let scelte = idx.map(() => -1), ordine = idx;
	const giri = Math.max(60, Math.min(900, Math.round(9000 / Math.max(1, unita.length))));
	for (const f of o.frames) {
		const us = con(idx.map(() => -1));
		for (const ord of [idx, per(us, (u) => u.w * u.h * u.qty), per(us, (u) => Math.max(u.w, u.h)), per(us, (u) => Math.min(u.w, u.h)), per(us, (u) => u.w * u.h)])
			for (const taglio of [0, 1]) if (prova(us, idx.map(() => -1), ord, f, taglio)) { scelte = idx.map(() => -1); ordine = ord; }
	}
	/* poi si parte dal migliore e si cambia poco per volta: l'ordine di posa, o la forma di un foglio */
	const conAlt = idx.filter((i) => unita[i].alt?.length);
	if (unita.length > 1 || conAlt.length)
		for (let g = 0; g < giri; g++) {
			const ord = [...ordine], sc = [...scelte];
			for (let k = 0; k < 1 + (g % 3); k++) { const a = caso(ord.length), [x] = ord.splice(a, 1); ord.splice(caso(ord.length + 1), 0, x); }
			if (conAlt.length && g % 4) for (let k = 0; k < 1 + (g % 2); k++) { const i = conAlt[caso(conAlt.length)]; sc[i] = caso(unita[i].alt!.length + 1) - 1; }
			if (prova(con(sc), sc, ord, o.frames[g % o.frames.length], caso(2))) { scelte = sc; ordine = ord; }
		}
	return best;
}

/** le etichette (o il foglio intero) al loro posto sulla striscia, piu' il bordo del foglio da tagliare passante */
export function apriFogli(b: BloccoG, f: { w: number; h: number; /** etichette dentro il foglio */ pieces: Placement[]; /** misura dell'etichetta */ cutW: number; cutH: number; pathD?: string }): { pieces: Placement[]; sheets: NonNullable<Strip['sheets']> } {
	const pieces: Placement[] = [], sheets: NonNullable<Strip['sheets']> = [];
	for (const s of b.posti) {
		sheets.push({ x: s.x, y: s.y, w: s.rot ? f.h : f.w, h: s.rot ? f.w : f.h, rot: s.rot, pathD: f.pathD });
		for (const p of f.pieces) {
			const ph = p.rot ? f.cutW : f.cutH;
			/* foglio girato di 90 gradi in senso orario: (x, y) -> (H_foglio - y - ph, x), come layoutSheets */
			pieces.push(s.rot ? { x: s.x + (f.h - p.y - ph), y: s.y + p.x, rot: !p.rot } : { x: s.x + p.x, y: s.y + p.y, rot: p.rot });
		}
	}
	return { pieces, sheets };
}
