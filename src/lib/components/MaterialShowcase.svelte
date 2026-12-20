<script lang="ts">
	/**
	 * Vetrina nell'apertura della home: lo STESSO adesivo (il nostro logo, foto dei campioni) sui sei materiali,
	 * piu' il rilievo e il resinato. L'adesivo si muove in 3D (da solo, o seguendo il mouse) e la luce scorre
	 * sopra: gli strati di luce di ogni voce li disegna `AdesivoLuce.svelte`, le voci stanno in `$lib/vetrina-adesivi`.
	 * Un solo ciclo requestAnimationFrame scrive due numeri, --ry e --rx (da -1 a 1), e il CSS fa il resto.
	 * Si cambia voce ogni 4 secondi finche' e' sullo schermo; ci si ferma col mouse sopra, col fuoco da
	 * tastiera e col tasto pausa. Con «meno animazioni» niente movimento. Stili nel componente.
	 * Con `serie="kit"` (pagina /campioni) gli adesivi sono quelli del kit campioni, uno per lavorazione.
	 */
	import { onMount } from 'svelte';
	import { usaLingua } from '$lib/traduzioni';
	const { t, path } = usaLingua();
	let { serie = 'logo' }: { serie?: 'logo' | 'kit' } = $props();

	import AdesivoLuce from './AdesivoLuce.svelte';
	import { vociLogo, vociKit, type Voce } from '$lib/vetrina-adesivi';
	// svelte-ignore state_referenced_locally
	const VOCI: Voce[] = serie === 'kit' ? vociKit(t, path) : vociLogo(t, path);
	const N = VOCI.length;
	const due = (n: number) => String(n).padStart(2, '0');

	let i = $state(0);
	let inPausa = $state(false);      // scelta dell'utente (tasto pausa)
	let sopra = $state(false);        // mouse o fuoco dentro la vetrina
	let visibile = $state(false);
	let calmo = $state(false);        // prefers-reduced-motion
	/* foto e luci si chiedono una voce alla volta: la prima subito, poi sempre quella che sta per arrivare */
	let pronte = $state(VOCI.map((_, n) => n === 0));
	const prepara = (n: number) => { const k = ((n % N) + N) % N; if (!pronte[k]) pronte[k] = true; };
	const attuale = $derived(VOCI[i]);

	const vai = (n: number) => { i = ((n % N) + N) % N; prepara(i); prepara(i + 1); };
	function scegli(n: number) { vai(n); inPausa = true; }

	onMount(() => {
		calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const id = setTimeout(() => prepara(1), 900);
		return () => clearTimeout(id);
	});
	function guarda(el: HTMLElement) {
		if (typeof IntersectionObserver === 'undefined') { visibile = true; return; }
		const dentro = new IntersectionObserver((es) => { visibile = es.some((e) => e.isIntersecting); }, { threshold: 0.3 });
		dentro.observe(el);
		return { destroy: () => dentro.disconnect() };
	}
	$effect(() => {
		if (inPausa || sopra || !visibile || calmo) return;
		const id = setInterval(() => vai(i + 1), 4000);
		return () => clearInterval(id);
	});

	/* movimento: l'adesivo dondola da solo; col mouse sul palco segue il mouse. Due numeri da -1 a 1 per tutti gli strati. */
	let palco: HTMLElement | undefined = $state();
	const mira = { x: 0, y: 0, attiva: false };
	function mouse(e: PointerEvent) {
		if (e.pointerType !== 'mouse' || !palco) return;
		const r = palco.getBoundingClientRect();
		mira.x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
		mira.y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
		mira.attiva = true;
	}
	$effect(() => {
		const el = palco;
		if (!el || !visibile || calmo) return;
		let id = 0, rx = 0, ry = 0;
		const t0 = performance.now();
		const passo = (ora: number) => {
			const s = (ora - t0) / 1000;
			const tx = mira.attiva ? mira.x : Math.sin(s * 1.25);
			const ty = mira.attiva ? mira.y : Math.sin(s * 0.85 + 1) * 0.55;
			ry += (tx - ry) * 0.09; rx += (ty - rx) * 0.09;
			el.style.setProperty('--ry', ry.toFixed(3));
			el.style.setProperty('--rx', rx.toFixed(3));
			id = requestAnimationFrame(passo);
		};
		id = requestAnimationFrame(passo);
		return () => cancelAnimationFrame(id);
	});

	/* dito: una strisciata orizzontale sul palco cambia voce */
	let x0: number | null = null;
	const giu = (e: TouchEvent) => { x0 = e.touches[0].clientX; };
	const su = (e: TouchEvent) => {
		if (x0 === null) return;
		const dx = e.changedTouches[0].clientX - x0; x0 = null;
		if (Math.abs(dx) > 40) scegli(i + (dx < 0 ? 1 : -1));
	};
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="mv" class:mv--kit={serie === 'kit'} use:guarda onmouseenter={() => (sopra = true)} onmouseleave={() => (sopra = false)} onfocusin={() => (sopra = true)} onfocusout={() => (sopra = false)}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="mv__palco" bind:this={palco} ontouchstart={giu} ontouchend={su} onpointermove={mouse} onpointerleave={() => (mira.attiva = false)}>
		{#each VOCI as m, n (m.id)}
			<div class="mv__scena mv__scena--{m.id}" class:is-on={n === i} aria-hidden={n !== i}>
				<span class="mv__parola" style="--n:{Math.max(4, m.nome.length)}" aria-hidden="true">{m.nome}</span>
				{#if pronte[n]}
					<a class="mv__entra" style={m.larga ? `--w:${m.larga}` : undefined} href={m.href} aria-label="{t('home.materiali.configura')}: {m.nome}" tabindex={n === i ? 0 : -1}>
						<div class="mv__pezzo"><AdesivoLuce voce={m} subito={n === 0} /></div>
					</a>
				{/if}
			</div>
		{/each}
		<div class="mv__comandi">
			<span class="mv__conta" aria-live={inPausa || calmo ? 'polite' : 'off'}><b>{due(i + 1)}</b><i></i>{due(N)}<span class="mv__letto">{attuale.nome}</span></span>
			<div class="mv__punti" role="group" aria-label={t('home.materiali.scegli')}>
				{#each VOCI as m, n (m.id)}
					<button type="button" class:is-on={n === i} aria-pressed={n === i} aria-label={m.nome} title={m.nome} onclick={() => scegli(n)}><img src={m.mini} alt="" width="26" height="26" loading="lazy" /></button>
				{/each}
			</div>
			<button type="button" class="mv__tasto" aria-label={t('home.materiali.precedente')} onclick={() => scegli(i - 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
			<button type="button" class="mv__tasto" aria-label={t('home.materiali.successivo')} onclick={() => scegli(i + 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg></button>
			{#if !calmo}
				<button type="button" class="mv__tasto" aria-label={inPausa ? t('home.materiali.riprendi') : t('home.materiali.pausa')} onclick={() => (inPausa = !inPausa)}>
					{#if inPausa}<svg viewBox="0 0 24 24" aria-hidden="true"><path class="pieno" d="M8 5l11 7-11 7z" /></svg>{:else}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5v14M15 5v14" /></svg>{/if}
				</button>
			{/if}
		</div>
	</div>
</div>

<style>
	.mv { min-width: 0; }
	/* palco: nome in grande dietro, adesivo davanti, sul blu scuro dell'apertura. --ry e --rx li scrive lo script. */
	.mv__palco { --ry: 0.35; --rx: -0.2; position: relative; container-type: inline-size; aspect-ratio: 1 / 0.9; touch-action: pan-y; background: radial-gradient(50% 46% at 50% 38%, rgba(72, 150, 255, 0.62), rgba(14, 139, 255, 0.22) 55%, rgba(14, 139, 255, 0) 78%); }
	.mv__scena { position: absolute; inset: 0 0 64px; display: grid; place-items: center; padding-bottom: 24%; opacity: 0; visibility: hidden; pointer-events: none; transition: opacity 0.45s ease, visibility 0s 0.45s; }
	.mv__scena.is-on { opacity: 1; visibility: visible; pointer-events: auto; transition: opacity 0.45s ease; }
	.mv__parola { position: absolute; left: 50%; top: 82%; transform: translate(-50%, -50%) translateX(6%); white-space: nowrap; font-family: var(--font-display); font-weight: 900; text-transform: uppercase; letter-spacing: -0.04em; line-height: 0.9; font-size: min(21cqw, calc(146cqw / var(--n))); color: transparent; background: var(--pelle, #fff); -webkit-background-clip: text; background-clip: text; opacity: 0; transition: transform 0.7s cubic-bezier(0.2, 0.7, 0.2, 1), opacity 0.5s ease; user-select: none; }
	.mv__scena.is-on .mv__parola { transform: translate(-50%, -50%); opacity: var(--forza, 0.9); }

	/* l'adesivo (un link alla sua pagina): fuori l'ingresso (gira di taglio e si apre), dentro il dondolio in 3D che segue --ry e --rx */
	.mv__entra { display: block; position: relative; z-index: 1; width: min(calc(var(--w, 74) * 1%), calc(var(--w, 74) * 6.22px)); transform: perspective(900px) rotateY(-70deg) scale(0.86); transition: transform 0.8s cubic-bezier(0.2, 0.8, 0.2, 1); }
	.mv__scena--resinato .mv__entra { --w: 56; }
	/* kit: l'adesivo argento e' largo e basso, sta un po' piu' giu' sul palco */
	.mv--kit .mv__scena--argento .mv__entra { top: 7cqw; }
	.mv__scena.is-on .mv__entra { transform: perspective(900px) rotateY(0deg) scale(1); }
	.mv__pezzo { position: relative; transform: perspective(900px) rotateZ(-4deg) rotateY(calc(var(--ry) * 24deg)) rotateX(calc(var(--rx) * -13deg)) translateY(calc(var(--rx) * -7px)); will-change: transform; }

	/* la «pelle» del nome: gli stessi toni delle texture del motore (material-texture.ts) */
	.mv__scena--bianco { --pelle: linear-gradient(180deg, #fff, #fff); --forza: 1; }
	.mv__scena--bianco .mv__parola { filter: drop-shadow(0 10px 24px rgba(0, 0, 0, 0.35)); }
	.mv__scena--olografico { --pelle: linear-gradient(100deg, hsl(288 88% 70%), hsl(205 88% 68%), hsl(162 80% 62%), hsl(58 90% 66%), hsl(28 92% 68%), hsl(338 88% 70%), hsl(288 88% 70%)); }
	.mv__scena--glitterato { --pelle: radial-gradient(circle at 20% 30%, #fff 0 1.2px, transparent 1.6px) 0 0 / 11px 13px, radial-gradient(circle at 70% 65%, #ffe9a8 0 1px, transparent 1.5px) 0 0 / 17px 11px, radial-gradient(circle at 45% 80%, #b9e6ff 0 1px, transparent 1.5px) 0 0 / 13px 19px, linear-gradient(115deg, #8f98a5, #d8dde4 38%, #848c97 70%, #c2c9d1); }
	.mv__scena--trasparente { --forza: 1; }
	.mv__scena--trasparente .mv__parola { background: none; -webkit-text-stroke: 2px rgba(255, 255, 255, 0.6); }
	.mv__scena--argento { --pelle: linear-gradient(105deg, #5c636c, #eff3f7 14%, #98a1ab 28%, #fff 44%, #7c848e 54%, #c6cdd5 64%, #fff 78%, #8d949d 90%, #666d76); }
	/* oro piu' scarico, come il nostro materiale (la foto `camp5-oro` e' camp5 ritoccata: oro chiaro, blu spento perche' stampato sull'oro) */
	.mv__scena--oro { --pelle: linear-gradient(105deg, #96793f, #f3e4b0 14%, #c3a460 28%, #fff4d2 44%, #b39552 54%, #dcc283 64%, #fff8e2 78%, #b39552 90%, #7d6534); }
	/* rilievo: lettere bianche con lo spessore sotto; resinato: lucide e bombate come la resina */
	.mv__scena--rilievo { --pelle: linear-gradient(180deg, #fff, #e9f0fb); --forza: 1; }
	.mv__scena--rilievo .mv__parola { filter: drop-shadow(0 1px 0 #c3d0ea) drop-shadow(0 2px 0 #a9b9da) drop-shadow(0 3px 0 #8fa1c8) drop-shadow(0 4px 0 #7387b3) drop-shadow(0 12px 16px rgba(0, 0, 0, 0.45)); }
	.mv__scena--resinato { --pelle: linear-gradient(180deg, #fff 0%, #e4f2ff 34%, #8cc7ff 50%, #2a8cf0 58%, #6fb6ff 78%, #cfe8ff 100%); --forza: 1; }
	.mv__scena--resinato .mv__parola { filter: drop-shadow(0 8px 18px rgba(14, 139, 255, 0.45)); }

	.mv__comandi { position: absolute; left: 0; right: 0; bottom: 0; height: 64px; display: flex; align-items: center; gap: 8px; padding: 0 4px; }
	.mv__conta { display: flex; align-items: center; gap: 10px; margin-right: auto; font-family: var(--font-display); font-weight: 800; font-size: 15px; color: rgba(255, 255, 255, 0.6); font-variant-numeric: tabular-nums; }
	.mv__conta b { color: #fff; font-size: 18px; }
	.mv__conta i { width: 30px; height: 2px; background: currentColor; opacity: 0.45; border-radius: 2px; }
	.mv__letto { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
	.mv__punti { display: flex; gap: 4px; margin-right: 6px; }
	.mv__punti button { width: 30px; height: 30px; padding: 0; border-radius: 50%; border: 2px solid transparent; background: none; cursor: pointer; opacity: 0.8; transition: opacity 0.2s, border-color 0.2s, transform 0.2s; }
	.mv__punti button:hover { opacity: 1; transform: translateY(-1px); }
	.mv__punti button.is-on { opacity: 1; border-color: #fff; }
	.mv__punti img { display: block; width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
	.mv__tasto { width: 40px; height: 40px; flex: none; border-radius: 50%; border: 0; background: rgba(255, 255, 255, 0.12); color: #fff; display: grid; place-items: center; cursor: pointer; transition: background 0.2s, color 0.2s; }
	.mv__tasto:hover { background: #fff; color: var(--ink); }
	.mv__tasto svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
	.mv__tasto svg .pieno { fill: currentColor; stroke-width: 1.5; }
	@container (max-width: 520px) { .mv__punti { display: none; } }

	@media (max-width: 900px) {
		.mv { max-width: 560px; margin-inline: auto; width: 100%; }
	}
	@media (prefers-reduced-motion: reduce) {
		.mv__scena, .mv__parola, .mv__entra { transition: none; }
	}
</style>
