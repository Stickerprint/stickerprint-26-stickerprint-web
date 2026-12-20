<script lang="ts">
	/**
	 * Pagina /campioni, sotto la vetrina: fascia bianca con la griglia degli adesivi del kit (gli stessi di `vociKit`,
	 * con le stesse luci di `AdesivoLuce`) e, sotto ognuno, chi e' e come l'abbiamo fatto (testi in
	 * `pagine.campioni.adesivi`), cosi' chi apre la bustina sa cosa ha in mano.
	 * Ogni riquadro dondola piano per conto suo e segue il mouse quando ci passa sopra: un solo ciclo
	 * requestAnimationFrame per tutta la griglia, fermo quando nessun riquadro e' sullo schermo e con «meno animazioni».
	 * Foto e maschere si chiedono solo quando il riquadro si avvicina allo schermo.
	 */
	import { onMount } from 'svelte';
	import AdesivoLuce from './AdesivoLuce.svelte';
	import { vociKit } from '$lib/vetrina-adesivi';
	import { usaLingua } from '$lib/traduzioni';
	const { t, path } = usaLingua();
	const VOCI = vociKit(t, path);
	const due = (n: number) => String(n).padStart(2, '0');

	let pronte = $state(VOCI.map(() => false));
	type Stato = { el: HTMLElement; vista: boolean; mouse: boolean; mx: number; my: number; rx: number; ry: number };
	const carte: (Stato | undefined)[] = [];
	let calmo = false, giro = 0, t0 = 0;

	function passo(ora: number) {
		const s = (ora - t0) / 1000;
		let vive = 0;
		carte.forEach((c, n) => {
			if (!c || !c.vista) return;
			vive++;
			const tx = c.mouse ? c.mx : Math.sin(s * 0.9 + n * 0.8) * 0.8;
			const ty = c.mouse ? c.my : Math.sin(s * 0.6 + 1 + n * 0.5) * 0.45;
			c.ry += (tx - c.ry) * 0.09; c.rx += (ty - c.rx) * 0.09;
			c.el.style.setProperty('--ry', c.ry.toFixed(3));
			c.el.style.setProperty('--rx', c.rx.toFixed(3));
		});
		giro = vive ? requestAnimationFrame(passo) : 0;
	}
	const avvia = () => { if (!giro && !calmo && typeof requestAnimationFrame !== 'undefined') { if (!t0) t0 = performance.now(); giro = requestAnimationFrame(passo); } };

	function carta(el: HTMLElement, n: number) {
		const c: Stato = { el, vista: false, mouse: false, mx: 0, my: 0, rx: -0.2, ry: 0.35 };
		carte[n] = c;
		const visto = (si: boolean) => { c.vista = si; if (si) { pronte[n] = true; avvia(); } };
		const occhio = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((es) => visto(es.some((e) => e.isIntersecting)), { rootMargin: '240px 0px' });
		if (occhio) occhio.observe(el); else visto(true);
		const muovi = (e: PointerEvent) => {
			if (e.pointerType !== 'mouse') return;
			const r = el.getBoundingClientRect();
			c.mx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
			c.my = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
			c.mouse = true;
		};
		const via = () => { c.mouse = false; };
		el.addEventListener('pointermove', muovi);
		el.addEventListener('pointerleave', via);
		return { destroy() { occhio?.disconnect(); el.removeEventListener('pointermove', muovi); el.removeEventListener('pointerleave', via); carte[n] = undefined; } };
	}
	onMount(() => {
		calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (calmo && giro) { cancelAnimationFrame(giro); giro = 0; }
		return () => { if (giro) cancelAnimationFrame(giro); giro = 0; };
	});
</script>

