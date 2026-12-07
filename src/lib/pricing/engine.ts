/**
 * Motore di calcolo prezzi A COSTI — replica fedele del foglio "custom price calculator.xlsx".
 * Ogni prodotto ha il suo `EngineConfig`, salvato a parte in `pricing_engines` (slug):
 * quello che si modifica su un prodotto resta confinato a quel prodotto.
 *
 * Per un ordine (w × h mm, quantità, materiale, finitura):
 *   m²        = w·h / 1.000.000 × quantità
 *   cm²       = w·h / 100 × quantità
 *   vendita   = acquisto × (1 + ricarico)
 *   CR        = commercial range: fattore in base ai m² totali (0→1,15 … 100→0,60)
 *   PR        = price range: fattore in base alla quantità (1→1,30 … 20000→0,60)
 *   Nel foglio i fattori sono applicati come (1 + CR) e (1 + PR): qui facciamo lo stesso.
 *   materiale = vendita materiale €/m² × m² × (1+CR) × (1+PR)
 *   stampa    = vendita stampa €/m²   × m² × (1+CR) × (1+PR)
 *   lamina    = vendita plastifica €/m² × m² × (1+CR) × (1+PR)   (prodotti con lamina, se la finitura la prevede)
 *   resina    = vendita resina €/cm² × cm² × (1+PR)              (prodotti resinati, sempre; nel foglio non ha il CR)
 *   netto     = materiale + stampa + lamina + resina + avvio produzione
 *   lordo     = netto × IVA
 *
 * DAL LISTINO 2027: quando il config porta con se' `listino` (lo aggancia `loadEngine`), il prezzo NON segue
 * piu' le formule qui sopra ma la regola unica di `listino.ts` (ricarico, sconto volume, avvio, lavoro,
 * prezzo portato all'euro intero successivo). Commercial range, price range, markup e avvio di questo file restano
 * solo come riserva per un config senza listino (test, vecchi dati).
 */

import { prezzo as prezzoListino, finituraListino, num as numL, type Listino } from './listino';

export type EngineKind = 'lamina' | 'resina';
export interface CostItem { costM2: number; markup: number } // markup 0 = nessun ricarico, 0.5 = +50%
export interface MaterialOption extends CostItem { id: string; label: string; description?: string; tag?: string; img?: string; visible: boolean }
/** `ritirata`: non si vende piu'. Resta nel listino per gli ordini gia' fatti (nome, costi), ma sul sito e' nascosta qualunque cosa dica il listino salvato in dashboard */
export interface FinishOption { id: string; label: string; description?: string; tag?: string; img?: string; laminate: boolean; visible: boolean; ritirata?: boolean }
export interface ShapeOption { id: string; label: string; description?: string; img?: string; equal?: boolean; ratio?: number; visible: boolean; presets: number[] } // ratio = proporzione fissa larghezza/altezza (fogli)
export interface RangeStep { from: number; factor: number }
/** Avvio produzione a scaglioni: fino a `upTo` pezzi si paga `setup`; oltre l'ultimo scaglione vale `cfg.setup` */
export interface SetupTier { upTo: number; setup: number }

export interface EngineConfig {
	version: 3;
	kind: EngineKind; // 'lamina' = lamina protettiva opzionale; 'resina' = resina sempre inclusa
	vat: number;
	creditRate: number;
	setup: number; // avvio produzione, una tantum (oltre l'ultimo scaglione)
	setupTiers: SetupTier[]; // avvio produzione ridotto per le quantità piccole
	print: CostItem;
	laminate: CostItem; // solo kind 'lamina'
	resin: { costKg: number; gramsPerCm2: number; markup: number }; // solo kind 'resina'
	commercialRange: RangeStep[]; // per m² totali
	priceRange: RangeStep[]; // per quantità
	quantities: number[]; // fasce mostrate al cliente
	recommendedQty: number;
	size: { minMm: number; maxMm: number; defaultMm?: number; minMmDiecut?: number; minByShape?: Record<string, number>; startByShape?: Record<string, [number, number]>; minLongByShape?: Record<string, number> }; // minByShape: minimo (lato corto) per sagoma; startByShape: misura di partenza proposta [w,h] per sagoma (altrimenti la minima)
	shapes: ShapeOption[]; // ogni sagoma ha le sue misure proposte (larghezze in mm)
	materials: MaterialOption[];
	finishes: FinishOption[];
	finishTitle?: string; // titolo del passo finitura (default "Lamina protettiva")
	finishNote?: string; // nota sotto le finiture (es. rilievo sempre lucido)
	/** Listino 2027 agganciato da `loadEngine`: se c'e', i prezzi li fa la regola unica (`listino.ts`). Non si salva nel config del prodotto. */
	listino?: { L: Listino; slug: string };
}

