<script lang="ts">
	/**
	 * Vetrina dei materiali in home: lo STESSO adesivo (il nostro logo sagomato, foto dei campioni) su sei materiali.
	 * A sinistra l'elenco dei materiali, a destra il palco: il nome del materiale in grande dietro, con la «pelle» del
	 * materiale (oro, argento, arcobaleno, brillantini), l'adesivo davanti, contatore 01/06, frecce e pausa.
	 * Scorre da solo ogni 4 secondi finche' e' sullo schermo; si ferma col mouse sopra, col fuoco da tastiera, col
	 * tasto pausa e per chi ha chiesto meno animazioni. Il bottone porta al preventivatore gia' su quel materiale
	 * (`?materiale=` letto da Configurator). Stili nel componente: niente classi globali nuove.
	 */
	import { onMount } from 'svelte';
	import { usaLingua } from '$lib/traduzioni';
	const { t, path } = usaLingua();
	/* `hero`: solo il palco, su fondo scuro, al posto dell'immagine di apertura della home */
	let { hero = false }: { hero?: boolean } = $props();

	const MATERIALI = [
		{ id: 'bianco', foto: 'camp1', mini: 'white' },
		{ id: 'olografico', foto: 'camp6', mini: 'olo' },
		{ id: 'glitterato', foto: 'camp3', mini: 'glitter' },
		{ id: 'trasparente', foto: 'camp2', mini: 'transparent' },
		{ id: 'argento', foto: 'camp4', mini: 'silver' },
		{ id: 'oro', foto: 'camp5', mini: 'gold' }
	].map((m) => ({ ...m, nome: t(`configuratore.opzioni.materiali.${m.id}.label`), testo: t(`home.materiali.voci.${m.id}`) }));
	const N = MATERIALI.length;
	const due = (n: number) => String(n).padStart(2, '0');

	let i = $state(0);
	let inPausa = $state(false);      // scelta dell'utente (tasto pausa)
	let sopra = $state(false);        // mouse o fuoco dentro la sezione
	let visibile = $state(false);
	let calmo = $state(false);        // prefers-reduced-motion
	let caricate = $state(false);     // le altre cinque foto si chiedono solo quando la sezione si avvicina
	const attuale = $derived(MATERIALI[i]);

	const vai = (n: number) => { i = ((n % N) + N) % N; };
	function scegli(n: number) { vai(n); inPausa = true; }

	onMount(() => {
		calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
		/* in apertura la prima foto parte subito, le altre cinque appena la pagina e' ferma */
		if (hero) { const id = setTimeout(() => (caricate = true), 900); return () => clearTimeout(id); }
	});
	function guarda(el: HTMLElement) {
		if (typeof IntersectionObserver === 'undefined') { visibile = caricate = true; return; }
		const vicino = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { caricate = true; vicino.disconnect(); } }, { rootMargin: '600px' });
		const dentro = new IntersectionObserver((es) => { visibile = es.some((e) => e.isIntersecting); }, { threshold: 0.3 });
		vicino.observe(el); dentro.observe(el);
		return { destroy: () => { vicino.disconnect(); dentro.disconnect(); } };
	}
	$effect(() => {
		if (inPausa || sopra || !visibile || calmo) return;
		const id = setInterval(() => vai(i + 1), 4000);
		return () => clearInterval(id);
	});

	/* sul telefono l'elenco e' una fila che scorre: il materiale attivo resta in vista (si sposta solo la fila, non la pagina) */
	let lista: HTMLElement | undefined = $state();
	$effect(() => {
		const voce = lista?.children[i] as HTMLElement | undefined;
		if (!lista || !voce || lista.scrollWidth <= lista.clientWidth + 2) return;
		lista.scrollTo({ left: voce.offsetLeft - lista.offsetLeft - 16, behavior: calmo ? 'auto' : 'smooth' });
	});

	/* dito: una strisciata orizzontale sul palco cambia materiale */
	let x0: number | null = null;
	const giu = (e: TouchEvent) => { x0 = e.touches[0].clientX; };
	const su = (e: TouchEvent) => {
		if (x0 === null) return;
		const dx = e.changedTouches[0].clientX - x0; x0 = null;
		if (Math.abs(dx) > 40) scegli(i + (dx < 0 ? 1 : -1));
	};
