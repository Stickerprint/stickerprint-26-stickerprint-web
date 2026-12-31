<script lang="ts">
	/**
	 * Anteprima automatica in home, versione «manifesto»: come le altre sezioni della home e' un riquadro scuro con
	 * un titolo, UNA immagine e UN bottone. L'immagine e' il confronto fra il file e l'adesivo finito (linea da spostare);
	 * le scelte (prodotto, sagoma, materiale) compaiono solo DOPO che il cliente ha caricato il suo file, insieme
	 * all'anteprima vera del motore. Bozza salvata e passaggio alla pagina prodotto come in UploadPreview.
	 */
	import { goto } from '$app/navigation';
	import { saveDraft } from '$lib/utils/draftStore';
	import EnginePreview from '$lib/components/EnginePreview.svelte';
	import { usaLingua } from '$lib/traduzioni';
	import { TAGLIO_D, TAGLIO_W, TAGLIO_H } from './anteprima-taglio';

	const { t, path, misure } = usaLingua();
	type Product = 'personalizzati' | 'resinati' | 'fogli';

	const PRODUCTS: { id: Product; label: string; href: string }[] = [
		{ id: 'personalizzati', label: t('configuratore.anteprima.prodotti.personalizzati.label'), href: '/adesivi-personalizzati' },
		{ id: 'resinati', label: t('configuratore.anteprima.prodotti.resinati.label'), href: '/adesivi-resinati' },
		{ id: 'fogli', label: t('configuratore.anteprima.prodotti.fogli.label'), href: '/etichette' }
	];
	const SHAPE_IMG: Record<Product, Record<string, string>> = {
		personalizzati: { sagomato: '/images/estimator/custom_stickers.webp', tondo: '/images/estimator/round_stickers.webp', quadrato: '/images/estimator/square_stickers.webp', ovale: '/images/estimator/oval_stickers.webp', rettangolare: '/images/estimator/rect_stickers.webp' },
		resinati: { sagomato: '/images/estimator/res/custom_res.webp', tondo: '/images/estimator/res/round_res.webp', quadrato: '/images/estimator/res/square_res.webp', ovale: '/images/estimator/res/oval_res.webp', rettangolare: '/images/estimator/res/rect_res.webp' },
		fogli: { sagomato: '/images/estimator/label/custom_labels.webp', tondo: '/images/estimator/label/round_label.webp', quadrato: '/images/estimator/label/square_labels.webp', ovale: '/images/estimator/label/oval_labels.webp', rettangolare: '/images/estimator/label/rect_label.webp' }
	};
	const shapeImg = (id: string) => SHAPE_IMG[product][id] ?? SHAPE_IMG.personalizzati[id];
	const FORME = ['sagomato', 'tondo', 'quadrato', 'rettangolare', 'ovale'].map((id) => ({ id, label: t(`configuratore.opzioni.sagome.${id}.label`) }));
	const MATERIALI = [
		{ id: 'bianco', img: '/images/estimator/white.webp' },
		{ id: 'olografico', img: '/images/estimator/olo.webp' },
		{ id: 'glitterato', img: '/images/estimator/glitter.webp' },
		{ id: 'trasparente', img: '/images/estimator/transparent.webp' },
		{ id: 'oro', img: '/images/estimator/gold.webp' },
		{ id: 'argento', img: '/images/estimator/silver.webp' }
	].map((m) => ({ ...m, label: t(`configuratore.opzioni.materiali.${m.id}.label`) }));
	const MAT_RESINATI = ['bianco', 'trasparente', 'oro', 'argento'];

	let file = $state<File | null>(null);
	let over = $state(false);
	let widthMm = $state(0);
	let heightMm = $state(0);
	let error = $state('');
	let product = $state<Product>('personalizzati');
	let forma = $state('sagomato');
	let materiale = $state('bianco');
	let engineBusy = $state(false);
	let snapshot = $state<{ png: string | null; w: number; h: number } | null>(null);
	let saving = $state(false);
	let warm = $state(false);
	let vista = $state(false);
	let root = $state<HTMLDivElement | undefined>();
	let input = $state<HTMLInputElement | undefined>();

	/* il motore si carica quando la sezione si avvicina (cosi' il file del cliente parte subito); il confronto si muove solo se si vede */
	$effect(() => {
		const el = root;
		if (!el || typeof IntersectionObserver === 'undefined') { warm = true; vista = true; return; }
		const vicino = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { warm = true; vicino.disconnect(); } }, { rootMargin: '900px 0px' });
		const dentro = new IntersectionObserver((es) => { vista = es.some((e) => e.isIntersecting); }, { threshold: 0.25 });
		vicino.observe(el); dentro.observe(el);
		return () => { vicino.disconnect(); dentro.disconnect(); };
	});

	const current = $derived(PRODUCTS.find((p) => p.id === product)!);
	const materiali = $derived(product === 'resinati' ? MATERIALI.filter((m) => MAT_RESINATI.includes(m.id)) : MATERIALI);
	const ACCEPT = ['image/png', 'image/jpeg', 'image/svg+xml', 'application/pdf'];
	const pronto = $derived(!!file && !!snapshot && !engineBusy && !saving);

	function pick(f: File | undefined) {
		error = '';
		if (!f) return;
		if (!ACCEPT.includes(f.type)) { error = t('configuratore.anteprima.formati'); return; }
		if (f.size > 25 * 1024 * 1024) { error = t('configuratore.anteprima.troppoGrande'); return; }
		warm = true;
		snapshot = null;
		widthMm = 0; heightMm = 0;
		file = f;
	}
	function apri() { if (input) { input.value = ''; input.click(); } }
	function onRender(r: { png: string | null; w: number; h: number }) {
		snapshot = { png: r.png, w: r.w ?? 0, h: r.h ?? 0 };
		if (r.w) { widthMm = r.w; heightMm = r.h; }
	}
	function setProduct(id: Product) {
		product = id;
		if (id === 'resinati' && !MAT_RESINATI.includes(materiale)) materiale = 'bianco';
	}

	/* ---- confronto file / adesivo: la linea va avanti e indietro da sola finche' non la si tocca ---- */
	let x = $state(58);          // posizione della linea, % della larghezza: a sinistra il file, a destra l'adesivo
	let toccato = $state(false);
	let confronto = $state<HTMLDivElement | undefined>();
	$effect(() => {
		if (file || toccato || !vista) return;
		if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		let raf = 0;
		const t0 = performance.now();
		const fase = Math.asin((x - 50) / 34) || 0;   // riparte da dove si era fermata
		const giro = (now: number) => { x = 50 + 34 * Math.sin(fase + ((now - t0) / 5200) * Math.PI * 2); raf = requestAnimationFrame(giro); };
		raf = requestAnimationFrame(giro);
		return () => cancelAnimationFrame(raf);
	});
	function sposta(e: PointerEvent) {
		const r = confronto?.getBoundingClientRect();
		if (!r) return;
		x = Math.min(96, Math.max(4, ((e.clientX - r.left) / r.width) * 100));
	}
	function giu(e: PointerEvent) { toccato = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); sposta(e); }
	function muovi(e: PointerEvent) { if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) sposta(e); }
	function tasto(e: KeyboardEvent) {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault(); toccato = true;
		x = Math.min(96, Math.max(4, x + (e.key === 'ArrowLeft' ? -4 : 4)));
	}

	/* trascinamento di un file sulla pagina: tutto il riquadro diventa la zona di rilascio */
	const haFile = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
	function winEnter(e: DragEvent) { if (haFile(e)) over = true; }
	function winLeave(e: DragEvent) { if (!e.relatedTarget) over = false; }

	async function continua() {
		if (!file) { apri(); return; }
		saving = true;
		try {
			await saveDraft({
				product: product === 'personalizzati' ? 'adesivi_personalizzati' : product === 'resinati' ? 'adesivi_resinati' : 'etichette',
				forma,
				materiale,
				file,
				preview: snapshot?.png ?? null,
				widthMm: widthMm || 80,
				heightMm,
				savedAt: Date.now()
			});
			await goto(`${path(current.href)}?forma=${forma}&materiale=${materiale}#configura`);
		} finally {
			saving = false;
		}
	}