const IMG = '/images/estimator';

const ALL_MATERIALS: MaterialOption[] = [
	{ id: 'bianco', label: 'Bianco', description: 'Vinile bianco standard', tag: 'Più scelto', img: `${IMG}/white.webp`, costM2: 4, markup: 0, visible: true },
	{ id: 'super', label: 'Bianco super adesivo', description: 'Per superfici difficili', img: `${IMG}/white_super.webp`, costM2: 6.7, markup: 0, visible: false },
	{ id: 'olografico', label: 'Olografico', description: 'Riflessi arcobaleno', img: `${IMG}/olo.webp`, costM2: 13.9, markup: 0, visible: true },
	{ id: 'glitterato', label: 'Glitterato', description: 'Brillantini in superficie', img: `${IMG}/glitter.webp`, costM2: 14.5, markup: 0, visible: true },
	{ id: 'trasparente', label: 'Trasparente', description: 'Effetto senza fondo', img: `${IMG}/transparent.webp`, costM2: 4.3, markup: 0, visible: true },
	{ id: 'argento', label: 'Argento', description: 'Cromo argento', img: `${IMG}/silver.webp`, costM2: 13.9, markup: 0, visible: true },
	{ id: 'oro', label: 'Oro', description: 'Cromo oro', img: `${IMG}/gold.webp`, costM2: 11.3, markup: 0, visible: true }
];

/** Sagome standard; le immagini cambiano per prodotto (cartelle res/, vetr/, label/) */
function stdShapes(imgs: [string, string, string, string, string], presets: number[], sagomatoUltimo = false): ShapeOption[] {
	const [custom, round, square, oval, rect] = imgs;
	const list: ShapeOption[] = [
		{ id: 'sagomato', label: 'Sagomato', description: 'Forma libera', img: custom, visible: true, presets: [...presets] },
		{ id: 'tondo', label: 'Rotondo', description: 'Cerchio', img: round, equal: true, visible: true, presets: [...presets] },
		{ id: 'quadrato', label: 'Quadrato', description: 'Angoli morbidi', img: square, equal: true, visible: true, presets: [...presets] },
		{ id: 'ovale', label: 'Ovale', description: 'Ellisse', img: oval, visible: true, presets: [...presets] },
		{ id: 'rettangolare', label: 'Rettangolo', description: 'Orizzontale', img: rect, visible: true, presets: [...presets] }
	];
	return sagomatoUltimo ? [...list.slice(1), list[0]] : list;
}
const STICKER_IMGS: [string, string, string, string, string] = [`${IMG}/custom_stickers.webp`, `${IMG}/round_stickers.webp`, `${IMG}/square_stickers.webp`, `${IMG}/oval_stickers.webp`, `${IMG}/rect_stickers.webp`];
const RES_IMGS: [string, string, string, string, string] = [`${IMG}/res/custom_res.webp`, `${IMG}/res/round_res.webp`, `${IMG}/res/square_res.webp`, `${IMG}/res/oval_res.webp`, `${IMG}/res/rect_res.webp`];
const VETR_IMGS: [string, string, string, string, string] = [`${IMG}/vetr/vetr_custom.webp`, `${IMG}/vetr/vetr_round.webp`, `${IMG}/vetr/vetr_square.webp`, `${IMG}/vetr/vetr_oval.webp`, `${IMG}/vetr/vetr_rect.webp`];
const LABEL_IMGS: [string, string, string, string, string] = [`${IMG}/label/custom_labels.webp`, `${IMG}/label/round_label.webp`, `${IMG}/label/square_labels.webp`, `${IMG}/label/oval_labels.webp`, `${IMG}/label/rect_label.webp`];
const ALL_SHAPES: ShapeOption[] = stdShapes(STICKER_IMGS, [30, 50, 70, 100]);
/** Fogli di adesivi: formati foglio, proporzione fissa */
const SHEET_SHAPES: ShapeOption[] = [
	{ id: 'verticale', label: 'Verticale', description: '100×150, 148×210, 213×275 mm', img: `${IMG}/sheet/Sticker_sheet_1.webp`, ratio: 100 / 150, visible: true, presets: [100, 148, 213] },
	{ id: 'orizzontale', label: 'Orizzontale', description: '150×100, 210×148, 275×213 mm', img: `${IMG}/sheet/sticker_sheet2.webp`, ratio: 150 / 100, visible: true, presets: [150, 210, 275] },
	{ id: 'sagomato', label: 'Sagomati', description: 'Foglio tagliato a forma', img: `${IMG}/sheet/sticker_sheet3.webp`, visible: true, presets: [100, 148, 213] }
];

