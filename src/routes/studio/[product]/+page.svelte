<script lang="ts">
	import { offreBaseBianco } from '$lib/base-bianco';
	import { onMount } from 'svelte';
	import EnginePreview from '$lib/components/EnginePreview.svelte';
	import StudioLente from '$lib/components/StudioLente.svelte';
	import { showFinishStep, showMaterialStep, minForShape, startSize, sizeProposals, roundHalf, proportionalSize, sizeRule } from '$lib/pricing/engine';
	import { FOGLIO_PPM, ariaFoglio, bordoFoglio, descriviFoglio, misureFoglio, tracciatoApprovato, type FoglioAdesivo, type FoglioLayout, type SoggettoFoglio } from '$lib/studio/foglio';
	import { KIT_CAVALLOTTO } from '$lib/studio/products';
	import { MARGINE_FOGLIO } from '$lib/foglio-spazio';
	import { STRIP_MATERIALS, SHEET_RULES, SHEET_AUTO_MAX_H, layoutLoose, layoutSheets, type Strip, type Verso } from '$lib/studio/layout';
	import { angoliVivi, smussa } from '$lib/studio/smussa';
	import { MARK_MASK, maskFor, markedMargin, sheetFrames, pageWidthFor, DEFAULT_COND, WHITE_PAD, markRects, maskRects, barcodeRects, whiteRects, type MarkStyle } from '$lib/studio/graphtec';
	import { pickDataLink, savedDataLink, grantDataLink, takenJobIds, writeXpf, type DataLinkDir } from '$lib/studio/datalink';
	import { pickArchivio, savedArchivio, grantArchivio, salvaNellArchivio, type ArchivioDir } from '$lib/studio/archivio';
	import { pickVersaworks, savedVersaworks, grantVersaworks, stampanti, mappaSalvata, salvaMappa, inviaAStampante, RUOLO_LABEL, type VwDir, type Ruolo as VwRuolo } from '$lib/studio/versaworks';
	import { SPOTS, WHITE } from '$lib/studio/spots';
	import { allineaDisegno, confrontaProva, confrontaZona, esito, voto as votoDi, type Esito, type Istantanea, type Voti, distanzaTracciati, tagliUguali } from '$lib/studio/confronto-prova';
	import { parsePath, perimetroPath, puntiPer10cm, PUNTI_FITTI } from '$lib/studio/path';

	let { data } = $props();
	const P = $derived(data.product);
	const ORD = $derived(data.order);
	/* kit: i pezzi dell'ordine si lavorano uno alla volta, ognuno col suo file, le sue regolazioni e la sua prova */
	// svelte-ignore state_referenced_locally
	let kitId = $state(data.order?.kit?.[0]?.id ?? '');
	const KIT = $derived(ORD?.kit?.find((x) => x.id === kitId) ?? null);
	/** quello che si apre dall'ordine: la riga, oppure il pezzo del kit. `prova` = l'anteprima approvata da confrontare */
	const APRE = $derived(!ORD ? null : KIT
		? { fileUrl: KIT.url as string | null, fileName: KIT.file as string | null, prova: KIT.prova, provaMotore: true, engineState: KIT.stato, forma: KIT.cavallotto ? null : (KIT.forma ?? 'sagomato'), w: KIT.w || ORD.w, h: KIT.h || ORD.h }
		: { fileUrl: ORD.fileUrl, fileName: ORD.fileName, prova: ORD.previewUrl, provaMotore: ORD.provaMotore, engineState: ORD.engineState, forma: ORD.forma, w: ORD.w, h: ORD.h });
	/* le regolazioni salvate dal 16/12 (hanno «pulizie») dicono gia' tutto; agli ordini di prima serve la regola di allora sul contorno bianco */
	const contornoPrima = $derived(!!ORD?.primaContorno && !APRE?.engineState?.pulizie);
	const cfg = $derived(data.cfg);

	const SHAPES = $derived(cfg.shapes.filter((s) => s.visible));
	const MATERIALS = $derived(cfg.materials.filter((m) => m.visible));
	/* nello Studio restano anche le finiture ritirate dal sito (UV lucida del rilievo): servono per gli ordini gia' fatti */
	const FINISHES = $derived(cfg.finishes.filter((f) => f.visible || f.ritirata));
	const showFinish = $derived(showFinishStep(cfg));
	const showMaterials = $derived(showMaterialStep(cfg));

	let file = $state<File | null>(null);
	let dragging = $state(false);
	let fileInput = $state<HTMLInputElement | undefined>();
	let colInput = $state<HTMLInputElement | undefined>();
	let engine = $state<{ post: (type: string, detail?: Record<string, unknown>) => void; studio: (what: 'mockup' | 'print' | 'geom' | 'applica' | 'stato' | 'soggetti' | 'rilievo' | 'bianco' | 'vicino' | 'foglioPulito', opts?: Record<string, unknown>) => Promise<{ blob?: Blob; stato?: Record<string, unknown>; glossD?: string; whiteD?: string; zone?: number; nodi?: number; soggetti?: { pathD: string; x: number; y: number; w: number; h: number; nodi: number }[]; foglio?: { w: number; h: number }; unione?: number; fondoPieno?: boolean; tratteggio?: { pezzi: number; passoMm: number; raggioMm: number } | null; trattini?: number; ritoccati?: number; cutW?: number; cutH?: number; bleed?: number; pathD?: string; polys?: [number, number][][] | null; shape?: string; dpi?: number; border?: number; scelte?: number; scelta?: number; pulizie?: { tratteggio: boolean; cornice: boolean }; art?: { x: number; y: number; w: number; h: number } | null; png?: string | null; cut?: { x: number; y: number; w: number; h: number } | null }> }>();

	/* kit: si lavora un adesivo del kit oppure il cavallotto */
	// svelte-ignore state_referenced_locally
	let pezzo = $state<'adesivo' | 'cavallotto'>(data.order?.kit?.[0]?.cavallotto ? 'cavallotto' : 'adesivo');
	const cavallotto = $derived(!!P.kit && pezzo === 'cavallotto');

	let forma = $state('');
	let materiale = $state('');
	/* base di bianco sotto la grafica (materiali speciali): la sceglie il cliente sul sito, arriva con l'ordine */
	let baseBianco = $state(false);
	/* VERNICIATURA UV (Mattia, 30/11/2026): opzione nostra, a discrezione, con o senza base di bianco. Nel PDF
	   aggiunge la maschera RDG_GLOSS = sagoma di taglio allargata di 1 mm per lato (vernice.ts). Non sul rilievo,
	   che ha gia' il suo RDG_GLOSS sulle zone in rilievo. */
	let verniceUv = $state(false);
	const conVerniceUv = $derived(verniceUv && !P.rilievo);
	/* quanto esce la vernice oltre il taglio, per lato: 1 mm di partenza, mai meno */
	let verniceMm = $state<number | ''>(1);
	const verniceMmUsati = $derived(Math.max(1, Math.min(10, Number(verniceMm) || 1)));
	const conBase = $derived(offreBaseBianco(materiale, P.engineSlug));
	/* come sul sito: con la base di bianco (non sui resinati) niente lamina opaca, la lucida e' "Vernice lucida" */
	const vernice = $derived(conBase && baseBianco && P.engineSlug !== 'adesivi_resinati');
	const FIN_VIS = $derived(vernice ? FINISHES.filter((f) => f.id !== 'opaca') : FINISHES);
	let finitura = $state('');
	/* misura: STESSE regole del configuratore del sito (partenza dal minimo della sagoma, proposte,
	   minimi e massimi del listino, mezzo millimetro), cosi' lo stesso file da' lo stesso pezzo */
	// svelte-ignore state_referenced_locally
	let w = $state(data.cfg.size.defaultMm ?? 50);
	// svelte-ignore state_referenced_locally
	let h = $state(data.cfg.size.defaultMm ?? 50);
	let cutRatio = $state<number | null>(null);
	let sizeKey = '';
	let showCut = $state(true);
	let palette = $state<{ hex: string; img?: string }[]>([]);
	let palIdx = $state(0);
	let rimuovi = $state(false);
	let rendered = $state(false);
	let lastPath = $state('');
	let jobName = $state('');

	$effect(() => {
		if (!SHAPES.some((s) => s.id === forma)) forma = SHAPES[0]?.id ?? 'sagomato';
		if (!MATERIALS.some((m) => m.id === materiale)) materiale = MATERIALS[0]?.id ?? 'bianco';
		if (!FIN_VIS.some((f) => f.id === finitura)) finitura = finitura === 'opaca' && FIN_VIS.some((f) => f.id === 'lucida') ? 'lucida' : (FIN_VIS.find((f) => !f.laminate)?.id ?? FIN_VIS[0]?.id ?? 'nessuna');
	});

	const shape = $derived(SHAPES.find((s) => s.id === forma));
	// proporzione larghezza/altezza, come sul sito
	const ratio = $derived(shape?.equal ? 1 : (shape?.ratio ?? cutRatio ?? 1));
	const freeSize = $derived(cavallotto || forma === 'rettangolare' || forma === 'ovale');
	const MIN_MM = $derived(sizeRule(cfg, forma).short);
	const MIN_LONG = $derived(sizeRule(cfg, forma).long);
	const MAX_MM = $derived(cfg.size.maxMm);
	const presets = $derived(sizeProposals(cfg, forma, ratio, shape?.presets?.length ? shape.presets : [30, 50, 70, 100]));
	const clamp = (v: number) => Math.min(MAX_MM, Math.max(MIN_MM, roundHalf(v || MIN_MM)));
	// cambio sagoma: si riparte dalla misura minima, come sul sito (non su un ordine: la misura e' quella ordinata)
	let lastForma = '';
	$effect(() => {
		if (forma === lastForma) return;
		lastForma = forma;
		if (!data.order) { const [pw, ph] = presets[0]; w = pw; h = ph; }
	});
	const eForma = $derived(cavallotto ? 'rettangolare' : forma);
	const eW = $derived(cavallotto ? KIT_CAVALLOTTO.w : w);
	const eH = $derived(cavallotto ? KIT_CAVALLOTTO.h : h);

	function pick(f: File | null | undefined) {
		if (!f) return;
		if (f !== fileAllargato) foglioAllargato = null;
		fondoPieno = null;
		file = f;
		rendered = false;
		sizeKey = '';
		jobName = f.name.replace(/\.[^.]+$/, '');
		downloadErr = '';
	}
	function onDrop(e: DragEvent) {
		e.preventDefault();
		dragging = false;
		if (fonte === 'pronto') pickReady(e.dataTransfer?.files?.[0]);
		else pick(e.dataTransfer?.files?.[0]);
	}

	/* ------------------------------------------------------------ ordine dalla dashboard */
	/* stato: carico il file -> rimetto le regolazioni approvate -> confronto il tracciato */
	let scartoTaglio = $state(0);
	let ordStato = $state<'' | 'carico' | 'applico' | 'identico' | 'diverso' | 'senza' | 'uno' | 'prova' | 'errore'>('');
	/* la GRAFICA riaperta contro la prova approvata: 'si' uguale, 'no' disegno diverso, 'colore' stesso disegno ma colori
	   diversi (non stampare), 'nd' non confrontabile. Si ricontrolla a OGNI disegno del motore, non solo all'apertura */
	let grafica = $state<'' | Esito>('');
	let ultima: Istantanea | null = null; // l'ultima istantanea del motore, quella che si confronta
	let ordErr = $state('');
	const allarme = $derived((ordStato === 'identico' || ordStato === 'diverso' || ordStato === 'senza') && (grafica === 'no' || grafica === 'colore'));
	/* Cosa si apre dall'ordine: SEMPRE il file originale del cliente con le regolazioni approvate
	   (Mattia, 26/09/2026: la prova puo' contenere errori, si riparte dall'originale).
	   La prova resta a portata di clic, per confrontare. */
	let fonteOrdine = $state<'prova' | 'originale'>(data.order?.fileUrl || data.order?.kit ? 'originale' : 'prova');
	onMount(() => { if (data.order?.foglio) void caricaFoglioComposto(); else void caricaOrdine(fonteOrdine); });

	async function caricaOrdine(quale: 'prova' | 'originale') {
		const ord = data.order, o = APRE;
		if (!ord || !o) return;
		fonteOrdine = quale; grafica = ''; provaBlob = null; provaDi = ''; provaSistemata = false;
		if (KIT) pezzo = KIT.cavallotto ? 'cavallotto' : 'adesivo';
		const src = quale === 'prova' ? o.prova : o.fileUrl;
		if (!src) {
			ordStato = 'errore';
			ordErr = quale === 'prova' ? 'Questo ordine non ha la prova generata: apri il file del cliente.' : ord.folder ? 'Questo ordine ha più file (kit o foglio): caricali uno alla volta.' : 'L’ordine non ha il file del cliente.';
			return;
		}
		ordStato = 'carico';
		try {
			const res = await fetch(src);
			if (!res.ok) throw new Error(`file non scaricabile (${res.status})`);
			const blob = await res.blob();
			const nome = quale === 'prova' ? `${ord.number}_prova.png` : (o.fileName ?? 'file-cliente');
			/* Safari apre TIFF e HEIC, Chrome no: lo Studio restava fermo su «Carico il file» (SP00649) */
			if (/\.(tiff?|heic|heif)$/i.test(nome) || /image\/(tiff|hei[cf])/.test(blob.type)) { const leggibile = await createImageBitmap(blob).then(() => true, () => false); if (!leggibile) throw new Error('il file del cliente è in un formato che questo browser non legge (TIFF o HEIC). Salvalo in PNG e trascinalo qui sotto.'); }
			const f = new File([blob], nome, { type: blob.type });
			if (o.forma && SHAPES.some((x) => x.id === o.forma)) forma = o.forma;
			if (ord.materiale && MATERIALS.some((x) => x.id === ord.materiale)) materiale = ord.materiale;
			if (ord.finitura && FINISHES.some((x) => x.id === ord.finitura)) finitura = ord.finitura;
			/* il cavallotto del kit e' cartoncino bianco senza lamina, qualunque materiale abbiano gli adesivi (come sul sito) */
			if (KIT?.cavallotto) { if (MATERIALS.some((x) => x.id === 'bianco')) materiale = 'bianco'; if (FINISHES.some((x) => x.id === 'nessuna')) finitura = 'nessuna'; }
			baseBianco = !!(o.engineState && (o.engineState as { baseBianco?: unknown }).baseBianco);
			pick(f);
			/* foglio gia' impaginato dal cliente: il sito lo legge sulla larghezza del foglio scelto, con il suo bordo */
			if (MULTI) {
				const es = (o.engineState ?? {}) as { foglioW?: unknown; bordo?: unknown };
				const fw = Number(es.foglioW) > 0 ? Number(es.foglioW) : Number(o.w) > 0 ? Number(o.w) : 0;
				if (fw >= 30) foglioW = fw;
				if (Number(es.bordo) >= 0 && es.bordo != null) bordoF = Number(es.bordo);
			}
			jobName = `${ord.number}${o.fileName ? '_' + o.fileName.replace(/\.[^.]+$/, '') : ''}`;
			if (!KIT?.cavallotto) { w = o.w; h = o.h; }
			if (ord.qty) qty = ord.qty;
			if (quale === 'prova') ordStato = 'prova';
		} catch (e) { ordStato = 'errore'; ordErr = e instanceof Error ? e.message : String(e); }
	}

	/* la prova e' gia' scontornata e ha gia' il suo bordo bianco: il taglio deve seguire il suo
	   profilo, quindi il bordo del motore si porta al minimo */
	let provaSistemata = false;
	$effect(() => {
		if (fonteOrdine !== 'prova' || !engine || renders < 1 || provaSistemata) return;
		provaSistemata = true;
		(async () => {
			try {
				const r = await engine!.studio('stato');
				const st = (r.stato ?? {}) as Record<string, unknown>;
				if (st.inp) await engine!.studio('applica', { stato: { ...st, bord: 0 } });
			} catch { /* resta il bordo di partenza */ }
		})();
	});
	/** la prova approvata del pezzo aperto (si scarica una volta) */
	let provaBlob: Blob | null = null, provaDi = '';
	async function provaApprovata(): Promise<Blob | null> {
		const url = APRE?.prova ?? '';
		if (!url) return null;
		if (provaDi !== url) { provaBlob = await fetch(url).then((x) => (x.ok ? x.blob() : null)).catch(() => null); provaDi = url; }
		return provaBlob;
	}
	const misuraVoti = async (): Promise<Voti | null> => {
		const p = await provaApprovata();
		if (!p || !ultima) return null;
		let v = await confrontaProva(ultima, p, !!APRE?.provaMotore && !P.foglio).catch(() => null);
		/* etichette: la prova puo' essere il foglio intero o l'etichetta vista da vicino, com'era lo schermo del cliente */
		if (P.foglio && esito(v) !== 'si' && engine) {
			const s = await engine.studio('vicino').catch(() => null);
			const u = s?.png ? await confrontaProva({ png: s.png, cut: s.cut ?? null, shape: s.shape ?? null }, p).catch(() => null) : null;
			if (votoDi(u) > votoDi(v)) v = u;
		}
		return v;
	};
	/* ogni volta che il motore ridisegna si ricontrolla: se nello Studio si tocca qualcosa, l'avviso lo dice subito */
	let provaTimer: ReturnType<typeof setTimeout> | undefined, provaGiro = 0;
	function ricontrolla() {
		clearTimeout(provaTimer);
		provaTimer = setTimeout(async () => {
			const mio = ++provaGiro, v = await misuraVoti();
			if (mio === provaGiro && ordStato !== 'applico' && ordStato !== 'carico') grafica = esito(v);
		}, 200);
	}
	async function applicaOrdine() {
		const st = APRE?.engineState;
		/* foglio gia' impaginato dal cliente: si stampa il suo file cosi' com'e', non ci sono regolazioni da rimettere ne' una vista del motore da confrontare */
		if (MULTI) { ordStato = 'uno'; grafica = ''; return; }
		if (!st) { ordStato = 'senza'; ricontrolla(); return; }
		ordStato = 'applico'; grafica = '';
		try {
			let r = await engine!.studio('applica', { stato: st });
			/* IL DISEGNO, non solo il taglio (SP00773): su un tondo il tracciato e' sempre lo stesso cerchio. Se la grafica
			   non e' quella della prova si provano gli altri scontorni del motore, poi gli altri colori di fondo (gli ordini
			   prima del 30/11 salvavano solo la posizione nella tavolozza: SP00715), e si tiene quello che la ridà uguale. */
			let v = await misuraVoti(), usato: Record<string, unknown> = st;
			const prova = async (stato: Record<string, unknown>) => {
				r = await engine!.studio('applica', { stato });
				const n = await misuraVoti();
				if (votoDi(n) > votoDi(v) + 0.02) { v = n; usato = stato; return true; }
				return false;
			};
			let attuale: Record<string, unknown> = st;
			const tenta = async (stato: Record<string, unknown>) => { attuale = stato; await prova(stato); };
			/* ordini di prima del 16/12 non dicono se il motore aveva ripulito il file (bordo bianco, tratteggio): si prova senza */
			if (esito(v) !== 'si' && !st.pulizie && (r.pulizie?.cornice || r.pulizie?.tratteggio)) await tenta({ ...st, pulizie: { tratteggio: false, cornice: false } });
			if (esito(v) === 'no' && forma !== 'sagomato' && (r.scelte ?? 0) > 1) {
				const base = usato, partenza = r.scelta ?? -1, n = Math.min(r.scelte ?? 0, 8);
				for (let i = 0; i < n && esito(v) === 'no'; i++) if (i !== partenza) await tenta({ ...base, forzaScelta: i });
			}
			if (esito(v) === 'colore' && !st.custom && !st.palCol) {
				const base = usato, n = Math.min(palette.length, 8);
				for (let i = 0; i < n && esito(v) === 'colore'; i++) if (i !== st.palIdx) await tenta({ ...base, palIdx: i });
			}
			if (attuale !== usato) r = await engine!.studio('applica', { stato: usato });
			/* sagomati di prima del 16/12: il taglio approvato c'e', la posizione del disegno no. Si legge dalla prova */
			if (forma === 'sagomato' && !st.art && r.art && r.cutW && r.cutH && esito(v) === 'si' && APRE?.provaMotore) {
				const p = await provaApprovata(), m = p && ultima ? await allineaDisegno(ultima, p).catch(() => null) : null;
				if (m) {
					const cx = r.cutW / 2, cy = r.cutH / 2, a = r.art;
					const conArt = { ...usato, art: { x: cx + (a.x - cx) * m.k + m.dx, y: cy + (a.y - cy) * m.k + m.dy, w: a.w * m.k, h: a.h * m.k } };
					r = await engine!.studio('applica', { stato: conArt });
					const n = await misuraVoti();
					if (votoDi(n) >= votoDi(v) - 0.005) v = n; else r = await engine!.studio('applica', { stato: usato });
				}
			}
			grafica = esito(v);
			if (r.cutW && r.cutH && !cavallotto) { w = Math.round(r.cutW * 10) / 10; h = Math.round(r.cutH * 10) / 10; }
			scartoTaglio = distanzaTracciati(r.pathD, st.pathD as string | undefined);
			ordStato = tagliUguali(scartoTaglio, Math.max(Number(r.cutW) || 0, Number(r.cutH) || 0)) ? 'identico' : 'diverso';
		} catch (e) { ordStato = 'errore'; ordErr = e instanceof Error ? e.message : String(e); }
	}
	/** kit: si passa a un altro pezzo dell'ordine */
	function apriPezzo(id: string) { if (kitId === id) return; kitId = id; engCut = null; void caricaOrdine('originale'); }

	let renders = $state(0);
	/* misura VERA del taglio come la calcola il motore (sul sagomato l'altezza la decide il contorno,
	   non il campo misura): e' quella che conta per impaginare la striscia */
	let engCut = $state<{ w: number; h: number } | null>(null);
	function onRender(s: { png?: string | null; name?: string | null; cut?: { x: number; y: number; w: number; h: number } | null; cella?: { x: number; y: number; w: number; h: number } | null; stato?: Record<string, unknown> | null; w: number; h: number; palette?: { hex: string; img?: string }[]; palIdx?: number; rimuovi?: boolean; shape?: string | null }) {
		/* kit: un disegno del pezzo di prima, arrivato in ritardo, non conta */
		if (KIT && s.name && file && s.name !== file.name.replace(/\.[^.]+$/, '')) return;
		rendered = true;
		renders++;
		/* etichette in fogli: si confronta la prima etichetta, non il foglio intero (li' un'etichetta e' troppo piccola perche' si veda una differenza) */
		ultima = { png: s.png ?? null, cut: s.cut ?? s.cella ?? null, shape: s.shape ?? null, pathD: (s.stato?.pathD as string | undefined) ?? null, cutW: Number(s.stato?.cutW) || 0 };
		/* motore ricaricato (nuovo iframe): gli si riaccende il bottone «Stampa del bianco» */
		engine?.post('biancoStudio', { rientro: rientroBianco() });
		/* foglio composto sul sito: misure e tagli vengono dal layout dell'ordine, non dal motore */
		if (composto) return;
		if (s.w > 0 && s.h > 0) engCut = { w: s.w, h: s.h };
		if (s.palette) palette = s.palette;
		palIdx = s.palIdx ?? 0;
		rimuovi = !!s.rimuovi;
		// primo disegno di un ordine: prima si rimettono le regolazioni del cliente, poi si lavora
		if (ordStato === 'carico') { applicaOrdine(); return; }
		if (ordStato === 'applico') return;
		if (data.order && !MULTI && ordStato && ordStato !== 'prova' && ordStato !== 'errore') ricontrolla();
		if (cavallotto) return;
		// primo disegno di un file (o di una sagoma): misura di partenza del sito
		const key = `${file?.name ?? ''}|${file?.size ?? 0}|${forma}`;
		if (key === sizeKey) return;
		sizeKey = key;
		const r = shape?.equal ? 1 : (shape?.ratio ?? (s.h > 0 ? s.w / s.h : 1));
		cutRatio = r;
		if (data.order) return; // ordine: resta la misura ordinata
		const [w0, h0] = startSize(cfg, forma, r);
		w = w0; h = h0;
	}
	// stessa regola del sito: proporzione bloccata e nessun lato sotto il minimo
	function setW(v: number) {
		if (!(v > 0)) return;
		if (freeSize) { w = clamp(v); return; }
		[w, h] = proportionalSize(cfg, forma, v, ratio);
	}
	function setH(v: number) {
		if (!(v > 0)) return;
		if (freeSize) { h = clamp(v); return; }
		[w, h] = proportionalSize(cfg, forma, v * ratio, ratio);
	}

	/* ------------------------------------------------------------ esportazioni */
	/* ------------------------------------------------------------ foglio con piu' soggetti */
	/* il file del cliente contiene tutti gli adesivi del foglio: il motore li divide e ricava
	   il tracciato di ognuno, il file si usa 1:1 (misure del foglio) */
	const MULTI = $derived(!!P.multi);
	let foglioW = $state(210);
	let foglioH = $state(297);
	let bordoF = $state(2);
	let unioneF = $state<number | ''>('');
	let unioneUsata = $state(0);
	let sogg = $state<{ pathD: string; x: number; y: number; w: number; h: number; nodi: number }[]>([]);
	let soggBusy = $state(false);
	let soggErr = $state('');
	let fileUrl = $state('');
	let nodiF = $state(0);
	/* l'anteprima del foglio non deve MAI sparire: l'indirizzo si crea quando arriva il file e non
	   si butta via; se il browser non riesce comunque a mostrarlo, si rilegge il file e si mostra
	   quello (piu' pesante ma sempre valido) */
	let urlFile: File | null = null;
	$effect(() => {
		const f = file;
		if (f === urlFile) return;
		urlFile = f;
		pdfFoglio = null;
		if (f && MULTI && ePdf(f)) { fileUrl = ''; void apriPdfFoglio(f); }
		else fileUrl = f ? URL.createObjectURL(f) : '';
	});
	/* FOGLIO IN PDF (SP00793, 10/12/2026): il cliente puo' caricare il foglio gia' impaginato come PDF. Il motore lo
	   legge (lo disegna da solo per cercare gli adesivi), ma un <img> non mostra un PDF (Chrome) e la grafica di stampa
	   partiva da quell'immagine: anteprima vuota e file di stampa impossibile. La prima pagina si disegna qui con
	   pdf.js per l'anteprima; in stampa entra la pagina del cliente cosi' com'e', vettoriale (vedi artworkFoglio). */
	const ePdf = (f: File | null) => !!f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
	type PdfFoglio = { bytes: Uint8Array; /** riquadro visibile della pagina, pt, y verso l'alto */ view: [number, number, number, number]; rotate: number; wMm: number; hMm: number; pages: number };
	let pdfFoglio = $state.raw<PdfFoglio | null>(null);
	/** la pagina entra vettoriale solo se si stampa alla sua misura vera e non e' ruotata */
	const pdfVettoriale = (p: PdfFoglio | null): boolean => !!p && p.rotate === 0 && Math.abs(+foglioW - p.wMm) < 0.06;
	async function paginaPdfPng(bytes: Uint8Array, lato: (wPt: number, hPt: number) => number): Promise<{ blob: Blob; scale: number; page: { view: number[]; rotate: number }; wPt: number; hPt: number; pages: number }> {
		const lib = await pdfjs();
		const doc = await lib.getDocument({ data: bytes.slice() }).promise;
		const page = await doc.getPage(1);
		const v1 = page.getViewport({ scale: 1 });
		const scale = lato(v1.width, v1.height);
		const vp = page.getViewport({ scale });
		const c = document.createElement('canvas');
		c.width = Math.round(vp.width); c.height = Math.round(vp.height);
		const g = c.getContext('2d')!;
		g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
		await page.render({ canvasContext: g, viewport: vp }).promise;
		const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
		if (!blob) throw new Error('pagina non disegnabile');
		return { blob, scale, page, wPt: v1.width, hPt: v1.height, pages: doc.numPages };
	}
	async function apriPdfFoglio(f: File) {
		try {
			const bytes = new Uint8Array(await f.arrayBuffer());
			/* stessa lettura del motore (prima pagina, lato lungo sui 1600-2000 px): basta per guardare */
			const r = await paginaPdfPng(bytes, (wPt, hPt) => Math.min(6, 2000 / Math.max(wPt, hPt)));
			if (file !== f) return;
			const mm = 25.4 / 72;
			pdfFoglio = { bytes, view: r.page.view.slice(0, 4) as [number, number, number, number], rotate: ((r.page.rotate % 360) + 360) % 360, wMm: r.wPt * mm, hMm: r.hPt * mm, pages: r.pages };
			fileUrl = URL.createObjectURL(r.blob);
			/* la misura vera c'e' nel file: il foglio si stampa 1:1 senza doverla scrivere */
			foglioW = Math.round(r.wPt * mm * 10) / 10;
		} catch (e) {
			if (file === f) soggErr = `Non riesco a mostrare l’anteprima di questo PDF (${e instanceof Error ? e.message : String(e)}).`;
		}
	}
	async function anteprimaKo() {
		const f = file;
		if (!f) return;
		try {
			const d = await new Promise<string>((ok, ko) => {
				const r = new FileReader();
				r.onload = () => ok(String(r.result));
				r.onerror = () => ko(new Error('file illeggibile'));
				r.readAsDataURL(f);
			});
			if (d && d !== fileUrl) fileUrl = d;
		} catch { soggErr = 'Non riesco a mostrare l’anteprima di questo file.'; }
	}

	let soggToken = 0;
	/* foglio pronto del cliente allargato per tenere le sagome a 5 mm dal bordo */
	let fileAllargato: File | null = null;
	let fileOriginale: File | null = null;
	/* larghezza cambiata a mano dopo l'allargamento: si riparte dal file del cliente con la larghezza nuova */
	function cambiaLarghezza(v: number) {
		if (fileOriginale && file === fileAllargato) { const f0 = fileOriginale; fileOriginale = null; fileAllargato = null; pick(f0); }
		foglioW = v;
	}
	let foglioAllargato = $state<{ da: string; a: string; mg: { l: number; t: number; r: number; b: number } } | null>(null);
	/* FOGLIO A FONDO PIENO (Mattia, 18/12/2026, SP00818): il disegno del cliente arriva fino ai bordi del foglio.
	   Il motore prende i tagli dal tratteggio che il cliente ha nel file; il foglio NON si allarga mai (resta 1:1
	   alla misura dell'ordine), in stampa il tratteggio si toglie e il fondo esce di 2 mm oltre il passante */
	let fondoPieno = $state<{ dalTratteggio: boolean; vicini: number } | null>(null);
	const ABBONDANZA_FONDO = 2;
	async function allargaFile(f: File, W: number, H: number, mg: { l: number; t: number; r: number; b: number }): Promise<File | null> {
		const nome = f.name.replace(/\.[^.]+$/, '') + '_margine';
		if (ePdf(f)) {
			/* PDF: la pagina del cliente dentro una pagina piu' grande, resta vettoriale */
			const { PDFDocument } = await import('pdf-lib');
			const src = await PDFDocument.load(new Uint8Array(await f.arrayBuffer()), { ignoreEncryption: true });
			const pg = src.getPage(0);
			if (((pg.getRotation().angle % 360) + 360) % 360) return null;
			const PT = 72 / 25.4, { width, height } = pg.getSize();
			const out = await PDFDocument.create();
			const emb = await out.embedPage(pg);
			const np = out.addPage([width + (mg.l + mg.r) * PT, height + (mg.t + mg.b) * PT]);
			np.drawPage(emb, { x: mg.l * PT, y: mg.b * PT, width, height });
			return new File([(await out.save()) as Uint8Array<ArrayBuffer>], nome + '.pdf', { type: 'application/pdf' });
		}
		const img = await caricaImg(URL.createObjectURL(f));
		const k = img.naturalWidth / W;
		const cv = document.createElement('canvas');
		cv.width = Math.round((W + mg.l + mg.r) * k); cv.height = Math.round((H + mg.t + mg.b) * k);
		const g = cv.getContext('2d');
		if (!g) return null;
		g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
		g.drawImage(img, Math.round(mg.l * k), Math.round(mg.t * k));
		const b = await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png'));
		return b ? new File([b], nome + '.png', { type: 'image/png' }) : null;
	}
	async function rilevaSoggetti() {
		if (!engine || !file) return;
		const W = +foglioW;
		if (!(W >= 30)) { soggErr = 'La larghezza del foglio deve essere almeno 30 mm.'; return; }
		const mio = ++soggToken;                 /* solo l'ultima lettura vale: le vecchie si scartano */
		soggBusy = true; soggErr = ''; downloadErr = '';
		try {
			const r = await engine.studio('soggetti', { foglioW: W, bordo: bordoF, unione: typeof unioneF === 'number' && unioneF > 0 ? unioneF : 0 });
			if (mio !== soggToken) return;
			const list = r.soggetti ?? [];
			if (!list.length) throw new Error('Nel file non trovo nessun adesivo.');
			/* stesso alleggerimento degli adesivi sagomati: pochi nodi, il plotter non rallenta */
			const [{ fitPathD, samplePath }, { parsePath }] = await Promise.all([import('$lib/studio/fit'), import('$lib/studio/path')]);
			let nodi = 0;
			sogg = list.map((x) => {
				const f = fitPathD(samplePath(parsePath(x.pathD)), fitOpts(bordoF, Math.max(x.w, x.h)));
				nodi += f.d ? f.nodes : x.nodi;
				return { ...x, pathD: f.d || x.pathD };
			});
			if (mio !== soggToken) return;
			nodiF = nodi;
			void misuraPulizia(sogg.map((x) => x.pathD).join(' '));
			if (r.foglio) foglioH = Math.round(r.foglio.h * 10) / 10;
			/* PDF alla sua misura: l'altezza e' quella della pagina, non quella (arrotondata al pixel) del disegno del motore */
			if (pdfFoglio && pdfVettoriale(pdfFoglio)) foglioH = Math.round(pdfFoglio.hMm * 10) / 10;
			unioneUsata = r.unione ?? 0;
			fondoPieno = r.fondoPieno ? { dalTratteggio: !!r.tratteggio, vicini: 0 } : null;
			if (fondoPieno) {
				const H = r.foglio?.h ?? foglioH, M = MARGINE_FOGLIO;
				fondoPieno.vicini = list.filter((x) => x.x < M - 0.05 || x.y < M - 0.05 || x.x + x.w > W - M + 0.05 || x.y + x.h > H - M + 0.05).length;
			}
			/* 5 mm dal bordo (Mattia, 11/12/2026, SP00762): una sagoma piu' vicina al bordo del file = il foglio si
			   allarga con un margine bianco (il disegno resta 1:1 e al suo posto) e si rilegge */
			if (file && file !== fileAllargato && !composto && !r.fondoPieno) {
				const H = r.foglio?.h ?? foglioH, M = MARGINE_FOGLIO;
				const su = (v: number) => (v > 0.05 ? Math.ceil(v * 2) / 2 : 0);
				const mg = { l: su(M - Math.min(...list.map((x) => x.x))), t: su(M - Math.min(...list.map((x) => x.y))), r: su(Math.max(...list.map((x) => x.x + x.w)) - (W - M)), b: su(Math.max(...list.map((x) => x.y + x.h)) - (H - M)) };
				if (mg.l + mg.t + mg.r + mg.b > 0) {
					const da = `${W} × ${Math.round(H * 10) / 10}`;
					const nuovo = await allargaFile(file, W, H, mg).catch(() => null);
					if (mio !== soggToken) return;
					if (nuovo) {
						fileAllargato = nuovo; fileOriginale = file;
						const pdf = ePdf(nuovo);
						const nome = jobName;
						pick(nuovo);
						jobName = nome;            /* il nome del lavoro resta quello dell'ordine, non del file allargato */
						if (!pdf) foglioW = Math.round((W + mg.l + mg.r) * 10) / 10;
						foglioAllargato = { da, a: `${Math.round((W + mg.l + mg.r) * 10) / 10} × ${Math.round((H + mg.t + mg.b) * 10) / 10}`, mg };
						return;
					}
				}
			}
			engCut = { w: foglioW, h: foglioH };
			rendered = true;
		} catch (e) {
			if (mio !== soggToken) return;
			soggErr = e instanceof Error ? e.message : String(e);
			sogg = [];
			fondoPieno = null;
		} finally { if (mio === soggToken) soggBusy = false; }
	}

	/* ------------------------------------------------------------ foglio composto dal cliente sul sito */
	/* L'ordine ha foglio.png (l'anteprima del sito), layout.json con la posizione di ogni adesivo e il suo
	   tracciato approvato, e i file dei design: lo studio NON rilegge la grafica del foglio, rifa' il foglio
	   con la stampa vera di ogni design e mette i mezzi tagli dove stanno gli adesivi e il passante sul bordo
	   (che segue gli adesivi quando sporgono). */
	let composto = $state<{ layout: FoglioLayout; descr: string; stimati: number; ricostruiti: number; zoomati?: number; /** design che non combaciano col foglio approvato */ diversi: number[]; /** ordine senza le regolazioni dei design (prima del 16/12/2026) */ senzaStato: boolean; sistemato?: { da: string; spostati: number; sovrapposti: number; allargato: boolean } | null } | null>(null);
	/* il design in lavorazione nel motore nascosto (stessa sagoma e misura del sito) */
	let recupero = $state<{ file: File; forma: string; w: number; h: number; pathD?: string; border?: number; zoom?: number; stato?: Record<string, unknown> | null } | null>(null);
	let recuperoRef = $state<{ post: (type: string, detail?: Record<string, unknown>) => void; studio: (what: 'geom') => Promise<{ pathD?: string; cutW?: number; cutH?: number; shape?: string; border?: number }> } | undefined>();
	let recuperoN = $state(0);
	let recuperoTimer: ReturnType<typeof setTimeout> | undefined;
	/* quante volte si e' rimandata la misura al motore per questo design */
	let recuperoForzati = 0;
	/* bordo del foglio in tracciato (mm, origine nell'angolo del file di lavoro) */
	let sheetPathD = $state('');
	/** un design del foglio, stampato dal motore: grafica senza effetti di anteprima, abbondanza e tracciato */
	type Stampa = { blob: Blob; cutW: number; cutH: number; bleed: number; pathD: string };
	let stampaFine: ((g: Stampa | null) => void) | null = null;
	/* il motore nascosto stampa un design alla volta: con il tracciato approvato dal cliente se c'e', altrimenti rifa' la sagoma */
	/* una stampa alla volta: rimettere il bordo fa ridisegnare il motore, e quel ridisegno non deve far partire
	   una seconda stampa in parallelo (SP00732: la macchina della polizia restava fuori dal foglio) */
	let recuperoInStampa = false;
	function onRecuperoRender(r: { w: number; h: number }) {
		if (!recupero || !(r.w > 0) || recuperoInStampa) return;
		/* il motore parte dalla SUA misura iniziale, non da quella del sito (SP00479: 36×40 usciva 46×51):
		   la misura ordinata si rimanda con 'config', come fa il configuratore, finche' il disegno non la rispetta */
		const want = recupero;
		const giusta = Math.abs(r.w - want.w) < 0.6 || Math.abs(r.h - want.h) < 0.6;
		if (!giusta && recuperoForzati < 3) {
			recuperoForzati++;
			clearTimeout(recuperoTimer);
			recuperoRef?.post('config', { config: { forma: want.forma, w: want.w, h: want.h, materiale, lamina: finitura, prodotto: 'sticker' } });
			return;
		}
		/* il motore puo' ridisegnare piu' volte: si chiede la stampa quando sta fermo da un attimo */
		clearTimeout(recuperoTimer);
		recuperoTimer = setTimeout(async () => {
			if (recuperoInStampa) return;
			recuperoInStampa = true;
			try {
				const ref = recuperoRef as unknown as { studio: (what: string, o?: Record<string, unknown>) => Promise<Record<string, unknown>> } | undefined;
				if (!ref) throw new Error('motore assente');
				/* senza tracciato approvato (ordini vecchi) si fa come per gli altri prodotti: contorno del motore
				   riadattato con poche curve (fit.ts), poi la stampa con quel tracciato */
				let pathD = recupero?.pathD;
				/* IL BORDO SCELTO DAL CLIENTE (Mattia, 3/12/2026, SP00732: nello Studio i design uscivano col rosso largo e
				   piu' piccoli, l'esplosione fuori dal foglio). Il motore nascosto parte col bordo predefinito, non con quello
				   scelto sul sito: la stampa aveva un contorno piu' largo del tracciato approvato e il pezzo veniva poi
				   rimpicciolito per stare nella misura. Si rimette il bordo salvato con l'ordine (layout.json, cut.border). */
				/* LE REGOLAZIONI DEL CLIENTE (16/12/2026): dal sito ora arriva la configurazione intera di ogni design (bordo, zoom,
				   posizione, colore, sfondo tolto o no). Se c'e' comanda lei e non si stima niente; gli ordini vecchi, che hanno
				   solo il taglio, continuano con le stime qui sotto. */
				/* copia semplice: un oggetto di $state non passa in un messaggio al motore (DataCloneError) */
				const stOrd = recupero?.stato ? ($state.snapshot(recupero.stato) as { inp?: unknown } & Record<string, unknown>) : null;
				if (stOrd?.inp) {
					await ref.studio('applica', { stato: stOrd });
					await new Promise((ok) => setTimeout(ok, 300));
				}
				const bordoOrd = stOrd?.inp ? 0 : recupero?.border;
				if (bordoOrd && bordoOrd > 0) {
					try {
						const g1 = await ref.studio('geom');
						if (Math.abs((Number(g1.border) || 0) - bordoOrd) > 0.05) {
							const cur = (await ref.studio('stato')) as { stato?: { inp?: Record<string, string> } };
							if (cur.stato?.inp) {
								cur.stato.inp.brd = String(Math.round(bordoOrd * 10));
								await ref.studio('applica', { stato: cur.stato });
								await new Promise((ok) => setTimeout(ok, 300));
							}
						}
					} catch { /* resta il bordo del motore: meglio un design che nessuno */ }
				}
				/* L'INGRANDIMENTO DEL CLIENTE (SP00743, 9/12/2026): nel popup del sito il cliente puo' ingrandire il disegno
				   dentro il tondo; il foglio non lo salva. Lo stima caricaFoglioComposto dal foglio approvato (foglio.png) e
				   qui si rimette nella scala del disegno (gsc) prima della stampa. */
				/* la prima stampa sempre al 100% (la stima e' relativa a quella), la seconda alla scala stimata */
				if (recupero && !stOrd?.inp && recupero.forma !== 'sagomato') {
					try {
						const voluto = String(Math.max(20, Math.min(400, Math.round(100 * (recupero.zoom || 1)))));
						const cur = (await ref.studio('stato')) as { stato?: { inp?: Record<string, string> } };
						if (cur.stato?.inp && (cur.stato.inp.gsc ?? '100') !== voluto) {
							cur.stato.inp.gsc = voluto;
							await ref.studio('applica', { stato: cur.stato });
							await new Promise((ok) => setTimeout(ok, 300));
						}
					} catch { /* resta la scala del motore */ }
				}
				if (!pathD) {
					const g0 = await ref.studio('geom');
					if (g0.pathD) pathD = (await tracciato({ pathD: String(g0.pathD), shape: String(g0.shape ?? 'diecut'), border: Number(g0.border) || 1 })).d;
				}
				const r1 = await ref.studio('print', { dpi: FOGLIO_PPM * 25.4, ...(pathD ? { pathD } : {}) });
				const blob = r1.blob as Blob | undefined;
				if (!blob || !(Number(r1.cutW) > 0)) throw new Error('senza grafica');
				stampaFine?.({ blob, cutW: Number(r1.cutW), cutH: Number(r1.cutH), bleed: Number(r1.bleed) || 0, pathD: String(r1.pathD ?? '') });
			} catch (e) { console.error('[studio] stampa di un design', e); stampaFine?.(null); }
			finally { recuperoInStampa = false; }
		}, 400);
	}
	function stampaDaMotore(file: File, forma: string, w: number, h: number, pathD?: string, border?: number, zoom?: number, stato?: Record<string, unknown> | null): Promise<Stampa | null> {
		return new Promise((ok) => {
			const fine = (g: Stampa | null) => { if (stampaFine !== fine) return; stampaFine = null; recupero = null; clearTimeout(tempo); ok(g); };
			const tempo = setTimeout(() => fine(null), 90000);
			stampaFine = fine;
			recuperoForzati = 0;
			recupero = { file, forma, w, h, pathD, border, zoom, stato };
		});
	}
	/* Quanto il cliente aveva ingrandito il disegno di un adesivo a forma geometrica: si confronta la stampa del motore
	   (scala 100%) con lo stesso adesivo nel foglio approvato (foglio.png, 12 px/mm, centro x/y), provando ingrandimenti
	   da 0,9 a 1,25 e tenendo quello che somiglia di piu' (correlazione della luminosita' dentro la forma). Si usa solo
	   se la somiglianza e' alta e migliora davvero: altrimenti 1 (SP00743: da 0,3 a 0,9 con +5..11%). */
	function stimaZoom(fog: HTMLImageElement, s: FoglioAdesivo, img: HTMLImageElement, out: Stampa): number {
		const lay = data.order!.foglio!.layout, mis = misureFoglio(lay);
		/* foglio.png puo' avere o no l'aria attorno al foglio: si sceglie la lettura che torna con la sua larghezza */
		const conAria = Math.abs(fog.naturalWidth - mis.w * FOGLIO_PPM) < Math.abs(fog.naturalWidth - lay.sheet.w * FOGLIO_PPM);
		const N = 128, ppmF = fog.naturalWidth / (conAria ? mis.w : lay.sheet.w);
		const a = conAria ? ariaFoglio(lay) : 0;
		const lum = (draw: (g: CanvasRenderingContext2D) => void) => {
			const c = document.createElement('canvas'); c.width = N; c.height = N;
			const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#000'; g.fillRect(0, 0, N, N); draw(g);
			const d = g.getImageData(0, 0, N, N).data, L = new Float32Array(N * N);
			for (let i = 0; i < N * N; i++) L[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
			return L;
		};
		const F = lum((g) => {
			g.translate(N / 2, N / 2); g.rotate((-(s.rot || 0) * Math.PI) / 180); g.scale(N / (s.w * ppmF), N / (s.h * ppmF));
			g.drawImage(fog, -(a + s.x) * ppmF, -(a + s.y) * ppmF);
		});
		const ppmI = img.naturalWidth / (out.cutW + 2 * out.bleed);
		const P = (z: number) => lum((g) => {
			const sw = (out.cutW * ppmI) / z, sh = (out.cutH * ppmI) / z;
			const cx = (out.bleed + out.cutW / 2) * ppmI, cy = (out.bleed + out.cutH / 2) * ppmI;
			g.drawImage(img, cx - sw / 2, cy - sh / 2, sw, sh, 0, 0, N, N);
		});
		const r = (N / 2) * 0.9;
		const corr = (A: Float32Array, B: Float32Array) => {
			let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
			for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
				if (Math.hypot(x - N / 2 + 0.5, y - N / 2 + 0.5) > r) continue;
				const i = y * N + x, p = A[i], q = B[i]; n++; sa += p; sb += q; saa += p * p; sbb += q * q; sab += p * q;
			}
			const den = Math.sqrt((saa - (sa * sa) / n) * (sbb - (sb * sb) / n));
			return den > 0 ? (sab - (sa * sb) / n) / den : 0;
		};
		const c1 = corr(F, P(1));
		let best = 1, bc = c1;
		for (let z = 0.9; z <= 1.25001; z += 0.005) { const c = corr(F, P(z)); if (c > bc) { bc = c; best = z; } }
		return bc >= 0.75 && bc - c1 >= 0.08 && Math.abs(best - 1) > 0.01 ? best : 1;
	}
	const caricaImg = (src: string) => new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Non riesco a leggere un file dell’ordine.')); i.src = src; });
	/* Il foglio si RIFA' qui, non si stampa foglio.png: quello e' l'anteprima del sito (texture del
	   materiale, riflessi, tratteggio del taglio dentro l'immagine). Sfondo pulito (colore o immagine,
	   il bianco non si stampa) + la grafica di stampa vera di ogni design, dal motore, al suo posto. */
	async function caricaFoglioComposto() {
		const o = data.order, fg = o?.foglio;
		if (!o || !fg) return;
		ordStato = 'carico'; soggBusy = true; soggErr = ''; downloadErr = '';
		try {
			let lay = fg.layout;
			let mis = misureFoglio(lay);
			const a = ariaFoglio(lay);
			const ppm = FOGLIO_PPM;
			const [{ fitPathD, samplePath }, { parsePath, spostaPath, matriceAdesivo, trasformaPath }, { contornoAlpha }] = await Promise.all([import('$lib/studio/fit'), import('$lib/studio/path'), import('$lib/studio/contorno')]);
			const rifinisci = (d: string, border: number, lato: number) => fitPathD(samplePath(parsePath(d)), fitOpts(border, lato)).d;
			if (o.materiale && MATERIALS.some((x) => x.id === o.materiale)) materiale = o.materiale;
			if (o.finitura && FINISHES.some((x) => x.id === o.finitura)) finitura = o.finitura;
			/* 1. ogni design stampato dal motore (stessa sagoma e misura del sito, tracciato approvato se c'e') */
			const stampe: { s: FoglioAdesivo; st: Stampa; img: HTMLImageElement; ricostruito: boolean; approvato: string }[] = [];
			let ricostruiti = 0, stimati = 0, zoomati = 0;
			/* il foglio approvato dal cliente (anteprima del sito): serve solo a leggere gli ingrandimenti */
			let fogRif: HTMLImageElement | null = null;
			try { const rf = await fetch(fg.url); if (rf.ok) fogRif = await caricaImg(URL.createObjectURL(await rf.blob())); } catch { fogRif = null; }
			for (const st of lay.stickers) {
				const d = fg.designs?.[String(st.n)];
				if (!d) { stimati++; continue; }
				recuperoN = st.n;
				const r = await fetch(d.url);
				if (!r.ok) { stimati++; continue; }
				const b = await r.blob();
				/* il tracciato approvato alla misura che l'adesivo ha sul foglio: il cliente puo' averlo
				   ingrandito o ridotto dopo l'approvazione (SP00663) */
				const ap = tracciatoApprovato(st);
				const approvato = ap ? ((st.cut?.shape ?? 'diecut') === 'diecut' ? rifinisci(ap.d, ap.border, Math.max(st.w, st.h)) || ap.d : ap.d) : '';
				const fileD = new File([b], d.name, { type: b.type });
				let out = await stampaDaMotore(fileD, st.forma, st.w, st.h, approvato || undefined, ap?.border, undefined, st.stato);
				if (!out) { stimati++; continue; }
				let img = await caricaImg(URL.createObjectURL(out.blob));
				/* forme geometriche: l'ingrandimento scelto dal cliente nel popup si legge dal foglio approvato */
				if (fogRif && !st.stato?.inp && (st.cut?.shape ?? (st.forma === 'sagomato' ? 'diecut' : st.forma)) !== 'diecut') {
					try {
						const z = stimaZoom(fogRif, st, img, out);
						if (z !== 1) {
							const out2 = await stampaDaMotore(fileD, st.forma, st.w, st.h, approvato || undefined, ap?.border, z);
							if (out2) { out = out2; img = await caricaImg(URL.createObjectURL(out2.blob)); zoomati++; }
						}
					} catch { /* resta la scala del motore */ }
				}
				if (!ap) ricostruiti++;
				stampe.push({ s: st, st: out, img, ricostruito: !ap, approvato });
			}
			recuperoN = 0;
			if (!stampe.length) throw new Error('Nessun design dell’ordine si può stampare: mancano i file.');
			const { graficaConAbbondanza, disegnaDesign } = await import('$lib/studio/foglio-stampa');
			const pezzi = stampe.map(({ s, st, img, ricostruito, approvato }) => {
				const z = s.w > 0 && st.cutW > 0 ? s.w / st.cutW : 1;
				const stampa = { img, cutW: st.cutW, cutH: st.cutH, bleed: st.bleed, pathD: st.pathD || approvato };
				return { s, st, z, stampa, pulita: graficaConAbbondanza(stampa), ricostruito };
			});
			/* regola di Mattia (11/12/2026, SP00762): ogni sagoma ad almeno 5 mm dal bordo del foglio e mai una
			   sopra l'altra. Gli ordini fatti prima che il sito lo impedisse si sistemano qui: chi si sovrappone si
			   sposta il meno possibile, poi il foglio si allarga dove una sagoma arriva troppo vicino al bordo.
			   Le grafiche non cambiano misura. Il foglio sagomato (adesivi che sporgono) ha il suo passante. */
			let sistemato: { da: string; spostati: number; sovrapposti: number; allargato: boolean } | null = null;
			if (!lay.sheet.sagomato) {
				const { sistemaFoglio } = await import('$lib/foglio-spazio');
				const r = sistemaFoglio(lay.sheet.w, lay.sheet.h, pezzi.map((p) => ({ d: trasformaPath(p.stampa.pathD, [p.z, 0, 0, p.z, 0, 0]), w: p.st.cutW * p.z, h: p.st.cutH * p.z, x: p.s.x, y: p.s.y, rot: p.s.rot || 0 })));
				if (r.cambiato || r.sovrapposti) {
					const da = `${lay.sheet.w} × ${lay.sheet.h}`;
					const nuove = new Map(pezzi.map((p, i) => [p.s.n, r.pos[i]]));
					pezzi.forEach((p, i) => { p.s = { ...p.s, x: r.pos[i].x, y: r.pos[i].y }; });
					const { l, t } = r.allargato;
					lay = { ...lay, sheet: { ...lay.sheet, w: r.w, h: r.h }, stickers: lay.stickers.map((x) => ({ ...x, ...(nuove.get(x.n) ?? { x: x.x + l, y: x.y + t }) })) };
					mis = misureFoglio(lay);
					sistemato = { da, spostati: r.spostati, sovrapposti: r.sovrapposti, allargato: r.w !== fg.layout.sheet.w || r.h !== fg.layout.sheet.h };
				}
			}
			/* 2. il foglio: sfondo + design al loro posto (12 px/mm come il sito) e, a parte, la maschera per il passante */
			const W = Math.round(mis.w * ppm), H = Math.round(mis.h * ppm);
			const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
			const mk = document.createElement('canvas'); mk.width = W; mk.height = H;
			const g = cv.getContext('2d'), gm = mk.getContext('2d');
			if (!g || !gm) throw new Error('Canvas non disponibile.');
			const bordo = new Path2D(bordoFoglio(lay));
			gm.save(); gm.translate(a * ppm, a * ppm); gm.scale(ppm, ppm); gm.fillStyle = '#000'; gm.fill(bordo); gm.restore();
			const bianco = !lay.sheet.bgColor || /^#?(fff|ffffff)$/i.test(lay.sheet.bgColor);
			g.save(); g.translate(a * ppm, a * ppm); g.scale(ppm, ppm); g.clip(bordo); g.setTransform(1, 0, 0, 1, 0, 0);
			if (lay.sheet.bgImage && fg.sfondo) {
				try {
					/* scaricato come blob, come i design: un'immagine presa direttamente dal link firmato di
					   Supabase "sporca" il canvas e toBlob fallisce (SP00743, foglio con sfondo immagine) */
					const rs = await fetch(fg.sfondo);
					if (!rs.ok) throw new Error('sfondo');
					const im = await caricaImg(URL.createObjectURL(await rs.blob()));
					const k = Math.max((lay.sheet.w * ppm) / im.width, (lay.sheet.h * ppm) / im.height);
					const dw = im.width * k, dh = im.height * k;
					g.drawImage(im, a * ppm + (lay.sheet.w * ppm - dw) / 2, a * ppm + (lay.sheet.h * ppm - dh) / 2, dw, dh);
				} catch { /* senza sfondo */ }
			} else if (!bianco) { g.fillStyle = lay.sheet.bgColor; g.fillRect(a * ppm, a * ppm, lay.sheet.w * ppm, lay.sheet.h * ppm); }
			g.restore();
			const list: SoggettoFoglio[] = [];
			/* la grafica del motore ha attorno la sua ABBONDANZA, che segue la sagoma del taglio: sul foglio
			   va tutta (dal 29/10/2026; prima si ritagliava il riquadro del taglio e l'abbondanza restava
			   piatta ai lati), col bianco tolto fuori dal tracciato. Prima le abbondanze di tutti, poi i
			   disegni dentro il tracciato: l'abbondanza di un adesivo non copre mai il vicino (foglio-stampa.ts).
			   La misura e' quella ORDINATA (layout): se il motore ha fatto il pezzo un po' diverso, si riporta
			   in scala (grafica e tracciato insieme), cosi' il foglio e' quello che il cliente ha visto */
			const posiziona = (ctx: CanvasRenderingContext2D, s: FoglioAdesivo) => { ctx.translate((a + s.x) * ppm, (a + s.y) * ppm); ctx.rotate(((s.rot || 0) * Math.PI) / 180); };
			for (const p of pezzi) {
				g.save(); posiziona(g, p.s); disegnaDesign(g, p.pulita, p.stampa, p.z, ppm, 'tutto'); g.restore();
				/* la maschera del passante prende l'abbondanza intera, bianco compreso: e' il margine attorno agli adesivi che sporgono */
				gm.save(); posiziona(gm, p.s); disegnaDesign(gm, p.stampa.img, p.stampa, p.z, ppm, 'tutto'); gm.restore();
			}
			for (const { s, st, z, stampa, ricostruito } of pezzi) {
				g.save(); posiziona(g, s); disegnaDesign(g, stampa.img, stampa, z, ppm, 'dentro'); g.restore();
				const W1 = st.cutW * z, H1 = st.cutH * z;
				const d = trasformaPath(stampa.pathD, [z, 0, 0, z, 0, 0]);
				const abs = trasformaPath(d, matriceAdesivo(a + s.x, a + s.y, W1, H1, s.rot || 0));
				list.push({ pathD: abs, x: 0, y: 0, w: W1, h: H1, nodi: (abs.match(/[MLCmlc]/g) ?? []).length, stimato: ricostruito });
			}
			/* IL FOGLIO DELLO STUDIO CONTRO QUELLO APPROVATO, design per design: stesso riquadro, stessa rotazione, solo quello
			   che sta dentro il taglio. Chi non combacia (forme o colori) si dice per numero: non si stampa al buio. */
			const diversi: number[] = [];
			if (fogRif) {
				const l0 = fg.layout, m0 = misureFoglio(l0), conAria = Math.abs(fogRif.naturalWidth - m0.w * ppm) < Math.abs(fogRif.naturalWidth - l0.sheet.w * ppm);
				const ppmF = fogRif.naturalWidth / (conAria ? m0.w : l0.sheet.w), aF = conAria ? ariaFoglio(l0) : 0, rif = fogRif;
				for (const p of pezzi) {
					const s0 = l0.stickers.find((x) => x.n === p.s.n);
					if (!s0) continue;
					const taglio = new Path2D(trasformaPath(p.stampa.pathD, [1 / p.st.cutW, 0, 0, 1 / p.st.cutH, 0, 0]));
					/* riquadro dell'adesivo su N×N: prima si raddrizza, poi si porta in scala */
					const zona = (img: CanvasImageSource, q: FoglioAdesivo, k: number, aria: number) => (g: CanvasRenderingContext2D, N: number) => {
						g.save(); g.scale(N, N); g.clip(taglio); g.setTransform(1, 0, 0, 1, 0, 0);
						g.translate(N / 2, N / 2); g.scale(N / (q.w * k), N / (q.h * k)); g.rotate((-(q.rot || 0) * Math.PI) / 180);
						g.drawImage(img, -(aria + q.x) * k, -(aria + q.y) * k); g.restore();
					};
					const e = esito(confrontaZona(zona(cv, p.s, ppm, a), zona(rif, s0, ppmF, aF)));
					if (e === 'no' || e === 'colore') diversi.push(p.s.n);
				}
				diversi.sort((x, y) => x - y);
			}
			const senzaStato = lay.stickers.some((x) => !x.stato?.inp);
			/* 3. il passante: bordo del foglio, oppure il profilo di foglio + adesivi che sporgono */
			let bordoD: string;
			let crop = { x: 0, y: 0, w: mis.w, h: mis.h };
			if (lay.sheet.sagomato) {
				const c = contornoAlpha(gm.getImageData(0, 0, W, H), ppm, { tolerance: 0.2, smooth: 0.5 });
				if (!c) throw new Error('Non riesco a ricavare il profilo del foglio.');
				const m = 1, mezzo = (v: number, su: boolean) => (su ? Math.ceil(v * 2) / 2 : Math.floor(v * 2) / 2);
				const x0 = Math.max(0, mezzo(c.bbox.x - m, false)), y0 = Math.max(0, mezzo(c.bbox.y - m, false));
				const x1 = Math.min(mis.w, mezzo(c.bbox.x + c.bbox.w + m, true)), y1 = Math.min(mis.h, mezzo(c.bbox.y + c.bbox.h + m, true));
				crop = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
				bordoD = spostaPath(c.pathD, -x0, -y0);
			} else bordoD = bordoFoglio(lay);
			let fileCanvas = cv;
			if (crop.x || crop.y || Math.abs(crop.w - mis.w) > 0.01 || Math.abs(crop.h - mis.h) > 0.01) {
				const c2 = document.createElement('canvas'); c2.width = Math.round(crop.w * ppm); c2.height = Math.round(crop.h * ppm);
				const g2 = c2.getContext('2d');
				if (!g2) throw new Error('Canvas non disponibile.');
				g2.drawImage(cv, -Math.round(crop.x * ppm), -Math.round(crop.y * ppm));
				fileCanvas = c2;
			}
			const blob = await new Promise<Blob | null>((r) => fileCanvas.toBlob(r, 'image/png'));
			if (!blob) throw new Error('Non riesco a comporre il foglio.');
			const f = new File([blob], `${o.number}_foglio.png`, { type: 'image/png' });
			sogg = list.map((x) => ({ pathD: crop.x || crop.y ? spostaPath(x.pathD, -crop.x, -crop.y) : x.pathD, x: 0, y: 0, w: x.w, h: x.h, nodi: x.nodi }));
			nodiF = list.reduce((q, x) => q + x.nodi, 0);
			void misuraPulizia(list.map((x) => x.pathD).join(' '));
			sheetPathD = bordoD;
			foglioW = Math.round(crop.w * 10) / 10;
			foglioH = Math.round(crop.h * 10) / 10;
			composto = { layout: lay, descr: descriviFoglio(lay), stimati, ricostruiti, zoomati, diversi, senzaStato, sistemato };
			if (o.qty) qty = o.qty;
			pick(f);
			jobName = o.number;
			engCut = { w: foglioW, h: foglioH };
			rendered = true;
			ordStato = '';
		} catch (e) { ordStato = 'errore'; ordErr = e instanceof Error ? e.message : String(e); }
		finally { soggBusy = false; recupero = null; recuperoN = 0; }
	}

	let soggTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		if (!MULTI || !file || renders < 1 || composto) return;
		const key = `${foglioW}|${bordoF}|${unioneF}|${renders}|${semplifica}|${morbido}`;
		clearTimeout(soggTimer);
		soggTimer = setTimeout(() => { void key; void rilevaSoggetti(); }, 700);
	});

	/* il foglio intero come grafica di stampa: il file del cliente 1:1, senza ritocchi */
	async function artworkFoglio() {
		if (!file) throw new Error('Carica il file del cliente.');
		if (!sogg.length) throw new Error('Nessun adesivo riconosciuto nel foglio.');
		if (fondoPieno) return artworkFondoPieno();
		if (ePdf(file)) {
			const p = pdfFoglio;
			if (!p) throw new Error('Il PDF del cliente non è ancora stato letto: aspetta l’anteprima e riprova.');
			const { spostaPath } = await import('$lib/studio/path');
			const pathD = sogg.map((x) => spostaPath(x.pathD, x.x, x.y)).join(' ');
			const conta = `${sogg.length} adesivi · ${nodiF} punti di ancoraggio in tutto`;
			if (pdfVettoriale(p)) {
				/* la pagina del cliente cosi' com'e': resta vettoriale, con i suoi colori */
				traceInfo = `${conta} · grafica vettoriale (PDF del cliente 1:1)`;
				return { pdfPage: { bytes: p.bytes, bboxPt: p.view }, cutW: foglioW, cutH: foglioH, bleed: 0, pathD };
			}
			/* larghezza diversa da quella del file, o pagina ruotata: si ridisegna a 300 dpi sulla misura scelta */
			const r = await paginaPdfPng(p.bytes, (wPt, hPt) => Math.min((+foglioW / 25.4) * 300 / wPt, 9000 / Math.max(wPt, hPt)));
			traceInfo = `${conta} · grafica a ${Math.round((r.wPt * r.scale / +foglioW) * 25.4)} dpi (PDF ridisegnato: ${p.rotate ? 'pagina ruotata' : 'larghezza diversa da quella del file'})`;
			return { png: new Uint8Array(await r.blob.arrayBuffer()), cutW: foglioW, cutH: foglioH, bleed: 0, pathD };
		}
		const img = await new Promise<HTMLImageElement>((ok, ko) => {
			const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Non riesco a leggere il file.')); i.src = fileUrl;
		});
		const cv = document.createElement('canvas');
		cv.width = img.naturalWidth; cv.height = img.naturalHeight;
		const g = cv.getContext('2d')!;
		g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
		g.drawImage(img, 0, 0);
		const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png'));
		if (!blob) throw new Error('Non riesco a preparare la grafica.');
		const { spostaPath } = await import('$lib/studio/path');
		const pathD = sogg.map((x) => spostaPath(x.pathD, x.x, x.y)).join(' ');
		traceInfo = `${sogg.length} adesivi · ${nodiF} punti di ancoraggio in tutto · grafica a ${Math.round((cv.width / foglioW) * 25.4)} dpi`;
		return { png: new Uint8Array(await blob.arrayBuffer()), cutW: foglioW, cutH: foglioH, bleed: 0, pathD };
	}

	/* foglio a fondo pieno: la grafica del motore senza il tratteggio (e senza gli angoli trasparenti),
	   alla misura del foglio, con il fondo che esce di ABBONDANZA_FONDO mm (bordi del file ripetuti) */
	async function artworkFondoPieno() {
		if (!engine) throw new Error('Il motore non è pronto.');
		const r = await engine.studio('foglioPulito', { foglioW: +foglioW });
		if (!r.blob) throw new Error('Il motore non ha restituito la grafica del foglio.');
		const img = await caricaImg(URL.createObjectURL(r.blob));
		const W = img.naturalWidth, H = img.naturalHeight, k = W / +foglioW, B = Math.round(ABBONDANZA_FONDO * k);
		const cv = document.createElement('canvas');
		cv.width = W + 2 * B; cv.height = H + 2 * B;
		const g = cv.getContext('2d')!;
		g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
		g.drawImage(img, B, B);
		/* abbondanza: l'ultima riga e l'ultima colonna del disegno ripetute fino al bordo dell'immagine */
		g.drawImage(img, 0, 0, 1, H, 0, B, B, H);
		g.drawImage(img, W - 1, 0, 1, H, W + B, B, B, H);
		g.drawImage(cv, 0, B, cv.width, 1, 0, 0, cv.width, B);
		g.drawImage(cv, 0, B + H - 1, cv.width, 1, 0, B + H, cv.width, B);
		const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, 'image/png'));
		if (!blob) throw new Error('Non riesco a preparare la grafica.');
		const { spostaPath } = await import('$lib/studio/path');
		const pathD = sogg.map((x) => spostaPath(x.pathD, x.x, x.y)).join(' ');
		const bleed = B / k;
		traceInfo = `${sogg.length} adesivi · ${nodiF} punti di ancoraggio in tutto · foglio a fondo pieno: ${fondoPieno?.dalTratteggio ? `tratteggio tolto (${r.trattini ?? 0} px ritoccati)` : 'nessun tratteggio'}, fondo ${ABBONDANZA_FONDO} mm oltre il passante · grafica a ${Math.round(k * 25.4)} dpi${ePdf(file) ? ' (PDF ridisegnato: non resta vettoriale)' : ''}`;
		return { png: new Uint8Array(await blob.arrayBuffer()), cutW: +foglioW, cutH: H / k, bleed, pathD };
	}

	let busy = $state<'' | 'mockup' | 'print' | 'strip' | 'dls'>('');
	let downloadErr = $state('');
	let dpi = $state<'auto' | number>('auto');
	let traceInfo = $state('');

	const safe = (s: string) => (s || 'lavoro').replace(/[^\w\-]+/g, '_').replace(/_+/g, '_').slice(0, 60);
	const sizeTag = () => `${(engCut?.w ?? (cavallotto ? KIT_CAVALLOTTO.w : w)).toFixed(0)}x${(engCut?.h ?? (cavallotto ? KIT_CAVALLOTTO.h : h)).toFixed(0)}mm`;
	/* i file di produzione portano SOLO il numero d'ordine (Mattia, 26/9): SP00355.pdf, SP00355.xpf.
	   Senza ordine (lavoro sciolto) resta il nome del lavoro con misura e prodotto. */
	const numeroOrdine = $derived(ORD?.number ?? '');
	const baseName = () => (numeroOrdine ? safe(numeroOrdine + (KIT ? `_${KIT.id}` : '')) : `${safe(jobName)}_${P.id}${cavallotto ? '_cavallotto' : ''}_${sizeTag()}`);

	function download(blob: Blob, name: string) {
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = name;
		document.body.appendChild(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(url), 60000);
	}

	async function run(kind: 'mockup' | 'print' | 'strip' | 'dls', fn: () => Promise<void>) {
		if (busy || (!engine && !ready)) return;
		busy = kind;
		downloadErr = '';
		try { await fn(); } catch (e) { downloadErr = e instanceof Error ? e.message : String(e); } finally { busy = ''; }
	}

	/* ------------------------------------------------------------ regolazioni del tracciato */
	/* Due selettori, come in Illustrator, per i casi in cui la sagoma automatica non basta:
	   SEMPLIFICA toglie punti (via le zigrinature), MORBIDO arrotonda o rende spigoloso.
	   A meta' (50) vale esattamente la regolazione automatica di prima. */
	let semplifica = $state(50);
	let morbido = $state(50);
	/* lato lungo del pezzo in lavorazione (mm): le tolleranze del tracciato crescono con la misura */
	const latoPezzo = () => Math.max(engCut?.w ?? 0, engCut?.h ?? 0, w || 0, h || 0);
	function fitOpts(border: number, lato = latoPezzo()) {
		const b = border > 0 ? border : 1;
		/* [30/10/2026] LINEE PULITE: lisciatura e scarto crescono con la misura del pezzo. Su uno sticker
		   da 381 mm (SP00509 "vercetti") il motore lavora a 0,4 mm per pixel e una lisciatura da 0,15 mm
		   lasciava tutti i gradini: in stampa il bordo era seghettato. Da 50 mm in giu' non cambia nulla. */
		const L = Math.max(20, lato || 0);
		const autoTol = Math.max(Math.min(0.15, Math.max(0.05, b * 0.25)), 0.0015 * L);
		const autoSm = Math.max(Math.min(0.15, Math.max(0.05, b * 0.12)), 0.004 * L);
		/* 0 = fedele al disegno, 50 = automatico, 100 = molto pulito */
		const kS = semplifica <= 50 ? 0.35 + (semplifica / 50) * 0.65 : 1 + ((semplifica - 50) / 50) * 5;
		const kM = morbido <= 50 ? 0.2 + (morbido / 50) * 0.8 : 1 + ((morbido - 50) / 50) * 9;
		return {
			tolerance: Math.max(0.02, autoTol * kS),
			smooth: Math.max(0.01, autoSm * kM),
			cornerDeg: 55 + (morbido - 50) * 0.5 - (semplifica - 50) * 0.1,
			cornerWindow: Math.max(0.8, 0.006 * L)
		};
	}
	/* pulizia del tracciato finale (fit.ts): se e' frastagliato lo si dice forte, PRIMA di stampare */
	let pulizia = $state<import('$lib/studio/fit').Pulizia | null>(null);
	async function misuraPulizia(d: string) {
		try {
			const [{ puliziaTracciato, samplePath }, { parsePath }] = await Promise.all([import('$lib/studio/fit'), import('$lib/studio/path')]);
			pulizia = d ? puliziaTracciato(samplePath(parsePath(d))) : null;
		} catch { pulizia = null; }
	}
	const ritoccato = $derived(semplifica !== 50 || morbido !== 50);

	/* rifinitura di un tracciato gia' pronto (file dell'azienda): si tocca solo se l'operatore
	   ha mosso i selettori, altrimenti resta quello del cliente */
	async function rifinisci(d: string, border: number) {
		const [{ fitPathD, samplePath }, { parsePath }] = await Promise.all([import('$lib/studio/fit'), import('$lib/studio/path')]);
		const f = fitPathD(samplePath(parsePath(d)), fitOpts(border));
		return f.d ? f : { d, nodes: (d.match(/[MLCZmlcz]/g) ?? []).length };
	}

	/* ------------------------------------------------------------ lente */
	let lenteOpen = $state(false);
	let lenteImg = $state('');
	let lenteBusy = $state(false);
	let lentePaths = $state<{ d: string; x?: number; y?: number }[]>([]);
	let lenteNodi = $state(0);
	let geomBase = $state<{ pathD: string; border: number } | null>(null);
	const lenteW = $derived(MULTI ? foglioW : (engCut?.w ?? (cavallotto ? KIT_CAVALLOTTO.w : w)));
	const lenteH = $derived(MULTI ? foglioH : (engCut?.h ?? (cavallotto ? KIT_CAVALLOTTO.h : h)));

	async function apriLente() {
		lenteOpen = true; lenteBusy = true; downloadErr = '';
		try {
			if (MULTI) { lenteImg = fileUrl; }
			else if (fonte === 'pronto') { lenteImg = readyPreview; }
			else if (engine) {
				const g = await engine.studio('geom');
				if (g.pathD) geomBase = { pathD: g.pathD, border: g.border ?? 1 };
				await disegnaLente();
				const m = await engine.studio('mockup', { px: 1600, pathD: lentePaths[0]?.d });
				if (m.blob) { if (lenteImg.startsWith('blob:')) URL.revokeObjectURL(lenteImg); lenteImg = URL.createObjectURL(m.blob); }
			}
			await disegnaLente();
		} catch (e) { downloadErr = e instanceof Error ? e.message : String(e); }
		finally { lenteBusy = false; }
	}

	/* il tracciato si ricalcola qui, senza ridisegnare la grafica: i selettori rispondono subito */
	async function disegnaLente() {
		if (MULTI) { lentePaths = [...sogg.map((x) => ({ d: x.pathD, x: x.x, y: x.y })), ...(sheetPathD ? [{ d: sheetPathD }] : [])]; lenteNodi = nodiF; return; }
		if (fonte === 'pronto') {
			if (!ready) return;
			const r = ritoccato ? await rifinisci(ready.pathD, 1) : { d: ready.pathD, nodes: (ready.pathD.match(/[MLCZmlcz]/g) ?? []).length };
			lentePaths = [{ d: prontoFinale(r.d) }]; lenteNodi = r.nodes; prontoPath = ritoccato ? r.d : '';
			return;
		}
		if (!geomBase) return;
		const t = await tracciato({ pathD: geomBase.pathD, shape: 'diecut', border: geomBase.border });
		lentePaths = [{ d: t.d }]; lenteNodi = t.nodes; lastPath = t.d;
	}
	/* tracciato del file pronto con i selettori applicati (vuoto = quello originale del cliente) */
	let prontoPath = $state('');

	let lenteTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const key = `${semplifica}|${morbido}|${sogg.length}|${lenteOpen}`;
		if (!lenteOpen) return;
		clearTimeout(lenteTimer);
		lenteTimer = setTimeout(() => { void key; void disegnaLente(); void rinfrescaMockup(); }, 120);
	});

	/* la grafica sotto (con il suo bordo bianco) segue il tracciato: si rifa' quando l'operatore
	   smette di muovere i selettori, non a ogni scatto */
	let mockTimer: ReturnType<typeof setTimeout> | undefined;
	function rinfrescaMockup() {
		if (!lenteOpen || MULTI || fonte === 'pronto' || !engine) return;
		clearTimeout(mockTimer);
		mockTimer = setTimeout(async () => {
			try {
				lenteBusy = true;
				const m = await engine!.studio('mockup', { px: 1600, pathD: lentePaths[0]?.d });
				if (m.blob) { if (lenteImg.startsWith('blob:')) URL.revokeObjectURL(lenteImg); lenteImg = URL.createObjectURL(m.blob); }
			} catch { /* resta l'immagine di prima */ } finally { lenteBusy = false; }
		}, 700);
	}

	/* sagomato: il contorno del motore ha una curva per ogni punto (centinaia di nodi, il plotter
	   rallenta su ognuno); si riadatta con poche curve. Le forme geometriche hanno
	   gia' il tracciato minimo (archi e lati). */
	async function tracciato(r: { pathD?: string; polys?: [number, number][][] | null; shape?: string; border?: number }) {
		if (r.shape === 'diecut' && r.pathD) {
			/* si parte dalla LINEA APPROVATA (quella che il cliente ha visto) e se ne scosta di circa un quarto del bordo */
			const [{ fitPathD, samplePath }, { parsePath }] = await Promise.all([import('$lib/studio/fit'), import('$lib/studio/path')]);
			const f = fitPathD(samplePath(parsePath(r.pathD)), fitOpts(r.border ?? 1));
			if (f.d) { void misuraPulizia(f.d); return { d: f.d, nodes: f.nodes }; }
		}
		const d = r.pathD ?? '';
		void misuraPulizia(d);
		return { d, nodes: (d.match(/[MLHVCAZmlhvcaz]/g) ?? []).filter((c) => !/[Zz]/.test(c)).length };
	}

	/* il tracciato leggero si ricava PRIMA e si ripassa al motore: mockup, grafica di stampa e
	   taglio usano lo stesso contorno liscio (niente bordo frastagliato nell'anteprima) */
	async function traccia() {
		const g = await engine!.studio('geom');
		if (!g.pathD) throw new Error('Il motore non ha restituito il tracciato di taglio.');
		const t = await tracciato(g);
		lastPath = t.d;
		return t;
	}

	/** vetrofanie: di quanto il bianco rientra dentro il colore (mm, Mattia 27/11/2026) */
	const VETRO_RIENTRO = 0.1;
	/** base di bianco sui materiali speciali: 0,25 mm (Mattia 1/12/2026, SP00686: "il bianco espande troppo, riducilo di 0,15 mm") */
	const BASE_RIENTRO = 0.25;
	const rientroBianco = () => (P.vetro ? VETRO_RIENTRO : BASE_RIENTRO);
	/* vetrofanie: nello studio (non sul sito) il motore mostra il bottone «Stampa del bianco», come
	   «Effetto rilievo» per il rilievo: si vede esattamente dove va RDG_WHITE (solo vista, il file non cambia) */
	$effect(() => {
		engine?.post('biancoStudio', { rientro: rientroBianco() });
	});

	/* la grafica di stampa, piu' la verniciatura UV se e' accesa: copre tutta la sagoma di taglio (anche quella
	   specchiata delle vetrofanie, e ogni adesivo di un foglio) e ne esce di 1 mm per lato */
	async function artwork() {
		const art: Awaited<ReturnType<typeof artworkBase>> & { glossD?: string } = await artworkBase();
		if (!conVerniceUv) return art;
		const { verniceUV } = await import('$lib/studio/vernice');
		const mm = verniceMmUsati;
		const v = verniceUV(art.pathD, mm);
		if (!v.d) throw new Error('Non riesco a ricavare la verniciatura UV dal tracciato di taglio.');
		traceInfo += ` · verniciatura UV RDG_GLOSS: sagoma di taglio + ${String(mm).replace('.', ',')} mm per lato, ${v.nodes} punti`;
		return { ...art, glossD: v.d, verniceMm: mm };
	}

	async function artworkBase() {
		if (MULTI) return artworkFoglio();
		if (fonte === 'pronto') {
			/* file pronto: grafica vettoriale del cliente 1:1, il suo tracciato diventa la tinta di taglio */
			if (!ready) throw new Error('Carica prima il PDF pronto.');
			traceInfo = `Tracciato del cliente: ${ready.paths} ${ready.paths === 1 ? 'tracciato' : 'tracciati'} · ${ready.punti} punti${ready.puntiFile > ready.punti ? ` (${ready.puntiFile} nel file)` : ''} · grafica vettoriale`;
			const dPronto = prontoFinale(ritoccato ? (prontoPath || (await rifinisci(ready.pathD, 1)).d) : ready.pathD);
			return { pdfPage: { bytes: ready.cleaned, bboxPt: ready.bboxPt }, cutW: ready.cutW, cutH: ready.cutH, bleed: 1, pathD: dPronto };
		}
		const t = await traccia();
		/* vetrofanie: la grafica esce specchiata (si stampa al contrario sul trasparente) */
		const r = await engine!.studio('print', { dpi, pathD: t.d, specchio: !!P.vetro });
		if (!r.cutW || !r.cutH) throw new Error('Il motore non ha restituito le misure del taglio.');
		traceInfo = `Tracciato: ${t.nodes} punti di ancoraggio · grafica a ${r.dpi ?? '?'} dpi`;
		if (!r.blob) throw new Error('Il motore non ha restituito la grafica.');
		/* adesivi in rilievo: sotto la grafica va il livello RDG_GLOSS vettoriale, solo dove c'e' il rilievo */
		let glossD: string | undefined;
		if (P.rilievo) {
			const g = await engine!.studio('rilievo');
			if (g.glossD) { glossD = g.glossD; traceInfo += ` · rilievo RDG_GLOSS: ${g.zone} zone, ${g.nodi} punti`; }
		}
		const png = new Uint8Array(await r.blob.arrayBuffer());
		if (P.vetro) {
			/* vetrofanie (27/11/2026): base di bianco RDG_WHITE sotto tutta la grafica, 0,1 mm dentro il colore,
			   e TUTTO specchiato insieme (grafica dal motore, qui bianco e taglio): il .xpf taglia la sagoma specchiata */
			const { specchiaPath } = await import('$lib/studio/path');
			const b = await engine!.studio('bianco', { pathD: t.d, rientro: VETRO_RIENTRO });
			if (!b.whiteD) throw new Error('Il motore non ha restituito la base di bianco.');
			traceInfo += ` · bianco RDG_WHITE: ${b.zone} zone, ${b.nodi} punti, ${String(VETRO_RIENTRO).replace('.', ',')} mm dentro il colore · specchiata`;
			return { png, cutW: r.cutW, cutH: r.cutH, bleed: r.bleed ?? 0, pathD: specchiaPath(t.d, r.cutW), whiteD: specchiaPath(b.whiteD, r.cutW) };
		}
		/* base di bianco (materiali speciali): RDG_WHITE sotto la grafica, dritto (si stampa prima del colore) */
		let whiteD: string | undefined;
		if (conBase && baseBianco) {
			const b = await engine!.studio('bianco', { pathD: t.d, rientro: BASE_RIENTRO });
			if (!b.whiteD) throw new Error('Il motore non ha restituito la base di bianco.');
			whiteD = b.whiteD;
			traceInfo += ` · base di bianco RDG_WHITE: ${b.zone} zone, ${b.nodi} punti, ${String(BASE_RIENTRO).replace('.', ',')} mm dentro il colore`;
		}
		return { png, cutW: r.cutW, cutH: r.cutH, bleed: r.bleed ?? 0, pathD: t.d, glossD, whiteD };
	}

	const scaricaAnteprima = () => run('mockup', async () => {
		const t = await traccia();
		const r = await engine!.studio('mockup', { px: 5000, pathD: t.d });
		if (!r.blob) throw new Error('Il motore non ha restituito l’anteprima.');
		download(r.blob, `${baseName()}_anteprima.png`);
	});

	const scaricaStampaTaglio = () => run('print', async () => {
		const { buildPdf, singleStrip } = await import('$lib/studio/pdf');
		const art = await artwork();
		const pagina = singleStrip(art);
		/* foglio di adesivi: attorno al foglio ci va il passante */
		if (MULTI) pagina.sheets = [{ x: pagina.pieces[0].x, y: pagina.pieces[0].y, w: art.cutW, h: art.cutH, rot: false, pathD: sheetPathD || undefined }];
		const bytes = await buildPdf({ title: `${jobName} — stampa e taglio`, arts: [art], pages: [pagina], pieceCut: P.pieceCut, sheetCut: MULTI ? P.sheetCut : undefined });
		/* il PDF del pezzo singolo: con l'ordine si chiama come lui, con la parola che lo distingue
		   dall'impaginato che va in macchina */
		const nome = numeroOrdine ? `${baseName()}_singolo.pdf` : `${baseName()}_stampa-taglio.pdf`;
		download(new Blob([bytes as BlobPart], { type: 'application/pdf' }), nome);
		await archivia(nome, bytes);
	});

	/* ------------------------------------------------------------ file pronto dell'azienda */
	/* PDF con il tracciato gia' definitivo, misure 1:1: il tratto del cliente (di solito blu in
	   sovrastampa) si toglie dalla grafica e rinasce nella tinta di taglio del prodotto. Vale per i
	   prodotti con `pronti`: a fogli diventa CutContour dentro il foglio, sui pezzi sciolti
	   (personalizzati) diventa Passante e l'impaginato e' una striscia piena di sagome. */
	const canReady = $derived(!!P.pronti && !P.soon);
	let fonte = $state<'sito' | 'pronto'>('sito');
	let readyInput = $state<HTMLInputElement | undefined>();
	let readyBytes: Uint8Array | null = null;
	let readyName = $state('');
	let ready = $state<import('$lib/studio/readyPdf').ReadyResult | null>(null);
	let readyChoice = $state<import('$lib/studio/readyPdf').CutCandidate[] | null>(null);
	let readyBusy = $state(false);
	let readyErr = $state('');
	let readyPreview = $state('');

	/* SMUSSO degli angoli vivi (file pronti): in resinatura uno spigolo e' un punto debole, la resina
	   ci si accumula e il pezzo si scheggia. Il tracciato del cliente resta quello: si arrotondano
	   solo gli spigoli, di quanti millimetri lo decide l'operatore col cursore. */
	let smusso = $state(0);
	const vivi = $derived(ready ? angoliVivi(ready.pathD) : []);
	/* quanto regge lo spigolo piu' stretto: oltre questo, li' il raccordo si ferma da solo */
	const smussoMax = $derived(vivi.length ? Math.max(0.5, Math.round(Math.min(...vivi.map((v) => v.max)) * 10) / 10) : 0);
	/* Il cursore arriva SEMPRE almeno a 3 mm (Mattia, 17/10/2026: ci sono sagome che vogliono uno
	   smusso piu' deciso). Non e' un azzardo: `smussa()` limita ogni angolo al 45% dei due tratti che
	   lo formano, quindi gli spigoli stretti prendono quello che possono e gli altri i millimetri
	   chiesti. Il cursore non deve fermarsi sul piu' stretto di tutti. */
	const SMUSSO_CURSORE = 3;
	const smussoCursore = $derived(vivi.length ? Math.max(SMUSSO_CURSORE, smussoMax) : 0);
	/** il tracciato del file pronto come va in stampa: ritocco dei selettori + smusso degli spigoli */
	const prontoFinale = (d: string) => (smusso > 0 && vivi.length ? smussa(d, smusso) : d);
	/* quanto e' fitto il tracciato del cliente (dopo la pulizia dei punti inutili) */
	const perimetroPronto = $derived(ready ? perimetroPath(parsePath(ready.pathD)) : 0);
	const densitaPronto = $derived(ready ? puntiPer10cm(parsePath(ready.pathD)) : 0);

	async function pickReady(f: File | null | undefined) {
		if (!f) return;
		if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') { readyErr = 'Serve un PDF con il tracciato di taglio.'; return; }
		readyBytes = new Uint8Array(await f.arrayBuffer());
		readyName = f.name;
		jobName = f.name.replace(/\.[^.]+$/, '');
		await analizza();
	}
	const chooseCut = (key: string) => analizza(key);

	async function analizza(forced?: string) {
		if (!readyBytes) return;
		readyBusy = true; readyErr = ''; readyChoice = null; ready = null; readyPreview = ''; downloadErr = ''; smusso = 0;
		try {
			const { analyzeReadyPdf, NeedChoice } = await import('$lib/studio/readyPdf');
			try {
				ready = await analyzeReadyPdf(readyBytes, forced);
			} catch (e) {
				if (e instanceof NeedChoice) { readyChoice = e.candidates; readyErr = e.message; return; }
				throw e;
			}
			engCut = { w: ready.cutW, h: ready.cutH };
			lastPath = ready.pathD;
			readyPreview = await anteprimaPdf(ready.cleaned, ready.bboxPt);
		} catch (e) {
			readyErr = e instanceof Error ? e.message : String(e);
		} finally { readyBusy = false; }
	}

	/* anteprima: il PDF pulito (senza il tratto del cliente) ritagliato sul taglio + 1 mm */
	const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
	type PdfJs = { GlobalWorkerOptions: { workerSrc: string }; getDocument: (o: { data: Uint8Array }) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<{ view: number[]; rotate: number; getViewport: (o: { scale: number }) => { width: number; height: number; transform: number[] }; render: (o: Record<string, unknown>) => { promise: Promise<void> } }> }> } };
	function pdfjs(): Promise<PdfJs> {
		const w = window as unknown as { pdfjsLib?: PdfJs };
		if (w.pdfjsLib) return Promise.resolve(w.pdfjsLib);
		return new Promise((res, rej) => {
			const s = document.createElement('script');
			s.src = PDFJS + 'pdf.min.js';
			s.onload = () => { w.pdfjsLib!.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; res(w.pdfjsLib!); };
			s.onerror = () => rej(new Error('Non riesco a caricare il lettore PDF per l’anteprima.'));
			document.head.appendChild(s);
		});
	}
	async function anteprimaPdf(bytes: Uint8Array, bb: [number, number, number, number]) {
		const lib = await pdfjs();
		const doc = await lib.getDocument({ data: bytes.slice() }).promise;
		const page = await doc.getPage(1);
		const pad = 72 / 25.4;
		const x0 = bb[0] - pad, y0 = bb[1] - pad, wPt = bb[2] - bb[0] + 2 * pad, hPt = bb[3] - bb[1] + 2 * pad;
		const scale = Math.min(8, 1400 / Math.max(wPt, hPt));
		const vp = page.getViewport({ scale });
		const c = document.createElement('canvas');
		c.width = Math.round(wPt * scale); c.height = Math.round(hPt * scale);
		const g = c.getContext('2d')!;
		g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
		/* il viewport ha y verso il basso: si sposta l'angolo alto-sinistro del riquadro in 0,0 */
		const [a, b, cc, d, e, f] = vp.transform;
		const tx = a * x0 + cc * (y0 + hPt) + e, ty = b * x0 + d * (y0 + hPt) + f;
		await page.render({ canvasContext: g, viewport: vp, transform: [1, 0, 0, 1, -tx, -ty] }).promise;
		return c.toDataURL('image/png');
	}

	$effect(() => {
		/* cambiando fonte si riparte puliti */
		if (fonte === 'sito') { ready = null; readyChoice = null; readyErr = ''; readyPreview = ''; readyBytes = null; }
		else { engCut = null; }
	});

	/* ------------------------------------------------------------ striscia */
	let stripOpen = $state(false);
	let matId = $state(STRIP_MATERIALS[0].id);
	const mat = $derived(STRIP_MATERIALS.find((m) => m.id === matId) ?? STRIP_MATERIALS[0]);
	const maxH = $derived(P.mode === 'fogli' ? mat.maxHSheets : mat.maxHLoose);
	let stripH = $state<number | ''>('');
	/* altezza scritta dall'operatore (0 = vuota, automatica) */
	const hScritta = $derived(typeof stripH === 'number' && stripH > 0 ? stripH : 0);
	/* regole del foglio: quelle del prodotto, ma si possono cambiare (un file pronto di etichette puo'
	   dover seguire le regole dei resinati, e viceversa) */
	let regoleFoglio = $state<'etichette' | 'resinati'>(P.sheetRules ?? 'etichette');
	/* spazio fra le etichette dentro il foglio: parte da quello del prodotto (2 mm), l'operatore puo' toglierlo
	   o allargarlo (Mattia, 31/10/2026), come lo spazio fra i pezzi sciolti */
	let gapFoglio = $state<number | ''>(SHEET_RULES[P.sheetRules ?? 'etichette'].gap);
	const regole = $derived({ ...SHEET_RULES[regoleFoglio], gap: Math.max(0, typeof gapFoglio === 'number' ? gapFoglio : SHEET_RULES[regoleFoglio].gap) });
	/* il verso lo decide lo studio, ma l'operatore puo' forzarlo per vedere se guadagna spazio */
	let versoPezzi = $state<Verso>('auto');
	let versoFoglio = $state<Verso>('auto');
	/* griglia del foglio scritta dall'operatore (3/11/2026): quante etichette in orizzontale e quante in verticale.
	   Vuoto = la sceglie lo studio. Si puo' scrivere anche una sola delle due. */
	let fogliCols = $state<number | ''>('');
	let fogliRows = $state<number | ''>('');
	const nCols = $derived(typeof fogliCols === 'number' && fogliCols > 0 ? Math.floor(fogliCols) : 0);
	const nRows = $derived(typeof fogliRows === 'number' && fogliRows > 0 ? Math.floor(fogliRows) : 0);
	let qty = $state<number | ''>('');
	/* sugli ordini si stampa l'8% in piu' dei pezzi chiesti, per coprire gli scarti di produzione */
	const SCARTO = 0.08;
	const qtyDaFare = $derived(typeof qty === 'number' && qty > 0 ? Math.ceil(qty * (1 + SCARTO)) : 0);
	/* crocini e codice a barre Graphtec, SEMPRE: la pagina e' larga quanto l'area di stampa della bobina
	   (712 mm sulla 70, che e' larga 750) e i pezzi stanno fuori dai bracci dei crocini e dalle fasce dei codici */
	const pageW = $derived(pageWidthFor(mat.width));
	/* materiali riflettenti (glitterato, argento, oro): crocini su riquadro nero, lasciati del colore del supporto.
	   Parte da solo dal materiale; l'operatore puo' accenderlo o spegnerlo, e la scelta vale finche' non cambia materiale */
	let crociniScelti = $state<MarkStyle | null>(null);
	$effect(() => { void materiale; crociniScelti = null; });
	const crocini = $derived<MarkStyle>(crociniScelti ?? (maskFor(materiale) > 0 ? 'nero' : 'normali'));
	/* maschera di bianco (24/11/2026): stesso riquadro, ma in RDG_WHITE con il crocino nero sopra, e bianco sotto i codici a barre.
	   Non parte mai da sola: la sceglie l'operatore */
	const bianco = $derived(crocini === 'bianco');
	const mask = $derived(crocini === 'normali' ? 0 : MARK_MASK);
	/* col bianco la striscia ha 15 mm in piu' in alto e in basso, per il bianco oltre il codice a barre */
	const padY = $derived(bianco ? WHITE_PAD : 0);
	const margin = $derived(markedMargin(mask, bianco).x);
	const marginY = $derived(markedMargin(mask, bianco).y);
	let gap = $state(8);
	/* fra un foglio e l'altro almeno 1 cm (resinati, etichette, fogli di adesivi) */
	const MIN_SHEET_GAP = 10;
	let sheetGap = $state(MIN_SHEET_GAP);
	const sGap = $derived(Math.max(MIN_SHEET_GAP, +sheetGap || 0));
	/* altezza vuota = automatica: i fogli restano entro l'altezza consigliata, ma la striscia puo' alzarsi fino a
	   SHEET_AUTO_MAX_H quando cosi' ci stanno piu' fogli affiancati (Ø80: 3 fogli in 473 mm invece di 1 in 227).
	   Se l'operatore scrive un'altezza, quella comanda, anche oltre il consigliato. */
	const fogliOpz = $derived(P.mode === 'fogli' && !MULTI ? { autoMaxH: hScritta ? undefined : SHEET_AUTO_MAX_H, frames: sheetFrames(mask, bianco), cols: nCols || undefined, rows: nRows || undefined } : {});

	const cutW = $derived(engCut?.w ?? (cavallotto ? KIT_CAVALLOTTO.w : w));
	const cutH = $derived(engCut?.h ?? (cavallotto ? KIT_CAVALLOTTO.h : h));
	const plan = $derived.by(() => {
		if (!(cutW > 0 && cutH > 0)) return null;
		const H = hScritta || maxH;
		if (MULTI) {
			/* il foglio e' gia' impaginato dal cliente: sulla striscia ci vanno i fogli interi */
			return { kind: 'multi' as const, r: layoutLoose(cutW, cutH, { stripW: pageW, stripH: H, margin, marginY, gap: sGap, qty: qtyDaFare, verso: versoFoglio }) };
		}
		if (P.mode === 'fogli') {
			const rules = regole;
			const probe = layoutSheets(cutW, cutH, rules, { stripW: pageW, stripH: H, margin, marginY, sheetGap: sGap, sheets: 0, versoPezzi, versoFoglio, ...fogliOpz });
			if (!probe.ok || !probe.sheet) return { kind: 'fogli' as const, r: probe, sheets: 0 };
			const want = qtyDaFare ? Math.ceil(qtyDaFare / probe.sheet.grid.n) : 0;
			return { kind: 'fogli' as const, r: want ? layoutSheets(cutW, cutH, rules, { stripW: pageW, stripH: H, margin, marginY, sheetGap: sGap, sheets: want, versoPezzi, versoFoglio, ...fogliOpz }) : probe, sheets: want };
		}
		return { kind: 'sciolti' as const, r: layoutLoose(cutW, cutH, { stripW: pageW, stripH: H, margin, marginY, gap, qty: qtyDaFare, verso: versoPezzi }) };
	});
	const strips = $derived<Strip[]>(plan?.r.ok ? plan.r.strips : []);
	const preview = $derived(strips[0] ?? null);
	const previewMarks = $derived(preview ? [...(mask && !bianco ? [] : markRects(preview.w, preview.h, mask, padY)), ...barcodeRects(preview.w, preview.h, 'G1200PROV', mask, padY).rects] : []);
	const previewMask = $derived(preview && mask && !bianco ? maskRects(preview.w, preview.h, mask) : []);
	const previewWhite = $derived.by(() => { if (!preview || !bianco) return []; const w = whiteRects(preview.w, preview.h, 'G1200PROV', mask); return [...w.crocini, ...w.codici]; });

	/* la striscia nasce insieme al suo taglio: PDF da stampare scaricato e file .xpf scritto nella
	   cartella di Data Link Server (condivisa in rete, cut_jobs) nello stesso clic */
	const generaStriscia = () => run('strip', async () => {
		const dir = await cartellaPronta();
		const { buildPdf } = await import('$lib/studio/pdf');
		const art = await artwork();
		// si rifa' l'impaginazione con le misure esatte del tracciato
		const H = hScritta || maxH;
		let pages: Strip[];
		if (MULTI) {
			const r = layoutLoose(art.cutW, art.cutH, { stripW: pageW, stripH: H, margin, marginY, gap: sGap, qty: qtyDaFare, verso: versoFoglio });
			if (!r.ok) throw new Error(r.error ?? 'Impaginazione non possibile');
			/* ogni foglio porta il suo passante attorno */
			pages = r.strips.map((pg) => ({ ...pg, sheets: pg.pieces.map((q) => ({ x: q.x, y: q.y, w: q.rot ? art.cutH : art.cutW, h: q.rot ? art.cutW : art.cutH, rot: q.rot, pathD: sheetPathD || undefined })) }));
		} else if (P.mode === 'fogli') {
			const rules = regole;
			const probe = layoutSheets(art.cutW, art.cutH, rules, { stripW: pageW, stripH: H, margin, marginY, sheetGap: sGap, sheets: 0, versoPezzi, versoFoglio, ...fogliOpz });
			if (!probe.ok || !probe.sheet) throw new Error(probe.error ?? 'Impaginazione non possibile');
			const want = qtyDaFare ? Math.ceil(qtyDaFare / probe.sheet.grid.n) : 0;
			pages = (want ? layoutSheets(art.cutW, art.cutH, rules, { stripW: pageW, stripH: H, margin, marginY, sheetGap: sGap, sheets: want, versoPezzi, versoFoglio, ...fogliOpz }) : probe).strips;
		} else {
			const r = layoutLoose(art.cutW, art.cutH, { stripW: pageW, stripH: H, margin, marginY, gap, qty: qtyDaFare, verso: versoPezzi });
			if (!r.ok) throw new Error(r.error ?? 'Impaginazione non possibile');
			pages = r.strips;
		}
		/* un codice del lavoro per ogni striscia DIVERSA (strisce uguali = stesso taglio = stesso codice) */
		const taken = dir ? await takenJobIds(dir).catch(() => new Set<string>()) : new Set<string>();
		const { newJobId } = await import('$lib/studio/graphtec');
		const bySig = new Map<string, string>();
		const ids = pages.map((pg) => {
			const sig = `${pg.h}|${pg.pieces.length}|${pg.sheets?.length ?? 0}`;
			let id = bySig.get(sig);
			if (!id) { id = newJobId(taken); taken.add(id); bySig.set(sig, id); }
			return id;
		});
		const bytes = await buildPdf({ title: `${jobName} — ${mat.label}`, arts: [art], pages, pieceCut: P.pieceCut, sheetCut: P.mode === 'fogli' ? P.sheetCut : undefined, graphtecIds: ids, graphtecMask: mask, graphtecWhite: bianco });
		const n = pages.reduce((a, s) => a + s.pieces.length, 0);
		lastJob = { ids, pages, art: { pathD: art.pathD, cutW: art.cutW, cutH: art.cutH }, name: baseName(), mask, padY };
		sent = '';
		const nomePdf = numeroOrdine
			? `${baseName()}.pdf`
			: `${baseName()}_striscia-${mat.width / 10}cm_${n}pz${pages.length > 1 ? `_${pages.length}strisce` : ''}.pdf`;
		/* la stampa va in coda sulla Roland; il PDF si scarica lo stesso, come riserva */
		vwInviato = ''; vwErr = '';
		if (vwDir && vwStampante) {
			try { await inviaAStampante(vwDir, vwStampante, nomePdf, bytes); vwInviato = `In coda sulla ${vwStampante} (coda A): ${nomePdf}`; }
			catch (e) { vwErr = e instanceof Error ? e.message : String(e); }
		}
		download(new Blob([bytes as BlobPart], { type: 'application/pdf' }), nomePdf);
		await archivia(nomePdf, bytes);
		await consegnaTaglio(dir);
	});

	/* ------------------------------------------------------------ stampe del giorno */
	/* /studio/giornata apre qui, uno alla volta, gli ordini da stampare (?giornata=1) e si prende il pezzo GIA' PRONTO: la
	   stessa grafica e lo stesso tracciato di «Genera striscia e taglio». Passa solo quello che e' uguale alla prova
	   approvata: tutto il resto torna indietro col motivo e lo guarda una persona. */
	function statoGiornata(): { fase: 'lavoro' | 'ok' | 'no'; motivo: string; nota?: string } {
		const no = (motivo: string) => ({ fase: 'no' as const, motivo });
		if (ordStato === 'errore') return no(ordErr || 'L’ordine non si apre.');
		if (ordStato === 'prova') return no('Nell’ordine manca il file del cliente.');
		if (ordStato === 'carico' || ordStato === 'applico' || busy || !rendered) return { fase: 'lavoro', motivo: '' };
		if (composto) {
			if (composto.stimati) return no(composto.stimati === 1 ? 'Manca il file di un design del foglio.' : `Mancano i file di ${composto.stimati} design del foglio.`);
			if (composto.diversi.length) return no(`Il foglio non combacia con quello approvato (design ${composto.diversi.join(', ')}).`);
			return { fase: 'ok', motivo: '', nota: composto.sistemato ? 'Foglio sistemato per il taglio: almeno 5 mm dal bordo e nessuna sagoma sopra l’altra.' : undefined };
		}
		if (MULTI) return no('Foglio impaginato dal cliente: i tagli vanno controllati a occhio.');
		if (!APRE?.prova) return no('Non c’è una prova approvata da confrontare.');
		if (!grafica) return { fase: 'lavoro', motivo: '' };
		if (grafica === 'colore') return no('I colori non sono quelli della prova approvata.');
		if (grafica !== 'si') return no(grafica === 'nd' ? 'La grafica non si può confrontare da sola con la prova.' : 'La grafica non combacia con la prova approvata.');
		if (ordStato === 'diverso') return no(`Il taglio cambia${Number.isFinite(scartoTaglio) ? ` fino a ${scartoTaglio.toFixed(1).replace('.', ',')} mm` : ''} da quello approvato.`);
		return { fase: 'ok', motivo: '' };
	}
	onMount(() => {
		if (!new URLSearchParams(location.search).has('giornata')) return;
		(window as unknown as { __pezzo?: unknown }).__pezzo = {
			stato: statoGiornata,
			kit: () => (ORD?.kit ?? []).map((k) => ({ id: k.id, nome: k.nome })),
			apri: (id: string) => apriPezzo(id),
			aperto: () => kitId,
			pezzo: async () => {
				const art = await artwork();
				return {
					art: { ...art }, prodotto: P.id, modo: MULTI ? 'intero' : P.mode, taglio: P.pieceCut, regole: P.sheetRules ?? null, bordo: MULTI ? sheetPathD : '',
					materiale, finitura: cavallotto ? null : finitura, base: conBase && baseBianco, cavallotto,
					nota: pulizia && !pulizia.ok ? 'Tracciato frastagliato: guardalo prima di tagliare.' : ''
				};
			}
		};
	});

	/* ------------------------------------------------------------ archivio dei lavori */
	/* una cartella per ogni ordine con dentro il file del cliente, l'impaginato e il taglio */
	let arcDir = $state<ArchivioDir | null>(null);
	let arcErr = $state('');
	let arcFatti = $state<string[]>([]);
	onMount(async () => { try { arcDir = await savedArchivio(); } catch { /* nessuna cartella salvata */ } });
	async function sceglieArchivio() {
		arcErr = '';
		try { arcDir = await pickArchivio(); } catch (e) { if (e instanceof Error && e.name !== 'AbortError') arcErr = e.message; }
	}
	/** mette nell'archivio dell'ordine il file del cliente e quelli generati */
	async function archivia(nome: string, dati: Uint8Array | Blob) {
		if (!arcDir || !numeroOrdine) return;
		try {
			arcFatti = [...arcFatti, await salvaNellArchivio(arcDir, numeroOrdine, nome, dati)];
			/* il file del cliente si copia una volta sola, la prima volta che si genera qualcosa */
			if (file && !arcFatti.some((x) => x.includes('/originale_'))) {
				arcFatti = [...arcFatti, await salvaNellArchivio(arcDir, numeroOrdine, `originale_${file.name}`, file)];
			}
		} catch (e) { arcErr = e instanceof Error ? e.message : String(e); }
	}

	/* ------------------------------------------------------------ Roland (VersaWorks) */
	/* la striscia va nella coda A della stampante giusta: UV per gli adesivi senza laminazione e per
	   il rilievo, una SG3 per i resinati, l'altra per i laminati. Provato il 24/9 sulla SG3-300#2. */
	let vwDir = $state<VwDir | null>(null);
	let vwLista = $state<string[]>([]);
	let vwMappa = $state<Partial<Record<VwRuolo, string>>>({});
	let vwErr = $state('');
	let vwInviato = $state('');
	const vwRuolo = $derived<VwRuolo>(P.rilievo || conVerniceUv ? 'uv' : P.id === 'adesivi-resinati' ? 'resinati' : showFinish && finitura && finitura !== 'nessuna' ? 'laminati' : 'uv');
	const vwStampante = $derived(vwMappa[vwRuolo] ?? '');

	onMount(async () => {
		try {
			vwDir = await savedVersaworks();
			vwMappa = await mappaSalvata();
			if (vwDir && (await grantVersaworks(vwDir))) vwLista = await stampanti(vwDir);
		} catch { /* nessuna cartella salvata */ }
	});
	async function sceglieVersaworks() {
		vwErr = '';
		try {
			vwDir = await pickVersaworks();
			vwLista = await stampanti(vwDir);
			/* prima proposta: dai nomi delle stampanti si capisce quale e' la UV */
			if (!Object.keys(vwMappa).length) {
				const uv = vwLista.find((n) => /lg|uv/i.test(n));
				const eco = vwLista.filter((n) => n !== uv);
				vwMappa = { uv: uv ?? vwLista[0], resinati: eco[0] ?? '', laminati: eco[1] ?? eco[0] ?? '' };
				await salvaMappa(vwMappa);
			}
		} catch (e) { if (e instanceof Error && e.name !== 'AbortError') vwErr = e.message; }
	}
	async function cambiaStampante(r: VwRuolo, nome: string) {
		vwMappa = { ...vwMappa, [r]: nome };
		await salvaMappa(vwMappa);
	}

	/* ------------------------------------------------------------ Data Link Server */
	/* l'ultimo PDF generato: il taglio da mandare al plotter deve essere ESATTAMENTE quello */
	let lastJob = $state<{ ids: string[]; pages: Strip[]; art: { pathD: string; cutW: number; cutH: number }; name: string; mask: number; padY: number } | null>(null);
	let dlDir = $state<DataLinkDir | null>(null);
	let dlName = $state('');
	let cutMode = $state<'tutto' | 'passante'>('tutto');
	let condHalf = $state(DEFAULT_COND.half);
	let condThrough = $state(DEFAULT_COND.through);
	let sent = $state('');
	onMount(async () => {
		/* chiediamo a Chrome di non buttare via la memoria del sito: e' li' che stanno le cartelle collegate */
		try { await navigator.storage?.persist?.(); } catch { /* non supportato */ }
		try { dlDir = await savedDataLink(); dlName = dlDir?.name ?? ''; } catch { /* nessuna cartella salvata */ }
	});
	async function sceglieCartella() {
		try { dlDir = await pickDataLink(); dlName = dlDir.name; } catch (e) { if (e instanceof Error && e.name !== 'AbortError') downloadErr = e.message; }
	}
	function xpfJobs() {
		if (!lastJob) return [];
		const cond = (spot: 'Passante' | 'CutContour') => (spot === 'Passante' ? condThrough : condHalf);
		const seen = new Set<string>();
		return lastJob.pages.flatMap((pg, i) => {
			const id = lastJob!.ids[i];
			if (seen.has(id)) return [];
			seen.add(id);
			const onlyThrough = P.mode === 'fogli' && cutMode === 'passante';
			return [{ id, W: pg.w, H: pg.h, pathD: lastJob!.art.pathD, cutW: lastJob!.art.cutW, cutH: lastJob!.art.cutH, pieces: pg.pieces, sheets: pg.sheets, pieceCond: onlyThrough ? null : cond(P.pieceCut), sheetCond: P.mode === 'fogli' && P.sheetCut ? cond(P.sheetCut) : null, mask: lastJob!.mask, padY: lastJob!.padY }];
		});
	}
	let sentErr = $state('');
	/* cartella pronta con il permesso: si chiede per prima cosa, finche' vale il clic dell'operatore */
	/* Senza cartella collegata NON si apre piu' la scelta a ogni "Genera" (Mattia, 29/10/2026: Chrome aveva
	   perso la memoria del sito e a ogni clic chiedeva dove salvare): il taglio si scarica in Download e sul Mac
	   del Data Link Server il postino lo porta nella hot folder (scripts/datalink-postino). La cartella si
	   collega solo dal bottone apposito. */
	async function cartellaPronta(): Promise<DataLinkDir | null> {
		if (vwDir) await grantVersaworks(vwDir);
		if (arcDir) await grantArchivio(arcDir);
		if (!dlDir) return null;
		return (await grantDataLink(dlDir)) ? dlDir : null;
	}
	/* Nome del file di taglio. Porta il numero d'ordine, ma SEMPRE seguito dal codice Graphtec:
	   lo stesso ordine si lavora anche in piu' riprese (due soggetti, una ristampa) e con il solo
	   numero d'ordine il secondo taglio cancellava il primo nella cartella di Data Link Server,
	   lasciando una striscia stampata con un codice a barre che il plotter non trovava piu'
	   (successo sull'ordine SP00397 il 6/10/2026). */
	const nomeXpf = (id: string, i: number, totale: number) =>
		numeroOrdine ? `${baseName()}${totale > 1 ? `-${i + 1}` : ''}_${id}.xpf` : `SP_${id}.xpf`;

	/* scrive il taglio in Data Link Server; se la cartella non c'e' scarica il file, cosi' non si perde */
	async function consegnaTaglio(dir: DataLinkDir | null) {
		sent = ''; sentErr = '';
		const { buildXpf } = await import('$lib/studio/graphtec');
		const jobs = xpfJobs();
		if (dir) {
			try {
				for (const [i, j] of jobs.entries()) {
					const x = buildXpf(j);
					const nome = nomeXpf(j.id, i, jobs.length);
					await writeXpf(dir, nome, x);
					await archivia(nome, x);
				}
				sent = `Taglio in Data Link Server: ${jobs.map((j) => j.id).join(', ')}. Stampa la striscia e fai leggere il codice a barre.`;
				return;
			} catch (e) { sentErr = `Non riesco a scrivere nella cartella di Data Link Server (${e instanceof Error ? e.message : e}).`; }
		}
		const nomi: string[] = [];
		for (const [i, j] of jobs.entries()) {
			const x = buildXpf(j);
			const nome = nomeXpf(j.id, i, jobs.length);
			download(new Blob([x as BlobPart], { type: 'application/octet-stream' }), nome);
			await archivia(nome, x);
			nomi.push(nome);
		}
		const scaricato = `Taglio scaricato in Download: ${nomi.join(', ')}.`;
		if (sentErr) sentErr += ` ${scaricato} Mettilo tu nella cartella DataLink.`;
		else sent = `${scaricato} Sul Mac del Data Link Server il postino lo porta da solo nella cartella DataLink; su un altro computer spostalo tu, oppure collega la cartella qui sotto.`;
	}
	/* rimanda lo stesso taglio (es. cambiato mezzo taglio/passante): stesso codice, stessa striscia stampata */
	const inviaDataLink = () => run('dls', async () => {
		if (!lastJob) throw new Error('Genera prima la striscia: il taglio deve essere quello stampato.');
		await consegnaTaglio(await cartellaPronta());
	});
	const scaricaXpf = () => run('dls', async () => {
		if (!lastJob) throw new Error('Genera prima il PDF della striscia.');
		const { buildXpf } = await import('$lib/studio/graphtec');
		for (const j of xpfJobs()) download(new Blob([buildXpf(j) as BlobPart], { type: 'application/octet-stream' }), `SP_${j.id}.xpf`);
	});

	/* anteprima della striscia col contorno vero: il tracciato si chiede al motore (a bassa risoluzione) */
	let pathTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const go = stripOpen && renders > 0 && !busy && !MULTI;
		if (!go) return;
		clearTimeout(pathTimer);
		pathTimer = setTimeout(async () => {
			try { const r = await engine?.studio('geom'); if (r?.pathD) lastPath = (await tracciato(r)).d; } catch { /* resta il rettangolo */ }
		}, 250);
	});

	const pieceTf = (p: { x: number; y: number; rot: boolean }) => (p.rot ? `matrix(0 1 -1 0 ${p.x + cutH} ${p.y})` : `translate(${p.x} ${p.y})`);
	const cutColor = (s: 'Passante' | 'CutContour') => SPOTS[s].rgb;