</script>

{#snippet palco()}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="mv__palco" ontouchstart={giu} ontouchend={su}>
		{#each MATERIALI as m, n (m.id)}
			<div class="mv__scena mv__scena--{m.id}" class:is-on={n === i} aria-hidden={n !== i}>
				<span class="mv__parola" style="--n:{Math.max(4, m.nome.length)}" aria-hidden="true">{m.nome}</span>
				{#if n === 0 || caricate}
					<img class="mv__adesivo" src="/images/campioni/{m.foto}.webp" alt={t('home.materiali.alt', { materiale: m.nome.toLowerCase() })} width="1009" height="799" loading={hero && n === 0 ? 'eager' : 'lazy'} fetchpriority={hero && n === 0 ? 'high' : undefined} decoding="async" />
				{/if}
			</div>
		{/each}
		<div class="mv__comandi">
			<span class="mv__conta" aria-live={inPausa || calmo ? 'polite' : 'off'}><b>{due(i + 1)}</b><i></i>{due(N)}{#if hero}<a class="mv__nome" href="{path('/adesivi-personalizzati')}?materiale={attuale.id}" title={t('home.materiali.cta')}>{attuale.nome}</a>{:else}<em>{attuale.nome}</em>{/if}</span>
			{#if hero}
				<div class="mv__punti" role="group" aria-label={t('home.materiali.scegli')}>
					{#each MATERIALI as m, n (m.id)}
						<button type="button" class:is-on={n === i} aria-pressed={n === i} aria-label={m.nome} title={m.nome} onclick={() => scegli(n)}><img src="/images/estimator/{m.mini}.webp" alt="" width="28" height="28" loading="lazy" /></button>
					{/each}
				</div>
			{/if}
			<button type="button" class="mv__tasto" aria-label={t('home.materiali.precedente')} onclick={() => scegli(i - 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
			<button type="button" class="mv__tasto" aria-label={t('home.materiali.successivo')} onclick={() => scegli(i + 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg></button>
			{#if !calmo}
				<button type="button" class="mv__tasto" aria-label={inPausa ? t('home.materiali.riprendi') : t('home.materiali.pausa')} onclick={() => (inPausa = !inPausa)}>
					{#if inPausa}<svg viewBox="0 0 24 24" aria-hidden="true"><path class="pieno" d="M8 5l11 7-11 7z" /></svg>{:else}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5v14M15 5v14" /></svg>{/if}
				</button>
			{/if}
		</div>
	</div>
{/snippet}

{#if hero}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="mv mv--hero" use:guarda onmouseenter={() => (sopra = true)} onmouseleave={() => (sopra = false)} onfocusin={() => (sopra = true)} onfocusout={() => (sopra = false)}>
		{@render palco()}
	</div>
{:else}
<section class="section container" use:guarda>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="mv" onmouseenter={() => (sopra = true)} onmouseleave={() => (sopra = false)} onfocusin={() => (sopra = true)} onfocusout={() => (sopra = false)}>
		<div class="mv__testo">
			<span class="tag tag--pink">{t('home.materiali.tag')}</span>
			<h2>{t('home.materiali.titolo')} <span class="hl hl--pink">{t('home.materiali.evidenza')}</span></h2>
			<p class="lead">{t('home.materiali.testo')}</p>
			<div class="mv__lista" role="group" aria-label={t('home.materiali.scegli')} bind:this={lista}>
				{#each MATERIALI as m, n (m.id)}
					<button type="button" class="mv__voce" class:is-on={n === i} aria-pressed={n === i} onclick={() => scegli(n)}>
						<img src="/images/estimator/{m.mini}.webp" alt="" width="44" height="44" loading="lazy" />
						<span><b>{m.nome}</b><small>{m.testo}</small></span>
					</button>
				{/each}
			</div>
			<div class="mv__azioni">
				<a class="btn btn--blue btn--lg" href="{path('/adesivi-personalizzati')}?materiale={attuale.id}">{t('home.materiali.cta')}</a>
				<a class="link" href={path('/campioni')}>{t('home.materiali.tutti')}</a>
			</div>
		</div>
		{@render palco()}
	</div>
</section>
{/if}

<style>
	.mv { display: grid; grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr); gap: clamp(20px, 3vw, 44px); align-items: stretch; background: var(--sky); border-radius: var(--radius); padding: clamp(22px, 3.2vw, 48px); overflow: hidden; }
	.mv__testo { display: flex; flex-direction: column; align-items: flex-start; }
	.mv__testo h2 { margin-top: 14px; }
	.mv__testo .lead { margin-top: 14px; }

	/* elenco dei materiali: due colonne di bottoni con la miniatura del configuratore */
	.mv__lista { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; width: 100%; margin-top: 24px; }
	.mv__voce { display: flex; align-items: center; gap: 12px; text-align: left; background: #fff; border: 2px solid transparent; border-radius: 14px; padding: 10px 12px; cursor: pointer; color: var(--ink); font: inherit; transition: border-color 0.2s, transform 0.2s, box-shadow 0.2s; }
	.mv__voce:hover { transform: translateY(-1px); box-shadow: 0 6px 18px rgba(11, 11, 59, 0.08); }
	.mv__voce.is-on { border-color: var(--blue); box-shadow: 0 6px 18px rgba(14, 139, 255, 0.16); }
	.mv__voce img { width: 44px; height: 44px; border-radius: 10px; object-fit: cover; flex: none; }
	.mv__voce b { display: block; font-family: var(--font-display); font-weight: 800; font-size: 16px; letter-spacing: -0.01em; line-height: 1.15; }
	.mv__voce small { display: block; margin-top: 3px; font-size: 12.5px; line-height: 1.3; color: var(--muted-text); }
	.mv__azioni { display: flex; flex-wrap: wrap; align-items: center; gap: 14px 22px; margin-top: 26px; }

	/* palco: nome del materiale in grande dietro, adesivo davanti */
	.mv__palco { position: relative; container-type: inline-size; min-height: 500px; border-radius: 22px; background: radial-gradient(120% 90% at 50% 30%, #fff 0%, #eef4ff 50%, #d3e1fa 100%); overflow: hidden; touch-action: pan-y; }
	.mv__scena { position: absolute; inset: 0 0 64px; display: grid; place-items: center; padding-bottom: 20%; opacity: 0; pointer-events: none; transition: opacity 0.45s ease; }
	.mv__scena.is-on { opacity: 1; pointer-events: auto; }
	.mv__parola { position: absolute; left: 50%; top: 79%; transform: translate(-50%, -50%) translateX(6%); white-space: nowrap; font-family: var(--font-display); font-weight: 900; text-transform: uppercase; letter-spacing: -0.04em; line-height: 0.9; font-size: min(30cqw, calc(146cqw / var(--n))); color: transparent; background: var(--pelle, #fff); -webkit-background-clip: text; background-clip: text; opacity: 0; transition: transform 0.7s cubic-bezier(0.2, 0.7, 0.2, 1), opacity 0.5s ease; user-select: none; }
	.mv__scena.is-on .mv__parola { transform: translate(-50%, -50%); opacity: var(--forza, 0.9); }
	.mv__adesivo { position: relative; z-index: 1; width: min(70%, 440px); height: auto; filter: drop-shadow(0 18px 22px rgba(11, 11, 59, 0.22)); transform: translateY(14px) rotate(-7deg) scale(0.94); transition: transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1); }
	.mv__scena.is-on .mv__adesivo { transform: rotate(-4deg); animation: mv-galleggia 5s ease-in-out 0.6s infinite; }
	@keyframes mv-galleggia { 0%, 100% { transform: rotate(-4deg) translateY(0); } 50% { transform: rotate(-2.5deg) translateY(-8px); } }

	/* la «pelle» del nome: gli stessi toni delle texture del motore (material-texture.ts) */
	.mv__scena--bianco { --pelle: linear-gradient(180deg, #fff, #fff); --forza: 1; }
	.mv__scena--bianco .mv__parola { filter: drop-shadow(0 2px 0 #d5e0f5) drop-shadow(0 10px 18px rgba(11, 11, 59, 0.1)); }
	.mv__scena--olografico { --pelle: linear-gradient(100deg, hsl(288 88% 70%), hsl(205 88% 68%), hsl(162 80% 62%), hsl(58 90% 66%), hsl(28 92% 68%), hsl(338 88% 70%), hsl(288 88% 70%)); }
	.mv__scena--glitterato { --pelle: radial-gradient(circle at 20% 30%, #fff 0 1.2px, transparent 1.6px) 0 0 / 11px 13px, radial-gradient(circle at 70% 65%, #ffe9a8 0 1px, transparent 1.5px) 0 0 / 17px 11px, radial-gradient(circle at 45% 80%, #b9e6ff 0 1px, transparent 1.5px) 0 0 / 13px 19px, linear-gradient(115deg, #8f98a5, #d8dde4 38%, #848c97 70%, #c2c9d1); }
	.mv__scena--trasparente { --forza: 1; }
	.mv__scena--trasparente .mv__parola { background: none; -webkit-text-stroke: 2px #9fb4d8; }
	.mv__scena--argento { --pelle: linear-gradient(105deg, #5c636c, #eff3f7 14%, #98a1ab 28%, #fff 44%, #7c848e 54%, #c6cdd5 64%, #fff 78%, #8d949d 90%, #666d76); }
	.mv__scena--oro { --pelle: linear-gradient(105deg, #8a5f16, #f6df8c 14%, #b9862a 28%, #fff0b8 44%, #a97c22 54%, #dcae45 64%, #fff6d0 78%, #a97c22 90%, #6d4a10); }

	.mv__comandi { position: absolute; left: 0; right: 0; bottom: 0; height: 64px; display: flex; align-items: center; gap: 8px; padding: 0 16px; }
	.mv__conta { display: flex; align-items: center; gap: 10px; margin-right: auto; font-family: var(--font-display); font-weight: 800; font-size: 15px; color: var(--muted-text); font-variant-numeric: tabular-nums; }
	.mv__conta b { color: var(--ink); font-size: 18px; }
	.mv__conta i { width: 34px; height: 2px; background: currentColor; opacity: 0.45; border-radius: 2px; }
	.mv__conta em { font-style: normal; margin-left: 8px; color: var(--ink); background: #fff; border-radius: 999px; padding: 6px 12px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.02em; }
	.mv__tasto { width: 40px; height: 40px; border-radius: 50%; border: 0; background: #fff; color: var(--ink); display: grid; place-items: center; cursor: pointer; box-shadow: 0 2px 8px rgba(11, 11, 59, 0.1); transition: background 0.2s, color 0.2s; }
	.mv__tasto:hover { background: var(--ink); color: #fff; }
	.mv__tasto svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
	.mv__tasto svg .pieno { fill: currentColor; stroke-width: 1.5; }

	/* forma «hero»: solo il palco, senza riquadro, sul blu scuro dell'apertura della home */
	.mv--hero { display: block; background: none; padding: 0; border-radius: 0; overflow: visible; min-width: 0; }
	.mv--hero .mv__palco { min-height: 0; aspect-ratio: 1 / 0.9; border-radius: 0; overflow: visible; background: radial-gradient(50% 46% at 50% 38%, rgba(72, 150, 255, 0.62), rgba(14, 139, 255, 0.22) 55%, rgba(14, 139, 255, 0) 78%); }
	.mv--hero .mv__parola { top: 82%; font-size: min(21cqw, calc(146cqw / var(--n))); }
	.mv--hero .mv__scena { padding-bottom: 24%; }
	.mv--hero .mv__adesivo { width: min(74%, 460px); filter: drop-shadow(0 24px 30px rgba(0, 0, 0, 0.5)); }
	.mv--hero .mv__scena--bianco .mv__parola { filter: drop-shadow(0 10px 24px rgba(0, 0, 0, 0.35)); }
	.mv--hero .mv__scena--trasparente .mv__parola { -webkit-text-stroke: 2px rgba(255, 255, 255, 0.6); }
	.mv--hero .mv__comandi { padding: 0 4px; }
	.mv--hero .mv__conta { color: rgba(255, 255, 255, 0.6); }
	.mv--hero .mv__conta b { color: #fff; }
	.mv__nome { margin-left: 8px; color: #fff; background: rgba(255, 255, 255, 0.12); border: 1px solid rgba(255, 255, 255, 0.22); border-radius: 999px; padding: 6px 12px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.02em; text-decoration: none; white-space: nowrap; transition: background 0.2s, color 0.2s; }
	.mv__nome:hover { background: #fff; color: var(--ink); }
	.mv__punti { display: flex; gap: 6px; margin-right: 8px; }
	.mv__punti button { width: 32px; height: 32px; padding: 0; border-radius: 50%; border: 2px solid transparent; background: none; cursor: pointer; opacity: 0.8; transition: opacity 0.2s, border-color 0.2s, transform 0.2s; }
	.mv__punti button:hover { opacity: 1; transform: translateY(-1px); }
	.mv__punti button.is-on { opacity: 1; border-color: #fff; }
	.mv__punti img { display: block; width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
	.mv--hero .mv__tasto { background: rgba(255, 255, 255, 0.12); color: #fff; box-shadow: none; }
	.mv--hero .mv__tasto:hover { background: #fff; color: var(--ink); }
	@container (max-width: 520px) { .mv__punti { display: none; } }

	@media (max-width: 900px) {
		/* una colonna: titolo, poi il palco, poi l'elenco e il bottone (il blocco di testo si «scioglie» nella colonna) */
		.mv:not(.mv--hero) { display: flex; flex-direction: column; gap: 0; }
		.mv__testo { display: contents; }
		.mv__testo .tag { align-self: flex-start; }
		.mv:not(.mv--hero) .mv__palco { order: 1; min-height: 0; aspect-ratio: 1 / 0.98; margin-top: 20px; }
		.mv--hero { max-width: 560px; margin-inline: auto; width: 100%; }
		.mv__lista { order: 2; }
		.mv__azioni { order: 3; }
	}
	@media (max-width: 700px) {
		.mv:not(.mv--hero) { padding: 16px 16px 22px; margin-inline: -4px; }
		.mv__nome { display: none; }
		/* sul telefono l'elenco diventa una fila che scorre col dito: solo miniatura e nome */
		.mv__lista { display: flex; overflow-x: auto; gap: 8px; margin: 18px -16px 0; padding: 4px 16px 8px; width: auto; align-self: stretch; scrollbar-width: none; scroll-snap-type: x proximity; }
		.mv__lista::-webkit-scrollbar { display: none; }
		.mv__voce { flex: none; padding: 8px 14px 8px 8px; scroll-snap-align: start; }
		.mv__voce img { width: 36px; height: 36px; }
		.mv__voce small { display: none; }
		.mv__azioni { margin-top: 16px; }
		.mv__azioni .btn { width: 100%; text-align: center; justify-content: center; }
		.mv__conta em { display: none; }
	}
	@media (prefers-reduced-motion: reduce) {
		.mv__scena, .mv__parola, .mv__adesivo { transition: none; }
		.mv__scena.is-on .mv__adesivo { animation: none; }
	}
</style>