const ALL_FINISHES: FinishOption[] = [
	{ id: 'nessuna', label: 'Nessuna', description: 'Stampa a vista', img: `${IMG}/lamina_nessuna.webp`, laminate: false, visible: true },
	{ id: 'lucida', label: 'Lucida', description: 'Brillante, riflette la luce', img: `${IMG}/lamina_lucida.webp`, laminate: true, visible: true },
	{ id: 'opaca', label: 'Opaca', description: 'Elegante, senza riflessi', img: `${IMG}/lamina_opaca.webp`, laminate: true, visible: true }
];

const COMMERCIAL_RANGE: RangeStep[] = [
	{ from: 0, factor: 1.15 }, { from: 3, factor: 1 }, { from: 5, factor: 0.9 }, { from: 10, factor: 0.8 },
	{ from: 20, factor: 0.75 }, { from: 50, factor: 0.7 }, { from: 70, factor: 0.65 }, { from: 100, factor: 0.6 }
];
const PRICE_RANGE: RangeStep[] = [
	{ from: 1, factor: 1.3 }, { from: 50, factor: 1.25 }, { from: 100, factor: 1.2 }, { from: 500, factor: 1.15 },
	{ from: 1000, factor: 1.1 }, { from: 1500, factor: 1 }, { from: 2000, factor: 0.95 }, { from: 5000, factor: 0.85 },
	{ from: 7500, factor: 0.8 }, { from: 10000, factor: 0.75 }, { from: 12500, factor: 0.7 }, { from: 15000, factor: 0.65 }, { from: 20000, factor: 0.6 }
];

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function base(over: Partial<EngineConfig> = {}): EngineConfig {
	return {
		version: 3,
		kind: 'lamina',
		vat: 1.22,
		creditRate: 0.02, // livello Creator; Partner 4%, Ambassador 6% (loyalty_levels)
		setup: 50,
		setupTiers: [{ upTo: 20, setup: 20 }, { upTo: 50, setup: 30 }],
		print: { costM2: 4, markup: 0 },
		laminate: { costM2: 4, markup: 0 },
		resin: { costKg: 10.9, gramsPerCm2: 0.15, markup: 1.5 },
		commercialRange: clone(COMMERCIAL_RANGE),
		priceRange: clone(PRICE_RANGE),
		quantities: [50, 100, 200, 300, 500, 1000, 2000, 3000, 5000],
		recommendedQty: 500,
		size: { minMm: 10, maxMm: 500, defaultMm: 50 },
		shapes: clone(ALL_SHAPES),
		materials: clone(ALL_MATERIALS),
		finishes: clone(ALL_FINISHES),
		...over
	};
}

function withMaterials(ids: string[]): MaterialOption[] {
	return clone(ALL_MATERIALS).map((m) => ({ ...m, visible: ids.includes(m.id) }));
}
function withFinishes(ids: string[]): FinishOption[] {
	return clone(ALL_FINISHES).map((f) => ({ ...f, visible: ids.includes(f.id) }));
}

const QTY_STD = [15, 50, 100, 200, 300, 500, 1000, 2000, 3000, 5000];
const QTY_RESIN = [50, 100, 200, 300, 500, 1000, 2000, 3000, 5000]; // resinati: minimo 50 pezzi
const QTY_SMALL = [15, 50, 100, 200, 300, 500, 1000, 2000, 3000];
const MAT_STICKER = ['bianco', 'olografico', 'glitterato', 'trasparente', 'argento', 'oro'];

/* Misure minime (lato corto, in mm) per sagoma: la misura di partenza proposta e' sempre la minima,
   per non spaventare il cliente con un prezzo alto calcolato sulla dimensione del file */
