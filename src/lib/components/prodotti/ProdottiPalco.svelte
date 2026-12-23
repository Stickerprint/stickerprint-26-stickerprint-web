<script lang="ts">
	/* Proposta 2, «Palco»: un prodotto alla volta a tutta larghezza, con tre foto impilate come adesivi,
	   il nome che scorre enorme sullo sfondo e il colore della fascia che cambia col prodotto.
	   Le schede in basso fanno da indice e da barra del tempo. */
	import { sulloSchermo, pocoMovimento, type ProdottoVetrina } from './tipi';
	let { prodotti, aPartireDa, vai }: { prodotti: ProdottoVetrina[]; aPartireDa: string; vai: string } = $props();

	const DURATA = 5200;
	let attivo = $state(0);
	let fermo = $state(false);
	let visibile = $state(false);
	const gira = $derived(visibile && !fermo);
	const p = $derived(prodotti[attivo]);

	$effect(() => {
		if (!gira || pocoMovimento()) return;
		const id = setInterval(() => { attivo = (attivo + 1) % prodotti.length; }, DURATA);
		return () => clearInterval(id);
	});
</script>

<div
	class="pp"
	style="--c:{p.colore};--tc:{p.testo};--durata:{DURATA}ms"
	use:sulloSchermo={(v) => (visibile = v)}
	onpointerenter={(e) => { if (e.pointerType === 'mouse') fermo = true; }}
	onpointerleave={() => (fermo = false)}
	role="group"
>
	<span class="pp__luce" aria-hidden="true"></span>
	{#key attivo}
		<div class="pp__scritta" aria-hidden="true"><span>{#each Array(6) as _}{p.nome} ✦ {/each}</span></div>
	{/key}

	<div class="pp__foto">
		{#each prodotti as q, i (q.slug)}
			<a class="pp__pila" class:is-on={i === attivo} href={q.href} tabindex={i === attivo ? 0 : -1} aria-label={q.nome}>
				{#each q.foto.slice(0, 3) as f, k}
					<img class="pp__f pp__f--{k}" src={f} alt="" loading="lazy" />
				{/each}
			</a>
		{/each}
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
			<button type="button" class="pp__scheda" class:is-on={i === attivo} style="--c:{q.colore}" aria-pressed={i === attivo} onclick={() => { attivo = i; fermo = true; }}>
				<span>{q.nome}</span>
				<i>{#if i === attivo}<b class:pp__corre={gira}></b>{/if}</i>
			</button>
		{/each}
	</div>
</div>

<style>
	.pp { position: relative; isolation: isolate; overflow: hidden; margin-top: 44px; border-radius: 34px; background: var(--navy); color: #fff; text-align: left; display: grid; grid-template-columns: 1.08fr 1fr; grid-template-rows: 1fr auto; min-height: clamp(500px, 44vw, 610px); }
	.pp__luce { position: absolute; z-index: -2; left: -12%; top: -30%; width: 70%; aspect-ratio: 1; border-radius: 50%; background-color: var(--c); opacity: .5; filter: blur(110px); transition: background-color .8s ease; }
	.pp__scritta { position: absolute; z-index: -1; left: 0; top: 4%; white-space: nowrap; font-family: var(--font-display); font-weight: 800; font-size: clamp(90px, 12.5vw, 190px); line-height: 1; letter-spacing: -0.04em; color: transparent; -webkit-text-stroke: 2px rgba(255,255,255,.13); animation: pp-appare .8s ease both; pointer-events: none; }
	.pp__scritta span { display: inline-block; animation: pp-scorre 38s linear infinite; }

	.pp__foto { position: relative; min-height: 300px; }
	.pp__pila { position: absolute; inset: 0; pointer-events: none; }
	.pp__pila.is-on { pointer-events: auto; }
	.pp__f { position: absolute; object-fit: cover; border: 7px solid #fff; border-radius: 26px; box-shadow: 0 26px 50px rgba(0,0,0,.42); opacity: 0; transition: opacity .45s ease, transform .8s cubic-bezier(.2,.9,.25,1.05); }
	.pp__f--0 { z-index: 3; left: 15%; top: 15%; width: 62%; aspect-ratio: 4 / 3; transform: translate(-60px, 40px) rotate(-12deg) scale(.86); }
	.pp__f--1 { z-index: 2; right: 3%; top: 7%; width: 34%; aspect-ratio: 1; transform: translate(70px, -30px) rotate(20deg) scale(.8); }
	.pp__f--2 { z-index: 4; left: 4%; bottom: 7%; width: 30%; aspect-ratio: 1; transform: translate(-50px, 60px) rotate(-22deg) scale(.8); }
	.pp__pila.is-on .pp__f { opacity: 1; }
	.pp__pila.is-on .pp__f--0 { transform: rotate(-3deg); transition-delay: .05s; }
	.pp__pila.is-on .pp__f--1 { transform: rotate(8deg); transition-delay: .18s; }
	.pp__pila.is-on .pp__f--2 { transform: rotate(-9deg); transition-delay: .3s; }
	.pp__pila.is-on:hover .pp__f--0 { transform: rotate(-1deg) scale(1.03); transition-delay: 0s; }
	.pp__pila.is-on:hover .pp__f--1 { transform: translate(10px, -8px) rotate(12deg); transition-delay: 0s; }
	.pp__pila.is-on:hover .pp__f--2 { transform: translate(-10px, 8px) rotate(-13deg); transition-delay: 0s; }

	.pp__testo { display: flex; align-items: center; padding: clamp(24px, 3.4vw, 54px); padding-left: clamp(8px, 1.4vw, 22px); }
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

	.pp__schede { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(4, 1fr); border-top: 1px solid rgba(255,255,255,.14); background: rgba(5,5,56,.5); }
	.pp__scheda { appearance: none; background: none; border: 0; border-right: 1px solid rgba(255,255,255,.1); color: rgba(255,255,255,.55); font: inherit; font-family: var(--font-display); font-weight: 800; font-size: clamp(13px, 1.15vw, 16px); letter-spacing: -0.01em; text-align: left; padding: 18px clamp(14px, 1.8vw, 26px) 16px; cursor: pointer; display: grid; gap: 12px; transition: color .2s ease, background-color .2s ease; }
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
		.pp { grid-template-columns: 1fr; grid-template-rows: auto auto auto; border-radius: 26px; margin-top: 28px; min-height: 0; }
		.pp__foto { height: 290px; min-height: 0; }
		.pp__f { border-width: 5px; border-radius: 20px; }
		.pp__testo { padding: 6px 22px 26px; }
		.pp__da { width: 98px; }
		.pp__da b { font-size: 26px; }
		.pp__schede { grid-template-columns: repeat(2, 1fr); }
		.pp__scheda:nth-child(2) { border-right: 0; }
		.pp__scheda:nth-child(-n + 2) { border-bottom: 1px solid rgba(255,255,255,.1); }
	}
	@media (prefers-reduced-motion: reduce) {
		.pp__scritta span, .pp__entra, .pp__corre { animation: none; }
		.pp__f { transition: opacity .3s ease; }
	}
</style>
