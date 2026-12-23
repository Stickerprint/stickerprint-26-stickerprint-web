<script lang="ts">
	/**
	 * Un adesivo delle vetrine con i suoi strati di luce: sfumature CSS ritagliate sulla foto o sulle maschere
	 * `luce-*.webp` / `kit-*.webp`, che scorrono con l'inclinazione. Chi lo usa (MaterialShowcase, KitGriglia)
	 * scrive su un antenato due numeri da -1 a 1, --ry e --rx, e inclina il contenitore: qui c'e' solo la luce.
	 * Come nelle prove di stampa, l'effetto del materiale si vede anche sotto l'inchiostro; sul nero no.
	 * `--al-ombra` cambia l'ombra a terra (`--al-ombra-vetro` quella del trasparente).
	 */
	import { CAMPIONI as C, type Voce } from '$lib/vetrina-adesivi';
	let { voce, subito = false }: { voce: Voce; subito?: boolean } = $props();
</script>

<div class="al al--{voce.id}" style="aspect-ratio:{voce.w}/{voce.h}">
	<img class="al__foto" src="{C}{voce.foto}.webp" alt={voce.alt} width={voce.w} height={voce.h} loading={subito ? 'eager' : 'lazy'} fetchpriority={subito ? 'high' : undefined} decoding="async" />
	{#each voce.luci as [luce, maschera] (luce)}
		<span class="al__luce al__luce--{luce}" style="--m:url({C}{maschera ?? voce.foto}.webp)" aria-hidden="true"></span>
	{/each}
</div>

<style>
	.al { position: relative; }
	.al__foto { display: block; width: 100%; height: 100%; border-radius: 0; filter: drop-shadow(var(--al-ombra, 0 24px 30px rgba(0, 0, 0, 0.5))); }

	/* strati di luce: stanno sopra la foto, ritagliati sulla maschera --m, e scorrono con l'inclinazione */
	.al__luce { position: absolute; inset: 0; pointer-events: none; -webkit-mask: var(--m) center / 100% 100% no-repeat; mask: var(--m) center / 100% 100% no-repeat; background-repeat: no-repeat; }
	/* laminazione lucida: una riga di luce che attraversa tutto l'adesivo */
	.al__luce--lucido { background-image: linear-gradient(105deg, transparent 34%, rgba(11, 11, 59, 0.1) 41%, rgba(255, 255, 255, 0.5) 48%, rgba(255, 255, 255, 0.12) 54%, transparent 62%); background-size: 280% 100%; background-position: calc(50% - var(--ry) * 60%) 0; }
	/* trasparente: riflesso da vetro, piu' largo e piu' netto */
	.al__luce--vetro { background-image: linear-gradient(105deg, transparent 26%, rgba(255, 255, 255, 0.34) 38%, rgba(255, 255, 255, 0.05) 44%, transparent 50%, rgba(255, 255, 255, 0.5) 58%, rgba(255, 255, 255, 0.06) 63%, transparent 72%); background-size: 280% 100%; background-position: calc(50% - var(--ry) * 60%) 0; mix-blend-mode: screen; }
	/* olografico: l'arcobaleno cambia colore con l'angolo (prende tinta e saturazione, la luce resta della foto) */
	.al__luce--olo, .al__luce--olo-inchiostro { background-image: linear-gradient(112deg, hsl(320 95% 62%), hsl(265 95% 66%), hsl(200 95% 60%), hsl(160 90% 55%), hsl(70 95% 58%), hsl(30 98% 60%), hsl(340 95% 62%), hsl(265 95% 66%), hsl(200 95% 60%), hsl(160 90% 55%), hsl(70 95% 58%), hsl(30 98% 60%), hsl(320 95% 62%)); background-size: 320% 320%; background-position: calc(50% + var(--ry) * 50%) calc(50% + var(--rx) * 40%); mix-blend-mode: color; opacity: 0.92; }
	/* sotto l'inchiostro l'arcobaleno si vede meno: tinge il blu senza cancellarlo */
	.al__luce--olo-inchiostro { opacity: 0.5; }
	/* cromo (argento, oro) e lampo sull'olografico: bande chiare e scure che scorrono, come su uno specchio */
	.al__luce--metallo { background-image: linear-gradient(104deg, transparent 18%, rgba(0, 0, 0, 0.45) 30%, rgba(255, 255, 255, 0.95) 43%, rgba(255, 255, 255, 0.25) 49%, rgba(0, 0, 0, 0.4) 57%, rgba(255, 255, 255, 0.7) 67%, transparent 80%); background-size: 300% 100%; background-position: calc(50% - var(--ry) * 62%) 0; mix-blend-mode: overlay; }
	.al--olografico .al__luce--metallo { opacity: 0.55; }
	/* specchio (argento e oro, sul materiale nudo: le lettere «PRINT» in home, le maschere `-nudo` nel kit): il riflesso di una stanza, con stacchi netti fra chiaro e scuro che scorrono; sopra, cielo chiaro in alto e pavimento scuro in basso */
	.al__luce--specchio { --cielo: linear-gradient(180deg, rgba(255, 255, 255, 0.4), rgba(255, 255, 255, 0) 42%, rgba(8, 14, 30, 0) 58%, rgba(8, 14, 30, 0.3)); background-size: 100% 100%, 340% 100%; background-position: 0 0, calc(50% - var(--ry) * 72% + var(--rx) * 14%) 0; }
	.al--argento .al__luce--specchio { background-image: var(--cielo), linear-gradient(102deg, #cfd7e0 0%, #f9fbfd 8%, #9aa6b3 15%, #333b46 20.5%, #1a2028 22.5%, #6f7a87 25%, #dfe6ed 35%, #fff 44%, #eef2f6 50%, #b9c3ce 55%, #5a6470 61%, #262d37 63%, #8f9aa7 66%, #eef2f6 76%, #fff 83%, #a8b2be 92%, #d6dde5 100%); }
	.al--oro .al__luce--specchio { background-image: var(--cielo), linear-gradient(102deg, #e6cf8e 0%, #fff9e0 8%, #cfae62 15%, #7a5f25 20.5%, #5b4418 22.5%, #b3924a 25%, #f1dfa6 35%, #fffdf0 44%, #f7ebc2 50%, #dcc27e 55%, #99793a 61%, #664e1c 63%, #bf9f57 66%, #f6e8b6 76%, #fffdf0 83%, #d2b46c 92%, #ead79c 100%); }
	.al--argento .al__luce--metallo, .al--oro .al__luce--metallo { opacity: 0.8; }
	/* brillantini: due tasselli di granelli che scorrono in versi opposti; si accende solo dove coincidono, quindi sfarfalla */
	.al__luce--brillantini { background-image: url(/images/campioni/luce-brillantini-a.webp), url(/images/campioni/luce-brillantini-b.webp); background-repeat: repeat; background-size: 176px 176px, 214px 214px; background-position: calc(var(--ry) * 44px) calc(var(--rx) * 30px), calc(var(--ry) * -36px) calc(var(--rx) * -24px); background-blend-mode: multiply; mix-blend-mode: screen; filter: brightness(2.6) contrast(1.25); }
	/* rilievo: due mappe di luce (da sinistra e da destra) che si danno il cambio, piu' il lucido della vernice sulle lettere */
	.al__luce--rilievo-sx, .al__luce--rilievo-dx { -webkit-mask: none; mask: none; background-size: 100% 100%; }
	.al__luce--rilievo-sx { background-image: var(--m); opacity: clamp(0, calc(0.55 - var(--ry) * 1.1), 1); }
	.al__luce--rilievo-dx { background-image: var(--m); opacity: clamp(0, calc(0.55 + var(--ry) * 1.1), 1); }
	.al__luce--vernice { background-image: linear-gradient(105deg, transparent 36%, rgba(255, 255, 255, 0.75) 47%, rgba(255, 255, 255, 0.18) 53%, transparent 60%); background-size: 280% 100%; background-position: calc(50% - var(--ry) * 62%) 0; mix-blend-mode: soft-light; }
	/* resinato: il riflesso della cupola si sposta, un filo di luce corre sul bordo e una macchia chiara dalla parte opposta */
	.al__luce--resina { background-image:
		radial-gradient(34% 22% at calc(34% - var(--ry) * 24%) calc(22% + var(--rx) * 12%), rgba(255, 255, 255, 0.85), rgba(255, 255, 255, 0.2) 55%, transparent 74%),
		radial-gradient(70% 70% at calc(50% - var(--ry) * 16%) calc(50% + var(--rx) * 10%), transparent 78%, rgba(255, 255, 255, 0.4) 91%, transparent 99%),
		radial-gradient(46% 34% at calc(66% - var(--ry) * 20%) calc(78% + var(--rx) * 8%), rgba(120, 190, 255, 0.34), transparent 72%);
		mix-blend-mode: screen; }
	/* kit, resinato chiaro: su un adesivo bianco i riflessi non si leggono, lo spessore lo dice l'ombra della cupola, dalla parte opposta alla luce */
	.al__luce--resina-ombra { background-image:
		radial-gradient(52% 44% at calc(70% - var(--ry) * 22%) calc(76% + var(--rx) * 12%), rgba(14, 22, 70, 0.3), rgba(14, 22, 70, 0.1) 55%, transparent 78%),
		radial-gradient(71% 71% at calc(50% + var(--ry) * 5%) calc(50% - var(--rx) * 4%), transparent 80%, rgba(14, 22, 70, 0.26) 97%);
		mix-blend-mode: multiply; }
	/* resinato non tondo (quadrato, ovale): il riflesso che si sposta e la macchia chiara, senza il filo tondo sul bordo */
	.al__luce--resina-riflesso { background-image:
		radial-gradient(38% 24% at calc(32% - var(--ry) * 26%) calc(23% + var(--rx) * 12%), rgba(255, 255, 255, 0.82), rgba(255, 255, 255, 0.18) 55%, transparent 74%),
		radial-gradient(46% 34% at calc(68% - var(--ry) * 20%) calc(78% + var(--rx) * 8%), rgba(120, 190, 255, 0.32), transparent 72%);
		mix-blend-mode: screen; }
	/* resinato chiaro non tondo: l'ombra della cupola dalla parte opposta alla luce */
	.al__luce--resina-velo { background-image: radial-gradient(56% 46% at calc(70% - var(--ry) * 24%) calc(76% + var(--rx) * 12%), rgba(14, 22, 70, 0.17), rgba(14, 22, 70, 0.06) 55%, transparent 80%); mix-blend-mode: multiply; }
	/* trasparente: dentro il disegno si vede il fondo della pagina, ombra piu' leggera cosi' li' resta blu */
	.al--trasparente .al__foto { filter: drop-shadow(var(--al-ombra-vetro, 0 24px 30px rgba(0, 0, 0, 0.28))); }
</style>