const MIN_STICKER: Record<string, number> = { sagomato: 40, tondo: 20, quadrato: 20, ovale: 20, rettangolare: 20 };
/* adesivi personalizzati e in rilievo, sagomato: basta che UNO dei due lati (il lungo) arrivi a 25 mm, l'altro segue il disegno (Mattia, 19/9/2026) */
const MIN_LONG_STICKER: Record<string, number> = { sagomato: 25 };
const MIN_RESIN: Record<string, number> = { sagomato: 50, tondo: 10, quadrato: 15, ovale: 10, rettangolare: 20 };
/* Resinati: misura di partenza proposta (il cliente puo' scendere fino al minimo) */
const START_RESIN: Record<string, [number, number]> = { tondo: [25, 25], quadrato: [25, 25], ovale: [40, 20], rettangolare: [40, 20] };
const MIN_LABEL: Record<string, number> = { sagomato: 20, tondo: 10, quadrato: 10, ovale: 10, rettangolare: 10 };
/* rettangolo e ovale partono da una misura davvero rettangolare/ovale (come i resinati): il cliente poi scrive la sua, lati liberi */
const START_STICKER: Record<string, [number, number]> = { ovale: [40, 25], rettangolare: [50, 25] };
const START_VETR: Record<string, [number, number]> = { tondo: [50, 50], quadrato: [50, 50], ovale: [60, 40], rettangolare: [60, 30] };
const MIN_VETR: Record<string, number> = { sagomato: 30, tondo: 30, quadrato: 30, ovale: 30, rettangolare: 30 };

/** Nota sotto il blocco «Stampa» degli adesivi in rilievo. Il listino salvato in dashboard ha ancora la frase di prima:
 *  il configuratore riconosce tutte e due e mostra il testo tradotto (`configuratore.hint.rilievoLucido`). */
export const RILIEVO_NOTA = 'I colori stampati saranno opachi, mentre l’effetto rilievo, dove applicato, sarà sempre lucido.';
export const RILIEVO_NOTE = [RILIEVO_NOTA, "L'effetto rilievo è sempre lucido."];

/** Listini iniziali, uno per prodotto e indipendenti tra loro (poi ognuno si modifica dalla dashboard) */
export const DEFAULT_ENGINES: Record<string, EngineConfig> = {
	adesivi_personalizzati: base({ materials: withMaterials(MAT_STICKER), quantities: QTY_STD, size: { minMm: 10, maxMm: 500, minByShape: MIN_STICKER, startByShape: START_STICKER, minLongByShape: MIN_LONG_STICKER } }),
	adesivi_rilievo: base({
		materials: withMaterials(MAT_STICKER), shapes: stdShapes(STICKER_IMGS, [50, 80, 100, 125]), quantities: QTY_SMALL, size: { minMm: 20, maxMm: 500, minByShape: MIN_STICKER, startByShape: START_STICKER, minLongByShape: MIN_LONG_STICKER },
		// niente lamina sul rilievo: la stampa e' UV opaca, il rilievo resta sempre lucido.
		// Dal 7/12/2026 si vende solo la UV opaca (Mattia): la UV lucida resta per gli ordini gia' fatti, ma non si puo' piu' scegliere
		finishTitle: 'Stampa', finishNote: RILIEVO_NOTA,
		finishes: [
			{ id: 'uv-opaca', label: 'UV opaca', description: 'Satinata, senza riflessi', img: `${IMG}/lamina_opaca.webp`, laminate: true, visible: true },
			{ id: 'uv-lucida', label: 'UV lucida', description: 'Brillante, riflette la luce', img: `${IMG}/lamina_lucida.webp`, laminate: true, visible: false, ritirata: true }
		]
	}),
	etichette: base({ materials: withMaterials(MAT_STICKER), shapes: stdShapes(LABEL_IMGS, [50, 80, 100, 125]), quantities: QTY_SMALL, size: { minMm: 10, maxMm: 300, minByShape: MIN_LABEL, startByShape: START_STICKER } }),
	fogli_adesivi: base({ materials: withMaterials(MAT_STICKER), shapes: clone(SHEET_SHAPES), quantities: QTY_SMALL, recommendedQty: 100, size: { minMm: 50, maxMm: 300 } }),
	adesivi_resinati: base({
		kind: 'resina',
		materials: withMaterials(['bianco', 'super', 'trasparente', 'argento', 'oro']),
		finishes: withFinishes([]),
		shapes: stdShapes(RES_IMGS, [25, 50, 80, 100], true),
		quantities: QTY_RESIN,
		size: { minMm: 10, maxMm: 200, defaultMm: 25, minMmDiecut: 50, minByShape: MIN_RESIN, startByShape: START_RESIN }
	}),
	vetrofanie: base({
		materials: withMaterials(['trasparente']),
		finishes: withFinishes(['nessuna']),
		shapes: stdShapes(VETR_IMGS, [80, 100, 180, 250]),
		quantities: QTY_STD,
		/* vetrofanie: si parte da 50 mm (sagomato: 50 sul lato lungo, l'altro in proporzione al file) */
		size: { minMm: 30, maxMm: 500, defaultMm: 50, minByShape: MIN_VETR, startByShape: START_VETR }
	})
};

