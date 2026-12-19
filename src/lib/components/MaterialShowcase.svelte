<script lang="ts">
	/**
	 * Vetrina nell'apertura della home: lo STESSO adesivo (il nostro logo, foto dei campioni) sui sei materiali,
	 * piu' il rilievo e il resinato. L'adesivo si muove in 3D (da solo, o seguendo il mouse) e la luce scorre
	 * sopra: ogni voce ha i suoi strati di luce, fatti di sfumature CSS ritagliate sulla foto o sulle maschere
	 * `luce-*.webp`. Come nelle prove di stampa, l'effetto del materiale si vede su tutte le lettere, anche sotto
	 * l'inchiostro blu (maschera `luce-lettere`); sul nero no. Le lettere «PRINT» (`luce-stampa`) sono materiale nudo.
	 * Un solo ciclo requestAnimationFrame scrive due numeri, --ry e --rx (da -1 a 1), e il CSS fa il resto.
	 * Si cambia voce ogni 4 secondi finche' e' sullo schermo; ci si ferma col mouse sopra, col fuoco da
	 * tastiera e col tasto pausa. Con «meno animazioni» niente movimento. Stili nel componente.
	 * Con `serie="kit"` (pagina /campioni) gli adesivi sono quelli del kit campioni, uno per materiale: le foto
	 * `kit-*.webp` nascono dai file di stampa del kit (grafica composta sul materiale, `-luce` = dove il materiale
	 * si vede attraverso l'inchiostro, `-nudo` = dove e' nudo, `kit-rilievo-sx/dx` = le due mappe di luce del rilievo).
	 * La sagoma e' quella del taglio vero, non della stampa (oro: la linea di taglio del file; pallone: 66 mm su 70 stampati).
	 * Argento e oro hanno lo strato `specchio` sul materiale nudo (in home e nel kit); nel kit il resinato ha l'ombra della cupola.
	 */
	import { onMount } from 'svelte';
	import { usaLingua } from '$lib/traduzioni';
	const { t, path } = usaLingua();
	let { serie = 'logo' }: { serie?: 'logo' | 'kit' } = $props();

	const C = '/images/campioni/';
	type Luce = 'lucido' | 'vetro' | 'olo' | 'olo-inchiostro' | 'metallo' | 'specchio' | 'brillantini' | 'rilievo-sx' | 'rilievo-dx' | 'vernice' | 'resina' | 'resina-ombra';
	/* `larga`: larghezza dell'adesivo in % del palco (74 se manca), per le sagome alte o strette del kit */
	type Voce = { id: string; foto: string; w: number; h: number; larga?: number; mini: string; luci: [Luce, string?][]; nome: string; alt: string; href: string };
	const vinile = (id: string, foto: string, mini: string, luci: Voce['luci']): Voce => {
		const nome = t(`configuratore.opzioni.materiali.${id}.label`);
		return { id, foto, w: 1009, h: 799, mini: `/images/estimator/${mini}.webp`, luci, nome, alt: t('home.materiali.alt', { materiale: nome.toLowerCase() }), href: `${path('/adesivi-personalizzati')}?materiale=${id}` };
	};
	/* strato di luce + maschera: senza maschera vale la foto stessa (tutto l'adesivo); per il rilievo la «maschera» e' la mappa di luce */
	const LOGO = (): Voce[] => [
		vinile('bianco', 'camp1', 'white', [['lucido']]),
		vinile('olografico', 'camp6', 'olo', [['olo-inchiostro', 'luce-lettere'], ['olo', 'luce-stampa'], ['metallo', 'luce-lettere']]),
		vinile('glitterato', 'camp3', 'glitter', [['brillantini', 'luce-lettere']]),
		/* trasparente: foto in simil trasparenza (camp2-vetro: fondo dell'adesivo grigio molto scuro, il bianco di PRINT non c'e' e li' si vede il blu della pagina); il riflesso tiene la sagoma piena di camp2 */
		vinile('trasparente', 'camp2-vetro', 'transparent', [['vetro', 'camp2']]),
		vinile('argento', 'camp4', 'silver', [['specchio', 'luce-stampa'], ['metallo', 'luce-lettere']]),
		vinile('oro', 'camp5-oro', 'gold', [['specchio', 'luce-stampa'], ['metallo', 'luce-lettere']]),
		{ id: 'rilievo', foto: 'camp12', w: 1009, h: 799, mini: `${C}luce-rilievo-mini.webp`, luci: [['rilievo-sx', 'luce-rilievo-sx'], ['rilievo-dx', 'luce-rilievo-dx'], ['vernice', 'luce-lettere']], nome: t('home.materiali.extra.rilievo.nome'), alt: t('home.materiali.extra.rilievo.alt'), href: path('/adesivi-rilievo') },
		{ id: 'resinato', foto: 'camp7-720', w: 720, h: 715, mini: '/images/estimator/res/round_res.webp', luci: [['resina']], nome: t('home.materiali.extra.resinato.nome'), alt: t('home.materiali.extra.resinato.alt'), href: path('/adesivi-resinati') }
	];
	/* gli adesivi del kit campioni, nell'ordine della bustina */
	const kit = (id: string, w: number, h: number, larga: number, mini: string, luci: Voce['luci']): Voce => ({ ...vinile(id, `kit-${id}`, mini, luci), w, h, larga });
	const KIT = (): Voce[] => [
		kit('glitterato', 727, 900, 47, 'glitter', [['brillantini', 'kit-glitterato-luce']]),
		kit('olografico', 516, 900, 35, 'olo', [['olo-inchiostro', 'kit-olografico-luce'], ['olo', 'kit-olografico-nudo'], ['metallo', 'kit-olografico-luce']]),
		{ id: 'resinato', foto: 'kit-resinato', w: 720, h: 720, mini: '/images/estimator/res/round_res.webp', luci: [['resina-ombra'], ['resina']], nome: t('home.materiali.extra.resinato.nome'), alt: t('home.materiali.extra.resinato.alt'), href: path('/adesivi-resinati') },
		{ id: 'rilievo', foto: 'kit-rilievo', w: 899, h: 900, larga: 56, mini: `${C}luce-rilievo-mini.webp`, luci: [['rilievo-sx', 'kit-rilievo-sx'], ['rilievo-dx', 'kit-rilievo-dx'], ['vernice', 'kit-rilievo-luce']], nome: t('home.materiali.extra.rilievo.nome'), alt: t('home.materiali.extra.rilievo.alt'), href: path('/adesivi-rilievo') },
		kit('argento', 900, 328, 80, 'silver', [['specchio', 'kit-argento-nudo'], ['metallo', 'kit-argento-luce']]),
		kit('oro', 900, 720, 64, 'gold', [['specchio', 'kit-oro-nudo'], ['metallo', 'kit-oro-luce']]),
		kit('trasparente', 786, 900, 50, 'transparent', [['vetro', 'kit-trasparente-luce']])
	];
	// svelte-ignore state_referenced_locally
	const VOCI: Voce[] = serie === 'kit' ? KIT() : LOGO();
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
						<div class="mv__pezzo" style="aspect-ratio:{m.w}/{m.h}">
							<img class="mv__adesivo" src="{C}{m.foto}.webp" alt={m.alt} width={m.w} height={m.h} loading={n === 0 ? 'eager' : 'lazy'} fetchpriority={n === 0 ? 'high' : undefined} decoding="async" />
							{#each m.luci as [luce, maschera] (luce)}
								<span class="mv__luce mv__luce--{luce}" style="--m:url({C}{maschera ?? m.foto}.webp)" aria-hidden="true"></span>
							{/each}
						</div>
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
	.mv__adesivo { display: block; width: 100%; height: 100%; filter: drop-shadow(0 24px 30px rgba(0, 0, 0, 0.5)); }

	/* strati di luce: stanno sopra la foto, ritagliati sulla maschera --m, e scorrono con l'inclinazione */
	.mv__luce { position: absolute; inset: 0; pointer-events: none; -webkit-mask: var(--m) center / 100% 100% no-repeat; mask: var(--m) center / 100% 100% no-repeat; background-repeat: no-repeat; }
	/* laminazione lucida: una riga di luce che attraversa tutto l'adesivo */
	.mv__luce--lucido { background-image: linear-gradient(105deg, transparent 34%, rgba(11, 11, 59, 0.1) 41%, rgba(255, 255, 255, 0.5) 48%, rgba(255, 255, 255, 0.12) 54%, transparent 62%); background-size: 280% 100%; background-position: calc(50% - var(--ry) * 60%) 0; }
	/* trasparente: riflesso da vetro, piu' largo e piu' netto */
	.mv__luce--vetro { background-image: linear-gradient(105deg, transparent 26%, rgba(255, 255, 255, 0.34) 38%, rgba(255, 255, 255, 0.05) 44%, transparent 50%, rgba(255, 255, 255, 0.5) 58%, rgba(255, 255, 255, 0.06) 63%, transparent 72%); background-size: 280% 100%; background-position: calc(50% - var(--ry) * 60%) 0; mix-blend-mode: screen; }
	/* olografico: l'arcobaleno cambia colore con l'angolo (prende tinta e saturazione, la luce resta della foto) */
	.mv__luce--olo, .mv__luce--olo-inchiostro { background-image: linear-gradient(112deg, hsl(320 95% 62%), hsl(265 95% 66%), hsl(200 95% 60%), hsl(160 90% 55%), hsl(70 95% 58%), hsl(30 98% 60%), hsl(340 95% 62%), hsl(265 95% 66%), hsl(200 95% 60%), hsl(160 90% 55%), hsl(70 95% 58%), hsl(30 98% 60%), hsl(320 95% 62%)); background-size: 320% 320%; background-position: calc(50% + var(--ry) * 50%) calc(50% + var(--rx) * 40%); mix-blend-mode: color; opacity: 0.92; }
	/* sotto l'inchiostro l'arcobaleno si vede meno: tinge il blu senza cancellarlo */
	.mv__luce--olo-inchiostro { opacity: 0.5; }
	/* cromo (argento, oro) e lampo sull'olografico: bande chiare e scure che scorrono, come su uno specchio */
	.mv__luce--metallo { background-image: linear-gradient(104deg, transparent 18%, rgba(0, 0, 0, 0.45) 30%, rgba(255, 255, 255, 0.95) 43%, rgba(255, 255, 255, 0.25) 49%, rgba(0, 0, 0, 0.4) 57%, rgba(255, 255, 255, 0.7) 67%, transparent 80%); background-size: 300% 100%; background-position: calc(50% - var(--ry) * 62%) 0; mix-blend-mode: overlay; }
	.mv__scena--olografico .mv__luce--metallo { opacity: 0.55; }
	/* specchio (argento e oro, sul materiale nudo: le lettere «PRINT» in home, le maschere `-nudo` nel kit): il riflesso di una stanza, con stacchi netti fra chiaro e scuro che scorrono; sopra, cielo chiaro in alto e pavimento scuro in basso */
	.mv__luce--specchio { --cielo: linear-gradient(180deg, rgba(255, 255, 255, 0.4), rgba(255, 255, 255, 0) 42%, rgba(8, 14, 30, 0) 58%, rgba(8, 14, 30, 0.3)); background-size: 100% 100%, 340% 100%; background-position: 0 0, calc(50% - var(--ry) * 72% + var(--rx) * 14%) 0; }
	.mv__scena--argento .mv__luce--specchio { background-image: var(--cielo), linear-gradient(102deg, #cfd7e0 0%, #f9fbfd 8%, #9aa6b3 15%, #333b46 20.5%, #1a2028 22.5%, #6f7a87 25%, #dfe6ed 35%, #fff 44%, #eef2f6 50%, #b9c3ce 55%, #5a6470 61%, #262d37 63%, #8f9aa7 66%, #eef2f6 76%, #fff 83%, #a8b2be 92%, #d6dde5 100%); }
	.mv__scena--oro .mv__luce--specchio { background-image: var(--cielo), linear-gradient(102deg, #e6cf8e 0%, #fff9e0 8%, #cfae62 15%, #7a5f25 20.5%, #5b4418 22.5%, #b3924a 25%, #f1dfa6 35%, #fffdf0 44%, #f7ebc2 50%, #dcc27e 55%, #99793a 61%, #664e1c 63%, #bf9f57 66%, #f6e8b6 76%, #fffdf0 83%, #d2b46c 92%, #ead79c 100%); }
	.mv__scena--argento .mv__luce--metallo, .mv__scena--oro .mv__luce--metallo { opacity: 0.8; }
	/* brillantini: due tasselli di granelli che scorrono in versi opposti; si accende solo dove coincidono, quindi sfarfalla */
	.mv__luce--brillantini { background-image: url(/images/campioni/luce-brillantini-a.webp), url(/images/campioni/luce-brillantini-b.webp); background-repeat: repeat; background-size: 176px 176px, 214px 214px; background-position: calc(var(--ry) * 44px) calc(var(--rx) * 30px), calc(var(--ry) * -36px) calc(var(--rx) * -24px); background-blend-mode: multiply; mix-blend-mode: screen; filter: brightness(2.6) contrast(1.25); }
	/* rilievo: due mappe di luce (da sinistra e da destra) che si danno il cambio, piu' il lucido della vernice sulle lettere */
	.mv__luce--rilievo-sx, .mv__luce--rilievo-dx { -webkit-mask: none; mask: none; background-size: 100% 100%; }
	.mv__luce--rilievo-sx { background-image: var(--m); opacity: clamp(0, calc(0.55 - var(--ry) * 1.1), 1); }
	.mv__luce--rilievo-dx { background-image: var(--m); opacity: clamp(0, calc(0.55 + var(--ry) * 1.1), 1); }
	.mv__luce--vernice { background-image: linear-gradient(105deg, transparent 36%, rgba(255, 255, 255, 0.75) 47%, rgba(255, 255, 255, 0.18) 53%, transparent 60%); background-size: 280% 100%; background-position: calc(50% - var(--ry) * 62%) 0; mix-blend-mode: soft-light; }
	/* resinato: il riflesso della cupola si sposta, un filo di luce corre sul bordo e una macchia chiara dalla parte opposta */
	.mv__luce--resina { background-image:
		radial-gradient(34% 22% at calc(34% - var(--ry) * 24%) calc(22% + var(--rx) * 12%), rgba(255, 255, 255, 0.85), rgba(255, 255, 255, 0.2) 55%, transparent 74%),
		radial-gradient(70% 70% at calc(50% - var(--ry) * 16%) calc(50% + var(--rx) * 10%), transparent 78%, rgba(255, 255, 255, 0.4) 91%, transparent 99%),
		radial-gradient(46% 34% at calc(66% - var(--ry) * 20%) calc(78% + var(--rx) * 8%), rgba(120, 190, 255, 0.34), transparent 72%);
		mix-blend-mode: screen; }
	/* kit, resinato chiaro: su un adesivo bianco i riflessi non si leggono, lo spessore lo dice l'ombra della cupola, dalla parte opposta alla luce */
	.mv__luce--resina-ombra { background-image:
		radial-gradient(52% 44% at calc(70% - var(--ry) * 22%) calc(76% + var(--rx) * 12%), rgba(14, 22, 70, 0.3), rgba(14, 22, 70, 0.1) 55%, transparent 78%),
		radial-gradient(71% 71% at calc(50% + var(--ry) * 5%) calc(50% - var(--rx) * 4%), transparent 80%, rgba(14, 22, 70, 0.26) 97%);
		mix-blend-mode: multiply; }

	/* la «pelle» del nome: gli stessi toni delle texture del motore (material-texture.ts) */
	.mv__scena--bianco { --pelle: linear-gradient(180deg, #fff, #fff); --forza: 1; }
	.mv__scena--bianco .mv__parola { filter: drop-shadow(0 10px 24px rgba(0, 0, 0, 0.35)); }
	.mv__scena--olografico { --pelle: linear-gradient(100deg, hsl(288 88% 70%), hsl(205 88% 68%), hsl(162 80% 62%), hsl(58 90% 66%), hsl(28 92% 68%), hsl(338 88% 70%), hsl(288 88% 70%)); }
	.mv__scena--glitterato { --pelle: radial-gradient(circle at 20% 30%, #fff 0 1.2px, transparent 1.6px) 0 0 / 11px 13px, radial-gradient(circle at 70% 65%, #ffe9a8 0 1px, transparent 1.5px) 0 0 / 17px 11px, radial-gradient(circle at 45% 80%, #b9e6ff 0 1px, transparent 1.5px) 0 0 / 13px 19px, linear-gradient(115deg, #8f98a5, #d8dde4 38%, #848c97 70%, #c2c9d1); }
	.mv__scena--trasparente { --forza: 1; }
	/* dentro le lettere di PRINT si vede il fondo della pagina: ombra piu' leggera, cosi' li' resta blu */
	.mv__scena--trasparente .mv__adesivo { filter: drop-shadow(0 24px 30px rgba(0, 0, 0, 0.28)); }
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
