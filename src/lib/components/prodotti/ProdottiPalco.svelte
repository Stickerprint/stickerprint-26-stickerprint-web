<script lang="ts">
	/* «Palco»: un prodotto alla volta a tutta larghezza. A sinistra l'adesivo vero in 3D, con le luci del suo materiale
	   (AdesivoLuce, lo stesso della vetrina in apertura e della pagina campioni): dondola da solo e segue il mouse.
	   Per ogni prodotto gli adesivi si danno il cambio in fretta; il nome scorre enorme sullo sfondo e la fascia
	   prende il colore del prodotto. Le schede in basso fanno da indice e da barra del tempo.
	   Con `apertura` e' la versione stretta per la colonna destra dell'apertura della home: senza riquadro, sul blu
	   della fascia, adesivo sopra, nome e prezzo sotto, schede in una riga (sul telefono solo le barre). */
	import AdesivoLuce from '../AdesivoLuce.svelte';
	import type { Voce } from '$lib/vetrina-adesivi';
	import { sulloSchermo, pocoMovimento, type ProdottoVetrina } from './tipi';
	let { prodotti, adesivi, aPartireDa, vai, apertura = false }: { prodotti: ProdottoVetrina[]; adesivi: Record<string, Voce[]>; aPartireDa: string; vai: string; apertura?: boolean } = $props();

	const PASSO = 1500;                 // ogni quanto cambia l'adesivo
	let attivo = $state(0);
	let passo = $state(0);
	let fermo = $state(false);          // mouse sopra o scheda scelta: il prodotto resta, gli adesivi continuano a girare
	let visibile = $state(false);
	let riparti = $state(0);
	const p = $derived(prodotti[attivo]);
	const serie = (i: number) => adesivi[prodotti[i].slug] ?? [];
	/* un prodotto resta sul palco almeno tre passi, anche se ha un adesivo solo, e al massimo GIRO: chi ha tanti adesivi
	   ne mostra quattro per volta e al giro dopo riprende da dove era rimasto (inizio), cosi' il ritmo resta svelto */
	const GIRO = 4;
	const passi = (i: number) => Math.min(GIRO, Math.max(3, serie(i).length));
	// svelte-ignore state_referenced_locally
	let inizio = $state(prodotti.map(() => 0));
	const disegno = $derived((inizio[attivo] + passo) % Math.max(1, serie(attivo).length));
	const conNomi = $derived(new Set(serie(attivo).map((v) => v.nome)).size > 1);

	/* gli adesivi si disegnano un prodotto alla volta: quello sul palco e quello che sta per arrivare */
	// svelte-ignore state_referenced_locally
	let pronti = $state(prodotti.map((_, i) => i === 0));
	$effect(() => { for (const i of [attivo, (attivo + 1) % prodotti.length]) if (!pronti[i]) pronti[i] = true; });

	$effect(() => {
		void riparti;
		if (!visibile || pocoMovimento()) return;
		const id = setInterval(() => {
			if (fermo || passo + 1 < passi(attivo)) passo += 1;
			else {
				const n = serie(attivo).length;
				if (n > GIRO) inizio[attivo] = (inizio[attivo] + GIRO) % n;
				attivo = (attivo + 1) % prodotti.length; passo = 0;
			}
		}, PASSO);
		return () => clearInterval(id);
	});
	/* a mouse sopra gli adesivi del prodotto girano tutti; quando esce si riparte da quello che si stava guardando */
	function scegli(i: number) { if (i !== attivo) { attivo = i; passo = 0; } fermo = true; riparti += 1; }
	function lascia() { if (fermo) { fermo = false; inizio[attivo] = disegno; passo = 0; riparti += 1; } mira.attiva = false; }

	/* movimento, come nella vetrina in apertura: due numeri da -1 a 1 (--ry, --rx) per l'inclinazione e per le luci */
	let scena: HTMLElement | undefined = $state();
	const mira = { x: 0, y: 0, attiva: false };
	function mouse(e: PointerEvent) {
		if (e.pointerType !== 'mouse' || !scena) return;
		const r = scena.getBoundingClientRect();
		mira.x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
		mira.y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
		mira.attiva = true;
	}
	$effect(() => {
		const el = scena;
		if (!el || !visibile || pocoMovimento()) return;
		let id = 0, rx = 0, ry = 0;
		const t0 = performance.now();
		const giro = (ora: number) => {
			const s = (ora - t0) / 1000;
			const tx = mira.attiva ? mira.x : Math.sin(s * 1.25);
			const ty = mira.attiva ? mira.y : Math.sin(s * 0.85 + 1) * 0.55;
			ry += (tx - ry) * 0.09; rx += (ty - rx) * 0.09;
			el.style.setProperty('--ry', ry.toFixed(3));
			el.style.setProperty('--rx', rx.toFixed(3));
			id = requestAnimationFrame(giro);
		};
		id = requestAnimationFrame(giro);
		return () => cancelAnimationFrame(id);
	});