export const PRODUCT_ENGINES: { slug: string; name: string; href: string; engineProduct: 'sticker' | 'resinati' }[] = [
	{ slug: 'adesivi_personalizzati', name: 'Adesivi personalizzati', href: '/adesivi-personalizzati', engineProduct: 'sticker' },
	{ slug: 'adesivi_resinati', name: 'Adesivi resinati', href: '/adesivi-resinati', engineProduct: 'resinati' },
	{ slug: 'adesivi_rilievo', name: 'Adesivi in rilievo', href: '/adesivi-rilievo', engineProduct: 'sticker' },
	{ slug: 'etichette', name: 'Etichette in fogli', href: '/etichette', engineProduct: 'sticker' },
	{ slug: 'fogli_adesivi', name: 'Fogli di adesivi', href: '/fogli', engineProduct: 'sticker' },
	{ slug: 'vetrofanie', name: 'Vetrofanie', href: '/vetrofanie', engineProduct: 'sticker' }
];

/** Unisce un config salvato con i default del prodotto (campi nuovi presi dal default, per id) */
export function mergeConfig(defaults: EngineConfig, saved: unknown): EngineConfig {
	if (!saved || typeof saved !== 'object') return clone(defaults);
	const s = saved as Partial<EngineConfig> & { version?: number };
	if (s.version !== 3) return clone(defaults); // formato precedente: si riparte dal default
	const list = <T extends { id: string }>(def: T[], got: unknown): T[] => {
		if (!Array.isArray(got) || !got.length) return def;
		/* l'ORDINE e' quello del listino di base (le sagome dei resinati: tondo prima, sagomato ultimo);
		   i valori salvati in dashboard prevalgono, le voci salvate ma non piu' nel base restano in coda */
		const g = got as T[];
		const out = def.map((d) => ({ ...d, ...(g.find((it) => it.id === d.id) ?? {}) }) as T);
		for (const it of g) if (!def.some((d) => d.id === it.id)) out.push(it);
		return out;
	};
	return {
		...clone(defaults),
		...s,
		print: { ...defaults.print, ...(s.print ?? {}) },
		laminate: { ...defaults.laminate, ...(s.laminate ?? {}) },
		resin: { ...defaults.resin, ...(s.resin ?? {}) },
		size: { ...defaults.size, ...(s.size ?? {}) },
		commercialRange: Array.isArray(s.commercialRange) && s.commercialRange.length ? [...s.commercialRange].sort((a, b) => a.from - b.from) : defaults.commercialRange,
		priceRange: Array.isArray(s.priceRange) && s.priceRange.length ? [...s.priceRange].sort((a, b) => a.from - b.from) : defaults.priceRange,
		setupTiers: Array.isArray(s.setupTiers) ? [...s.setupTiers].filter((t) => t && t.upTo > 0 && t.setup >= 0).sort((a, b) => a.upTo - b.upTo) : defaults.setupTiers,
		quantities: Array.isArray(s.quantities) && s.quantities.length ? [...s.quantities].map(Number).filter((n) => n > 0).sort((a, b) => a - b) : defaults.quantities,
		shapes: list(defaults.shapes, s.shapes),
		materials: list(defaults.materials, s.materials),
		/* una finitura ritirata nel codice resta nascosta anche se il listino salvato la da' ancora per visibile */
		finishes: list(defaults.finishes, s.finishes).map((f) => (defaults.finishes.some((d) => d.id === f.id && d.ritirata) ? { ...f, visible: false, ritirata: true } : f)),
		listino: undefined // il listino non appartiene al config salvato: lo riaggancia loadEngine
	};
}

