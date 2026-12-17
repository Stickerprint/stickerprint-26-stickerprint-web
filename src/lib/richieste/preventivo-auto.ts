/**
 * Preventivo automatico dalle richieste aziende (Mattia, 17/12/2026): dal testo della richiesta alle righe del preventivo,
 * con i prezzi del listino del sito. Due passi, tutti e due puri (niente rete, niente database):
 *
 *  1. `leggiRichiesta`: legge il testo con REGOLE FISSE (misura, quantita', prodotto, materiale, laminazione). E' il lettore
 *     che funziona sempre; quando l'assistente e' collegato (`src/lib/server/richieste-assistente.ts`) legge lui e
 *     restituisce la stessa forma.
 *  2. `componiPreventivo`: per ogni riga letta chiede il prezzo allo STESSO calcolo del configuratore (`quoteWith` con il
 *     listino agganciato) e scrive la riga della bozza: codice prodotto, descrizione, quantita', prezzo a pezzo IVA esclusa.
 *
 * Regola: non si inventa niente. Una riga senza misura o senza quantita' NON entra nel preventivo: finisce tra le
 * «scartate» con il motivo, e la pagina lo dice. Ogni cosa presunta (unita' non scritta, materiale non in vendita sul sito,
 * misura sotto il minimo) diventa una nota che lo staff legge prima di spedire.
 */
import { minForShape, quoteWith, type EngineConfig } from '$lib/pricing/engine';
import { CATS } from '$lib/dashboard/orders';
import { leggiTesto } from '$lib/margini/costi';
import type { DraftItem } from '$lib/dashboard/orderDraft';

export const PRODOTTI_AUTO = ['adesivi_personalizzati', 'adesivi_resinati', 'adesivi_rilievo', 'etichette', 'vetrofanie'] as const;
export type ProdottoAuto = (typeof PRODOTTI_AUTO)[number];
export const MATERIALI_AUTO = ['bianco', 'super', 'trasparente', 'olografico', 'glitterato', 'argento', 'oro'] as const;
export const FINITURE_AUTO = ['nessuna', 'lucida', 'opaca'] as const;
export type FinituraAuto = (typeof FINITURE_AUTO)[number];

/** una riga della richiesta, come l'ha capita il lettore (regole o assistente) */
export interface RigaLetta {
	/** come la chiama il cliente: «etichetta grande» */
	nome: string;
	prodotto: ProdottoAuto;
	/** millimetri */
	w: number | null; h: number | null;
	forma: string | null;
	qty: number | null;
	materiale: string | null;
	finitura: FinituraAuto | null;
	note: string[];
}
export interface Lettura { righe: RigaLetta[]; /** sconto in percento chiesto dallo staff nelle indicazioni */ sconto: number | null; note: string[] }

/* ------------------------------------------------------------------ lettura a regole */

