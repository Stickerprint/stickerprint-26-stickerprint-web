<script lang="ts">
	/* Proposta 1, «Fisarmonica»: quattro pannelli a tutta altezza, quello attivo si allarga e racconta il prodotto.
	   Gira da sola finché nessuno la tocca; col mouse si apre il pannello su cui si passa. */
	import { sulloSchermo, pocoMovimento, type ProdottoVetrina } from './tipi';
	let { prodotti, aPartireDa, vai }: { prodotti: ProdottoVetrina[]; aPartireDa: string; vai: string } = $props();

	const DURATA = 4500;
	let attivo = $state(0);
	let fermo = $state(false);
	let visibile = $state(false);
	const gira = $derived(visibile && !fermo);

	$effect(() => {
		if (!gira || pocoMovimento()) return;
		const id = setInterval(() => { attivo = (attivo + 1) % prodotti.length; }, DURATA);
		return () => clearInterval(id);
	});

	/* col dito il primo tocco apre il pannello, il secondo porta alla pagina; col mouse il pannello è già aperto */
	function tocca(e: MouseEvent, i: number) {
		if (attivo !== i) { e.preventDefault(); attivo = i; fermo = true; }
	}
</script>

<div class="pf" class:is-fermo={fermo} use:sulloSchermo={(v) => (visibile = v)} onpointerleave={() => (fermo = false)} role="group" style="--durata:{DURATA}ms">
	{#each prodotti as p, i (p.slug)}
		<a
			class="pf__p"
			class:is-on={attivo === i}
			href={p.href}
			style="--c:{p.colore};--tc:{p.testo}"
			onpointerenter={(e) => { if (e.pointerType === 'mouse') { attivo = i; fermo = true; } }}
			onfocus={() => { attivo = i; fermo = true; }}
			onclick={(e) => tocca(e, i)}
		>
			<span class="pf__foto"><img src={p.foto[0]} alt="" loading="lazy" /></span>
			<span class="pf__velo"></span>
			<span class="pf__n">0{i + 1}</span>
			<span class="pf__chiuso" aria-hidden="true">{p.nome}</span>
			<span class="pf__aperto">
				<span class="pf__nome">{p.nome}</span>
				<span class="pf__desc">{p.desc}</span>
				<span class="pf__riga">
					{#if p.prezzo}<span class="pf__da">{aPartireDa} <b>{p.prezzo}</b></span>{/if}
					<span class="pf__vai">{vai} →</span>
				</span>
			</span>
			{#if attivo === i && gira}<i class="pf__barra"></i>{/if}
		</a>
	{/each}
</div>

<style>
	.pf { display: flex; gap: 12px; height: clamp(440px, 42vw, 580px); margin-top: 44px; text-align: left; }
	.pf__p { position: relative; flex: 1 1 0; min-width: 0; border-radius: 28px; overflow: hidden; isolation: isolate; background: var(--navy); color: #fff; text-decoration: none; transition: flex-grow .7s cubic-bezier(.22,.9,.24,1), box-shadow .3s ease; }
	.pf__p.is-on { flex-grow: 3.6; box-shadow: 0 26px 60px rgba(5,5,56,.28); }
	.pf__p:focus-visible { outline: 3px solid var(--c); outline-offset: 3px; }
	.pf__foto img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; filter: saturate(.75) brightness(.72); transform: scale(1.04); transition: filter .6s ease, transform 1.2s ease; }
	.pf__p.is-on .pf__foto img { filter: none; animation: pf-zoom 10s ease-out forwards; }
	.pf__velo { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(5,5,56,.1) 0%, rgba(5,5,56,.82) 100%); transition: opacity .5s ease; }
	.pf__p.is-on .pf__velo { background: linear-gradient(180deg, rgba(5,5,56,0) 30%, rgba(5,5,56,.94) 100%); }
	.pf__n { position: absolute; top: 18px; left: 18px; background: var(--c); color: var(--tc); font-family: var(--font-display); font-weight: 800; font-size: 13px; letter-spacing: .02em; padding: 6px 11px; border-radius: 999px; }
	.pf__chiuso { position: absolute; left: 50%; bottom: 26px; transform: translateX(-50%) rotate(180deg); writing-mode: vertical-rl; white-space: nowrap; font-family: var(--font-display); font-weight: 800; font-size: clamp(20px, 1.9vw, 28px); letter-spacing: -0.02em; transition: opacity .25s ease; }
	.pf__p.is-on .pf__chiuso { opacity: 0; }
	.pf__aperto { position: absolute; left: 0; bottom: 0; width: clamp(300px, 44vw, 580px); max-width: 100vw; padding: clamp(20px, 2.4vw, 34px); display: grid; gap: 10px; opacity: 0; transform: translateY(22px); transition: opacity .25s ease, transform .4s ease; pointer-events: none; }
	.pf__p.is-on .pf__aperto { opacity: 1; transform: none; transition: opacity .45s ease .28s, transform .6s cubic-bezier(.22,.9,.24,1) .28s; }
	.pf__nome { font-family: var(--font-display); font-weight: 800; font-size: clamp(30px, 3.6vw, 54px); line-height: 1; letter-spacing: -0.03em; }
	.pf__nome::after { content: ""; display: block; width: 76px; height: 6px; border-radius: 3px; background: var(--c); margin-top: 14px; }
	.pf__desc { font-size: clamp(15px, 1.2vw, 17px); line-height: 1.45; color: rgba(255,255,255,.88); max-width: 40ch; }
	.pf__riga { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 6px; }
	.pf__da { display: inline-flex; align-items: baseline; gap: 8px; background: var(--c); color: var(--tc); border-radius: 14px; padding: 10px 16px; font-size: 14px; font-weight: 600; line-height: 1; }
	.pf__da b { font-family: var(--font-display); font-weight: 800; font-size: 24px; letter-spacing: -0.02em; }
	.pf__vai { font-family: var(--font-display); font-weight: 800; font-size: 13.5px; text-transform: uppercase; letter-spacing: .01em; border: 2px solid rgba(255,255,255,.75); border-radius: 999px; padding: 11px 16px; line-height: 1; }
	.pf__barra { position: absolute; left: 0; bottom: 0; width: 100%; height: 5px; background: var(--c); transform-origin: left; animation: pf-barra var(--durata) linear both; }
	@keyframes pf-zoom { from { transform: scale(1.02); } to { transform: scale(1.12); } }
	@keyframes pf-barra { from { transform: scaleX(0); } to { transform: scaleX(1); } }

	@media (max-width: 760px) {
		.pf { flex-direction: column; height: auto; gap: 10px; margin-top: 28px; }
		.pf__p { flex: none; height: 74px; border-radius: 22px; transition: height .55s cubic-bezier(.22,.9,.24,1); }
		.pf__p.is-on { height: 330px; }
		.pf__n { top: 22px; left: 16px; }
		.pf__chiuso { writing-mode: horizontal-tb; transform: translateY(-50%); left: 66px; top: 37px; bottom: auto; font-size: 20px; }
		.pf__aperto { width: 100%; }
	}
	@media (prefers-reduced-motion: reduce) {
		.pf__p, .pf__aperto, .pf__foto img { transition: none; }
		.pf__p.is-on .pf__foto img { animation: none; }
	}
</style>