/** Avvio produzione per una quantità: lo scaglione più basso che la contiene, altrimenti quello pieno */
export function setupFor(cfg: EngineConfig, qty: number): number {
	for (const t of cfg.setupTiers ?? []) if (qty <= t.upTo) return t.setup;
	return cfg.setup;
}

export const sale = (c: CostItem) => c.costM2 * (1 + (c.markup ?? 0));
export const resinSaleCm2 = (r: EngineConfig['resin']) => (r.costKg / 1000) * r.gramsPerCm2 * (1 + r.markup);

/** Il passo "Materiale" si mostra solo se c'è una scelta */
export const showMaterialStep = (cfg: EngineConfig) => cfg.materials.filter((m) => m.visible).length > 1;
/** Il passo "Lamina protettiva" esiste solo nei prodotti con lamina e se c'è una scelta */
/** Il passo della finitura si mostra quando c'e' da scegliere, oppure quando la scelta e' una sola ma e' una lavorazione vera
 *  (adesivi in rilievo: solo «UV opaca»): il cliente la vede, con la sua nota, e il prezzo la comprende. Con la sola voce
 *  «nessuna» il passo resta nascosto. */
export const showFinishStep = (cfg: EngineConfig) => {
	if (cfg.kind !== 'lamina') return false;
	const v = cfg.finishes.filter((f) => f.visible);
	return v.length > 1 || (v.length === 1 && v[0].laminate);
};

export function rangeFactor(steps: RangeStep[], value: number): number {
	let f = steps[0]?.factor ?? 1;
	for (const s of steps) if (value >= s.from) f = s.factor;
	return f;
}

export function roundHalf(v: number): number {
	return Math.round(v * 2) / 2;
}

export interface Breakdown {
	m2: number;
	cm2: number;
	cr: number;
	pr: number;
	material: number;
	print: number;
	laminate: number;
	resin: number;
	setup: number;
	/* solo con il listino 2027 */
	sconto?: number; // sconto volume applicato (0..1)
	aumento?: number; // aumento generale + correttivi, in €
	lavoro?: number; // lavoro, in €
	k?: number;
}
export interface Quote {
	net: number;
	gross: number;
	perPiece: number; // sul prezzo mostrato (netto o lordo)
	perPieceNet: number;
	credit: number;
	breakdown: Breakdown;
}

export function quoteWith(cfg: EngineConfig, o: { w: number; h: number; forma: string; materiale: string; finitura: string; qty: number; vatIncluded: boolean }): Quote {
	const qty = Math.max(1, Math.round(o.qty));
	if (cfg.listino) { const q27 = quoteListino(cfg, cfg.listino.L, cfg.listino.slug, { ...o, qty }); if (q27) return q27; }
	const m2 = ((o.w * o.h) / 1_000_000) * qty;
	const cm2 = ((o.w * o.h) / 100) * qty;
	const cr = rangeFactor(cfg.commercialRange, m2);
	const pr = rangeFactor(cfg.priceRange, qty);
	const crF = 1 + cr; // come nel foglio: (1 + E2)
	const prF = 1 + pr; // come nel foglio: (1 + E3)
	const mat = cfg.materials.find((m) => m.id === o.materiale) ?? cfg.materials.find((m) => m.visible) ?? cfg.materials[0];
	const fin = cfg.finishes.find((f) => f.id === o.finitura);
	const material = sale(mat) * m2 * crF * prF;
	const print = sale(cfg.print) * m2 * crF * prF;
	const laminate = cfg.kind === 'lamina' && fin?.laminate ? sale(cfg.laminate) * m2 * crF * prF : 0;
	const resin = cfg.kind === 'resina' ? resinSaleCm2(cfg.resin) * cm2 * prF : 0;
	const setup = setupFor(cfg, qty);
	const net = Math.round((material + print + laminate + resin + setup) * 100) / 100;
	const gross = Math.round(net * cfg.vat * 100) / 100;
	const shown = o.vatIncluded ? gross : net;
	return {
		net,
		gross,
		perPiece: shown / qty,
		perPieceNet: net / qty,
		credit: net * cfg.creditRate,
		breakdown: { m2, cm2, cr, pr, material, print, laminate, resin, setup }
	};
}

