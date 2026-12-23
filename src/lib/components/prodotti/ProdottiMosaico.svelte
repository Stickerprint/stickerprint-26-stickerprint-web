<script lang="ts">
	/* Proposta 3, «Mosaico»: quattro riquadri di misura diversa, a tutta foto. Le foto cambiano da sole, a turno;
	   col mouse il riquadro si inclina verso il puntatore e prende il colore del prodotto. */
	import { sulloSchermo, pocoMovimento, type ProdottoVetrina } from './tipi';
	let { prodotti, aPartireDa, vai, forme = {} }: { prodotti: ProdottoVetrina[]; aPartireDa: string; vai: string; forme?: Record<string, 'grande' | 'largo'> } = $props();

	let visibile = $state(false);
	let visto = $state(false);
	let battito = $state(0);
	$effect(() => { if (visibile) visto = true; });
	$effect(() => {
		if (!visibile || pocoMovimento()) return;
		const id = setInterval(() => { battito += 1; }, 900);
		return () => clearInterval(id);
	});
	/* ogni riquadro cambia foto ogni quattro battiti, sfalsato di uno rispetto al vicino: mai tutti insieme */
	const fotoDi = (i: number, n: number) => Math.floor((battito + (prodotti.length - i)) / 4) % n;

	function inclina(e: PointerEvent) {
		if (e.pointerType !== 'mouse') return;
		const el = e.currentTarget as HTMLElement;
		const r = el.getBoundingClientRect();
		const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
		el.style.setProperty('--ry', `${(x - 0.5) * 9}deg`);
		el.style.setProperty('--rx', `${(0.5 - y) * 9}deg`);
		el.style.setProperty('--lx', `${x * 100}%`);
		el.style.setProperty('--ly', `${y * 100}%`);
	}
	function raddrizza(e: PointerEvent) {
		const el = e.currentTarget as HTMLElement;
		el.style.setProperty('--ry', '0deg'); el.style.setProperty('--rx', '0deg');
	}
</script>

