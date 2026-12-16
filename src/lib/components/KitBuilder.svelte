<script lang="ts">
	/**
	 * Kit di adesivi: bustina trasparente con cavallotto personalizzato e fino a 6 adesivi.
	 * Stesso schema degli altri preventivatori (anteprima a sinistra, passaggi a destra, riepilogo
	 * sotto). Passaggi: materiale (uno per tutto il kit) → cavallotto → adesivi → quantita'.
	 * Ogni file passa da un popup con il motore degli adesivi personalizzati (bordo, sfondo, zoom,
	 * misura); alla conferma l'adesivo cade nella bustina, dove si puo' spostare col mouse.
	 */
	import { goto } from '$app/navigation';
	import { track } from '$lib/tracking';
	import { klaviyo } from '$lib/klaviyo';
	import FreeShippingBar from './FreeShippingBar.svelte';
	import { readCart, cartGross as cartGrossOf, onCartChange } from '$lib/cart';
	import { onMount } from 'svelte';
	import { addToCart, removeFromCart } from '$lib/cart';
	import { deleteCartFile, saveCartFile, saveCartPreview } from '$lib/utils/draftStore';
	import { kitQuote, KIT_QTY, KIT_SIZES, KIT_MAX } from '$lib/pricing/kit';
	import { MM_PER_IN, mmToUnit, unitToMm, snapMm } from '$lib/i18n';
	import type { EngineConfig } from '$lib/pricing/engine';
	import EnginePreview from './EnginePreview.svelte';
	import { usaLingua } from '$lib/traduzioni';
	import { formatAmount, sceltaIva, toCurrency } from '$lib/i18n';
	import '$lib/styles/pvx.css';
	const { t, lang, locale, prezzo, prezzoUnit, numero, path, unit, misuraU, misure } = usaLingua();
	const inU = (mm: number) => (unit === 'in' ? Math.round(mmToUnit(mm, unit) * 100) / 100 : mm);
	/* misure proposte: mm dal listino, pollici tondi sul sito USA */
	const SIZES = unit === 'in' ? [1.5, 2, 2.5, 3].map((i) => i * MM_PER_IN) : KIT_SIZES;
	/** etichetta di una voce del listino (materiale, lamina, sagoma) nella lingua: dal catalogo se c'e', altrimenti quella del listino */
	const opz = (id: string, campo: 'label' | 'description' | 'tag', fallback?: string) => { const k = `kit.opzioni.${id}.${campo}`; const v = t(k); return v === k ? (fallback ?? '') : v; };
	/* soglia della spedizione gratuita del locale (50 € IT, 69 € UE, 99 $ USA), mai scritta a mano */
	const soglia = formatAmount(locale.freeShipping, locale, 0);

	/* totale prodotti gia' nel carrello (per la barra della spedizione gratuita) */
	let cartGross = $state(0);
	onMount(() => { cartGross = cartGrossOf(); return onCartChange(() => { cartGross = cartGrossOf(); }); });
	let { cfg, shipDate }: { cfg: EngineConfig; shipDate: string } = $props();
	onMount(() => { setTimeout(() => track.viewItem({ product: 'kit_adesivi', productName: 'Kit di adesivi', forma: 'kit', w: 50, h: 50, materiale, finitura, qty, gross: q.gross }), 500); });

	/* misure del cavallotto (linguetta piegata: il fronte e' 80 x 40 mm) */
	const CAV = { w: 80, h: 40 };
	/* regolazioni fatte a mano nel motore (zoom, spostamento): si rimettono quando l'anteprima si rifa' */
	type View = { zoom: number; dx: number; dy: number };
	type Cut = { x: number; y: number; w: number; h: number };
	/** regolazioni del motore che hanno prodotto l'anteprima */
	type Stato = Record<string, unknown>;
	type Render = { png: string; w: number; h: number; view: View | null; cut: Cut | null; stato: Stato | null };
	type Slot = { file: File | null; png: string | null; w: number; h: number; cfgW: number; cfgH: number; misura: number; forma: string; x: number; y: number; rot: number; dropped: boolean; landed: boolean; busy: boolean; stato: Stato | null };
	const blank = (): Slot => ({ file: null, png: null, w: 0, h: 0, cfgW: 0, cfgH: 0, misura: 50, forma: 'sagomato', x: 0, y: 0, rot: 0, dropped: false, landed: false, busy: false, stato: null });
	let slots = $state<Slot[]>(Array.from({ length: KIT_MAX }, blank));
	/* `prova` = l'istantanea intera del motore (png e' gia' ritagliato a misura): e' quella che lo studio confronta */
	let cav = $state<{ file: File | null; png: string | null; prova: string | null; stato: Stato | null }>({ file: null, png: null, prova: null, stato: null });
	/* misura libera: lato lungo fra questi limiti */
	const FREE_MIN = 15, FREE_MAX = 120;
	const clampMM = (v: number) => snapMm(Math.max(FREE_MIN, Math.min(FREE_MAX, v || 0)), unit);
	const MATERIALS = $derived(cfg.materials.filter((m) => m.visible));
	const FINISHES = $derived(cfg.finishes.filter((f) => f.visible));
	let materiale = $state('bianco');
	let finitura = $state('');
	let qty = $state(10);
	let vatIncluded = $state(true);
	let step = $state<'materiale' | 'cavallotto' | 'adesivi' | 'qty'>('materiale');
	const STEPS = ['materiale', 'cavallotto', 'adesivi', 'qty'] as const;
	const stepNo = (s: string) => STEPS.indexOf(s as (typeof STEPS)[number]) + 1;
	let adding = $state(false);
	let flash = $state('');
	const SHAPES = $derived(cfg.shapes.filter((sh) => sh.visible));
	/* la prima scelta e' SENZA lamina: il prezzo iniziale e' il piu' basso */
	$effect(() => { if (!MATERIALS.some((m) => m.id === materiale)) materiale = MATERIALS[0]?.id ?? 'bianco'; if (!FINISHES.some((f) => f.id === finitura)) finitura = FINISHES.find((f) => !f.laminate)?.id ?? FINISHES[0]?.id ?? 'nessuna'; });
	const material = $derived(MATERIALS.find((m) => m.id === materiale));
	const finish = $derived(FINISHES.find((f) => f.id === finitura));
	const filled = $derived(slots.filter((s) => s.file));
	const n = $derived(filled.length);
	const misuraMedia = $derived(n ? Math.round(filled.reduce((a, s) => a + s.misura, 0) / n) : 50);
	const q = $derived(kitQuote(cfg, { materiale, finitura, misura: misuraMedia, n: n || KIT_MAX, qty }));
	const ready = $derived(n > 0 && !!cav.png && slots.every((s) => !s.busy));
	/* nuova grafica: totali con i centesimi solo quando ci sono, prezzo a kit a due decimali, risparmio rispetto alla prima fascia */
	const eurT = (v: number) => { const c = toCurrency(v, locale.currency); return prezzo(v, Math.abs(c - Math.round(c)) > 0.004 ? 2 : 0); };
	const unitP = (v: number) => locale.currency === 'EUR' ? new Intl.NumberFormat(locale.intl, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v) : prezzoUnit(v);
	const baseKit = $derived(kitQuote(cfg, { materiale, finitura, misura: misuraMedia, n: n || KIT_MAX, qty: KIT_QTY[0] }).perKitGross);
	/* barra d'acquisto fissa: compare quando il preventivatore entra nello schermo */
	let sezione = $state<HTMLElement | undefined>();
	let barraOff = $state(true);
	onMount(() => {
		const on = () => { if (sezione) barraOff = sezione.getBoundingClientRect().top > window.innerHeight - 160; };
		on();
		addEventListener('scroll', on, { passive: true }); addEventListener('resize', on);
		return () => { removeEventListener('scroll', on); removeEventListener('resize', on); };
	});

	/* ---- popup con il motore: cavallotto o adesivo ---- */
	type Pop = { kind: 'cav' | 'sticker'; key: string; index: number; file: File; misura: number; forma: string; w: number; h: number; ratio: number; last: Render | null; busy: boolean; covered: boolean; forced: number };
	let pop = $state<Pop | null>(null);
	/* UN MOTORE PER OGNI FILE, sempre montato (nascosto quando il popup e' chiuso).
	   Cambiando materiale ogni motore ridisegna solo l'aspetto in pochi decimi di secondo, senza
	   ricaricare il file: prima si rifacevano scontorno e taglio di tutti i file uno alla volta
	   (lentissimo, e un adesivo sagomato era uscito quadrato). Il cavallotto e' stampato su
	   cartoncino bianco: il suo motore resta bianco qualunque materiale si scelga. */
	type Eng = { key: string; kind: 'cav' | 'sticker'; index: number; file: File };
	let engines = $state<Eng[]>([]);
	let engRefs = $state<Record<string, EnginePreview | undefined>>({});
	const keyOf = (kind: 'cav' | 'sticker', index: number) => (kind === 'cav' ? 'cav' : `s${index}`);
	/* misura e sagoma chieste al motore di un file: quelle del popup finche' e' aperto, poi quelle confermate */
	function engForma(e: Eng) { if (e.kind === 'cav') return 'rettangolare'; return pop?.key === e.key ? pop.forma : (slots[e.index]?.forma ?? 'sagomato'); }
	function engW(e: Eng) { if (e.kind === 'cav') return CAV.w; return pop?.key === e.key ? pop.w : (slots[e.index]?.cfgW || 0); }
	function engH(e: Eng) { if (e.kind === 'cav') return CAV.h; return pop?.key === e.key ? pop.h : (slots[e.index]?.cfgH || 0); }
	const equal = (forma: string) => forma === 'tondo' || forma === 'quadrato';
	const ACCEPT = 'image/png,image/jpeg,image/svg+xml,application/pdf';
	function ok(f: File) { return /^image\//.test(f.type) || /\.(pdf|svg|png|jpe?g|webp)$/i.test(f.name); }
	function openPop(kind: 'cav' | 'sticker', index: number, file: File) {
		if (!ok(file)) return;
		const misura = kind === 'sticker' ? (slots[index]?.misura || 50) : CAV.w;
		const forma = kind === 'sticker' ? (slots[index]?.forma || 'sagomato') : 'rettangolare';
		const key = keyOf(kind, index);
		pop = { kind, key, index, file, misura, forma, w: kind === 'cav' ? CAV.w : misura, h: kind === 'cav' ? CAV.h : Math.round(misura * 0.8), ratio: 0, last: null, busy: true, covered: false, forced: 0 };
		if (kind === 'sticker') setPopSize(misura);
		const e = engines.find((x) => x.key === key);
		if (!e) engines.push({ key, kind, index, file });
		else if (e.file !== file) e.file = file;
		/* stesso file gia' nel motore (si riapre il popup): nessun nuovo caricamento, si chiede l'istantanea */
		else setTimeout(() => engRefs[key]?.post('snapshot'), 150);
	}
	/** il cavallotto va riempito tutto: zoom del disegno fino a coprire 80 x 40 (dalle proporzioni del file) */
	async function coverCav(srcMM?: { w: number; h: number } | null) {
		if (!pop || pop.kind !== 'cav') return;
		let ratio = srcMM && srcMM.w > 0 && srcMM.h > 0 ? srcMM.w / srcMM.h : 0;
		if (!ratio && /^image\//.test(pop.file.type)) { try { const im = await load(URL.createObjectURL(pop.file)); ratio = im.width / im.height; } catch { /* niente */ } }
		if (!ratio) return;
		const card = CAV.w / CAV.h;
		const zoom = Math.round((ratio >= card ? ratio / card : card / ratio) * 100);
		engRefs[pop.key]?.post('zoom', { value: Math.min(400, zoom) });   /* un A4 verticale su 80x40 vuole il 283% */
	}
	type R = { png: string | null; name?: string | null; shape?: string | null; w: number; h: number; srcMM?: { w: number; h: number } | null; view?: View | null; cut?: Cut | null; stato?: Stato | null };
	const ENGINE_SHAPE: Record<string, string> = { sagomato: 'diecut', tondo: 'circle', quadrato: 'square', ovale: 'ellipse', rettangolare: 'rect' };
	function engRender(e: Eng, r: R) {
		if (!r.png) return;
		if (r.name && r.name !== baseName(e.file)) return;
		if (pop && pop.key === e.key) { popRender(r); return; }
		/* popup chiuso: e' il file confermato che si ridisegna (materiale cambiato). Un file caricato
		   e poi annullato non deve sovrascrivere quello confermato */
		if (e.kind === 'cav') { if (e.file === cav.file) cropCut(r.png, r.cut ?? null).then((png) => { if (cav.file === e.file && cav.png !== png) { cav.png = png; cav.prova = r.png; cav.stato = r.stato ?? null; } }); return; }
		const s = slots[e.index]; if (!s || s.file !== e.file) return;
		if (s.png !== r.png) { s.png = r.png; s.stato = r.stato ?? null; s.w = r.w; s.h = r.h; }
		s.busy = false;
	}
	function popRender(r: R) {
		if (!pop || !r.png) return;
		if (r.shape && ENGINE_SHAPE[pop.forma] && r.shape !== ENGINE_SHAPE[pop.forma]) return;   /* istantanea di un'altra sagoma, in ritardo */
		/* al caricamento il motore propone una misura sua (dalle proporzioni del file): per il
		   cavallotto e le forme geometriche la misura e' quella del kit, e si impone subito */
		if ((pop.kind === 'cav' || !(pop.forma === 'sagomato')) && pop.forced < 3 && (Math.abs(r.w - pop.w) > 0.6 || Math.abs(r.h - pop.h) > 0.6)) {
			pop.forced++;
			const cav_ = pop.kind === 'cav';
			engRefs[pop.key]?.post('config', { config: { forma: pop.forma, w: pop.w, h: pop.h, materiale: cav_ ? 'bianco' : materiale, lamina: cav_ ? 'nessuna' : finitura, prodotto: 'sticker', noang: cav_ } });
			return;
		}
		pop.last = { png: r.png, w: r.w, h: r.h, view: r.view ?? null, cut: r.cut ?? null, stato: r.stato ?? null }; pop.busy = false;
		if (pop.kind === 'sticker' && pop.forma === 'sagomato' && r.w > 0 && r.h > 0 && !pop.ratio) { pop.ratio = r.w / r.h; setPopSize(pop.misura); }
		if (pop.kind === 'cav' && !pop.covered) { pop.covered = true; coverCav(r.srcMM); }
	}
	function setPopSize(m: number) {
		if (!pop) return;
		m = clampMM(m); pop.misura = m;
		if (equal(pop.forma)) { pop.w = m; pop.h = m; }
		else if (pop.forma === 'sagomato') { const r = pop.ratio || 1.25; if (r >= 1) { pop.w = m; pop.h = Math.round((m / r) * 2) / 2; } else { pop.h = m; pop.w = Math.round(m * r * 2) / 2; } }
		else { pop.w = m; pop.h = Math.round(m * 0.66 * 2) / 2; }
		pop.busy = true;
	}
	/** misura libera su ovale e rettangolo: larghezza e altezza indipendenti */
	function setPopWH(w: number, h: number) {
		if (!pop) return;
		pop.w = clampMM(w); pop.h = clampMM(h); pop.misura = Math.max(pop.w, pop.h); pop.busy = true;
	}
	function setPopShape(forma: string) { if (!pop) return; pop.forma = forma; pop.ratio = 0; pop.forced = 0; pop.last = null; setPopSize(pop.misura); }
	function confirmPop() {
		if (!pop?.last) return;
		if (pop.kind === 'cav') {
			/* il cavallotto si ritaglia a misura esatta (senza il margine dell'istantanea): copre tutta la linguetta */
			const p = pop, last = pop.last; pop = null;
			cropCut(last.png, last.cut).then((png) => { cav = { file: p.file, png, prova: last.png, stato: last.stato }; });
			if (step === 'cavallotto') step = 'adesivi'; return;
		}
		const s = slots[pop.index];
		s.file = pop.file; s.png = pop.last.png; s.stato = pop.last.stato ? $state.snapshot(pop.last.stato) : null; s.w = pop.last.w; s.h = pop.last.h; s.cfgW = pop.w; s.cfgH = pop.h; s.misura = pop.misura; s.forma = pop.forma;
		s.rot = Math.round((Math.random() * 24 - 12) * 10) / 10;
		s.x = Math.round(Math.random() * 30 - 15); s.y = -Math.min(5, filled.length - 1) * 7;
		s.dropped = true; s.landed = false;
		const idx = pop.index; setTimeout(() => { if (slots[idx]?.file === s.file) slots[idx].landed = true; }, 1300);   /* anche senza animazione (riduci movimento) */
		pop = null;
		if (n >= KIT_MAX && step === 'adesivi') step = 'qty';
	}
	/** popup chiuso senza confermare: il motore torna al file confermato (o sparisce) */
	function cancelPop() {
		if (!pop) return;
		const key = pop.key, kind = pop.kind, index = pop.index; pop = null;
		const confirmed = kind === 'cav' ? cav.file : slots[index]?.file;
		const i = engines.findIndex((x) => x.key === key);
		if (i < 0) return;
		if (confirmed) engines[i].file = confirmed; else engines.splice(i, 1);
	}
	const baseName = (f: File) => f.name.replace(/\.[^.]+$/, '');
	async function cropCut(png: string, cut: Cut | null): Promise<string> {
		if (!cut || cut.w < 2 || cut.h < 2) return png;
		try {
			const im = await load(png); const c = document.createElement('canvas'); c.width = Math.round(cut.w); c.height = Math.round(cut.h);
			const g = c.getContext('2d'); if (!g) return png;
			g.drawImage(im, cut.x, cut.y, cut.w, cut.h, 0, 0, c.width, c.height); return c.toDataURL('image/png');
		} catch { return png; }
	}

	/* ---- caricamento ---- */
	function pickCav(e: Event) { const f = (e.currentTarget as HTMLInputElement).files?.[0]; (e.currentTarget as HTMLInputElement).value = ''; if (f) openPop('cav', 0, f); }
	function pickSlot(e: Event, i: number) { const f = (e.currentTarget as HTMLInputElement).files?.[0]; (e.currentTarget as HTMLInputElement).value = ''; if (f) openPop('sticker', i, f); }
	function removeSticker(i: number) { slots[i] = blank(); const k = engines.findIndex((x) => x.key === keyOf('sticker', i)); if (k >= 0) engines.splice(k, 1); }
	let over = $state(false);
	/** file trascinati sulla bustina: si apre il popup per il primo, gli altri restano in attesa */
	let pending: File[] = [];
	function onDrop(e: DragEvent) {
		e.preventDefault(); over = false;
		const list = Array.from(e.dataTransfer?.files ?? []).filter(ok);
		if (!list.length) return;
		if (!cav.png && step !== 'adesivi') { openPop('cav', 0, list[0]); pending = list.slice(1); return; }
		pending = list; nextPending();
	}
	function nextPending() {
		if (pop) return;
		const f = pending.shift(); if (!f) return;
		const i = slots.findIndex((s) => !s.file);
		if (i < 0) { flash = t('kit.builder.adesivi.completo', { max: KIT_MAX }); pending = []; return; }
		openPop('sticker', i, f);
	}
	$effect(() => { if (!pop && pending.length) setTimeout(nextPending, 250); });

	/* ---- materiale cambiato: i motori (sempre accesi) ridisegnano da soli; qui solo lo stato "aggiorno" ---- */
	let lastMat = '';
	$effect(() => {
		const key = `${materiale}|${finitura}`;
		if (key === lastMat) return;
		const first = lastMat === ''; lastMat = key;
		if (first) return;
		slots.forEach((sl) => { if (sl.file) sl.busy = true; });
		/* rete di sicurezza: se un motore non risponde, il kit non resta bloccato */
		setTimeout(() => slots.forEach((sl) => { sl.busy = false; }), 15000);
	});

	/* ---- adesivi trascinabili dentro la bustina ---- */
	let inner = $state<HTMLDivElement | undefined>();
	let drag: { i: number; sx: number; sy: number; x0: number; y0: number } | null = null;
	let top = $state(10);
	function down(e: PointerEvent, i: number) {
		const s = slots[i]; if (!s.landed) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		drag = { i, sx: e.clientX, sy: e.clientY, x0: s.x, y0: s.y };
		top += 1; (e.currentTarget as HTMLElement).style.zIndex = String(top);
		e.preventDefault();
	}
	function move(e: PointerEvent) {
		if (!drag || !inner) return;
		const W = inner.clientWidth, H = inner.clientHeight;
		const x = drag.x0 + ((e.clientX - drag.sx) / W) * 100, y = drag.y0 + ((e.clientY - drag.sy) / H) * 100;
		slots[drag.i].x = Math.max(-34, Math.min(34, x)); slots[drag.i].y = Math.max(-62, Math.min(6, y));
	}
	function up() { drag = null; }

	/* ---- foto del kit per carrello e ordine ---- */
	async function kitPhoto(): Promise<Blob | null> {
		const W = 900, H = 1100, c = document.createElement('canvas'); c.width = W; c.height = H;
		const g = c.getContext('2d'); if (!g) return null;
		g.fillStyle = '#f4f5f8'; g.fillRect(0, 0, W, H);
		const bx = 150, by = 210, bw = 600, bh = 800;
		const rr = (x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
		g.save(); g.shadowColor = 'rgba(0,0,0,0.18)'; g.shadowBlur = 40; g.shadowOffsetY = 18; rr(bx, by, bw, bh, 26); g.fillStyle = 'rgba(255,255,255,0.72)'; g.fill(); g.restore();
		const imgs = await Promise.all(filled.map((s) => load(s.png!)));
		g.save(); rr(bx + 6, by + 6, bw - 12, bh - 12, 22); g.clip();
		imgs.forEach((im, k) => { const s = filled[k]; const sw = bw * 0.62, sh = sw * (im.height / im.width); const cx = bx + bw / 2 + (s.x / 100) * bw, cy = by + bh - sh / 2 - 70 + (s.y / 100) * bh; g.save(); g.translate(cx, cy); g.rotate((s.rot * Math.PI) / 180); g.shadowColor = 'rgba(0,0,0,0.25)'; g.shadowBlur = 14; g.shadowOffsetY = 6; g.drawImage(im, -sw / 2, -sh / 2, sw, sh); g.restore(); });
		g.restore();
		g.save(); rr(bx, by, bw, bh, 26); g.clip(); const gr = g.createLinearGradient(bx, by, bx + bw, by + bh); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.05)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.28)'); gr.addColorStop(1, 'rgba(255,255,255,0.05)'); g.fillStyle = gr; g.fillRect(bx, by, bw, bh); g.restore();
		rr(bx, by, bw, bh, 26); g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 2; g.stroke();
		const cw = bw + 8, ch = Math.round((cw * CAV.h) / CAV.w), cx0 = bx - 4, cy0 = by - 60;
		g.save(); g.shadowColor = 'rgba(0,0,0,0.22)'; g.shadowBlur = 18; g.shadowOffsetY = 8; rr(cx0, cy0, cw, ch, 3); g.fillStyle = '#fff'; g.fill(); g.restore();
		if (cav.png) { try { const im = await load(cav.png); g.save(); rr(cx0, cy0, cw, ch, 3); g.clip(); g.drawImage(im, cx0, cy0, cw, ch); g.restore(); } catch { /* senza immagine */ } }
		/* le due pinzature con cui si chiude il cavallotto */
		[cx0 + cw * 0.08, cx0 + cw * 0.92 - cw * 0.085].forEach((sx) => {
			const sw = cw * 0.085, sh = ch * 0.03, sy = cy0 + ch * 0.86;
			g.save(); g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 3; g.shadowOffsetY = 1.5;
			rr(sx, sy, sw, sh, sh / 2); const mg = g.createLinearGradient(0, sy, 0, sy + sh); mg.addColorStop(0, '#f6f7f9'); mg.addColorStop(0.45, '#c9ced8'); mg.addColorStop(1, '#8e96a5'); g.fillStyle = mg; g.fill(); g.restore();
			g.strokeStyle = 'rgba(40,45,60,0.55)'; g.lineWidth = 0.8; rr(sx, sy, sw, sh, sh / 2); g.stroke();
			/* le due gambe della graffetta entrano nel cartoncino: due punti scuri alle estremita' */
			g.fillStyle = 'rgba(30,35,50,0.55)'; g.fillRect(sx + sh * 0.6, sy + sh * 0.25, sh * 0.5, sh * 0.5); g.fillRect(sx + sw - sh * 1.1, sy + sh * 0.25, sh * 0.5, sh * 0.5);
		});
		g.beginPath(); g.arc(cx0 + cw / 2, cy0 + 26, 11, 0, Math.PI * 2); g.fillStyle = '#f4f5f8'; g.fill(); g.strokeStyle = 'rgba(0,0,0,0.15)'; g.stroke();
		return new Promise((r) => c.toBlob(r, 'image/png'));
	}
	const load = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });

	async function addKit() {
		if (!ready || adding) return;
		adding = true;
		try {
			const photo = await kitPhoto();
			const quote = kitQuote(cfg, { materiale, finitura, misura: misuraMedia, n, qty });
			const item = addToCart({ composto: true, product: 'kit_adesivi', productName: t('checkout.carrello.kitNome'), engineProduct: 'sticker', forma: `kit${n}`, materiale, finitura, w: misuraMedia, h: misuraMedia, qty, net: quote.net, gross: quote.gross, fileName: t('checkout.carrello.kitFile', { n }) });
			try {
				/* 16/12/2026: con i file parte anche la CONFIGURAZIONE di ogni pezzo (sagoma, misura, zoom, posizione, colore)
				   e la sua anteprima approvata: lo studio riapre ogni adesivo del kit com'e' uscito dal popup */
				const pezzi = filled.map((s, i) => ({ n: i + 1, file: s.file?.name, forma: s.forma, w: s.w, h: s.h, stato: s.stato }));
				const layout = { kit: { materiale, finitura }, cavallotto: { file: cav.file?.name, w: CAV.w, h: CAV.h, stato: cav.stato }, pezzi };
				await saveCartFile(`${item.id}:layout`, new File([JSON.stringify(layout)], 'layout.json', { type: 'application/json' }));
				const png = async (chiave: string, src: string | null) => { if (src) await saveCartFile(`${item.id}:${chiave}`, new File([await (await fetch(src)).blob()], 'prova.png', { type: 'image/png' })); };
				if (cav.file) { await saveCartFile(item.id, cav.file); await saveCartFile(item.id + ':cav', cav.file); await png('pcav', cav.prova); }
				let k = 0; for (const s of filled) if (s.file) { k++; await saveCartFile(`${item.id}:s${k}`, s.file); await png(`p${k}`, s.png); }
			} catch (e) {
				removeFromCart(item.id); void deleteCartFile(item.id);
				flash = t('checkout.errori.fileNonCaricato', { nome: item.fileName ?? '', errore: e instanceof Error ? e.message : String(e) });
				step = 'adesivi';
				return;
			}
			if (photo) await saveCartPreview(item.id, photo);
			track.addToCart({ product: 'kit_adesivi', productName: 'Kit di adesivi', forma: `kit${n}`, w: misuraMedia, h: misuraMedia, materiale, finitura, qty, gross: quote.gross });
			klaviyo.addedToCart({ productId: `kit_adesivi_kit${n}`, productName: `Kit di adesivi (${n} adesivi)`, quantity: qty, dimension: `${misuraMedia} x ${misuraMedia} mm`, material: materiale, price: quote.gross });
			await goto(path('/checkout'));
		} finally { adding = false; }
	}