/** Prezzo con la regola unica del listino 2027 (null se il prodotto non e' nel listino) */
function quoteListino(cfg: EngineConfig, L: Listino, slug: string, o: { w: number; h: number; materiale: string; finitura: string; qty: number; vatIncluded: boolean }): Quote | null {
	const p = L.prodotti.find((x) => x.id === slug);
	if (!p) return null;
	const mat = cfg.materials.find((m) => m.id === o.materiale) ?? cfg.materials.find((m) => m.visible) ?? cfg.materials[0];
	const fin = cfg.finishes.find((f) => f.id === o.finitura);
	const inListino = L.materiali.some((m) => m.id === mat?.id);
	const r = prezzoListino(L, p, {
		mat: inListino ? mat?.id : undefined,
		supCosto: inListino ? undefined : mat ? sale(mat) : 0,
		fin: finituraListino(L, p, cfg.kind, o.finitura, !!fin?.laminate),
		w: o.w, h: o.h, q: o.qty
	});
	const gross = r.lordo;
	const net = Math.round((gross / (1 + numL(L.comune.iva) / 100)) * 100) / 100;
	const shown = o.vatIncluded ? gross : net;
	return {
		net, gross, perPiece: shown / o.qty, perPieceNet: net / o.qty, credit: net * cfg.creditRate,
		breakdown: { m2: r.m2, cm2: r.cm2, cr: 0, pr: -r.sconto, material: r.supporto, print: r.stampa, laminate: r.finitura, resin: r.resina, setup: r.fisso, sconto: r.sconto, aumento: r.aumento, lavoro: r.pezzi, k: r.k }
	};
}

/** Prezzo "a partire da" di un prodotto: quantità minima, misura più piccola proposta,
 *  primo materiale visibile, finitura più economica; IVA inclusa, arrotondato per eccesso */
export function lowestPrice(cfg: EngineConfig): number {
	const sh = cfg.shapes.find((s) => s.visible) ?? cfg.shapes[0];
	const mat = cfg.materials.find((m) => m.visible) ?? cfg.materials[0];
	const [w, h] = sh?.ratio ? startSize(cfg, sh.id, sh.ratio) : sh?.presets?.length && !cfg.size.minByShape ? [Math.max(cfg.size.minMm, Math.min(...sh.presets)), Math.max(cfg.size.minMm, Math.min(...sh.presets))] : startSize(cfg, sh?.id ?? 'sagomato', 1);
	const fins = cfg.finishes.filter((f) => f.visible);
	const ids = fins.length ? fins.map((f) => f.id) : ['nessuna'];
	const qty = cfg.quantities[0] ?? 1;
	const best = Math.min(...ids.map((finitura) => quoteWith(cfg, { w, h, forma: sh?.id ?? 'sagomato', materiale: mat?.id ?? 'bianco', finitura, qty, vatIncluded: true }).gross));
	return Math.ceil(best);
}

