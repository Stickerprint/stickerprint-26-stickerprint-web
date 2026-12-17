/**
 * Data di spedizione stimata: N giorni lavorativi (lun–ven) a partire da oggi.
 * Coerente con quanto dichiara il sito attuale (3–5 gg dalla prova approvata).
 *
 * Chiusure (feste): in DATE_FESTE si scrive "gli ordini arrivati dal giorno X al giorno Y partono il giorno Z".
 * La data delle feste vince solo se e' piu' avanti di quella normale, quindi finito il periodo torna tutto da solo.
 * Vale per ogni data scritta al cliente (home, prodotti, carrello, email di conferma) e per la data promessa
 * alla produzione (defaultPromise in production/calendar.ts).
 */
export interface Chiusura { dal: string; al: string; spedizione: string }
/** Natale 2026, tabella di Mattia (17/12/2026 sera). Gli ordini di sabato 2 e domenica 3 gennaio stanno con quelli del 1° (11/1):
 *  col conto normale partirebbero l'8, prima di quelli arrivati il giorno prima. Da lunedi' 4 gennaio conto normale. */
export const DATE_FESTE: Chiusura[] = [
	{ dal: '2026-12-18', al: '2026-12-18', spedizione: '2026-12-28' },
	{ dal: '2026-12-19', al: '2026-12-20', spedizione: '2026-12-29' },
	{ dal: '2026-12-21', al: '2026-12-31', spedizione: '2027-01-08' },
	{ dal: '2027-01-01', al: '2027-01-03', spedizione: '2027-01-11' }
];
/** giorni in cui non si spedisce mai (mese-giorno): se il conto normale ci cade sopra, si va al primo giorno lavorativo dopo */
const FESTIVI = new Set(['12-25', '12-26', '01-01']);

const ROMA = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' });
/** il giorno (YYYY-MM-DD) di un istante in Italia: un ordine delle 00:30 di sabato e' di sabato anche se il server e' su UTC */
export const giornoItalia = (d: Date) => ROMA.format(d);
const giornoLocale = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** la data di spedizione fissata dalle feste per un ordine arrivato quel giorno (YYYY-MM-DD), o null fuori dai periodi */
export function spedizioneFeste(giornoOrdine: string, feste: Chiusura[] = DATE_FESTE): string | null {
	return feste.find((f) => f.dal <= giornoOrdine && giornoOrdine <= f.al)?.spedizione ?? null;
}

/** N giorni lavorativi (lun–ven) dopo una data, senza la regola delle feste: serve per contare dalla spedizione alla consegna */
export function giorniLavorativiDopo(from: Date, businessDays: number): Date {
	const d = new Date(from);
	let added = 0;
	while (added < businessDays) {
		d.setDate(d.getDate() + 1);
		const day = d.getDay();
		if (day !== 0 && day !== 6) added++;
	}
	return d;
}

export function estimatedShipDate(businessDays = 5, from = new Date()): Date {
	const d = giorniLavorativiDopo(from, businessDays);
	for (let i = 0; i < 7 && (FESTIVI.has(giornoLocale(d).slice(5)) || d.getDay() === 0 || d.getDay() === 6); i++) d.setDate(d.getDate() + 1);
	const feste = spedizioneFeste(giornoItalia(from));
	if (feste && feste > giornoLocale(d)) {
		/* mezzogiorno UTC: resta lo stesso giorno in ogni fuso in cui viene scritta la data */
		const [y, m, g] = feste.split('-').map(Number);
		return new Date(Date.UTC(y, m - 1, g, 12));
	}
	return d;
}

export function formatItDate(d: Date): string {
	return new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
}