<section class="kg">
	<div class="container">
		<header class="kg__testa">
			<h2>{@html t('pagine.campioni.grigliaTitolo')}</h2>
			<p class="lead">{t('pagine.campioni.grigliaTesto')}</p>
		</header>
		<ul class="kg__griglia">
			{#each VOCI as m, n (m.id)}
				<li class="kg__carta" use:carta={n}>
					<a class="kg__palco" href={m.href} aria-label="{t('pagine.campioni.grigliaVai')}: {m.nome}" tabindex="-1">
						{#if pronte[n]}
							<div class="kg__pezzo" style="--r:{(m.w / m.h).toFixed(3)}"><AdesivoLuce voce={m} /></div>
						{/if}
					</a>
					<p class="kg__chi"><b>{due(n + 1)}</b>{t(`pagine.campioni.adesivi.${m.id}.chi`)}</p>
					<h3>{m.nome}</h3>
					<p class="kg__come">{t(`pagine.campioni.adesivi.${m.id}.testo`)}</p>
					<a class="kg__vai" href={m.href}>{t('pagine.campioni.grigliaVai')}<span class="kg__letto">: {m.nome}</span> <span aria-hidden="true">→</span></a>
				</li>
			{/each}
		</ul>
	</div>
</section>

<style>
	.kg { background: #fff; padding-block: clamp(44px, 6vw, 92px); }
	.kg__testa { max-width: 780px; margin: 0 auto clamp(28px, 4vw, 52px); text-align: center; }
	.kg__testa h2 { font-size: clamp(30px, 3.8vw, 50px); line-height: 1.12; }
	.kg__testa .lead { margin: 18px auto 0; }

	.kg__griglia { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: clamp(28px, 3vw, 44px) clamp(18px, 2vw, 28px); }
	.kg__carta { --ry: 0.35; --rx: -0.2; display: flex; flex-direction: column; min-width: 0; }
	/* il riquadro e' sul blu scuro della vetrina, cosi' anche gli adesivi bianchi e il trasparente si leggono */
	.kg__palco { display: grid; place-items: center; aspect-ratio: 4 / 3; container-type: size; border-radius: var(--radius); overflow: hidden; background: radial-gradient(58% 60% at 50% 44%, rgba(72, 150, 255, 0.6), rgba(14, 139, 255, 0.2) 56%, rgba(14, 139, 255, 0) 82%), var(--navy); }
	/* l'adesivo sta in un rettangolo 72% × 70% del riquadro, qualunque sia la sua sagoma (--r = larghezza / altezza) */
	.kg__pezzo { --al-ombra: 0 3cqh 4.5cqh rgba(0, 0, 0, 0.5); --al-ombra-vetro: 0 3cqh 4.5cqh rgba(0, 0, 0, 0.28); width: min(72cqw, calc(70cqh * var(--r))); transform: perspective(700px) rotateZ(-3deg) rotateY(calc(var(--ry) * 20deg)) rotateX(calc(var(--rx) * -11deg)); will-change: transform; transition: scale 0.35s cubic-bezier(0.2, 0.8, 0.2, 1); }
	.kg__palco:hover .kg__pezzo { scale: 1.05; }

	.kg__chi { display: flex; align-items: baseline; gap: 10px; margin: 18px 0 0; font-size: 13px; font-weight: 700; letter-spacing: 0.02em; color: var(--muted); }
	.kg__chi b { font-family: var(--font-display); font-weight: 800; font-size: 13px; color: var(--blue); font-variant-numeric: tabular-nums; }
	.kg__carta h3 { margin: 4px 0 0; font-family: var(--font-display); font-weight: 800; font-size: clamp(22px, 1.9vw, 26px); letter-spacing: -0.02em; line-height: 1.15; color: var(--ink); }
	.kg__come { margin: 10px 0 0; font-size: 15px; line-height: 1.55; color: var(--ink-soft); }
	.kg__vai { margin-top: auto; padding-top: 14px; align-self: flex-start; font-weight: 700; font-size: 14.5px; color: var(--ink); text-decoration: none; }
	.kg__vai:hover { text-decoration: underline; }
	/* le righe di ogni carta (riquadro, disegno, materiale, descrizione, link) si allineano con quelle delle carte accanto */
	@supports (grid-template-rows: subgrid) {
		.kg__carta { display: grid; grid-template-rows: subgrid; grid-row: span 5; row-gap: 0; align-content: start; }
		.kg__vai { margin-top: 0; }
		.kg__chi { align-self: end; }
	}
	.kg__letto { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

	@media (max-width: 1100px) { .kg__griglia { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
	@media (max-width: 620px) {
		.kg__griglia { grid-template-columns: minmax(0, 1fr); gap: 34px; }
		.kg__palco { aspect-ratio: 16 / 10; }
		.kg__testa { text-align: left; }
		.kg__testa .lead { margin-inline: 0; }
	}
	@media (prefers-reduced-motion: reduce) { .kg__pezzo { transition: none; } }
</style>