/** Minimo (lato corto) di una sagoma */
export function minForShape(cfg: EngineConfig, forma: string): number {
	const m = cfg.size.minByShape?.[forma];
	if (m) return Math.max(cfg.size.minMm, m);
	return forma === 'sagomato' ? Math.max(cfg.size.minMm, cfg.size.minMmDiecut ?? 0) : cfg.size.minMm;
}
const r5 = (v: number) => Math.round(v / 5) * 5;
const half = (v: number) => Math.round(v * 2) / 2;
/** Misura di partenza: il lato corto e' il minimo della sagoma, il lato lungo segue la proporzione */
export function startSize(cfg: EngineConfig, forma: string, ratio: number): [number, number] {
	const st = cfg.size.startByShape?.[forma];
	if (st && st[0] > 0 && st[1] > 0) return [half(Math.min(cfg.size.maxMm, st[0])), half(Math.min(cfg.size.maxMm, st[1]))];
	const m = minForShape(cfg, forma);
	const r = ratio > 0 ? ratio : 1;
	/* misura di partenza dichiarata (es. vetrofanie 50 mm): vale sul lato lungo, l'altro segue la proporzione del file,
	   senza mai scendere sotto il minimo del lato corto */
	const dm = cfg.size.defaultMm ?? 0;
	if (forma === 'sagomato' && dm > m) {
		const long = Math.min(cfg.size.maxMm, dm), short = Math.max(m, long / Math.max(r, 1 / r));
		return r >= 1 ? [half(Math.max(long, short * r)), half(short)] : [half(short), half(Math.max(long, short / r))];
	}
	if (r >= 1) return [half(Math.min(cfg.size.maxMm, m * r)), m];
	return [m, half(Math.min(cfg.size.maxMm, m / r))];
}
/** Le quattro misure proposte: la minima e tre piu' grandi (dalle misure della sagoma, altrimenti x1,5 x2 x3) */
export function sizeProposals(cfg: EngineConfig, forma: string, ratio: number, presets: number[], snap: (mm: number) => number = half): [number, number][] {
	const [w0, h0] = startSize(cfg, forma, ratio);
	/* la proporzione delle proposte segue la misura di partenza (rettangolo 40x20 -> proposte 2:1) */
	const r = cfg.size.startByShape?.[forma] ? (h0 > 0 ? w0 / h0 : 1) : (ratio > 0 ? ratio : 1);
	const fromW = (w: number): [number, number] => [snap(w), snap(w / r)];
	const out: [number, number][] = [[w0, h0]];
	const cand = presets.filter((p) => p > w0 + 2).sort((a, b) => a - b);
	for (const p of cand) { if (out.length >= 4) break; out.push(fromW(p)); }
	for (const k of [1.5, 2, 3]) { if (out.length >= 4) break; const w = r5(w0 * k); if (!out.some(([x]) => Math.abs(x - w) < 2) && w <= cfg.size.maxMm) out.push(fromW(w)); }
	return [out[0], ...out.slice(1).sort((a, b) => a[0] - b[0])].slice(0, 4);
}

/**
 * Misura a proporzione bloccata (sagomato, tondo, quadrato): dato il lato scritto dal cliente,
 * l'altro segue la proporzione del disegno e NESSUN lato scende sotto il minimo della sagoma.
 * Se il lato corto finirebbe sotto il minimo, si ingrandisce tutto finche' il lato corto e' il minimo
 * (file 50x70, minimo 30: niente 40x25, si va a 30x42). Il massimo taglia solo se resta sopra il minimo.
 */
export function proportionalSize(cfg: EngineConfig, forma: string, wWanted: number, ratio: number): [number, number] {
	const rule = sizeRule(cfg, forma), max = cfg.size.maxMm;
	const r = ratio > 0 ? ratio : 1;
	let W = wWanted > 0 ? wWanted : rule.long, H = W / r;
	const short = Math.min(W, H);
	if (short < rule.short) { const k = rule.short / short; W *= k; H *= k; }
	const long0 = Math.max(W, H);
	if (long0 < rule.long) { const k = rule.long / long0; W *= k; H *= k; }
	const long = Math.max(W, H);
	if (long > max) { const k = max / long; if (Math.min(W, H) * k >= rule.short) { W *= k; H *= k; } }
	W = roundHalf(W); H = roundHalf(H);
	// mezzo millimetro di arrotondamento non deve portare sotto i minimi
	if (Math.max(W, H) < rule.long) { if (W >= H) W = rule.long; else H = rule.long; }
	if (W < rule.short) W = rule.short;
	if (H < rule.short) H = rule.short;
	return [W, H];
}

/**
 * Minimi di una sagoma: `short` vale per il lato corto, `long` per il lato lungo.
 * Di solito coincidono (minimo della sagoma su tutti e due i lati); con `minLongByShape` basta che il
 * lato lungo arrivi al minimo e il corto segue la proporzione del disegno (resta solo il minimo tecnico di 1 mm).
 */
export function sizeRule(cfg: EngineConfig, forma: string): { short: number; long: number } {
	const L = cfg.size.minLongByShape?.[forma];
	if (L && L > 0) return { short: 1, long: L };
	const m = minForShape(cfg, forma);
	return { short: m, long: m };
}

/** Misura consigliata dalla proporzione del file */
export function suggestedSize(ratio: number): [number, number] {
	const nearSquare = ratio > 0.85 && ratio < 1.18;
	if (nearSquare) return [50, 50];
	return ratio > 1 ? [70, Math.max(10, Math.round(70 / ratio))] : [Math.max(10, Math.round(70 * ratio)), 70];
}

export const eur0 = (v: number) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always', maximumFractionDigits: 0 }).format(v);
export const eur2 = (v: number) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