</script>

<svelte:window ondragenter={winEnter} ondragleave={winLeave} ondrop={() => (over = false)} ondragend={() => (over = false)} />

<div class="pv panel panel--navy" class:is-file={!!file} bind:this={root}>
	<input bind:this={input} class="pv__input" type="file" accept={ACCEPT.join(',')} tabindex="-1" aria-hidden="true" onchange={(e) => pick((e.currentTarget as HTMLInputElement).files?.[0])} />
	<i class="pv__alone" aria-hidden="true"></i>

	<div class="pv__txt">
		<span class="tag tag--blue">{t('home.anteprima.tag')}</span>
		<h2>{t('home.anteprima.titolo')}<br /><span class="hl hl--blue">{t('home.anteprima.evidenza')}</span></h2>
		<p class="lead">{@html t('home.anteprima.testo')}</p>
	</div>

	<div class="pv__vis">
		{#if !file}
			<!-- CONFRONTO: a sinistra il file com'e', a destra l'adesivo con bordo e linea di taglio -->
			<div class="pv__ba" bind:this={confronto} style="--x:{x}%" onpointerdown={giu} onpointermove={muovi} role="slider" tabindex="0" aria-label={t('configuratore.anteprima.sposta')} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(x)} onkeydown={tasto}>
				<div class="pv__dopo">
					<img src="/images/home/anteprima-adesivo.webp" alt="" width={TAGLIO_W} height={TAGLIO_H} loading="lazy" draggable="false" />
					<svg viewBox="0 0 {TAGLIO_W} {TAGLIO_H}" aria-hidden="true"><path d={TAGLIO_D} /></svg>
					<span class="pv__chip pv__chip--dopo">{t('configuratore.anteprima.adesivo')}</span>
					<span class="pv__misura">{misure(80, 65)}</span>
				</div>
				<div class="pv__prima">
					<img src="/images/home/anteprima-file.webp" alt="" width={TAGLIO_W} height={TAGLIO_H} loading="lazy" draggable="false" />
					<span class="pv__chip">{t('configuratore.anteprima.tuo')}</span>
				</div>
				<span class="pv__linea" aria-hidden="true"><i><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l-5 6 5 6M15 6l5 6-5 6" /></svg></i></span>
			</div>
		{/if}
		{#if warm}
			<!-- il motore e' gia' qui (invisibile) mentre il cliente sceglie il file: quando arriva parte subito -->
			<div class="pv__motore" class:is-warm={!file} aria-hidden={!file}>
				<div class="stage pv__stage">
					<EnginePreview {file} {forma} {materiale} prodotto={product === 'resinati' ? 'resinati' : 'sticker'} foglio={product === 'fogli'} live warm nuovo bind:busy={engineBusy} onrender={onRender} />
					{#if file}<button type="button" class="pv__cambia" onclick={apri}>{t('configuratore.file.cambia')}</button>{/if}
				</div>
				{#if file}
					<div class="pv__scelte">
						<div class="pv__riga" role="radiogroup" aria-label={t('configuratore.anteprima.prodotto')}>
							{#each PRODUCTS as p (p.id)}
								<button type="button" class="pv__pill" class:is-on={product === p.id} role="radio" aria-checked={product === p.id} onclick={() => setProduct(p.id)}>{p.label}</button>
							{/each}
						</div>
						<div class="pv__riga pv__riga--due">
							<div class="pv__grp">
								<small>{t('configuratore.anteprima.sagoma')} · <b>{FORME.find((f) => f.id === forma)?.label}</b></small>
								<div class="pv__punti" role="radiogroup" aria-label={t('configuratore.anteprima.sagoma')}>
									{#each FORME as f (f.id)}
										<button type="button" class="pv__punto" class:is-on={forma === f.id} role="radio" aria-checked={forma === f.id} aria-label={f.label} title={f.label} onclick={() => (forma = f.id)}><img src={shapeImg(f.id)} alt="" loading="lazy" /></button>
									{/each}
								</div>
							</div>
							<div class="pv__grp">
								<small>{t('configuratore.anteprima.materiale')} · <b>{MATERIALI.find((m) => m.id === materiale)?.label}</b></small>
								<div class="pv__punti" role="radiogroup" aria-label={t('configuratore.anteprima.materiale')}>
									{#each materiali as m (m.id)}
										<button type="button" class="pv__punto pv__punto--tondo" class:is-on={materiale === m.id} role="radio" aria-checked={materiale === m.id} aria-label={m.label} title={m.label} onclick={() => (materiale = m.id)}><img src={m.img} alt="" loading="lazy" /></button>
									{/each}
								</div>
							</div>
						</div>
					</div>
				{/if}
			</div>
		{/if}
	</div>

	<div class="pv__azione">
		<button class="btn btn--blue btn--lg pv__cta" type="button" disabled={!!file && !pronto} onclick={continua}>
			{#if saving}{t('configuratore.anteprima.attimo')}{:else if file}{t('configuratore.anteprima.continua')}{:else}
				<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4m0 0l-4 4m4-4l4 4" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
				{t('configuratore.anteprima.carica')}
			{/if}
		</button>
		<p class="pv__sotto">
			{#if file}<b>{file.name}</b>{#if widthMm && heightMm}<span>· {misure(widthMm, heightMm)}</span>{/if}{:else}{t('configuratore.anteprima.caricaSotto')}{/if}
		</p>
		{#if error}<p class="error pv__err">{error}</p>{/if}
		<ul class="pv__ok">
			{#each [1, 2, 3] as n (n)}<li><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>{t(`configuratore.anteprima.punto${n}`)}</li>{/each}
		</ul>
	</div>

	{#if over}
		<div class="pv__drop" role="presentation" ondragover={(e) => e.preventDefault()} ondrop={(e) => { e.preventDefault(); over = false; pick(e.dataTransfer?.files[0]); }}>
			<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4m0 0l-4 4m4-4l4 4" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
			<b>{t('configuratore.anteprima.rilascia')}</b>
		</div>
	{/if}
</div>

<style>
	.pv { position: relative; isolation: isolate; display: grid; grid-template-columns: minmax(0, .92fr) minmax(0, 1.08fr); grid-template-areas: 'txt vis' 'azione vis'; column-gap: clamp(28px, 4vw, 64px); row-gap: 26px; align-items: center; padding: clamp(28px, 4vw, 56px); border-radius: 26px; text-align: left; }
	.pv__input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
	.pv__alone { position: absolute; z-index: -1; right: -8%; top: -30%; width: 70%; aspect-ratio: 1; border-radius: 50%; background: radial-gradient(circle, rgba(14, 139, 255, .42), rgba(14, 139, 255, 0) 62%); pointer-events: none; }

	.pv__txt { grid-area: txt; align-self: end; min-width: 0; }
	.pv__txt h2 { margin-top: 16px; color: #fff; }
	.pv__txt .lead { margin-top: 18px; max-width: 46ch; }
	.pv__txt .lead :global(b) { color: #fff; }

	.pv__azione { grid-area: azione; align-self: start; min-width: 0; }
	.pv__cta { gap: 10px; border-radius: 12px; box-shadow: 0 5px 0 #0768c4; }
	.pv__cta:disabled { cursor: progress; }
	.pv__sotto { margin: 14px 0 0; font-size: 13.5px; color: #c5c9e8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.pv__sotto b { color: #fff; font-weight: 700; }
	.pv__sotto span { margin-left: 6px; }
	.pv__err { margin-top: 8px; }
	.pv__ok { list-style: none; margin: 18px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 13px; font-weight: 600; color: #d9dcf2; }
	.pv__ok li { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
	.pv__ok svg { color: var(--green); }

	/* ---- confronto ---- */
	.pv__vis { grid-area: vis; position: relative; min-width: 0; }
	.pv__ba { position: relative; aspect-ratio: 900 / 749; border-radius: 22px; overflow: hidden; cursor: ew-resize; touch-action: pan-y; user-select: none; -webkit-user-select: none; outline-offset: 4px; box-shadow: 0 30px 60px -30px rgba(0, 0, 0, .7), 0 0 0 1px rgba(255, 255, 255, .1); }
	.pv__dopo, .pv__prima { position: absolute; inset: 0; }
	.pv__dopo { background: radial-gradient(circle at 50% 46%, #1b4fd8 0%, #0c1f6b 58%, #07114d 100%); }
	.pv__prima { clip-path: inset(0 calc(100% - var(--x)) 0 0); background-color: #fff; background-image: linear-gradient(45deg, #e4e7f1 25%, transparent 25%, transparent 75%, #e4e7f1 75%), linear-gradient(45deg, #e4e7f1 25%, transparent 25%, transparent 75%, #e4e7f1 75%); background-size: 28px 28px; background-position: 0 0, 14px 14px; }
	.pv__ba img, .pv__ba svg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; pointer-events: none; }
	.pv__dopo img { filter: drop-shadow(0 22px 22px rgba(0, 0, 20, .5)); }
	.pv__dopo path { fill: none; stroke: #3ddc84; stroke-width: 4; stroke-dasharray: 16 11; stroke-linecap: round; animation: pv-taglio 1.1s linear infinite; }
	@keyframes pv-taglio { to { stroke-dashoffset: -27; } }
	.pv__chip { position: absolute; left: 14px; top: 14px; font-family: var(--font-display); font-weight: 800; font-size: 12px; letter-spacing: .05em; text-transform: uppercase; background: var(--navy); color: #fff; padding: 6px 11px; border-radius: 999px; white-space: nowrap; }
	.pv__chip--dopo { left: auto; right: 14px; background: #fff; color: var(--ink); }
	.pv__misura { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); background: rgba(5, 5, 56, .78); color: #fff; font-size: 12.5px; font-weight: 700; padding: 5px 12px; border-radius: 999px; white-space: nowrap; border: 1px solid rgba(255, 255, 255, .22); }
	.pv__linea { position: absolute; top: 0; bottom: 0; left: var(--x); width: 3px; margin-left: -1.5px; background: #fff; box-shadow: 0 0 0 1px rgba(5, 5, 56, .18); pointer-events: none; }
	.pv__linea i { position: absolute; top: 50%; left: 50%; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%; background: #fff; color: var(--navy); display: grid; place-items: center; box-shadow: 0 6px 18px rgba(0, 0, 20, .45); }

	/* ---- dopo il caricamento: anteprima vera e scelte ---- */
	.pv__motore.is-warm { position: absolute; inset: 0; visibility: hidden; pointer-events: none; }
	.pv__stage { height: clamp(300px, 30vw, 380px); border-radius: 22px; background: #eef0f6; overflow: hidden; box-shadow: 0 30px 60px -30px rgba(0, 0, 0, .7); }
	.pv__cambia { position: absolute; right: 12px; top: 12px; z-index: 3; border: 0; background: var(--navy); color: #fff; border-radius: 999px; padding: 8px 14px; font: inherit; font-weight: 700; font-size: 12.5px; cursor: pointer; }
	.pv__scelte { display: grid; gap: 14px; margin-top: 16px; }
	.pv__riga { display: flex; flex-wrap: wrap; gap: 8px; }
	.pv__riga--due { display: grid; grid-template-columns: auto 1fr; gap: 14px 26px; }
	.pv__pill { border: 1.5px solid rgba(255, 255, 255, .28); background: transparent; color: #fff; font: inherit; font-weight: 700; font-size: 13.5px; padding: 9px 14px; border-radius: 999px; cursor: pointer; transition: background .12s, border-color .12s; }
	.pv__pill:hover { border-color: #fff; }
	.pv__pill.is-on { background: #fff; color: var(--ink); border-color: #fff; }
	.pv__grp small { display: block; font-size: 12px; letter-spacing: .04em; text-transform: uppercase; color: #aab0dc; margin-bottom: 7px; }
	.pv__grp small b { color: #fff; }
	.pv__punti { display: flex; flex-wrap: wrap; gap: 7px; }
	.pv__punto { width: 42px; height: 42px; padding: 0; border: 0; border-radius: 12px; background: #fff; display: grid; place-items: center; cursor: pointer; box-shadow: 0 0 0 2px transparent; transition: box-shadow .12s, transform .1s; }
	.pv__punto--tondo { border-radius: 50%; }
	.pv__punto img { width: 33px; height: 33px; object-fit: contain; }
	.pv__punto:hover { transform: translateY(-1px); }
	.pv__punto.is-on { box-shadow: 0 0 0 3px var(--blue), 0 0 0 5px rgba(14, 139, 255, .35); }

	.pv__drop { position: absolute; inset: 0; z-index: 6; border-radius: 26px; border: 3px dashed #fff; background: rgba(14, 139, 255, .92); color: #fff; display: grid; place-content: center; justify-items: center; gap: 14px; }
	.pv__drop b { font-family: var(--font-display); font-weight: 800; font-size: clamp(22px, 2.4vw, 30px); letter-spacing: -.02em; }

	@media (max-width: 900px) {
		.pv { grid-template-columns: 1fr; grid-template-areas: 'txt' 'vis' 'azione'; row-gap: 20px; padding: 26px 16px 24px; border-radius: 20px; }
		.pv__txt { text-align: center; }
		.pv__txt .lead { margin-inline: auto; }
		.pv__alone { right: -40%; top: 8%; width: 130%; }
		.pv__ba { border-radius: 16px; }
		.pv__chip { left: 10px; top: 10px; font-size: 11px; padding: 5px 9px; }
		.pv__chip--dopo { left: auto; right: 10px; }
		.pv__stage { height: 300px; border-radius: 16px; }
		.pv__azione { text-align: center; }
		.pv__cta { width: 100%; white-space: normal; }
		.pv__ok { justify-content: center; }
		.pv__riga:not(.pv__riga--due) { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
		.pv__pill { padding: 8px 6px; font-size: 12.5px; line-height: 1.2; border-radius: 14px; }
		.pv__riga--due { grid-template-columns: 1fr; }
		.pv__grp small { text-align: center; }
		.pv__punti { justify-content: center; }
		.pv__drop { border-radius: 20px; }
	}
	@media (prefers-reduced-motion: reduce) { .pv__dopo path { animation: none; } }
</style>