<div class="pm" class:is-visto={visto} use:sulloSchermo={(v) => (visibile = v)}>
	{#each prodotti as p, i (p.slug)}
		<a class="pm__t pm__t--{forme[p.slug] ?? 'piccolo'}" href={p.href} style="--c:{p.colore};--tc:{p.testo};--i:{i}" onpointermove={inclina} onpointerleave={raddrizza}>
			<span class="pm__foto">
				{#each p.foto as f, k}
					<img class:is-su={k === fotoDi(i, p.foto.length)} src={f} alt="" loading="lazy" />
				{/each}
			</span>
			<span class="pm__velo"></span>
			<span class="pm__riflesso" aria-hidden="true"></span>
			{#if p.prezzo}<span class="pm__da"><small>{aPartireDa}</small> <b>{p.prezzo}</b></span>{/if}
			<span class="pm__testo">
				<span class="pm__nome">{p.nome}</span>
				<span class="pm__desc">{p.desc}</span>
			</span>
			<span class="pm__vai" aria-hidden="true"><span>{vai}</span> →</span>
		</a>
	{/each}
</div>

<style>
	.pm { display: grid; grid-template-columns: repeat(4, 1fr); grid-auto-rows: clamp(220px, 20.5vw, 290px); gap: 16px; margin-top: 44px; text-align: left; perspective: 1600px; }
	.pm__t { position: relative; isolation: isolate; overflow: hidden; border-radius: 28px; background: var(--navy); color: #fff; text-decoration: none; transform: rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg)); transition: transform .25s ease-out, box-shadow .3s ease, opacity .7s ease; box-shadow: 0 0 0 0 var(--c); opacity: 0; }
	.pm.is-visto .pm__t { opacity: 1; animation: pm-entra .8s cubic-bezier(.2,.9,.25,1) both; animation-delay: calc(var(--i) * 110ms); }
	.pm__t--grande { grid-column: span 2; grid-row: span 2; }
	.pm__t--largo { grid-column: span 2; }
	.pm__t:hover, .pm__t:focus-visible { box-shadow: 0 0 0 5px var(--c), 0 30px 60px rgba(5,5,56,.3); z-index: 2; outline: none; }

	.pm__foto img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transform: scale(1.1); transition: opacity .9s ease, transform 4.5s ease-out; }
	.pm__foto img.is-su { opacity: 1; transform: scale(1.01); }
	.pm__t:hover .pm__foto img.is-su { transform: scale(1.07); transition: opacity .9s ease, transform .6s ease; }
	.pm__velo { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(5,5,56,0) 38%, rgba(5,5,56,.9) 100%); }
	.pm__riflesso { position: absolute; inset: 0; background: radial-gradient(circle at var(--lx, 50%) var(--ly, 50%), rgba(255,255,255,.22), rgba(255,255,255,0) 45%); opacity: 0; transition: opacity .3s ease; mix-blend-mode: soft-light; }
	.pm__t:hover .pm__riflesso { opacity: 1; }

	.pm__da { position: absolute; top: 16px; right: 16px; display: inline-flex; align-items: baseline; gap: 6px; background: var(--c); color: var(--tc); border-radius: 14px; padding: 9px 14px; line-height: 1; transform: rotate(4deg); box-shadow: 0 10px 22px rgba(0,0,0,.28); transition: transform .3s cubic-bezier(.3,1.6,.5,1); }
	.pm__t:hover .pm__da { transform: rotate(-3deg) scale(1.08); }
	.pm__da small { font-size: 12px; font-weight: 700; }
	.pm__da b { font-family: var(--font-display); font-weight: 800; font-size: 20px; letter-spacing: -0.02em; }
	.pm__t--grande .pm__da { top: 22px; right: 22px; padding: 12px 18px; }
	.pm__t--grande .pm__da b { font-size: 28px; }

	.pm__testo { position: absolute; left: 0; right: 0; bottom: 0; padding: 20px 22px; display: grid; gap: 6px; transition: transform .35s ease; }
	.pm__nome { justify-self: start; font-family: var(--font-display); font-weight: 800; font-size: clamp(19px, 1.75vw, 25px); line-height: 1.05; letter-spacing: -0.025em; padding-bottom: 6px; background: linear-gradient(var(--c), var(--c)) left bottom / 44px 4px no-repeat; transition: background-size .35s ease; }
	.pm__t:hover .pm__nome { background-size: 100% 4px; }
	.pm__desc { font-size: 14px; line-height: 1.4; color: rgba(255,255,255,.86); max-width: 38ch; }
	.pm__t--piccolo .pm__desc { max-height: 0; opacity: 0; overflow: hidden; transition: max-height .35s ease, opacity .3s ease; }
	.pm__t--piccolo:hover .pm__desc, .pm__t--piccolo:focus-visible .pm__desc { max-height: 4.4em; opacity: 1; }
	.pm__t--grande .pm__testo { padding: 30px 32px; gap: 10px; }
	.pm__t--grande .pm__nome { font-size: clamp(30px, 3.6vw, 54px); line-height: .98; letter-spacing: -0.035em; padding-bottom: 12px; background-size: 76px 6px; }
	.pm__t--grande:hover .pm__nome { background-size: 100% 6px; }
	.pm__t--grande .pm__desc { font-size: clamp(15px, 1.25vw, 18px); }
	.pm__t--largo .pm__nome { font-size: clamp(24px, 2.4vw, 34px); }

	.pm__vai { position: absolute; left: 22px; top: 18px; display: inline-flex; align-items: center; gap: 8px; background: #fff; color: var(--navy); font-family: var(--font-display); font-weight: 800; font-size: 12.5px; text-transform: uppercase; border-radius: 999px; padding: 9px 14px; line-height: 1; opacity: 0; transform: translateY(-8px); transition: opacity .25s ease, transform .3s ease; }
	.pm__t:hover .pm__vai, .pm__t:focus-visible .pm__vai { opacity: 1; transform: none; }
	.pm__t--grande .pm__vai { left: 32px; top: 24px; }

	@keyframes pm-entra { from { opacity: 0; transform: translateY(46px) scale(.93); } }

	@media (max-width: 860px) {
		.pm { grid-template-columns: repeat(2, 1fr); grid-auto-rows: 190px; gap: 12px; margin-top: 28px; }
		.pm__t { border-radius: 22px; }
		.pm__t--grande { grid-row: span 1; grid-column: span 2; height: 300px; }
		.pm { grid-auto-rows: auto; }
		.pm__t--largo { height: 210px; }
		.pm__t--piccolo { height: 210px; }
		.pm__t--grande .pm__testo { padding: 22px; }
		.pm__testo { padding: 16px; }
		.pm__da { top: 12px; right: 12px; padding: 8px 11px; }
		.pm__da small { display: none; }
		.pm__t--grande .pm__da small, .pm__t--largo .pm__da small { display: inline; }
		.pm__vai { display: none; }
	}
	@media (prefers-reduced-motion: reduce) {
		.pm__t, .pm.is-visto .pm__t { animation: none; transform: none; }
		.pm__foto img { transition: opacity .4s ease; transform: none; }
	}
</style>