const N = String.raw`\d+(?:[.,]\d+)?`;
const MISURA = new RegExp(String.raw`${N}\s*(?:mm|cm)?\s*[x×*]\s*${N}\s*(?:mm|cm)?|(?:ø|diam(?:etro)?\.?)\s*${N}\s*(?:mm|cm)?|${N}\s*(?:mm|cm)\s*(?:di\s*)?diam\w*`, 'gi');
const INTERO = String.raw`(\d{1,3}(?:[.'’\s]\d{3})+|\d+)`;
const PEZZI = String.raw`(?:pz|pezzi|pezzo|pcs?|pieces?|copie|unit[àa]|st[üu]ck|stk|uds?|unidades|pi[èe]ces|stuks)`;
const Q_PEZZI = new RegExp(String.raw`${INTERO}\s*${PEZZI}(?![a-zà-ù])`, 'i');
const Q_SCRITTA = new RegExp(String.raw`(?:quantit[àa]|q\.?\s?t[àa]\.?|tiratura)\s*:?\s*${INTERO}`, 'i');
const Q_COSA = new RegExp(String.raw`${INTERO}\s+(?:etichett|adesiv|sticker|label|bollin|vetrofan)`, 'i');
const PER_MODELLO = /per\s+(?:ogni\s+)?(?:modello|tipo|soggetto|misura|grafica|variante|articolo|design|formato|referenza)|ciascun|cadaun|\bcad\b|\beach\b|l['’]un[oa]\b|per\s+ognun/i;
const ADESIONE_FORTE = /(?:adesion|tenuta|colla|incollaggi|adesiv)\w*[^.\n]{0,40}\b(?:fort|tenac|permanent|aggressiv)\w*|extra\s*strong|high\s*tack|strong\s+adhes|super\s*adesiv/i;

const intero = (s: string) => Number(s.replace(/[.'’\s]/g, ''));
const maiuscola = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** prodotto nominato in un pezzo di testo; null se non si capisce */
export function prodottoNelTesto(t: string): ProdottoAuto | null {
	if (/resinat|\bresina\b|\bdomed\b|gommos/i.test(t)) return 'adesivi_resinati';
	if (/rilievo|embossed/i.test(t)) return 'adesivi_rilievo';
	if (/vetrofan/i.test(t)) return 'vetrofanie';
	if (/etichett|\blabels?\b|bollin/i.test(t)) return 'etichette';
	if (/adesiv|stic?kers?|aufkleber|pegatin|autocollant/i.test(t)) return 'adesivi_personalizzati';
	return null;
}
function quantitaIn(t: string): number | null {
	const m = t.match(Q_PEZZI) ?? t.match(Q_SCRITTA) ?? t.match(Q_COSA);
	const n = m ? intero(m[1]) : 0;
	return n > 0 ? n : null;
}
function finituraIn(t: string): FinituraAuto | null {
	if (/senza\s+(?:laminazion|plastific|lamina)/i.test(t)) return 'nessuna';
	if (/opac|\bmatte\b/i.test(t)) return 'opaca';
	if (/lucid|plastificat|laminat|gloss/i.test(t)) return 'lucida';
	return null;
}
function materialeIn(t: string): string | null {
	const m = leggiTesto(t).materiale;
	if (m && m !== 'bianco') return m;
	if (ADESIONE_FORTE.test(t)) return 'super';
	return m ?? null;
}
/** sconto scritto dallo staff nelle indicazioni: «sconto 40%», «40% di sconto» */
export function scontoIn(t: string): number | null {
	const m = t.match(/scont\w*\s*(?:rivenditor\w*\s*)?(?:del|di|al)?\s*(\d{1,2}(?:[.,]\d+)?)\s*%/i) ?? t.match(/(\d{1,2}(?:[.,]\d+)?)\s*%\s*(?:di\s*)?scont/i);
	const n = m ? Number(m[1].replace(',', '.')) : 0;
	return n > 0 && n < 100 ? n : null;
}

/** spezza il testo in pezzi da una misura l'uno: righe, punti e virgola, e virgole quando sulla stessa riga le misure sono piu' d'una */
function pezzi(testo: string): string[] {
	const out: string[] = [];
	for (const riga of testo.replace(/\r/g, '').split(/\n|;|•|·/)) {
		const r = riga.trim();
		if (!r) continue;
		if ((r.match(MISURA) ?? []).length > 1) out.push(...r.split(/,(?!\d)|\s+e\s+|\s+\+\s+|\s+\/\s+/).map((x) => x.trim()).filter(Boolean));
		else out.push(r);
	}
	return out;
}

/**
 * Lettura a regole fisse della richiesta. `indicazioni`: quello che lo staff scrive accanto al bottone
 * («sconto 40%», «tutto su trasparente», «laminazione opaca»): vale per tutte le righe e vince sul testo del cliente.
 */
export function leggiRichiesta(testo: string, indicazioni = ''): Lettura {
	const note: string[] = [];
	const tutti = pezzi(String(testo ?? ''));
	const conMisura = tutti.filter((p) => (p.match(MISURA) ?? []).length > 0);
	const senza = tutti.filter((p) => !(p.match(MISURA) ?? []).length);
	const attorno = senza.join('\n');

	/* quello che vale per tutte le righe: scritto fuori dall'elenco delle misure */
	const qGenerale = (() => { for (const s of senza) { const q = quantitaIn(s); if (q && PER_MODELLO.test(s)) return { q, frase: s }; } return null; })();
	const matGenerale = materialeIn(attorno);
	const finGenerale = finituraIn(attorno);
	const prodGenerale = prodottoNelTesto(String(testo ?? ''));
	const matStaff = materialeIn(indicazioni), finStaff = finituraIn(indicazioni), prodStaff = prodottoNelTesto(indicazioni);
	if (matGenerale === 'super' && !matStaff && ADESIONE_FORTE.test(attorno)) note.push('Il cliente chiede un’adesione forte: ho messo il materiale «Bianco super adesivo».');

	let intestazione: ProdottoAuto | null = null;
	const righe: RigaLetta[] = [];
	for (const p of tutti) {
		const haMisura = (p.match(MISURA) ?? []).length > 0;
		if (!haMisura) {
			/* «Adesivi resinati:» sopra un elenco vale per le righe che seguono */
			const pr = prodottoNelTesto(p);
			if (pr && (/:\s*$/.test(p) || p.length <= 40)) intestazione = pr;
			continue;
		}
		const l = leggiTesto(p);
		const n: string[] = [];
		const prima = p.slice(0, p.search(MISURA)).replace(/^[\s\-–—*>\d.)]*(?=\D)/, '').replace(/[\s:\-–—,(]+$/, '').trim();
		const prodotto = prodStaff ?? prodottoNelTesto(p) ?? intestazione ?? prodGenerale ?? 'adesivi_personalizzati';
		if (!prodStaff && !prodottoNelTesto(p) && !intestazione && !prodGenerale) n.push('prodotto non scritto: messo come adesivo personalizzato');
		if (l.unita === 'presunta-cm') n.push(`unità non scritta: letta in centimetri (${(l.w ?? 0) / 10}×${(l.h ?? 0) / 10} cm)`);
		if (l.unita === 'presunta-mm') n.push(`unità non scritta: letta in millimetri (${l.w}×${l.h} mm)`);
		let qty = quantitaIn(p.replace(MISURA, ' '));
		if (!qty && qGenerale) { qty = qGenerale.q; n.push(`quantità presa da «${qGenerale.frase.slice(0, 80)}»`); }
		const matRiga = materialeIn(p);
		righe.push({
			nome: maiuscola(prima.slice(0, 60)), prodotto,
			w: l.w ? Math.round(l.w * 10) / 10 : null, h: l.h ? Math.round(l.h * 10) / 10 : null, forma: l.forma ?? null, qty,
			materiale: matStaff ?? matRiga ?? matGenerale, finitura: finStaff ?? finituraIn(p) ?? finGenerale, note: n
		});
	}
	if (conMisura.length === 0) note.push('Nella richiesta non ho trovato misure scritte (es. 50×30 mm): non ho righe da mettere a preventivo.');
	return { righe, sconto: scontoIn(indicazioni), note };
}

/* ------------------------------------------------------------------ prezzi e righe della bozza */

const NOME_PRODOTTO: Record<ProdottoAuto, string> = { adesivi_personalizzati: 'Adesivo', adesivi_resinati: 'Adesivo resinato', adesivi_rilievo: 'Adesivo in rilievo', etichette: 'Etichetta', vetrofanie: 'Vetrofania' };
const FORME: Record<string, string> = { tondo: 'tondo', quadrato: 'quadrato', ovale: 'ovale', rettangolare: 'rettangolare', sagomato: 'sagomato' };
const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10000) / 10000;
const mm = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');

export interface RigaPreventivo {
	descrizione: string; codice: string; prodotto: ProdottoAuto; qty: number; w: number; h: number; materiale: string; finitura: string;
	/** prezzo del sito per tutta la riga, IVA esclusa, prima dello sconto */
	listino: number;
	/** prezzo a pezzo e totale messi nel preventivo, IVA esclusa */
	cad: number; totale: number;
	note: string[];
}
export interface Scartata { testo: string; motivo: string }
export interface Composto { items: DraftItem[]; righe: RigaPreventivo[]; scartate: Scartata[]; note: string[]; sconto: number; netto: number }

/**
 * Dalle righe lette alle righe della bozza, con il prezzo del sito.
 * `engines`: i listini per prodotto, come li da' `loadEngine` (con il listino agganciato): e' lo stesso dato del configuratore.
 */
export function componiPreventivo(l: Lettura, engines: Record<string, EngineConfig>): Composto {
	const sconto = l.sconto && l.sconto > 0 && l.sconto < 100 ? l.sconto : 0;
	const note = [...l.note];
	const righe: RigaPreventivo[] = [], scartate: Scartata[] = [];
	for (const r of l.righe) {
		const come = [r.nome || NOME_PRODOTTO[r.prodotto], r.w && r.h ? `${mm(r.w)}×${mm(r.h)} mm` : '', r.qty ? `${r.qty} pz` : ''].filter(Boolean).join(' · ');
		if (!(r.w && r.h && r.w > 0 && r.h > 0)) { scartate.push({ testo: come, motivo: 'manca la misura' }); continue; }
		if (!(r.qty && r.qty > 0)) { scartate.push({ testo: come, motivo: 'manca la quantità' }); continue; }
		const cfg = engines[r.prodotto];
		if (!cfg) { scartate.push({ testo: come, motivo: 'prodotto senza listino sul sito' }); continue; }
		const n = [...r.note];

		/* materiale: quello chiesto se il listino lo conosce, altrimenti il primo in vendita */
		const primo = cfg.materials.find((m) => m.visible) ?? cfg.materials[0];
		let mat = r.materiale ? cfg.materials.find((m) => m.id === r.materiale) : undefined;
		if (r.materiale && !mat) n.push(`materiale «${r.materiale}» non è nel listino: calcolato come ${primo.label}`);
		else if (mat && !mat.visible) n.push(`sul sito «${mat.label}» non è in vendita per questo prodotto: prezzo calcolato con il costo del listino`);
		mat ??= primo;

		/* finitura: i resinati hanno la resina, il rilievo la stampa UV opaca; gli altri la laminazione scritta, altrimenti nessuna */
		let finitura = '';
		if (cfg.kind !== 'resina') {
			const visibili = cfg.finishes.filter((f) => f.visible);
			if (r.prodotto === 'adesivi_rilievo') finitura = visibili[0]?.id ?? 'uv-opaca';
			else {
				const voluta = r.finitura ?? 'nessuna';
				finitura = visibili.some((f) => f.id === voluta) ? voluta : (visibili.find((f) => !f.laminate)?.id ?? visibili[0]?.id ?? 'nessuna');
				if (r.finitura && finitura !== r.finitura) n.push(`laminazione ${r.finitura} non disponibile per questo prodotto`);
			}
		}

		const corto = Math.min(r.w, r.h), lungo = Math.max(r.w, r.h);
		const minimo = minForShape(cfg, r.forma ?? 'rettangolare');
		if (corto < minimo) n.push(`sotto la misura minima del sito (${mm(minimo)} mm sul lato corto): da verificare se si può fare`);
		if (lungo > cfg.size.maxMm) n.push(`oltre la misura massima del sito (${mm(cfg.size.maxMm)} mm)`);
		if (cfg.quantities.length && r.qty < cfg.quantities[0]) n.push(`sul sito si parte da ${cfg.quantities[0]} pezzi`);

		const q = quoteWith(cfg, { w: r.w, h: r.h, forma: r.forma ?? 'rettangolare', materiale: mat.id, finitura, qty: r.qty, vatIncluded: false });
		if (!(q.net > 0)) { scartate.push({ testo: come, motivo: 'il listino del sito non dà un prezzo per questa riga' }); continue; }
		const cad = r4((q.net * (1 - sconto / 100)) / r.qty);

		let nome = r.nome.trim() || NOME_PRODOTTO[r.prodotto];
		if (r.prodotto === 'adesivi_resinati' && !/resin/i.test(nome)) nome += ' (resinato)';
		if (r.prodotto === 'adesivi_rilievo' && !/rilievo/i.test(nome)) nome += ' (in rilievo)';
		if (r.prodotto === 'vetrofanie' && !/vetrofan/i.test(nome)) nome += ' (vetrofania)';
		const lamina = finitura === 'lucida' || finitura === 'opaca' ? finitura : 'nessuna';
		const descrizione = [`${nome} ${mm(r.w)}×${mm(r.h)} mm`, r.forma && FORME[r.forma] ? FORME[r.forma] : '', mat.label.toLowerCase(), lamina !== 'nessuna' ? `laminazione ${lamina}` : ''].filter(Boolean).join(', ');
		righe.push({ descrizione, codice: CATS[r.prodotto].code, prodotto: r.prodotto, qty: r.qty, w: r.w, h: r.h, materiale: mat.id, finitura: lamina, listino: r2(q.net), cad, totale: r2(cad * r.qty), note: n });
	}
	if (sconto) note.push(`Sconto del ${String(sconto).replace('.', ',')}% applicato al prezzo del sito su tutte le righe.`);
	const items: DraftItem[] = righe.map((x) => ({ id: null, number: null, code: x.codice, description: x.descrizione, qty: x.qty, price: x.cad, lamination: x.finitura, mockup_url: null }));
	return { items, righe, scartate, note, sconto, netto: r2(righe.reduce((s, x) => s + x.totale, 0)) };
}
