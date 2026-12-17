/**
 * Stickerprint Studio — SCHEDA DI LAVORAZIONE (Mattia, 17/12/2026): un PDF per cartella delle stampe del giorno, "come se
 * fosse uno schermo della dashboard": anteprima grande, quantita', numero d'ordine, dati del cliente. In fondo la mappa
 * delle strisce, per sapere di chi sono i pezzi quando si tagliano tanti ordini insieme.
 */
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';

export interface VoceScheda {
	/** numero sulla mappa delle strisce; assente se la voce non e' montata */
	n?: number;
	ordine: string;
	cliente: string;
	/** azienda, indirizzo, telefono, email: una riga per voce */
	contatti: string[];
	/** righe del lavoro (prodotto, misura, sagoma, materiale, laminazione) */
	lavoro: string[];
	pezzi: number;
	/** quanti se ne stampano (scarti compresi) e dove */
	stampati?: string;
	parte: string;
	urgente?: boolean;
	express?: boolean;
	note?: string[];
	/** PNG o JPEG dell'anteprima approvata */
	anteprima?: Uint8Array | null;
	colore?: [number, number, number];
}
export interface MappaStriscia {
	titolo: string; w: number; h: number;
	pezzi: { x: number; y: number; w: number; h: number; rot: boolean; img: number }[];
	fogli: { x: number; y: number; w: number; h: number }[];
	blocchi: { x: number; y: number; w: number; h: number; n: number }[];
}
export interface Scheda { titolo: string; data: string; sotto: string; voci: VoceScheda[]; strisce?: MappaStriscia[]; /** grafiche piccole per la mappa */ grafiche?: (Uint8Array | null)[]; avviso?: string }

const A4W = 595.28, A4H = 841.89, M = 28;
const NERO = rgb(0.07, 0.09, 0.15), GRIGIO = rgb(0.42, 0.46, 0.53), LINEA = rgb(0.86, 0.88, 0.91), AZZURRO = rgb(0.04, 0.58, 1), ROSSO = rgb(0.82, 0.12, 0.12), GIALLO = rgb(1, 0.95, 0.72);
/** i colori dei blocchi sulla mappa e dei numeri sulle voci */
export const COLORI: [number, number, number][] = [[0.04, 0.58, 1], [0.91, 0.26, 0.58], [0.18, 0.62, 0.38], [0.85, 0.5, 0], [0.5, 0.27, 0.71], [0.08, 0.55, 0.55], [0.75, 0.2, 0.15], [0.3, 0.36, 0.5]];

async function immagine(pdf: PDFDocument, b: Uint8Array | null | undefined): Promise<PDFImage | null> {
	if (!b?.length) return null;
	try { return b[0] === 0xff ? await pdf.embedJpg(b) : await pdf.embedPng(b); } catch { return null; }
}

