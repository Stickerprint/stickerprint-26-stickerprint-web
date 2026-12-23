/**
 * Gli adesivi delle vetrine: lo stesso logo sui materiali (apertura della home) e gli adesivi veri del kit campioni
 * (pagina /campioni: vetrina in alto e griglia con le descrizioni sotto). Ogni voce ha la foto e i suoi strati di luce,
 * che `AdesivoLuce.svelte` disegna. Le foto `kit-*.webp` nascono dai file di stampa del kit (grafica composta sul
 * materiale, `-luce` = dove il materiale si vede attraverso l'inchiostro, `-nudo` = dove e' nudo, `kit-rilievo-sx/dx` =
 * le due mappe di luce del rilievo). La sagoma e' quella del taglio vero, non della stampa (oro: la linea di taglio del
 * file; pallone: 66 mm su 70 stampati).
 */
import type { T } from '$lib/traduzioni';

export const CAMPIONI = '/images/campioni/';
export type Luce = 'lucido' | 'vetro' | 'olo' | 'olo-inchiostro' | 'metallo' | 'specchio' | 'brillantini' | 'rilievo-sx' | 'rilievo-dx' | 'vernice' | 'resina' | 'resina-ombra' | 'resina-riflesso' | 'resina-velo';
/* `larga`: larghezza dell'adesivo in % del palco (74 se manca), per le sagome alte o strette del kit.
   `luci`: strato di luce + maschera; senza maschera vale la foto stessa (tutto l'adesivo); per il rilievo la «maschera» e' la mappa di luce */
export type Voce = { id: string; foto: string; w: number; h: number; larga?: number; mini: string; luci: [Luce, string?][]; nome: string; alt: string; href: string };
type Path = (p: string) => string;

function fabbrica(t: T, path: Path) {
	const vinile = (id: string, foto: string, mini: string, luci: Voce['luci']): Voce => {
		const nome = t(`configuratore.opzioni.materiali.${id}.label`);
		return { id, foto, w: 1009, h: 799, mini: `/images/estimator/${mini}.webp`, luci, nome, alt: t('home.materiali.alt', { materiale: nome.toLowerCase() }), href: `${path('/adesivi-personalizzati')}?materiale=${id}` };
	};
	const extra = (id: 'rilievo' | 'resinato', resto: Pick<Voce, 'foto' | 'w' | 'h' | 'mini' | 'luci'> & { larga?: number }): Voce =>
		({ id, ...resto, nome: t(`home.materiali.extra.${id}.nome`), alt: t(`home.materiali.extra.${id}.alt`), href: path(id === 'rilievo' ? '/adesivi-rilievo' : '/adesivi-resinati') });
	return { vinile, extra };
}

/** home: il nostro logo sui sei materiali, piu' il rilievo e il resinato */
export function vociLogo(t: T, path: Path): Voce[] {
	const { vinile, extra } = fabbrica(t, path);
	return [
		vinile('bianco', 'camp1', 'white', [['lucido']]),
		vinile('olografico', 'camp6', 'olo', [['olo-inchiostro', 'luce-lettere'], ['olo', 'luce-stampa'], ['metallo', 'luce-lettere']]),
		vinile('glitterato', 'camp3', 'glitter', [['brillantini', 'luce-lettere']]),
		/* trasparente: foto in simil trasparenza (camp2-vetro: fondo dell'adesivo grigio molto scuro, il bianco di PRINT non c'e' e li' si vede il blu della pagina); il riflesso tiene la sagoma piena di camp2 */
		vinile('trasparente', 'camp2-vetro', 'transparent', [['vetro', 'camp2']]),
		vinile('argento', 'camp4', 'silver', [['specchio', 'luce-stampa'], ['metallo', 'luce-lettere']]),
		vinile('oro', 'camp5-oro', 'gold', [['specchio', 'luce-stampa'], ['metallo', 'luce-lettere']]),
		extra('rilievo', { foto: 'camp12', w: 1009, h: 799, mini: `${CAMPIONI}luce-rilievo-mini.webp`, luci: [['rilievo-sx', 'luce-rilievo-sx'], ['rilievo-dx', 'luce-rilievo-dx'], ['vernice', 'luce-lettere']] }),
		extra('resinato', { foto: 'camp7-720', w: 720, h: 715, mini: '/images/estimator/res/round_res.webp', luci: [['resina']] })
	];
}

