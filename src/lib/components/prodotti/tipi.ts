/** Un prodotto della sezione «Cosa creiamo oggi?» in home: stessi dati per tutte le vetrine. */
export interface ProdottoVetrina {
	slug: string;
	href: string;
	nome: string;
	desc: string;
	/** colore del prodotto (token del sito) e colore del testo che ci sta sopra */
	colore: string;
	testo: string;
	foto: string[];
	/** «48 €» già scritto nella valuta della pagina; null se il listino non risponde */
	prezzo: string | null;
}

/** true quando la sezione è sullo schermo: i giri automatici partono e si fermano con lei */
export function sulloSchermo(el: HTMLElement, cambia: (dentro: boolean) => void) {
	if (typeof IntersectionObserver === 'undefined') { cambia(true); return {}; }
	const io = new IntersectionObserver((es) => cambia(es.some((e) => e.isIntersecting)), { threshold: 0.25 });
	io.observe(el);
	return { destroy: () => io.disconnect() };
}

export const pocoMovimento = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