export async function schedaPdf(s: Scheda): Promise<Uint8Array> {
	const pdf = await PDFDocument.create();
	pdf.setTitle(`Scheda di lavorazione - ${s.titolo} - ${s.data}`);
	pdf.setCreator('Stickerprint Studio');
	const R = await pdf.embedFont(StandardFonts.Helvetica), B = await pdf.embedFont(StandardFonts.HelveticaBold);
	const ammessi = new Set(R.getCharacterSet());
	/* i caratteri che il font non ha (emoji, lettere dell'est) si semplificano: un nome non deve far fallire la scheda */
	const pulisci = (t: string) => [...String(t ?? '').replace(/\s+/g, ' ')].map((c) => {
		if (ammessi.has(c.codePointAt(0)!)) return c;
		const d = c.normalize('NFD')[0];
		return d !== c && ammessi.has(d.codePointAt(0)!) ? d : c === 'ł' ? 'l' : c === 'Ł' ? 'L' : '';
	}).join('').trim();
	const taglia = (t: string, f: PDFFont, size: number, max: number) => { let x = pulisci(t); if (f.widthOfTextAtSize(x, size) <= max) return x; while (x && f.widthOfTextAtSize(x + '…', size) > max) x = x.slice(0, -1); return x + '…'; };
	const aCapo = (t: string, f: PDFFont, size: number, max: number, righe = 3) => {
		const out: string[] = []; let r = '';
		for (const p of pulisci(t).split(' ')) { const n = r ? `${r} ${p}` : p; if (f.widthOfTextAtSize(n, size) <= max || !r) r = n; else { out.push(r); r = p; } }
		if (r) out.push(r);
		return out.slice(0, righe).map((x, i) => (i === righe - 1 && out.length > righe ? taglia(x + ' …', f, size, max) : taglia(x, f, size, max)));
	};

	let pg!: PDFPage, y = 0, nPag = 0;
	const nuova = () => {
		pg = pdf.addPage([A4W, A4H]); nPag++;
		pg.drawText(taglia(s.titolo, B, 19, 380), { x: M, y: A4H - 46, size: 19, font: B, color: NERO });
		pg.drawText(taglia(s.sotto, R, 9.5, A4W - 2 * M), { x: M, y: A4H - 61, size: 9.5, font: R, color: GRIGIO });
		const d = pulisci(s.data);
		pg.drawText(d, { x: A4W - M - B.widthOfTextAtSize(d, 15), y: A4H - 44, size: 15, font: B, color: AZZURRO });
		pg.drawLine({ start: { x: M, y: A4H - 70 }, end: { x: A4W - M, y: A4H - 70 }, thickness: 1, color: LINEA });
		y = A4H - 82;
	};
	nuova();
	if (s.avviso) {
		const righe = aCapo(s.avviso, R, 9.5, A4W - 2 * M - 20, 4);
		const h = righe.length * 12 + 12;
		pg.drawRectangle({ x: M, y: y - h, width: A4W - 2 * M, height: h, color: GIALLO });
		righe.forEach((r, i) => pg.drawText(r, { x: M + 10, y: y - 15 - i * 12, size: 9.5, font: R, color: NERO }));
		y -= h + 10;
	}

	/* ---- le voci: anteprima grande a sinistra, dati a destra */
	const LATO = 138;
	for (const v of s.voci) {
		const tx = M + LATO + 18, tw = A4W - M - tx - 8;
		const note = (v.note ?? []).filter(Boolean).flatMap((n) => aCapo(n, B, 8.5, tw, 3));
		const contatti = v.contatti.filter(Boolean);
		const h = Math.max(LATO + 16, 62 + v.lavoro.length * 12 + contatti.length * 11.5 + (v.stampati ? 12 : 0) + (note.length ? note.length * 11 + 6 : 0) + 12);
		if (y - h < M) nuova();
		const top = y;
		pg.drawRectangle({ x: M, y: top - h, width: A4W - 2 * M, height: h, borderColor: LINEA, borderWidth: 1 });
		const img = await immagine(pdf, v.anteprima);
		pg.drawRectangle({ x: M + 8, y: top - 8 - LATO, width: LATO, height: LATO, color: rgb(0.955, 0.965, 0.975) });
		if (img) {
			const k = Math.min((LATO - 6) / img.width, (LATO - 6) / img.height), w = img.width * k, hh = img.height * k;
			pg.drawImage(img, { x: M + 8 + (LATO - w) / 2, y: top - 8 - LATO + (LATO - hh) / 2, width: w, height: hh });
		} else pg.drawText('anteprima non disponibile', { x: M + 22, y: top - 8 - LATO / 2, size: 8.5, font: R, color: GRIGIO });
		if (v.n) {
			const c = rgb(...(v.colore ?? COLORI[0]));
			pg.drawCircle({ x: M + 22, y: top - 22, size: 11, color: c });
			const t = String(v.n);
			pg.drawText(t, { x: M + 22 - B.widthOfTextAtSize(t, 11) / 2, y: top - 26, size: 11, font: B, color: rgb(1, 1, 1) });
		}
		/* quantita' in alto a destra, grande */
		const q = `${v.pezzi.toLocaleString('it-IT', { useGrouping: true })} pz`, qw = B.widthOfTextAtSize(q, 20);
		pg.drawText(q, { x: A4W - M - 12 - qw, y: top - 27, size: 20, font: B, color: NERO });
		pg.drawText(taglia(v.ordine, B, 16, tw - qw - 10), { x: tx, y: top - 25, size: 16, font: B, color: NERO });
		let cy = top - 42;
		pg.drawText(taglia(v.cliente, B, 11.5, tw - 130), { x: tx, y: cy, size: 11.5, font: B, color: NERO });
		const parte = pulisci(v.parte) + (v.express ? ' · EXPRESS' : ''), pw = B.widthOfTextAtSize(parte, 10);
		pg.drawText(parte, { x: A4W - M - 12 - pw, y: cy, size: 10, font: B, color: v.urgente || v.express ? ROSSO : AZZURRO });
		cy -= 17;
		for (const r of v.lavoro) { pg.drawText(taglia(r, R, 10, tw), { x: tx, y: cy, size: 10, font: R, color: NERO }); cy -= 12; }
		if (v.stampati) { pg.drawText(taglia(v.stampati, B, 9.5, tw), { x: tx, y: cy, size: 9.5, font: B, color: AZZURRO }); cy -= 12; }
		cy -= 3;
		for (const r of contatti) { pg.drawText(taglia(r, R, 9, tw), { x: tx, y: cy, size: 9, font: R, color: GRIGIO }); cy -= 11.5; }
		if (note.length) { cy -= 3; for (const r of note) { pg.drawText(r, { x: tx, y: cy, size: 8.5, font: B, color: ROSSO }); cy -= 11; } }
		y = top - h - 8;
	}

	/* ---- le strisce: di chi e' ogni pezzo */
	if (s.strisce?.length) {
		const grafiche: (PDFImage | null)[] = [];
		for (const g of s.grafiche ?? []) grafiche.push(await immagine(pdf, g));
		nuova();
		for (const m of s.strisce) {
			const k = Math.min((A4W - 2 * M) / m.w, 330 / m.h), w = m.w * k, h = m.h * k;
			if (y - h - 30 < M) nuova();
			pg.drawText(taglia(m.titolo, B, 11, A4W - 2 * M), { x: M, y: y - 12, size: 11, font: B, color: NERO });
			const x0 = M, y0 = y - 20;
			const X = (v: number) => x0 + v * k, Y = (v: number) => y0 - v * k;
			pg.drawRectangle({ x: x0, y: y0 - h, width: w, height: h, borderColor: GRIGIO, borderWidth: 0.6, color: rgb(1, 1, 1) });
			for (const p of m.pezzi) {
				const im = grafiche[p.img];
				if (!im) { pg.drawRectangle({ x: X(p.x), y: Y(p.y + p.h), width: p.w * k, height: p.h * k, color: LINEA }); continue; }
				if (p.rot) pg.drawImage(im, { x: X(p.x), y: Y(p.y), width: p.h * k, height: p.w * k, rotate: degrees(-90) });
				else pg.drawImage(im, { x: X(p.x), y: Y(p.y + p.h), width: p.w * k, height: p.h * k });
			}
			for (const f of m.fogli) pg.drawRectangle({ x: X(f.x), y: Y(f.y + f.h), width: f.w * k, height: f.h * k, borderColor: GRIGIO, borderWidth: 0.5 });
			for (const b of m.blocchi) {
				const c = rgb(...COLORI[(b.n - 1) % COLORI.length]);
				pg.drawRectangle({ x: X(b.x) - 2, y: Y(b.y + b.h) - 2, width: b.w * k + 4, height: b.h * k + 4, borderColor: c, borderWidth: 1.4 });
				pg.drawCircle({ x: X(b.x) + 3, y: Y(b.y) - 3, size: 8, color: c });
				const t = String(b.n);
				pg.drawText(t, { x: X(b.x) + 3 - B.widthOfTextAtSize(t, 8.5) / 2, y: Y(b.y) - 6, size: 8.5, font: B, color: rgb(1, 1, 1) });
			}
			y = y0 - h - 16;
		}
	}
	pdf.getPages().forEach((p, i) => p.drawText(`${i + 1} / ${nPag}`, { x: A4W - M - 24, y: 14, size: 8, font: R, color: GRIGIO }));
	return pdf.save();
}