</script>

<section class="pvx kitcfg" id="configura" bind:this={sezione}>
	<!-- ANTEPRIMA: la bustina -->
	<div class="pvx__stage">
		<div class="kit__stage" class:is-over={over} role="region" aria-label={t('kit.builder.anteprima')} ondragover={(e) => { e.preventDefault(); over = true; }} ondragleave={() => (over = false)} ondrop={onDrop}>
			<div class="bag">
				<label class="cav" class:has={!!cav.png} title={t('kit.builder.caricaCavallottoTitolo')}>
					<input type="file" hidden accept={ACCEPT} onchange={pickCav} />
					{#if cav.png}<img src={cav.png} alt={t('kit.builder.cavallottoAlt')} />{:else}<span class="cav__plus">+</span><span class="cav__txt">{t('kit.builder.caricaCavallotto')}</span>{/if}
					<i class="cav__hole"></i>
					<i class="cav__staple cav__staple--l"></i><i class="cav__staple cav__staple--r"></i>
				</label>
				<div class="bag__body">
					<i class="bag__zip"></i>
					<div class="bag__inner" role="presentation" bind:this={inner} onpointermove={move} onpointerup={up} onpointercancel={up}>
						{#each slots as s, i (i)}
							{#if s.png}
								<img class="stk" class:drop={s.dropped && !s.landed} class:grab={s.landed} src={s.png} alt={t('kit.builder.adesivoAlt', { n: i + 1 })} draggable="false" style="--rot:{s.rot}deg; --x:{s.x}%; --y:{s.y}%; --k:{filled.indexOf(s)}" onanimationend={() => (slots[i].landed = true)} onpointerdown={(e) => down(e, i)} />
							{/if}
						{/each}
						{#if !n}<p class="bag__hint">{t('kit.builder.trascina')}<br /><small>{t('kit.builder.trascinaSub', { max: KIT_MAX })}</small></p>{/if}
					</div>
					<i class="bag__shine"></i>
					<i class="bag__fold"></i>
				</div>
			</div>
			{#if n}<p class="kit__tip">{t('kit.builder.tip')}</p>{/if}
		</div>
	</div>

	<!-- SCELTE: tutte aperte, una sotto l'altra (come il preventivatore dei prodotti) -->
	<div class="pvx__panel">
		<p class="eyebrow">{t('kit.builder.eyebrow')}</p>
		<h2 class="pvx__title">{t('kit.builder.titolo')}</h2>

		<!-- 1 materiale -->
		<div class="xg">
			<div class="xg__h"><span class="xg__n">1</span><span class="xg__t">{t('kit.builder.materiale.titolo')}</span><span class="xg__v">{material ? opz(material.id, 'label', material.label) : ''}{#if finish && FINISHES.length > 1}, {opz(finish.id, 'label', finish.label)}{/if}</span></div>
			<div class="xtiles">
				{#each MATERIALS as m (m.id)}
					<button type="button" class="xtile" class:is-on={materiale === m.id} aria-pressed={materiale === m.id} onclick={() => (materiale = m.id)}>
						{#if m.tag}<span class="xtile__tag">{opz(m.id, 'tag', m.tag)}</span>{/if}<img src={m.img} alt="" /><b>{opz(m.id, 'label', m.label)}</b>
					</button>
				{/each}
			</div>
			<p class="xg__hint xg__hint--sotto">{t('kit.builder.materiale.hint')}</p>
			{#if FINISHES.length > 1}
				<p class="xg__sub">{lang === 'it' && cfg.finishTitle ? cfg.finishTitle : t('kit.builder.materiale.lamina')}</p>
				<div class="xchips">{#each FINISHES as f (f.id)}<button type="button" class="xchip" class:is-on={finitura === f.id} aria-pressed={finitura === f.id} onclick={() => (finitura = f.id)}>{opz(f.id, 'label', f.label)}</button>{/each}</div>
			{/if}
		</div>

		<!-- 2 cavallotto -->
		<div class="xg">
			<div class="xg__h"><span class="xg__n">2</span><span class="xg__t">{t('kit.builder.cavallotto.titolo')}</span><span class="xg__v">{cav.file ? cav.file.name : t('kit.builder.cavallotto.daCaricare')}</span></div>
			<p class="xg__hint">{t('kit.builder.cavallotto.hint', { misura: misure(CAV.w, CAV.h) })}</p>
			<label class="kit__cav" class:has={!!cav.png}>
				<input type="file" hidden accept={ACCEPT} onchange={pickCav} />
				{#if cav.png}<img src={cav.png} alt="" /><span>{cav.file?.name}</span><b>{t('kit.builder.cavallotto.cambia')}</b>{:else}<span class="kit__plus">+</span><span>{t('kit.builder.cavallotto.carica')}</span>{/if}
			</label>
		</div>

		<!-- 3 adesivi -->
		<div class="xg">
			<div class="xg__h"><span class="xg__n">3</span><span class="xg__t">{t('kit.builder.adesivi.titolo')}</span><span class="xg__v">{t('kit.builder.adesivi.nDi', { n, max: KIT_MAX })}</span></div>
			<p class="xg__hint">{t('kit.builder.adesivi.hint', { max: KIT_MAX })}</p>
			<div class="kit__slots">
				{#each slots as s, i (i)}
					<label class="slot" class:has={!!s.file} class:busy={s.busy}>
						<input type="file" hidden accept={ACCEPT} onchange={(e) => pickSlot(e, i)} />
						{#if s.png}<img src={s.png} alt="" />{:else}<span class="slot__plus">+</span>{/if}
						<em>{i + 1}</em>
						{#if s.file}<button type="button" class="slot__x" aria-label={t('kit.builder.adesivi.togli')} onclick={(e) => { e.preventDefault(); removeSticker(i); }}>✕</button>{/if}
					</label>
				{/each}
			</div>
			{#if flash}<p class="kit__flash">{flash}</p>{/if}
		</div>

		<!-- 4 quantita': una riga per fascia -->
		<div class="xg" id="qty-step">
			<div class="xg__h">
				<span class="xg__n">4</span><span class="xg__t">{t('kit.builder.qty.titolo')}</span>
				{#if sceltaIva(locale)}
					<span class="xvat" role="group" aria-label={t('configuratore.nuovo.prezziIva')}>
						<button type="button" class:is-on={vatIncluded} aria-pressed={vatIncluded} onclick={() => (vatIncluded = true)}>{t('kit.builder.riepilogo.ivaInclusa')}</button>
						<button type="button" class:is-on={!vatIncluded} aria-pressed={!vatIncluded} onclick={() => (vatIncluded = false)}>{t('kit.builder.riepilogo.ivaEsclusa')}</button>
					</span>
				{/if}
			</div>
			<div class="xqlist">
				{#each KIT_QTY as k (k)}
					{@const qq = kitQuote(cfg, { materiale, finitura, misura: misuraMedia, n: n || KIT_MAX, qty: k })}
					{@const disc = Math.max(0, Math.round((1 - qq.perKitGross / baseKit) * 100))}
					<button type="button" class="xq" class:is-on={qty === k} aria-pressed={qty === k} onclick={() => (qty = k)}>
						<span class="xq__n">{numero(k)}</span>
						<span class="xq__mid"><span class="xq__u">{t('kit.builder.qty.perKit', { prezzo: unitP(vatIncluded ? qq.perKitGross : qq.perKitNet) })}</span>{#if disc > 0}<span class="xq__save">{t('configuratore.nuovo.risparmi', { n: disc })}</span>{/if}</span>
						<span class="xq__tot">{eurT(vatIncluded ? qq.gross : qq.net)}</span>
					</button>
				{/each}
			</div>
			<p class="xg__hint xg__hint--sotto">{t('kit.builder.qty.hint', { n: Math.max(1, n) })}</p>
		</div>

		<div class="pvx__ship"><FreeShippingBar gross={cartGross + q.gross} compact prefix={cartGross > 0 ? t('kit.builder.riepilogo.conCarrello') : t('kit.builder.riepilogo.conOrdine')} /></div>
		<div class="xtrust">
			<div class="xtc"><span class="xtc__ico">🚀</span><span><span class="xtc__l">{t('kit.builder.riepilogo.spedizione')}</span><b class="xtc__v">{shipDate}</b><span class="xtc__s">{t('kit.builder.riepilogo.spedizioneGratis', { soglia })}</span></span></div>
			<div class="xtc xtc--y"><span class="xtc__ico"><img src="/images/coin-sp.png" alt={t('kit.builder.riepilogo.creditoAlt')} /></span><span><span class="xtc__l">{t('kit.builder.riepilogo.credito')}</span><b class="xtc__v">{prezzo(q.net * cfg.creditRate)}</b><span class="xtc__s">{t('kit.builder.riepilogo.creditoSub')}</span></span></div>
			<div class="xtc xtc--g"><span class="xtc__ico">✅</span><span><span class="xtc__l">{t('configuratore.nuovo.controllo')}</span><b class="xtc__v">{t('configuratore.nuovo.controlloTitolo')}</b><span class="xtc__s">{t('configuratore.nuovo.controlloSotto')}</span></span></div>
		</div>
	</div>
</section>

<!-- BARRA D'ACQUISTO: gialla, fissa in basso, con totale e bottone azzurro -->
<div class="xbuy" class:is-off={barraOff} role="region" aria-label={t('configuratore.riepilogo.barraPrezzo')}>
	<div class="xbuy__in">
		<div class="xbuy__sum"><b>{t('kit.builder.qty.riepilogo', { n: numero(qty), prezzo: t('kit.builder.adesivi.nDi', { n, max: KIT_MAX }) })}</b><span>{material ? opz(material.id, 'label', material.label) : ''}{#if finish?.laminate} · {opz(finish.id, 'label', finish.label)}{/if}</span></div>
		<div class="xbuy__ship"><b>🚀 {t('configuratore.nuovo.pronto', { data: shipDate })}</b>{t('kit.builder.riepilogo.spedizioneGratis', { soglia })}</div>
		<div class="xbuy__price"><b>{eurT(vatIncluded ? q.gross : q.net)}</b><span>{t('kit.builder.qty.perKit', { prezzo: unitP(vatIncluded ? q.perKitGross : q.perKitNet) })}{#if sceltaIva(locale)} · {vatIncluded ? t('kit.builder.riepilogo.ivaInclusa') : t('kit.builder.riepilogo.ivaEsclusa')}{/if}</span></div>
		<button class="xcta" type="button" onclick={addKit} disabled={!ready || adding} title={ready ? '' : t('kit.builder.riepilogo.serve')}>{adding ? t('kit.builder.riepilogo.unAttimo') : ready ? t('kit.builder.riepilogo.aggiungi') : !cav.png ? t('kit.builder.riepilogo.caricaCavallotto') : !n ? t('kit.builder.riepilogo.caricaAdesivo') : t('kit.builder.riepilogo.unAttimo')}</button>
	</div>
</div>

<!-- POPUP: il motore per il file appena caricato (bordo, sfondo, zoom dal pannello del motore; misura qui sotto).
     Il contenitore resta nel DOM anche da chiuso: il motore dentro non si ricrea a ogni file. -->
{#if engines.length}
	<div class="modal-backdrop" role="dialog" aria-modal="true" aria-label={pop?.kind === 'cav' ? t('kit.builder.popup.cavallotto') : t('kit.builder.popup.adesivo')} hidden={!pop}>
		<div class="modal kit__modal">
			<button type="button" class="modal__close" aria-label={t('kit.builder.popup.chiudi')} onclick={cancelPop}>✕</button>
			{#if pop}
				<h3>{pop.kind === 'cav' ? t('kit.builder.popup.titoloCavallotto') : t('kit.builder.popup.titoloAdesivo', { n: pop.index + 1 })} <small>{pop.file.name}</small></h3>
				{#if pop.kind === 'sticker'}
					<div class="kit__shapes">{#each SHAPES as sh (sh.id)}<button type="button" class="kit__shape" class:is-on={pop.forma === sh.id} onclick={() => setPopShape(sh.id)}><img src={sh.img} alt="" /><b>{opz(sh.id, 'label', sh.label)}</b></button>{/each}</div>
				{/if}
			{/if}
			{#each engines as e (e.key)}
				<div class="kit__modal-engine" hidden={pop?.key !== e.key}>
					<EnginePreview bind:this={engRefs[e.key]} file={e.file} forma={engForma(e)} materiale={e.kind === 'cav' ? 'bianco' : materiale} finitura={e.kind === 'cav' ? 'nessuna' : finitura} prodotto="sticker" w={engW(e)} h={engH(e)} panel showCut={e.kind === 'sticker'} noang={e.kind === 'cav'} stage={300} onrender={(r) => engRender(e, r)} />
				</div>
			{/each}
			{#if pop}
				{#if pop.kind === 'sticker'}
					<div class="kit__row kit__row--size">
						<span class="step__hint">{t('kit.builder.popup.misura')}</span>
						<div class="kit__chips">{#each SIZES as m (m)}<button type="button" class="chip" class:is-on={pop.misura === m} onclick={() => setPopSize(m)}>{misuraU(m)}</button>{/each}</div>
						<label class="kit__free">
							<span>{t('kit.builder.popup.suMisura')}</span>
							{#if pop.forma === 'ovale' || pop.forma === 'rettangolare'}
								<input type="number" min={inU(FREE_MIN)} max={inU(FREE_MAX)} step={unit === 'in' ? '0.05' : '0.5'} value={inU(pop.w)} onchange={(e) => setPopWH(unitToMm(+e.currentTarget.value, unit), pop?.h ?? 0)} aria-label={t('kit.builder.popup.larghezza', { u: unit })} /> ×
								<input type="number" min={inU(FREE_MIN)} max={inU(FREE_MAX)} step={unit === 'in' ? '0.05' : '0.5'} value={inU(pop.h)} onchange={(e) => setPopWH(pop?.w ?? 0, unitToMm(+e.currentTarget.value, unit))} aria-label={t('kit.builder.popup.altezza', { u: unit })} /> {unit}
							{:else}
								<input type="number" min={inU(FREE_MIN)} max={inU(FREE_MAX)} step={unit === 'in' ? '0.05' : '0.5'} value={inU(pop.misura)} onchange={(e) => setPopSize(unitToMm(+e.currentTarget.value, unit))} aria-label={t('kit.builder.popup.latoLungo', { u: unit })} /> {unit}
								<small>{t('kit.builder.popup.proporzioni')}</small>
							{/if}
						</label>
						{#if pop.last}<span class="step__hint">{t('kit.builder.popup.esce', { misura: misure(pop.last.w, pop.last.h) })}</span>{/if}
					</div>
				{:else}
					<div class="kit__row kit__row--cav"><span class="step__hint">{t('kit.builder.popup.cavallottoHint', { misura: misure(CAV.w, CAV.h) })}</span><button type="button" class="btn btn--sm" onclick={() => coverCav(null)}>{t('kit.builder.popup.riempi')}</button></div>
				{/if}
				<div class="kit__modal-actions">
					<button type="button" class="btn btn--sm" onclick={cancelPop}>{t('kit.builder.popup.annulla')}</button>
					<button type="button" class="btn btn--green" disabled={pop.busy || !pop.last} onclick={confirmPop}>{pop.busy ? t('kit.builder.popup.preparo') : pop.kind === 'cav' ? t('kit.builder.popup.confermaCavallotto') : t('kit.builder.popup.confermaAdesivo')}</button>
				</div>
			{/if}
		</div>
	</div>
{/if}