</script>

<svelte:head><title>{P.name} · Stickerprint Studio</title></svelte:head>

<!-- verniciatura UV: lo stesso blocco sul file del motore, sul PDF pronto del cliente e sui fogli -->
{#snippet bloccoVernice()}
	{#if !P.rilievo}
		<div class="st-block">
			<p class="st-label">Verniciatura UV</p>
			<div class="st-chips">
				<button type="button" class="st-chip" class:is-on={verniceUv} onclick={() => (verniceUv = !verniceUv)}>{verniceUv ? '✓ ' : ''}Inserisci verniciatura UV</button>
			</div>
			{#if verniceUv}
				<label class="st-field" style="margin-top:8px"><span>Quanto esce oltre il taglio, per lato (mm)</span><input class="input" type="number" min="1" max="10" step="0.1" bind:value={verniceMm} /></label>
				<p class="st-note">Nel PDF c’è il livello <b>RDG_GLOSS</b> vettoriale (vernice lucida UV): copre tutta la sagoma di taglio e ne esce di {String(verniceMmUsati).replace('.', ',')} mm per lato (mai meno di 1). Il lavoro va sulla stampante UV.</p>
			{/if}
		</div>
	{/if}
{/snippet}

<svelte:window ondragover={(e) => { e.preventDefault(); dragging = true; }} ondragleave={(e) => { if (!e.relatedTarget) dragging = false; }} ondrop={onDrop} />

<input bind:this={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,application/pdf" hidden onchange={(e) => pick((e.currentTarget as HTMLInputElement).files?.[0])} />

<section class="st-work">
	<div class="st-head">
		<h1><span class="hl hl--yellow">{P.name}</span></h1>
		<p class="st-head__cut">
			Taglio: <span class="st-spot" style="--c:{cutColor(P.pieceCut)}">{P.pieceCut === 'Passante' ? 'Passante' : 'CutContour · mezzo taglio'}</span>
			{#if P.sheetCut}<span class="st-sep">+</span> foglio <span class="st-spot" style="--c:{cutColor(P.sheetCut)}">{P.sheetCut}</span>{/if}
		</p>
	</div>

	{#if recupero}
		<!-- motore nascosto: ricostruisce il tracciato dei design degli ordini vecchi -->
		<div class="st-hidden"><EnginePreview bind:this={recuperoRef} contornoPrima={!!ORD?.primaContorno && !recupero.stato?.pulizie} file={recupero.file} forma={recupero.forma} {materiale} {finitura} prodotto="sticker" w={recupero.w} h={recupero.h} showCut={false} hires noombra stage={120} onrender={onRecuperoRender} /></div>
	{/if}

	{#if ORD}
		<div class="st-ord" class:is-ok={!allarme && !composto?.diversi.length && (!!composto || grafica === 'si' || ordStato === 'identico')} class:is-warn={!allarme && grafica !== 'si' && (ordStato === 'diverso' || ordStato === 'senza')} class:is-err={ordStato === 'errore' || allarme || !!composto?.diversi.length}>
			{#if APRE?.prova ?? ORD.previewUrl}<a class="st-ord__img" href={APRE?.prova ?? ORD.previewUrl} target="_blank" rel="noopener" title="Anteprima approvata dal cliente"><img src={APRE?.prova ?? ORD.previewUrl} alt="Anteprima approvata" /></a>{/if}
			<div class="st-ord__txt">
				<p class="st-ord__t">Ordine <b>{ORD.number}</b> · {ORD.productName} · {ORD.qty} pz · {ORD.w}×{ORD.h} mm</p>
				{#if ORD.kit}
					<div class="st-chips st-ord__scelta">
						{#each ORD.kit as k (k.id)}<button type="button" class="st-chip" class:is-on={kitId === k.id} disabled={ordStato === 'carico' || ordStato === 'applico'} onclick={() => apriPezzo(k.id)}>{k.nome}</button>{/each}
					</div>
				{/if}
				<div class="st-chips st-ord__scelta">
					<button type="button" class="st-chip" class:is-on={fonteOrdine === 'originale'} disabled={!APRE?.fileUrl} onclick={() => caricaOrdine('originale')}>File originale del cliente</button>
					<button type="button" class="st-chip" class:is-on={fonteOrdine === 'prova'} disabled={!APRE?.prova} onclick={() => caricaOrdine('prova')}>Apri la prova (solo per confronto)</button>
				</div>
				<p class="st-ord__s">
					{#if ordStato === 'prova'}Aperta la <b>prova</b> al posto del file originale: serve solo per confrontare, il taglio segue il profilo della prova.
					{:else if ordStato === 'carico' && recuperoN}Preparo la stampa del design {recuperoN} con il motore del sito…
					{:else if ordStato === 'carico'}Carico il file…
					{:else if composto && composto.diversi.length}⚠️ <b>Non stampare così:</b> {composto.diversi.length === 1 ? 'il design' : 'i design'} <b>{composto.diversi.join(', ')}</b> {composto.diversi.length === 1 ? 'non combacia' : 'non combaciano'} con il foglio approvato dal cliente. {composto.senzaStato ? 'L’ordine è di prima che il sito salvasse zoom, posizione e colori dei design: confronta con l’anteprima qui a fianco.' : 'Confronta con l’anteprima qui a fianco.'}
					{:else if composto}✓ Foglio composto sul sito: ogni design è <b>uguale al foglio approvato</b>, mezzo taglio su ogni adesivo e passante sul bordo del foglio.
					{:else if ordStato === 'applico'}Rimetto le regolazioni approvate dal cliente…
					{:else if allarme && grafica === 'colore'}⚠️ <b>Non stampare così:</b> il disegno è al suo posto ma i <b>colori</b> non sono quelli della prova approvata dal cliente (di solito il colore di sfondo o del bordo). Rimettilo guardando l’anteprima qui a fianco.
					{:else if allarme}⚠️ <b>Non stampare così:</b> la grafica non combacia con la prova approvata dal cliente. Sistema zoom, posizione e sfondo guardando l’anteprima qui a fianco.
					{:else if ordStato === 'identico' && grafica === 'si'}✓ Regolazioni del cliente applicate: grafica, colori e tracciato sono <b>uguali alla prova approvata</b>.
					{:else if ordStato === 'identico'}✓ Regolazioni del cliente applicate: il tracciato è <b>identico</b> a quello che ha approvato. La grafica confrontala con l’anteprima qui a fianco.
					{:else if ordStato === 'diverso' && grafica === 'si'}✓ Regolazioni del cliente applicate: grafica e colori sono <b>uguali alla prova approvata</b>. Il taglio cambia{Number.isFinite(scartoTaglio) ? ` fino a ${scartoTaglio.toFixed(1).replace('.', ',')} mm` : ''}: dagli un’occhiata prima di stampare.
					{:else if ordStato === 'diverso'}Regolazioni del cliente applicate, ma il taglio cambia{Number.isFinite(scartoTaglio) ? ` fino a ${scartoTaglio.toFixed(1).replace('.', ',')} mm` : ''} da quello approvato: confronta con l’anteprima qui a fianco prima di stampare.
					{:else if ordStato === 'senza' && grafica === 'si'}✓ Ordine senza regolazioni salvate, ma grafica e colori sono <b>uguali alla prova approvata</b>.
					{:else if ordStato === 'senza'}Ordine fatto prima del salvataggio delle regolazioni: imposta bordo, zoom e sfondo guardando l’anteprima approvata qui a fianco.
					{:else if ordStato === 'uno'}Foglio impaginato dal cliente: si stampa <b>il suo file così com’è</b>, alla misura dell’ordine. Controlla i tagli trovati qui sotto.
					{:else if ordStato === 'errore'}Non riesco ad aprire l’ordine: {ordErr}
					{/if}
				</p>
			</div>
		</div>
	{/if}

	{#if canReady}
		<div class="st-chips st-fonte">
			<button type="button" class="st-chip" class:is-on={fonte === 'sito'} onclick={() => (fonte = 'sito')}>File del sito (anteprima automatica)</button>
			<button type="button" class="st-chip" class:is-on={fonte === 'pronto'} onclick={() => (fonte = 'pronto')}>File pronto dell’azienda (PDF con tracciato)</button>
		</div>
	{/if}

	{#if fonte === 'pronto'}
		<input bind:this={readyInput} type="file" accept="application/pdf" hidden onchange={(e) => pickReady((e.currentTarget as HTMLInputElement).files?.[0])} />
		{#if !ready}
			<button type="button" class="st-drop" class:is-over={dragging} onclick={() => readyInput?.click()} disabled={readyBusy}>
				<span class="st-drop__icon">⬆</span>
				<span class="st-drop__t">{readyBusy ? 'Leggo il PDF…' : 'Trascina qui il PDF pronto del cliente'}</span>
				<span class="st-drop__s">misure 1:1 · il tracciato di taglio del file diventa {P.pieceCut} · {P.mode === 'fogli' ? 'impaginato in fogli' : 'sagome sciolte sulla striscia'}</span>
			</button>
			{#if readyErr}<p class="st-err">{readyErr}</p>{/if}
			{#if readyChoice}
				<div class="st-choice">
					<p class="st-label">Quale di questi è il tracciato di taglio?</p>
					{#if !readyChoice.length}<p class="st-note">Il PDF non ha tratti chiusi: senza tracciato non si può impaginare.</p>{/if}
					{#each readyChoice as c (c.key)}
						<button type="button" class="st-cand" onclick={() => chooseCut(c.key)}>
							<span class="st-cand__sw" style="background:{c.css}"></span>
							<span><b>{c.label}</b> · {c.wMm.toFixed(1)} × {c.hMm.toFixed(1)} mm · {c.count} {c.count === 1 ? 'tracciato' : 'tracciati'} · tratto {c.widthPt} pt</span>
						</button>
					{/each}
				</div>
			{/if}
		{:else}
			<div class="st-bench">
				<div class="st-stage st-ready">
					{#if readyPreview}
						<div class="st-ready__art">
							<img src={readyPreview} alt="Anteprima del file pronto" />
							<svg viewBox="-1 -1 {ready.cutW + 2} {ready.cutH + 2}" preserveAspectRatio="xMidYMid meet"><path d={prontoFinale(ready.pathD)} fill="none" stroke={cutColor(P.pieceCut)} stroke-width={Math.max(ready.cutW, ready.cutH) / 250} /></svg>
						</div>
					{:else}<p class="st-note">Preparo l’anteprima…</p>{/if}
					<div class="st-bar">
						<button type="button" class="st-tool st-tool--blue" onclick={() => readyInput?.click()}>Cambia file</button>
						<button type="button" class="st-tool" onclick={apriLente}>🔍 Tracciato da vicino</button>
						<span class="st-note">{readyName}{ritoccato ? ` · tracciato ritoccato (semplifica ${semplifica}, morbido ${morbido})` : ''}</span>
					</div>
				</div>
				<aside class="st-side">
					<label class="st-field"><span>Nome lavoro / n. ordine</span><input class="input" bind:value={jobName} /></label>
					<div class="st-block">
						<p class="st-label">Dal file del cliente</p>
						<p class="st-note">Taglio <b>{ready.cutW.toFixed(2)} × {ready.cutH.toFixed(2)} mm</b> (1:1) · {ready.paths} {ready.paths === 1 ? 'tracciato' : 'tracciati'} · <b>{ready.punti}</b> punti</p>
						{#if ready.puntiFile > ready.punti * 1.5}<p class="st-note">Nel file il tracciato era a puntini: <b>{ready.puntiFile}</b> punti, segmentini da {(perimetroPronto / ready.puntiFile).toFixed(2)} mm. Ho tolto quelli inutili (la linea resta entro 0,03 mm da quella del cliente, meno del passo del plotter): così il Graphtec non rallenta su ogni vertice.</p>{/if}
						{#if densitaPronto > PUNTI_FITTI}<p class="st-note" style="color:#b3261e;font-weight:700">⚠ Tracciato fitto: {densitaPronto} punti ogni 10 cm di contorno anche dopo la pulizia. Il plotter rallenta: guardalo con la lente prima di stampare.</p>{/if}
						<p class="st-note">Riconosciuto da: {ready.reason}. Nel file di stampa diventa <b>{P.pieceCut}</b>; il tratto originale è tolto dalla grafica.</p>
					</div>

					<!-- angoli vivi: compaiono solo se ce ne sono davvero -->
					{#if vivi.length}
						<div class="st-block">
							<p class="st-label">Smussa angoli vivi</p>
							<p class="st-note">Il file ha <b>{vivi.length} {vivi.length === 1 ? 'angolo vivo' : 'angoli vivi'}</b>{#if vivi.length}, il più chiuso di <b>{Math.min(...vivi.map((v) => v.gradi))}°</b>{/if}. In resinatura uno spigolo è un punto debole: la resina ci si accumula e il pezzo si scheggia.</p>
							<div class="st-smu">
								<input class="st-smu__r" type="range" min="0" max={smussoCursore} step="0.1" bind:value={smusso} aria-label="Quanto smussare gli angoli vivi" />
								<span class="st-smu__v" class:is-on={smusso > 0}>{smusso > 0 ? `${smusso.toFixed(1)} mm` : 'spigoli'}</span>
							</div>
							<div class="st-smu__q">
								<button type="button" class="st-chip" class:is-on={smusso === 0} onclick={() => (smusso = 0)}>Lascia gli spigoli</button>
								{#each [1, 2, 3] as q (q)}
									{#if q <= smussoCursore}<button type="button" class="st-chip" class:is-on={Math.abs(smusso - q) < 0.05} onclick={() => (smusso = q)}>{q} mm</button>{/if}
								{/each}
							</div>
							<p class="st-note">
								{#if smussoCursore > smussoMax && smusso > smussoMax}Oltre {smussoMax} mm l&rsquo;angolo più stretto non ci sta: lì il raccordo si ferma da solo, gli altri prendono i millimetri che chiedi.
								{:else}Si toccano solo gli angoli: il resto del tracciato del cliente resta identico.{/if}
							</p>
						</div>
					{/if}
					{@render bloccoVernice()}
					<div class="st-actions">
						<button type="button" class="btn btn--pink st-act" disabled={!!busy} onclick={scaricaStampaTaglio}>{busy === 'print' ? 'Preparo il file…' : 'Scarica file di stampa e taglio'}<small>PDF vettoriale: grafica + tracciato {P.pieceCut}</small></button>
						<button type="button" class="btn btn--green st-act" disabled={!!busy} onclick={() => (stripOpen = !stripOpen)} aria-expanded={stripOpen}>Genera file di stampa<small>{P.mode === 'fogli' ? 'fogli impaginati sulla striscia' : 'striscia piena di sagome'}, crocini e codice a barre Graphtec</small></button>
						{#if downloadErr}<p class="st-err">{downloadErr}</p>{/if}
					</div>
				</aside>
			</div>
		{/if}
	{:else if !file}
		<button type="button" class="st-drop" class:is-over={dragging} onclick={() => fileInput?.click()}>
			<span class="st-drop__icon">⬆</span>
			<span class="st-drop__t">Trascina qui il file del cliente</span>
			<span class="st-drop__s">oppure clicca per sceglierlo · PNG, JPG, SVG, PDF</span>
		</button>
	{:else if MULTI}
		<div class="st-bench">
			<div class="st-stage st-foglio">
				<div class="st-foglio__art">
					{#if fileUrl}<img src={fileUrl} alt="Foglio del cliente" onerror={anteprimaKo} />{/if}
					<svg viewBox="0 0 {foglioW} {foglioH}" preserveAspectRatio="xMidYMid meet">
						{#if sheetPathD}
							<path d={sheetPathD} fill="none" stroke={cutColor(P.sheetCut ?? 'Passante')} stroke-width="0.4" />
						{:else}
							<rect x="0" y="0" width={foglioW} height={foglioH} fill="none" stroke={cutColor(P.sheetCut ?? 'Passante')} stroke-width="0.4" />
						{/if}
						{#each sogg as sg, i (i)}
							<path d={sg.pathD} transform="translate({sg.x} {sg.y})" fill="none" stroke={cutColor(P.pieceCut)} stroke-width="0.35" />
						{/each}
					</svg>
					{#if soggBusy}<span class="st-foglio__wait">{composto || data.order?.foglio ? 'Preparo il foglio…' : 'Cerco gli adesivi…'}</span>{/if}
				</div>
				<div class="st-bar">
					<button type="button" class="st-tool" disabled={!sogg.length} onclick={apriLente}>🔍 Tracciato da vicino</button>
					{#if !composto}<button type="button" class="st-tool st-tool--blue" disabled={soggBusy} onclick={rilevaSoggetti}>↻ Rileggi</button>{/if}
					<span class="st-note">{composto ? `${sogg.length} adesivi dal foglio composto sul sito · ${nodiF} punti di ancoraggio` : sogg.length ? `${sogg.length} adesivi riconosciuti · ${nodiF} punti di ancoraggio` : 'Nessun adesivo riconosciuto'}{ritoccato && !composto ? ` · ritoccato (semplifica ${semplifica}, morbido ${morbido})` : ''}</span>
					{#if fondoPieno && !composto}{#if fondoPieno.dalTratteggio}<p class="st-note" style="width:100%">Foglio a fondo pieno: tagli presi dal tratteggio del file ({sogg.length} adesivi). Il foglio resta {foglioW} × {foglioH.toFixed(1)} mm, in stampa il tratteggio si toglie e il fondo esce di {ABBONDANZA_FONDO} mm oltre il passante.{#if fondoPieno.vicini} <b>{fondoPieno.vicini} {fondoPieno.vicini === 1 ? 'adesivo è' : 'adesivi sono'} a meno di 5 mm dal bordo del foglio.</b>{/if}</p>{:else if sogg.length <= 1}<p class="st-err" style="width:100%">Foglio a fondo pieno senza tratteggio: il disegno arriva fino ai bordi e non trovo i tagli degli adesivi. Non stampare: i tagli vanno disegnati a mano.</p>{:else}<p class="st-warn" style="width:100%">Foglio a fondo pieno senza tratteggio: tagli dallo scontorno, controllali con la lente. Il foglio resta alla misura dell’ordine, il fondo esce di {ABBONDANZA_FONDO} mm oltre il passante.</p>{/if}{/if}
					{#if foglioAllargato && !composto}<p class="st-warn">Foglio allargato da {foglioAllargato.da} a {foglioAllargato.a} mm (margine bianco{foglioAllargato.mg.l ? ` ${foglioAllargato.mg.l} mm a sinistra` : ''}{foglioAllargato.mg.t ? ` ${foglioAllargato.mg.t} mm sopra` : ''}{foglioAllargato.mg.r ? ` ${foglioAllargato.mg.r} mm a destra` : ''}{foglioAllargato.mg.b ? ` ${foglioAllargato.mg.b} mm sotto` : ''}): ogni sagoma resta ad almeno 5 mm dal bordo. Il disegno del cliente è 1:1, al suo posto.</p>{/if}
					{#if pulizia && !pulizia.ok}<p class="st-note st-trace" style="color:#b3261e;font-weight:700;width:100%">⚠ Tracciato frastagliato: {pulizia.zigzag100} zig-zag ogni 10 cm di contorno. Guardalo con la lente, alza Semplifica e Morbido prima di stampare.</p>{/if}
				</div>
				<!-- il motore serve per riconoscere gli adesivi: resta fuori vista -->
				<div class="st-hidden"><EnginePreview bind:this={engine} {file} forma="sagomato" {materiale} finitura="lucida" prodotto={P.engineProduct} w={0} h={0} showCut={false} stage={120} onrender={onRender} /></div>
			</div>
			<aside class="st-side">
				<label class="st-field"><span>Nome lavoro / n. ordine</span><input class="input" bind:value={jobName} /></label>
				{#if composto}
				<div class="st-block">
					<p class="st-label">Foglio composto dal cliente</p>
					<p class="st-note">{composto.descr}</p>
					<p class="st-note">Foglio rifatto per la stampa: sfondo pulito (il bianco non si stampa) e la grafica di stampa di ogni design dal motore, al posto scelto dal cliente, con l’abbondanza che segue la sagoma (solo dove il design arriva al taglio con un colore: il bianco non si stampa). {P.pieceCut} su ogni adesivo, {P.sheetCut} sul bordo del foglio{composto.layout.sheet.sagomato ? ', che segue gli adesivi che sporgono' : ''}. File di lavoro {foglioW} × {foglioH} mm.</p>
					{#if composto.ricostruiti}<p class="st-note">{composto.ricostruiti} {composto.ricostruiti === 1 ? 'tracciato rifatto' : 'tracciati rifatti'} dal motore sul file del design (ordine fatto prima che il sito salvasse quello approvato): controlla con la lente e con l’anteprima del cliente qui sopra.</p>{/if}
					{#if composto.sistemato}<p class="st-warn">Sistemato per il taglio (ogni sagoma ad almeno 5 mm dal bordo, nessuna sopra l’altra):{#if composto.sistemato.spostati} {composto.sistemato.spostati} {composto.sistemato.spostati === 1 ? 'adesivo spostato perché si sovrapponeva' : 'adesivi spostati perché si sovrapponevano'}{#if composto.sistemato.allargato};{/if}{/if}{#if composto.sistemato.allargato} foglio allargato da {composto.sistemato.da} a {composto.layout.sheet.w} × {composto.layout.sheet.h} mm{/if}.{#if composto.sistemato.sovrapposti} {composto.sistemato.sovrapposti} {composto.sistemato.sovrapposti === 1 ? 'adesivo resta' : 'adesivi restano'} sovrapposti: non c’era posto vicino, sistemali a mano.{/if} Confronta con la prova del cliente.</p>{/if}
					{#if composto.zoomati}<p class="st-note">{composto.zoomati} {composto.zoomati === 1 ? 'design ingrandito' : 'design ingranditi'} come nel foglio approvato dal cliente (lo zoom del popup del sito, letto dall’anteprima): confronta con la prova qui sopra.</p>{/if}
					{#if composto.stimati}<p class="st-warn">{composto.stimati} {composto.stimati === 1 ? 'design manca' : 'design mancano'} nella cartella dell’ordine: {composto.stimati === 1 ? 'non è' : 'non sono'} sul foglio. Scarica i file dalla dashboard e controlla.</p>{/if}
					{#if ordStato === 'errore'}<p class="st-err">{ordErr}</p>{/if}
				</div>
				{:else}
				<div class="st-block">
					<p class="st-label">Foglio del cliente</p>
					<div class="st-row2">
						<label class="st-field"><span>Larghezza foglio (mm)</span><input class="input" type="number" min="50" max="500" step="1" value={foglioW} onchange={(e) => cambiaLarghezza(+(e.currentTarget as HTMLInputElement).value)} /></label>
						<label class="st-field"><span>Altezza (dal file)</span><input class="input" value={foglioH.toFixed(1)} readonly /></label>
					</div>
					<div class="st-chips">
						<button type="button" class="st-chip" class:is-on={foglioW === 210} onclick={() => cambiaLarghezza(210)}>A4 (210 mm)</button>
						<button type="button" class="st-chip" class:is-on={foglioW === 297} onclick={() => cambiaLarghezza(297)}>A3 (297 mm)</button>
					</div>
					<p class="st-note">Il file si stampa 1:1: dalla larghezza del foglio nascono tutte le misure.</p>
					{#if pdfFoglio}<p class="st-note">PDF del cliente: pagina di {pdfFoglio.wMm.toFixed(1)} × {pdfFoglio.hMm.toFixed(1)} mm{pdfFoglio.pages > 1 ? ` · ${pdfFoglio.pages} pagine, si lavora la prima` : ''}. {pdfVettoriale(pdfFoglio) ? 'In stampa entra la pagina così com’è, vettoriale.' : pdfFoglio.rotate ? 'La pagina è ruotata nel file: in stampa viene ridisegnata a 300 dpi.' : 'Larghezza diversa da quella del file: in stampa viene ridisegnata a 300 dpi sulla misura scritta qui.'}</p>{/if}
				</div>
				<div class="st-block">
					<p class="st-label">Taglio degli adesivi</p>
					<label class="st-field"><span>Bordo attorno al disegno (mm)</span><input class="input" type="number" min="0" max="8" step="0.1" bind:value={bordoF} /></label>
					<label class="st-field"><span>Unione delle parti (mm, vuoto = automatica)</span><input class="input" type="number" min="0" max="30" step="0.5" bind:value={unioneF} placeholder={unioneUsata ? `automatica: ${unioneUsata} mm` : 'automatica'} /></label>
					<p class="st-note">Il bordo si allarga o si stringe finché il taglio non cade sul bordo bianco del file. L’unione tiene insieme le parti staccate di uno stesso adesivo: alzala se un adesivo esce spezzato, abbassala se due adesivi vicini si uniscono.</p>
					<button type="button" class="st-tool st-tool--blue" disabled={soggBusy} onclick={rilevaSoggetti}>{soggBusy ? 'Cerco…' : 'Rileggi il foglio'}</button>
					{#if soggErr}<p class="st-err">{soggErr}</p>{/if}
					{#if sogg.length === 1 && !soggErr && !fondoPieno}<p class="st-warn">Ho trovato un solo adesivo: se nel foglio ce ne sono di più, abbassa l’unione delle parti (per esempio {(unioneUsata / 2).toFixed(1)} mm) e premi Rileggi.</p>{/if}
				</div>
				{/if}
				{@render bloccoVernice()}
				<div class="st-actions">
					<button type="button" class="btn btn--pink st-act" disabled={!sogg.length || !!busy} onclick={scaricaStampaTaglio}>{busy === 'print' ? 'Preparo il file…' : 'Scarica file di stampa e taglio'}<small>PDF del foglio: grafica + {P.pieceCut} su ogni adesivo + {P.sheetCut} sul foglio</small></button>
					<button type="button" class="btn btn--green st-act" disabled={!sogg.length || !!busy} onclick={() => (stripOpen = !stripOpen)} aria-expanded={stripOpen}>Genera file di stampa<small>fogli interi sulla striscia, crocini e codice a barre Graphtec</small></button>
					{#if traceInfo}<p class="st-note st-trace">{traceInfo}{#if pulizia} · {pulizia.ok ? 'linee pulite' : `${pulizia.zigzag100} zig-zag ogni 10 cm`}{/if}</p>{/if}
					{#if pulizia && !pulizia.ok}<p class="st-note st-trace" style="color:#b3261e;font-weight:700">⚠ Tracciato frastagliato: {pulizia.zigzag100} zig-zag ogni 10 cm di contorno. Guardalo con la lente, alza Semplifica e Morbido o cambia il bordo. Non stampare così.</p>{/if}
					{#if downloadErr}<p class="st-err">{downloadErr}</p>{/if}
				</div>
			</aside>
		</div>

	{:else}
		<div class="st-bench">
			<div class="st-stage">
				{#key kitId}
					<EnginePreview bind:this={engine} {contornoPrima} {file} forma={eForma} {materiale} finitura={showFinish ? finitura : 'lucida'} prodotto={P.engineProduct} foglio={!!P.foglio} rilievo={!!P.rilievo} vetro={!!P.vetro} baseBianco={conBase && baseBianco} noang={cavallotto} w={eW} h={eH} {showCut} panel stage={560} onrender={onRender} />
				{/key}
				<div class="st-bar">
					<button type="button" class="st-tool" disabled={!rendered} onclick={apriLente}>🔍 Tracciato da vicino</button>
					{#if !P.vetro}
						<span class="st-bar__label">Sfondo</span>
						<span class="st-dots">
							{#each palette as c, i (i)}
								<button type="button" class="st-dot" class:is-on={i === palIdx} style={c.img === 'checker' ? 'background:repeating-conic-gradient(#cfd6dd 0 25%,#fff 0 50%) 0 0/10px 10px' : c.img ? `background-image:url(${c.img});background-size:cover` : `background:${c.hex}`} aria-label="Sfondo {c.hex}" onclick={() => engine?.post('bg', { idx: i })}></button>
							{/each}
							<button type="button" class="st-dot st-dot--arc" aria-label="Scegli un colore di sfondo" onclick={() => colInput?.click()}></button>
							<input bind:this={colInput} type="color" class="st-col" value={palette[palIdx]?.hex ?? '#ffffff'} oninput={(e) => engine?.post('bgcol', { hex: (e.currentTarget as HTMLInputElement).value })} />
						</span>
						<button type="button" class="st-tool" class:is-on={rimuovi} onclick={() => engine?.post('rimuovi')}>✨ Rimuovi sfondo</button>
						<button type="button" class="st-tool" title="Dentro la forma il file del cliente com'è, sfondo compreso (come «Rimetti il file com'era» sul sito)" onclick={() => engine?.post('tieni', { on: true })}>🖼 Tieni il file com’è</button>
						<button type="button" class="st-tool" title="Dentro la forma solo il disegno, senza il suo fondo" onclick={() => engine?.post('tieni', { on: false })}>✂️ Solo il disegno</button>
					{/if}
					<button type="button" class="st-tool st-tool--blue" onclick={() => fileInput?.click()} title={file.name}>Cambia file</button>
					<button type="button" class="st-tool" class:is-on={showCut} onclick={() => (showCut = !showCut)}>{showCut ? 'Nascondi' : 'Mostra'} taglio</button>
				</div>
			</div>

			<aside class="st-side">
				<label class="st-field">
					<span>Nome lavoro / n. ordine</span>
					<input class="input" bind:value={jobName} placeholder="es. SP-1234 Rossi" />
				</label>

				{#if P.kit && !KIT}
					<div class="st-block">
						<p class="st-label">Pezzo del kit</p>
						<div class="st-chips">
							<button type="button" class="st-chip" class:is-on={pezzo === 'adesivo'} onclick={() => (pezzo = 'adesivo')}>Adesivo</button>
							<button type="button" class="st-chip" class:is-on={pezzo === 'cavallotto'} onclick={() => (pezzo = 'cavallotto')}>Cavallotto {KIT_CAVALLOTTO.w}×{KIT_CAVALLOTTO.h}</button>
						</div>
					</div>
				{/if}

				{#if !cavallotto}
					<div class="st-block">
						<p class="st-label">Sagoma</p>
						<div class="st-chips">
							{#each SHAPES as s (s.id)}
								<button type="button" class="st-chip" class:is-on={forma === s.id} onclick={() => { if (forma !== s.id) engCut = null; forma = s.id; }}>{s.label}</button>
							{/each}
						</div>
					</div>

					<div class="st-block">
						<p class="st-label">Misura (mm)</p>
						<div class="st-size">
							<label><span>Larghezza</span><input class="input" type="number" min="5" max="1000" step="0.5" value={w || ''} onchange={(e) => { const el = e.currentTarget as HTMLInputElement; setW(+el.value); el.value = String(w); }} /></label>
							<span class="st-x">×</span>
							<label><span>Altezza</span><input class="input" type="number" min="5" max="1000" step="0.5" value={h || ''} onchange={(e) => { const el = e.currentTarget as HTMLInputElement; setH(+el.value); el.value = String(h); }} /></label>
						</div>
						<div class="st-chips">
							{#each presets as [pw, ph] (pw + 'x' + ph)}
								<button type="button" class="st-chip" class:is-on={Math.abs(w - pw) < 0.3 && Math.abs(h - ph) < 0.3} onclick={() => { w = pw; h = ph; }}>{pw}×{ph}</button>
							{/each}
						</div>
						<p class="st-note">Stesse misure del sito: {MIN_LONG !== MIN_MM ? `lato lungo almeno ${MIN_LONG} mm` : `minimo ${MIN_MM} mm`}, massimo {MAX_MM} mm{freeSize ? ', lati indipendenti' : ', proporzioni bloccate'}.</p>
						{#if engCut && (Math.abs(engCut.w - w) > 0.6 || Math.abs(engCut.h - h) > 0.6)}<p class="st-note st-real">Taglio reale del motore: <b>{engCut.w.toFixed(1)} × {engCut.h.toFixed(1)} mm</b> (sul sagomato l’altezza la decide il contorno del disegno). Impaginazione e file usano questa.</p>{/if}
					</div>
				{/if}

				{#if showMaterials}
					<div class="st-block">
						<p class="st-label">Materiale</p>
						<div class="st-chips">
							{#each MATERIALS as m (m.id)}
								<button type="button" class="st-chip" class:is-on={materiale === m.id} onclick={() => (materiale = m.id)}>{m.label}</button>
							{/each}
						</div>
						{#if conBase}
							<div class="st-chips" style="margin-top:8px">
								<button type="button" class="st-chip" class:is-on={baseBianco} onclick={() => (baseBianco = !baseBianco)}>{baseBianco ? '✓ ' : ''}Stampa base di bianco</button>
							</div>
							{#if baseBianco}<p class="st-note">RDG_WHITE sotto la grafica, {String(BASE_RIENTRO).replace(".", ",")} mm dentro il colore; niente bianco nei riflessi e negli occhielli. In VersaWorks: bianco PRIMA del colore.</p>{/if}
						{/if}
					</div>
				{/if}
				{#if showFinish}
					<div class="st-block">
						<p class="st-label">{cfg.finishTitle ?? 'Finitura'}</p>
						<div class="st-chips">
							{#each FIN_VIS as f (f.id)}
								<button type="button" class="st-chip" class:is-on={finitura === f.id} onclick={() => (finitura = f.id)}>{vernice && f.id === 'lucida' ? 'Vernice lucida' : f.label}</button>
							{/each}
						</div>
					</div>
				{/if}
				{@render bloccoVernice()}
				<p class="st-note">Bordo piccolo / medio / grande, angoli e zoom si regolano sotto l’anteprima, come sul sito.</p>

				<div class="st-actions">
					<button type="button" class="btn btn--blue st-act" disabled={!rendered || !!busy} onclick={scaricaAnteprima}>
						{busy === 'mockup' ? 'Preparo l’anteprima…' : 'Scarica anteprima'}<small>PNG in alta definizione, senza linea di taglio</small>
					</button>
					<button type="button" class="btn btn--pink st-act" disabled={!rendered || !!busy} onclick={scaricaStampaTaglio}>
						{busy === 'print' ? 'Preparo il file…' : 'Scarica file di stampa e taglio'}<small>PDF: grafica + tracciato vettoriale {P.pieceCut}</small>
					</button>
					<button type="button" class="btn btn--green st-act" disabled={!rendered || !!busy} onclick={() => (stripOpen = !stripOpen)} aria-expanded={stripOpen}>
						Genera file di stampa<small>{P.mode === 'fogli' ? 'fogli impaginati sulla striscia' : 'striscia piena di pezzi'}, crocini e codice a barre Graphtec</small>
					</button>
					<label class="st-dpi">Risoluzione <select bind:value={dpi}><option value="auto">Massima (min. 600 dpi)</option><option value={300}>300 dpi</option><option value={600}>600 dpi</option><option value={1200}>1200 dpi</option></select></label>
					{#if ritoccato}<p class="st-note">Tracciato ritoccato a mano: semplifica <b>{semplifica}</b>, morbido <b>{morbido}</b>. <button type="button" class="st-link" onclick={() => { semplifica = 50; morbido = 50; }}>rimetti automatico</button></p>{/if}
					{#if traceInfo}<p class="st-note st-trace">{traceInfo}{#if pulizia} · {pulizia.ok ? 'linee pulite' : `${pulizia.zigzag100} zig-zag ogni 10 cm`}{/if}</p>{/if}
					{#if pulizia && !pulizia.ok}<p class="st-note st-trace" style="color:#b3261e;font-weight:700">⚠ Tracciato frastagliato: {pulizia.zigzag100} zig-zag ogni 10 cm di contorno. Guardalo con la lente, alza Semplifica e Morbido o cambia il bordo. Non stampare così.</p>{/if}
					{#if downloadErr}<p class="st-err">{downloadErr}</p>{/if}
					{#if P.rilievo}<p class="st-note">Rilievo: sotto la grafica c’è il livello <b>RDG_GLOSS</b> vettoriale, solo sulle zone in rilievo (le stesse di “Effetto rilievo”).</p>{/if}
				</div>
			</aside>
		</div>

	{/if}

	{#if stripOpen && (file || ready)}
		<section class="st-strip">
			<div class="st-strip__opts">
				<div class="st-block">
					<p class="st-label">Materiale di stampa</p>
					<div class="st-chips">
						{#each STRIP_MATERIALS as m (m.id)}
							<button type="button" class="st-chip" class:is-on={matId === m.id} onclick={() => { matId = m.id; stripH = ''; }}>{m.label}</button>
						{/each}
					</div>
				</div>
				<label class="st-field"><span>Altezza striscia (mm)</span><input class="input" type="number" min="50" step="1" bind:value={stripH} placeholder={String(maxH)} />
					{#if hScritta > maxH}<em class="st-hint st-hint--warn">oltre i {maxH} mm consigliati per {P.mode === 'fogli' ? 'i fogli' : 'gli adesivi'}: decidi tu fin dove spingerti</em>
					{:else if P.mode === 'fogli' && !MULTI && !hScritta}<em class="st-hint">vuoto = automatica: resta entro {maxH} mm, sale fino a {SHEET_AUTO_MAX_H} solo se così entrano più fogli affiancati{#if plan?.kind === 'fogli' && plan.r.ok && plan.r.stripH && plan.r.stripH > maxH} · <b>alzata a {plan.r.stripH} mm per {plan.r.across} fogli affiancati</b>{/if}</em>
					{:else}<em class="st-hint">vuoto = {maxH} mm, il consigliato; puoi alzarla quanto vuoi</em>{/if}</label>
				<label class="st-field"><span>Crocini e codice a barre</span>
					<select class="input" value={crocini} onchange={(e) => (crociniScelti = (e.currentTarget as HTMLSelectElement).value as MarkStyle)}>
						<option value="normali">Neri, normali</option>
						<option value="nero">Crocini su riquadro nero</option>
						<option value="bianco">Neri su maschera di bianco (RDG_WHITE)</option>
					</select>
					{#if crocini === 'nero'}<em class="st-hint">per i materiali riflettenti: riquadro nero e crocino del colore del supporto. Sul Graphtec: modalità scansione 1, regolazione livello −5</em>
					{:else if bianco}<em class="st-hint">riquadro in RDG_WHITE con il crocino nero sopra, e un rettangolo di RDG_WHITE sotto ogni codice a barre, 1,5 cm più largo per lato: la striscia è 3 cm più alta. In VersaWorks serve una modalità che stampa il bianco sotto il colore</em>
					{:else}<em class="st-hint">il riquadro nero si accende da solo su glitterato, argento e oro</em>{/if}</label>
				<label class="st-field"><span>{MULTI ? 'Fogli da stampare' : P.mode === 'fogli' ? 'Etichette da stampare' : 'Pezzi da stampare'} <em>(vuoto = una striscia piena)</em></span><input class="input" type="number" min="1" step="1" bind:value={qty} placeholder="riempi la striscia" />{#if qtyDaFare}<em class="st-hint">ne preparo {qtyDaFare}: l’8% in piu&#39; per gli scarti</em>{/if}</label>
				{#if P.mode === 'fogli' && !MULTI}
					<div class="st-block">
						<p class="st-label">Regole del foglio</p>
						<div class="st-chips">
							<button type="button" class="st-chip" class:is-on={regoleFoglio === 'etichette'} onclick={() => (regoleFoglio = 'etichette')}>Etichette · bordo {SHEET_RULES.etichette.margin} mm</button>
							<button type="button" class="st-chip" class:is-on={regoleFoglio === 'resinati'} onclick={() => (regoleFoglio = 'resinati')}>Resinati · bordo {SHEET_RULES.resinati.margin} mm, testa da {SHEET_RULES.resinati.testa} aghi</button>
						</div>
						<p class="st-note">Il foglio è sempre circa A4. Con i resinati le etichette di una riga si dividono i {SHEET_RULES.resinati.testa} aghi della testa: 1, 2, 5 o {SHEET_RULES.resinati.testa} per riga (Ø80: 2 per riga, 5 aghi ciascuna), righe libere. Bordo {SHEET_RULES.resinati.margin} mm.</p>
					</div>
				{/if}
				{#if MULTI}
					<label class="st-field"><span>Spazio fra i fogli sulla striscia (mm, minimo {MIN_SHEET_GAP})</span><input class="input" type="number" min={MIN_SHEET_GAP} step="0.5" bind:value={sheetGap} /></label>
				{:else if P.mode === 'fogli'}
					<label class="st-field"><span>Spazio fra le etichette nel foglio (mm, da taglio a taglio)</span><input class="input" type="number" min="0" step="0.5" bind:value={gapFoglio} placeholder={String(SHEET_RULES[regoleFoglio].gap)} /><em class="st-hint">0 = etichette attaccate; il prodotto parte da {SHEET_RULES[regoleFoglio].gap} mm</em></label>
				{:else}
					<label class="st-field"><span>Spazio fra i pezzi, da taglio a taglio (mm)</span><input class="input" type="number" min="0" step="0.5" bind:value={gap} /><em class="st-hint">0 = pezzi attaccati</em></label>
				{/if}
				<div class="st-block">
					<p class="st-label">{P.mode === 'fogli' && !MULTI ? 'Foglio e striscia' : 'Verso sulla striscia'}</p>
					<div class="st-verso">
						{#if P.mode === 'fogli' && !MULTI}
							<div class="st-verso__row">
								<div class="st-verso__head">
									<svg viewBox="0 0 28 28" aria-hidden="true"><rect x="3" y="2" width="22" height="24" rx="2" /><rect x="7" y="6" width="6" height="6" rx="1" class="f" /><rect x="15" y="6" width="6" height="6" rx="1" class="f" /><rect x="7" y="14" width="6" height="6" rx="1" class="f" /><rect x="15" y="14" width="6" height="6" rx="1" class="f" /></svg>
									<span>Etichette nel foglio</span>
								</div>
								<div class="st-verso__ctl">
									<div class="st-griglia">
										<label><span>in orizzontale</span><input class="input" type="number" min="1" step="1" inputmode="numeric" bind:value={fogliCols} placeholder="auto" /></label>
										<span class="st-griglia__x">×</span>
										<label><span>in verticale</span><input class="input" type="number" min="1" step="1" inputmode="numeric" bind:value={fogliRows} placeholder="auto" /></label>
										{#if nCols || nRows}<button type="button" class="st-link st-griglia__reset" onclick={() => { fogliCols = ''; fogliRows = ''; }}>lascia fare allo studio</button>{/if}
									</div>
									<div class="st-chips">
										{#each [['auto', 'Automatico'], ['dritto', 'Dritte'], ['girato', 'Girate 90°']] as [v, lab] (v)}
											<button type="button" class="st-chip" class:is-on={versoPezzi === v} onclick={() => (versoPezzi = v as Verso)}>{lab}</button>
										{/each}
									</div>
								</div>
								{#if plan?.kind === 'fogli' && plan.r.ok && plan.r.sheet}
									<p class="st-verso__res">Foglio <b>{plan.r.sheet.grid.cols} × {plan.r.sheet.grid.rows} = {plan.r.sheet.grid.n} etichette</b> · {plan.r.sheet.w} × {plan.r.sheet.h} mm{plan.r.sheet.grid.rot ? ' · etichette girate di 90°' : ''}</p>
								{/if}
							</div>
							<div class="st-verso__row">
								<div class="st-verso__head">
									<svg viewBox="0 0 28 28" aria-hidden="true"><rect x="1" y="5" width="26" height="18" rx="2" /><rect x="4" y="8" width="6" height="12" rx="1" class="f" /><rect x="11" y="8" width="6" height="12" rx="1" class="f" /><rect x="18" y="8" width="6" height="12" rx="1" class="f" /></svg>
									<span>Foglio sulla striscia</span>
								</div>
								<div class="st-verso__ctl">
									<div class="st-chips">
										{#each [['auto', 'Automatico'], ['dritto', 'Dritto'], ['girato', 'Girato 90°']] as [v, lab] (v)}
											<button type="button" class="st-chip" class:is-on={versoFoglio === v} onclick={() => (versoFoglio = v as Verso)}>{lab}</button>
										{/each}
									</div>
								</div>
								{#if plan?.kind === 'fogli' && plan.r.ok && plan.r.sheet}
									<p class="st-verso__res">Striscia <b>{plan.r.across} × {plan.r.down} fogli = {plan.r.piecesPerStrip} etichette</b>{plan.r.sheetRot ? ' · foglio girato di 90°' : ''}</p>
								{/if}
							</div>
							<p class="st-note">Vuoto e Automatico = decide lo studio, che prende il foglio circa A4 che rende di più. Scrivi quante etichette vuoi in orizzontale e in verticale per avere proprio quel foglio: lo studio ti dice se esce dall’A4 o dalla testa della resinatrice, ma lo fa.</p>
						{:else}
							<div class="st-verso__row">
								<div class="st-verso__head">
									<svg viewBox="0 0 28 28" aria-hidden="true"><rect x="1" y="5" width="26" height="18" rx="2" /><rect x="4" y="8" width="6" height="12" rx="1" class="f" /><rect x="11" y="8" width="6" height="12" rx="1" class="f" /><rect x="18" y="8" width="6" height="12" rx="1" class="f" /></svg>
									<span>{MULTI ? 'Fogli sulla striscia' : 'Pezzi sulla striscia'}</span>
								</div>
								<div class="st-verso__ctl">
									<div class="st-chips">
										{#each [['auto', 'Automatico'], ['dritto', 'Dritti'], ['girato', 'Girati 90°']] as [v, lab] (v)}
											<button type="button" class="st-chip" class:is-on={(MULTI ? versoFoglio : versoPezzi) === v} onclick={() => (MULTI ? (versoFoglio = v as Verso) : (versoPezzi = v as Verso))}>{lab}</button>
										{/each}
									</div>
								</div>
								{#if plan && plan.kind !== 'fogli' && plan.r.ok}
									<p class="st-verso__res">Striscia <b>{plan.r.grid.cols} × {plan.r.grid.rows} = {plan.r.perStrip} {MULTI ? 'fogli' : 'pezzi'}</b>{plan.r.grid.rot ? ' · girati di 90°' : ''}</p>
								{/if}
							</div>
							<p class="st-note">Automatico sceglie il verso che rende di più; prova gli altri e guarda quante strisce servono.</p>
						{/if}
					</div>
				</div>
				<details class="st-adv">
					<summary>Margini e spazi</summary>
					<p class="st-note">Crocini e codice a barre Graphtec sempre presenti: pagina {pageW} mm{#if plan?.kind === 'fogli' && plan.r.ok && plan.r.frame}, fogli a {plan.r.frame.margin} mm dai lati e {plan.r.frame.marginY} mm da sopra e sotto ({plan.r.frame.label}){:else}, pezzi a {margin} mm dai lati e {marginY} mm da sopra e sotto{/if}.</p>
					<label class="st-field"><span>Condizione plotter mezzo taglio</span><input class="input" type="number" min="1" max="8" step="1" bind:value={condHalf} /></label>
					<label class="st-field"><span>Condizione plotter passante</span><input class="input" type="number" min="1" max="8" step="1" bind:value={condThrough} /></label>
					{#if P.mode === 'fogli' && !MULTI}
						<label class="st-field"><span>Spazio fra i fogli (mm, minimo {MIN_SHEET_GAP})</span><input class="input" type="number" min={MIN_SHEET_GAP} step="0.5" bind:value={sheetGap} /></label>
						<p class="st-note">Foglio: bordo {regole.margin} mm, {regole.gap} mm fra le etichette{regole.testa ? `, colonne che stanno nella testa da ${regole.testa} aghi` : ''}.</p>
					{/if}
				</details>

				{#if plan && !plan.r.ok}
					<p class="st-err">{plan.r.error}</p>
				{:else if plan}
					<ul class="st-sum">
						{#if plan.kind === 'fogli' && plan.r.sheet}
							<li>Foglio <b>{plan.r.sheet.w} × {plan.r.sheet.h} mm</b>: {plan.r.sheet.grid.cols} × {plan.r.sheet.grid.rows} = <b>{plan.r.sheet.grid.n} etichette</b></li>
							<li>Striscia: {plan.r.across} × {plan.r.down} fogli = <b>{plan.r.piecesPerStrip} etichette</b></li>
							{#if plan.r.warning}<li class="st-warn">{plan.r.warning}</li>{/if}
						{:else if plan.kind === 'multi'}
							<li>Foglio <b>{foglioW} × {foglioH.toFixed(0)} mm</b> con <b>{sogg.length} adesivi</b></li>
							<li>Striscia: {plan.r.grid.cols} × {plan.r.grid.rows} = <b>{plan.r.perStrip} fogli</b>{plan.r.grid.rot ? ' (girati di 90°)' : ''} = {plan.r.perStrip * sogg.length} adesivi</li>
						{:else if plan.kind === 'sciolti'}
							<li>Striscia: {plan.r.grid.cols} × {plan.r.grid.rows} = <b>{plan.r.perStrip} pezzi</b>{plan.r.grid.rot ? ' (girati di 90°)' : ''}</li>
						{/if}
						<li>{strips.length} {strips.length === 1 ? 'striscia' : 'strisce'}, {strips.reduce((a, s) => a + s.pieces.length, 0)} {MULTI ? 'fogli' : 'pezzi'} in tutto · prima striscia {pageW} × {strips[0]?.h} mm</li>
					</ul>
					<p class="st-label">Taglio sul Graphtec</p>
					<div class="st-chips">
						{#if P.mode === 'fogli'}
							<button type="button" class="st-chip" class:is-on={cutMode === 'tutto'} onclick={() => (cutMode = 'tutto')}>Mezzo taglio + passante</button>
							<button type="button" class="st-chip" class:is-on={cutMode === 'passante'} onclick={() => (cutMode = 'passante')}>Solo passante (verde)</button>
						{:else}
							<span class="st-note" style="width:100%">Solo {P.pieceCut} · condizione {P.pieceCut === 'Passante' ? condThrough : condHalf}</span>
						{/if}
					</div>

					<button type="button" class="btn btn--green st-act" disabled={!!busy || !strips.length} onclick={generaStriscia}>{busy === 'strip' ? 'Genero striscia e taglio…' : 'Genera striscia e taglio'}<small>{vwDir && vwStampante ? `stampa in coda sulla ${vwStampante}` : 'PDF in Download'} + {dlDir ? 'taglio in Data Link Server' : 'taglio in Download'}</small></button>

					<div class="st-dls">
						<p class="st-label">Archivio dei lavori</p>
						{#if !arcDir}
							<p class="st-note">Posso tenere in una cartella di rete, per ogni ordine, il file del cliente + l’impaginato + il taglio. <button type="button" class="st-link" onclick={sceglieArchivio}>collega la cartella</button></p>
						{:else}
							<p class="st-note">{numeroOrdine ? `I file finiscono nella cartella ${numeroOrdine}.` : 'Serve un ordine: i lavori sciolti non vengono archiviati.'} <button type="button" class="st-link" onclick={sceglieArchivio}>cambia cartella</button></p>
						{/if}
						{#if arcFatti.length}<p class="st-ok">✓ Archiviati: {arcFatti.join(' · ')}</p>{/if}
						{#if arcErr}<p class="st-err">{arcErr}</p>{/if}

						<p class="st-label">Stampa sulla Roland</p>
						{#if !vwDir}
							<p class="st-note">La striscia può andare direttamente in coda su VersaWorks. <button type="button" class="st-link" onclick={sceglieVersaworks}>collega la cartella delle stampanti</button></p>
						{:else}
							<p class="st-note">
								Questo lavoro va sulla stampante <b>{RUOLO_LABEL[vwRuolo]}</b>:
								<select class="st-sel" value={vwStampante} onchange={(e) => cambiaStampante(vwRuolo, (e.currentTarget as HTMLSelectElement).value)}>
									<option value="">— non mandare in stampa —</option>
									{#each vwLista as n (n)}<option value={n}>{n}</option>{/each}
								</select>
								· coda A · <button type="button" class="st-link" onclick={sceglieVersaworks}>cambia cartella</button>
							</p>
						{/if}
						{#if vwInviato}<p class="st-ok">✓ {vwInviato}</p>{/if}
						{#if vwErr}<p class="st-err">{vwErr}</p>{/if}
						{#if sent}<p class="st-ok">✓ {sent}</p>{/if}
						{#if sentErr}<p class="st-err">{sentErr}</p>{/if}
						<p class="st-note">
							{#if lastJob}Codice{new Set(lastJob.ids).size > 1 ? 'i' : ''}: <b>{[...new Set(lastJob.ids)].join(', ')}</b> · {/if}
							Cartella Data Link Server: {#if dlName}<b>{dlName}</b> <button type="button" class="st-link" onclick={sceglieCartella}>cambia</button>{:else}non collegata, il taglio si scarica in Download · <button type="button" class="st-link" onclick={sceglieCartella}>collega la cartella DataLink</button>{/if}
							{#if lastJob}· <button type="button" class="st-link" disabled={!!busy} onclick={inviaDataLink}>rimanda il taglio</button>
							· <button type="button" class="st-link" disabled={!!busy} onclick={scaricaXpf}>scarica il file di taglio</button>{/if}
						</p>
						{#if !dlName}<p class="st-note">Per collegarla: nella finestra di Chrome vai in <b>Macintosh HD › Utenti › Condivisa</b>, evidenzia la cartella <b>DataLink</b> e premi Apri. Se Chrome dice che la cartella «contiene file di sistema» hai evidenziato quella sbagliata (il disco, Utenti o Condivisa): entra fino a DataLink. Senza collegarla funziona lo stesso: il taglio va in Download e il postino lo sposta.</p>{/if}
					</div>
				{/if}
			</div>

			{#if preview}
				<div class="st-strip__view">
					<svg viewBox="-2 -2 {preview.w + 4} {preview.h + 4}" preserveAspectRatio="xMidYMin meet">
						<rect x="0" y="0" width={preview.w} height={preview.h} fill="#fff" stroke="#c7cbe0" stroke-width="1" />
						{#each previewWhite as r, i (i)}<rect x={r.x} y={r.y} width={r.w} height={r.h} fill={WHITE.rgb} />{/each}
						{#each previewMarks as r, i (i)}<rect x={r.x} y={r.y} width={r.w} height={r.h} fill="#111" />{/each}
						{#each previewMask as q, i (i)}<rect x={q.fuori.x} y={q.fuori.y} width={q.fuori.w} height={q.fuori.h} fill="#111" />{#each q.fori as r, k (k)}<rect x={r.x} y={r.y} width={r.w} height={r.h} fill="#fff" />{/each}{/each}
						{#if MULTI}
							<!-- foglio di adesivi: ogni copia porta il suo passante attorno e il mezzo taglio su ogni adesivo -->
							{#each preview.pieces as p, i (i)}
								<g transform={pieceTf(p)}>
									{#if sheetPathD}
										<path d={sheetPathD} fill="#fff" stroke={cutColor(P.sheetCut ?? 'Passante')} stroke-width="0.8" />
									{:else}
										<rect x="0" y="0" width={foglioW} height={foglioH} fill="#fff" stroke={cutColor(P.sheetCut ?? 'Passante')} stroke-width="0.8" />
									{/if}
									{#each sogg as sg, j (j)}
										<path d={sg.pathD} transform="translate({sg.x} {sg.y})" fill="#eef0fb" stroke={cutColor(P.pieceCut)} stroke-width="0.4" />
									{/each}
								</g>
							{/each}
						{:else}
							{#if lastPath || forma}
								{#each preview.pieces as p, i (i)}
									{#if lastPath}
										<path d={lastPath} transform={pieceTf(p)} fill="#eef0fb" stroke={cutColor(P.pieceCut)} stroke-width="0.6" />
									{:else}
										<rect x={p.x} y={p.y} width={p.rot ? cutH : cutW} height={p.rot ? cutW : cutH} rx="1.5" fill="#eef0fb" stroke={cutColor(P.pieceCut)} stroke-width="0.6" />
									{/if}
								{/each}
							{/if}
							{#each preview.sheets ?? [] as s, i (i)}
								<rect x={s.x} y={s.y} width={s.w} height={s.h} fill="none" stroke={cutColor(P.sheetCut ?? 'Passante')} stroke-width="1" />
							{/each}
						{/if}
					</svg>
					<p class="st-note">{mat.label}: pagina {pageW} mm con crocini e codice a barre · la prima striscia. {MULTI || lastPath ? '' : 'Il contorno vero compare dopo il primo file generato.'}</p>
				</div>
			{/if}
		</section>
	{/if}
</section>

<StudioLente
	open={lenteOpen}
	img={lenteImg}
	w={lenteW}
	h={lenteH}
	paths={lentePaths}
	color={cutColor(P.pieceCut)}
	nodes={lenteNodi}
	busy={lenteBusy}
	bind:semplifica
	bind:morbido
	onclose={() => (lenteOpen = false)}
/>