</script>

<div
	class="pp"
	class:pp--apertura={apertura}
	style="--c:{p.colore};--tc:{p.testo};--n:{prodotti.length}"
	use:sulloSchermo={(v) => (visibile = v)}
	onpointerenter={(e) => { if (e.pointerType === 'mouse') fermo = true; }}
	onpointerleave={lascia}
	role="group"
>
	<span class="pp__luce" aria-hidden="true"></span>
	{#key attivo}
		<div class="pp__scritta" aria-hidden="true"><span>{#each Array(6) as _}{p.nome} ✦ {/each}</span></div>
	{/key}

	<div class="pp__scena" bind:this={scena} onpointermove={mouse} role="presentation">
		{#each prodotti as q, i (q.slug)}
			{#if pronti[i]}
				<a class="pp__gruppo" class:is-on={i === attivo} href={q.href} tabindex={i === attivo ? 0 : -1} aria-label={q.nome}>
					{#each serie(i) as v, k (v.foto)}
						<span class="pp__adesivo" class:is-su={i === attivo && k === disegno} style="--r:{(v.w / v.h).toFixed(3)}">
							<span class="pp__pezzo"><AdesivoLuce voce={v} subito={apertura && i === 0 && k === 0} /></span>
						</span>
					{/each}
				</a>
			{/if}
		{/each}
		{#if serie(attivo).length > 1}
			<span class="pp__quale" aria-hidden="true">
				{#if conNomi}<b>{serie(attivo)[disegno].nome}</b>{/if}
				{#each serie(attivo) as v, k (v.foto)}<i class:is-on={k === disegno}></i>{/each}
			</span>
		{/if}
	</div>

	<div class="pp__testo">
		{#key attivo}
			<div class="pp__entra">
				<span class="pp__conta">0{attivo + 1} <i>/ 0{prodotti.length}</i></span>
				<h3 class="pp__nome">{p.nome}</h3>
				<p class="pp__desc">{p.desc}</p>
				<div class="pp__riga">
					{#if p.prezzo}<span class="pp__da"><small>{aPartireDa}</small><b>{p.prezzo}</b></span>{/if}
					<a class="pp__vai" href={p.href}>{vai} →</a>
				</div>
			</div>
		{/key}
	</div>

	<div class="pp__schede">
		{#each prodotti as q, i (q.slug)}
			<button type="button" class="pp__scheda" class:is-on={i === attivo} style="--c:{q.colore};--durata:{passi(i) * PASSO}ms" aria-pressed={i === attivo} aria-label={q.nome} onclick={() => scegli(i)}>
				<span>{q.nome}</span>
				<i>{#if i === attivo}<b class:pp__corre={!fermo && visibile}></b>{/if}</i>
			</button>
		{/each}
	</div>
</div>

<style>
	.pp { position: relative; isolation: isolate; overflow: hidden; margin-top: 44px; border-radius: 34px; background: var(--navy); color: #fff; text-align: left; display: grid; grid-template-columns: 1.08fr 1fr; grid-template-rows: 1fr auto; height: clamp(520px, 45vw, 620px); }
	.pp__luce { position: absolute; z-index: -2; left: -6%; top: -22%; width: 62%; aspect-ratio: 1; border-radius: 50%; background-color: var(--c); opacity: .5; filter: blur(110px); transition: background-color .8s ease; }
	.pp__scritta { position: absolute; z-index: -1; left: 0; top: 4%; white-space: nowrap; font-family: var(--font-display); font-weight: 800; font-size: clamp(90px, 12.5vw, 190px); line-height: 1; letter-spacing: -0.04em; color: transparent; -webkit-text-stroke: 2px rgba(255,255,255,.13); animation: pp-appare .8s ease both; pointer-events: none; }
	.pp__scritta span { display: inline-block; animation: pp-scorre 38s linear infinite; }

	/* il palco dell'adesivo: container-type size, cosi' ogni sagoma si misura sul palco (alta, larga o tonda) */
	.pp__scena { position: relative; min-width: 0; min-height: 0; container-type: size; --ry: 0; --rx: 0; --al-ombra: 0 34px 38px rgba(0, 0, 0, .5); --al-ombra-vetro: 0 34px 38px rgba(0, 0, 0, .28); }
	.pp__gruppo { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; }
	.pp__gruppo.is-on { pointer-events: auto; }
	.pp__adesivo { grid-area: 1 / 1; width: min(64cqw, calc(68cqh * var(--r))); margin-bottom: 3cqh; opacity: 0; visibility: hidden; transform: scale(.55) rotate(-18deg); transition: opacity .16s ease, transform .2s ease-in, visibility 0s linear .2s; }
	.pp__adesivo.is-su { opacity: 1; visibility: visible; transform: none; transition: opacity .2s ease, transform .6s cubic-bezier(.2, 1.55, .4, 1), visibility 0s; }
	.pp__pezzo { display: block; transform: perspective(900px) rotateZ(-4deg) rotateY(calc(var(--ry) * 24deg)) rotateX(calc(var(--rx) * -13deg)) translateY(calc(var(--rx) * -7px)); will-change: transform; }
	.pp__quale { position: absolute; left: 50%; bottom: 20px; transform: translateX(-50%); display: inline-flex; align-items: center; gap: 7px; padding: 8px 12px; border-radius: 999px; background: rgba(5,5,56,.55); backdrop-filter: blur(6px); white-space: nowrap; }
	.pp__quale b { font-family: var(--font-display); font-weight: 800; font-size: 12.5px; letter-spacing: .01em; margin-right: 4px; }
	.pp__quale i { width: 7px; height: 7px; border-radius: 50%; background: rgba(255,255,255,.3); transition: background-color .2s ease, width .25s ease; }
	.pp__quale i.is-on { width: 20px; background: var(--c); }

	.pp__testo { display: flex; align-items: center; min-width: 0; padding: clamp(24px, 3.4vw, 54px); padding-left: clamp(8px, 1.4vw, 22px); }
	.pp__entra { display: grid; gap: 14px; animation: pp-sale .6s cubic-bezier(.2,.9,.25,1) both; }
	.pp__conta { font-family: var(--font-display); font-weight: 800; font-size: 15px; letter-spacing: .04em; color: var(--c); }
	.pp__conta i { font-style: normal; color: rgba(255,255,255,.45); }
	.pp__nome { font-family: var(--font-display); font-weight: 800; font-size: clamp(38px, 4.9vw, 74px); line-height: .96; letter-spacing: -0.035em; margin: 0; }
	.pp__desc { font-size: clamp(16px, 1.35vw, 19px); line-height: 1.45; color: rgba(255,255,255,.86); max-width: 34ch; margin: 0; }
	.pp__riga { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; margin-top: 8px; }
	.pp__da { display: grid; place-items: center; align-content: center; gap: 2px; width: 118px; aspect-ratio: 1; border-radius: 50%; background: var(--c); color: var(--tc); transform: rotate(-9deg); box-shadow: 0 12px 26px rgba(0,0,0,.3); transition: background-color .5s ease; }
	.pp__da small { font-size: 11.5px; font-weight: 700; letter-spacing: .01em; }
	.pp__da b { font-family: var(--font-display); font-weight: 800; font-size: 32px; letter-spacing: -0.03em; line-height: 1; }
	.pp__vai { background: #fff; color: var(--navy); font-family: var(--font-display); font-weight: 800; font-size: 15px; text-transform: uppercase; text-decoration: none; border-radius: 10px; padding: 16px 22px; transition: transform .15s ease, background-color .2s ease, color .2s ease; }
	.pp__vai:hover { transform: translateY(-2px); background: var(--c); color: var(--tc); }

	.pp__schede { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(var(--n, 4), 1fr); border-top: 1px solid rgba(255,255,255,.14); background: rgba(5,5,56,.5); }
	.pp__scheda { appearance: none; background: none; border: 0; border-right: 1px solid rgba(255,255,255,.1); color: rgba(255,255,255,.55); font: inherit; font-family: var(--font-display); font-weight: 800; font-size: clamp(13px, 1.05vw, 15.5px); letter-spacing: -0.01em; text-align: left; padding: 18px clamp(12px, 1.5vw, 22px) 16px; cursor: pointer; display: grid; gap: 12px; transition: color .2s ease, background-color .2s ease; }
	.pp__scheda:last-child { border-right: 0; }
	.pp__scheda:hover { color: #fff; background: rgba(255,255,255,.05); }
	.pp__scheda.is-on { color: #fff; }
	.pp__scheda:focus-visible { outline: 3px solid var(--c); outline-offset: -3px; }
	.pp__scheda i { display: block; height: 4px; border-radius: 2px; background: rgba(255,255,255,.16); overflow: hidden; }
	.pp__scheda b { display: block; height: 100%; background: var(--c); transform-origin: left; }
	.pp__corre { animation: pp-barra var(--durata) linear both; }

	@keyframes pp-scorre { to { transform: translateX(-50%); } }
	@keyframes pp-appare { from { opacity: 0; } }
	@keyframes pp-sale { from { opacity: 0; transform: translateY(26px); } }
	@keyframes pp-barra { from { transform: scaleX(0); } to { transform: scaleX(1); } }

	@media (max-width: 860px) {
		.pp { grid-template-columns: 1fr; grid-template-rows: auto auto auto; border-radius: 26px; margin-top: 28px; height: auto; }
		.pp__scena { height: 320px; }
		.pp__adesivo { width: min(70cqw, calc(72cqh * var(--r))); }
		.pp__quale { bottom: 6px; }
		.pp__testo { padding: 14px 22px 26px; }
		.pp__da { width: 98px; }
		.pp__da b { font-size: 26px; }
		.pp__schede { grid-template-columns: repeat(2, 1fr); }
		.pp__scheda { border-bottom: 1px solid rgba(255,255,255,.1); padding: 14px 16px 13px; }
		.pp__scheda:nth-child(even) { border-right: 0; }
		.pp__scheda:last-child:nth-child(odd) { grid-column: 1 / -1; border-bottom: 0; }
	}

	/* versione per l'apertura della home: niente riquadro, tutto in colonna sul blu della fascia */
	.pp--apertura { margin-top: 0; height: auto; min-width: 0; overflow: visible; border-radius: 0; background: none; grid-template-columns: 1fr; grid-template-rows: auto auto auto; }
	.pp--apertura .pp__luce { left: 8%; top: -8%; width: 84%; opacity: .6; filter: none; -webkit-mask-image: radial-gradient(closest-side, #000, rgba(0,0,0,.42) 50%, transparent); mask-image: radial-gradient(closest-side, #000, rgba(0,0,0,.42) 50%, transparent); }
	.pp--apertura .pp__scritta { right: 0; top: 19%; overflow: hidden; font-size: clamp(84px, 10.5vw, 158px); -webkit-text-stroke-color: rgba(255,255,255,.2); -webkit-mask-image: linear-gradient(90deg, transparent, #000 16%, #000 84%, transparent); mask-image: linear-gradient(90deg, transparent, #000 16%, #000 84%, transparent); }
	.pp--apertura .pp__scena { aspect-ratio: 1 / .66; }
	.pp--apertura .pp__adesivo { width: min(66cqw, calc(82cqh * var(--r))); margin-bottom: 8cqh; }
	.pp--apertura .pp__quale { bottom: 2px; }
	.pp--apertura .pp__testo { padding: 10px 4px 16px; }
	.pp--apertura .pp__entra { width: 100%; grid-template-columns: 1fr auto; column-gap: 20px; row-gap: 6px; align-items: center; }
	.pp--apertura .pp__conta { grid-column: 1; font-size: 13.5px; }
	.pp--apertura .pp__nome { grid-column: 1; font-size: clamp(27px, 2.75vw, 39px); line-height: 1; }
	.pp--apertura .pp__desc { grid-column: 1; font-size: 15.5px; line-height: 1.4; max-width: 38ch; }
	.pp--apertura .pp__riga { grid-column: 2; grid-row: 1 / span 3; margin-top: 0; flex-direction: column; gap: 12px; }
	.pp--apertura .pp__da { width: 98px; }
	.pp--apertura .pp__da b { font-size: 26px; }
	.pp--apertura .pp__vai { font-size: 12.5px; padding: 11px 14px; border-radius: 9px; white-space: nowrap; }
	.pp--apertura .pp__schede { background: none; border-top: 0; gap: 10px; }
	.pp--apertura .pp__scheda { border: 0; padding: 0 0 4px; font-size: clamp(11.5px, .92vw, 13.5px); line-height: 1.15; gap: 9px; grid-template-rows: 1fr auto; align-items: end; }
	.pp--apertura .pp__scheda:hover { background: none; }
	@media (max-width: 900px) {
		.pp--apertura { margin-top: 18px; }
		.pp--apertura .pp__scena { height: auto; aspect-ratio: 1 / .78; }
		.pp--apertura .pp__scritta { top: 18%; }
		.pp--apertura .pp__entra { grid-template-columns: 1fr; justify-items: center; text-align: center; }
		.pp--apertura .pp__riga { grid-column: 1; grid-row: auto; flex-direction: row; justify-content: center; margin-top: 8px; }
		.pp--apertura .pp__desc { max-width: 32ch; }
		/* sul telefono le schede sono solo le barre, in cima all'adesivo, come nelle storie */
		.pp--apertura .pp__schede { grid-row: 1; grid-template-columns: repeat(var(--n, 4), 1fr); gap: 6px; padding: 0 2px 6px; }
		.pp--apertura .pp__scheda { border: 0; padding: 10px 0; }
		.pp--apertura .pp__scheda span { display: none; }
		.pp--apertura .pp__scheda:last-child:nth-child(odd) { grid-column: auto; }
	}
	@media (prefers-reduced-motion: reduce) {
		.pp__scritta span, .pp__entra, .pp__corre { animation: none; }
		.pp__adesivo, .pp__adesivo.is-su { transition: opacity .3s ease; transform: none; }
		.pp__pezzo { transform: rotateZ(-4deg); }
	}
</style>