/** /campioni: gli adesivi del kit campioni, uno per lavorazione; il bianco e' il logo della home */
export function vociKit(t: T, path: Path): Voce[] {
	const { vinile, extra } = fabbrica(t, path);
	const kit = (id: string, w: number, h: number, larga: number, mini: string, luci: Voce['luci']): Voce => ({ ...vinile(id, `kit-${id}`, mini, luci), w, h, larga });
	return [
		vinile('bianco', 'camp1', 'white', [['lucido']]),
		kit('glitterato', 727, 900, 47, 'glitter', [['brillantini', 'kit-glitterato-luce']]),
		kit('olografico', 516, 900, 35, 'olo', [['olo-inchiostro', 'kit-olografico-luce'], ['olo', 'kit-olografico-nudo'], ['metallo', 'kit-olografico-luce']]),
		extra('resinato', { foto: 'kit-resinato', w: 720, h: 720, mini: '/images/estimator/res/round_res.webp', luci: [['resina-ombra'], ['resina']] }),
		extra('rilievo', { foto: 'kit-rilievo', w: 899, h: 900, larga: 56, mini: `${CAMPIONI}luce-rilievo-mini.webp`, luci: [['rilievo-sx', 'kit-rilievo-sx'], ['rilievo-dx', 'kit-rilievo-dx'], ['vernice', 'kit-rilievo-luce']] }),
		kit('argento', 900, 328, 80, 'silver', [['specchio', 'kit-argento-nudo'], ['metallo', 'kit-argento-luce']]),
		kit('oro', 900, 720, 64, 'gold', [['specchio', 'kit-oro-nudo'], ['metallo', 'kit-oro-luce']]),
		kit('trasparente', 786, 900, 50, 'transparent', [['vetro', 'kit-trasparente-luce']])
	];
}

/**
 * Home, sezione «Cosa creiamo oggi?» (Palco): per ogni prodotto gli adesivi che si danno il cambio sul palco.
 * `ord-*.webp` = lavori veri dei clienti, dagli ordini scelti da Mattia (il numero dell'ordine è nel nome), fatti con
 * cdr2pdf/kit-campioni/ordini.py: resinati con la cupola dei mockup, rilievi con le due mappe di luce, fogli con le
 * linee di taglio appena visibili. `cli-eti-*.webp` = fogli di etichette presi da «Stampe del giorno» (clienti.py).
 * Personalizzati: quattro adesivi del kit con sagome e materiali diversi; l'accendino olografico qui ha i colori piu'
 * saturi (`kit-olografico-vivo`, stesse maschere di luce), in /campioni resta quello di sempre.
 */
export function vociProdotti(t: T, path: Path): Record<string, Voce[]> {
	const kit = vociKit(t, path);
	const di = (id: string) => kit.find((v) => v.id === id) as Voce;
	const cupola = (foto: string, w: number, h: number, luci: Voce['luci']): Voce => ({ ...di('resinato'), foto, w, h, luci });
	const rilievo = (foto: string, w: number, h: number, olo = false): Voce => ({
		...di('rilievo'), foto, w, h,
		luci: [...(olo ? [['olo', `${foto}-nudo`] as [Luce, string]] : []), ['rilievo-sx', `${foto}-sx`], ['rilievo-dx', `${foto}-dx`], ['vernice', `${foto}-luce`]]
	});
	const foglio = (foto: string, w: number, h: number, nome: string, href: string): Voce => ({ id: 'foglio', foto, w, h, mini: '', luci: [['lucido']], nome, alt: nome, href: path(href) });
	const etichette = t('home.prodotti.etichette.nome'), fogli = t('home.prodotti.fogli.nome');
	return {
		/* dagli ordini scelti da Mattia il 23/12: il primo di ogni serie resta il nostro del kit */
		adesivi_resinati: [
			di('resinato'),
			cupola('ord-res-649', 760, 760, [['resina']]),
			cupola('ord-res-667', 760, 383, [['resina-velo'], ['resina-riflesso']]),
			cupola('ord-res-658', 760, 327, [['resina-riflesso']]),
			cupola('ord-res-834', 760, 760, [['resina-ombra'], ['resina']]),
			cupola('ord-res-780', 760, 232, [['resina-riflesso']]),
			cupola('ord-res-771', 760, 760, [['resina-ombra'], ['resina']])
		],
		adesivi_personalizzati: [di('glitterato'), { ...di('olografico'), foto: 'kit-olografico-vivo' }, di('oro'), di('trasparente')],
		adesivi_rilievo: [di('rilievo'), rilievo('ord-ril-345', 900, 900), rilievo('ord-ril-773', 893, 900), rilievo('ord-ril-349', 900, 592), rilievo('ord-ril-788', 900, 562, true)],
		etichette: [foglio('cli-eti-fiore', 491, 900, etichette, '/etichette'), foglio('cli-eti-tricolore', 679, 900, etichette, '/etichette'), foglio('cli-eti-casa', 732, 900, etichette, '/etichette')],
		fogli_adesivi: [
			foglio('ord-fogli-743', 698, 900, fogli, '/fogli'),
			foglio('ord-fogli-818', 634, 900, fogli, '/fogli'),
			foglio('ord-fogli-732', 636, 900, fogli, '/fogli'),
			foglio('ord-fogli-728', 698, 900, fogli, '/fogli'),
			foglio('ord-fogli-653', 636, 900, fogli, '/fogli'),
			foglio('ord-fogli-354', 637, 900, fogli, '/fogli')
		]
	};
}
