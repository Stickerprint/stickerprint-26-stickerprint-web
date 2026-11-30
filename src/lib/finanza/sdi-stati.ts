/**
 * Stati dello SDI in parole nostre. L'intermediario (Invoicetronic) passa gli stati dello SDI cosi' come sono;
 * qui diventano i cinque che servono in dashboard, con la frase che spiega che cosa fare.
 */
export type StatoSdi = 'in_coda' | 'inviata' | 'consegnata' | 'non_recapitata' | 'scartata' | 'errore';
export interface NotificaSdi { state: string; description?: string | null; last_update?: string | null; errors?: { code?: string | null; description?: string | null; hint?: string | null }[] | null }

const MAPPA: Record<string, StatoSdi> = {
	Inviato: 'inviata',
	Consegnato: 'consegnata', AccettatoDalDestinatario: 'consegnata', DecorrenzaTermini: 'consegnata',
	NonConsegnato: 'non_recapitata', ImpossibilitaDiRecapito: 'non_recapitata', AttestazioneTrasmissioneFattura: 'non_recapitata',
	Scartato: 'scartata', RifiutatoDalDestinatario: 'scartata'
};
export const statoDa = (state: string): StatoSdi | null => MAPPA[state] ?? null;

export const ETICHETTA: Record<StatoSdi, string> = { in_coda: 'in coda', inviata: 'inviata, attesa esito', consegnata: 'consegnata', non_recapitata: 'emessa, non recapitata', scartata: 'scartata', errore: 'errore' };
export const SPIEGA: Record<StatoSdi, string> = {
	in_coda: 'In attesa di partire verso lo SDI.',
	inviata: 'Lo SDI l’ha presa in carico: l’esito arriva di solito in pochi minuti, al massimo entro 5 giorni.',
	consegnata: 'Consegnata al cliente: la fattura è emessa.',
	non_recapitata: 'La fattura è emessa e valida, ma lo SDI non è riuscito a recapitarla: il cliente la trova nella sua area riservata dell’Agenzia delle Entrate. Mandagli il PDF.',
	scartata: 'Lo SDI l’ha rifiutata: la fattura NON è emessa. Va corretta e rinviata con lo stesso numero entro 5 giorni.',
	errore: 'Non è partita.'
};

/** Dalle notifiche ricevute (in qualsiasi ordine) lo stato di oggi e il messaggio. Un «Inviato» non cancella mai un esito. */
export function statoFinale(notifiche: NotificaSdi[]): { status: StatoSdi; message: string | null } | null {
	const ord = [...notifiche].filter((n) => statoDa(n.state)).sort((a, b) => String(a.last_update ?? '').localeCompare(String(b.last_update ?? '')));
	if (!ord.length) return null;
	const esiti = ord.filter((n) => statoDa(n.state) !== 'inviata');
	const ultima = esiti.length ? esiti[esiti.length - 1] : ord[ord.length - 1];
	const status = statoDa(ultima.state)!;
	const errori = (ultima.errors ?? []).map((e) => [e.code, e.description, e.hint].filter(Boolean).join(' · ')).filter(Boolean).join(' | ');
	return { status, message: errori || (status === 'scartata' || status === 'non_recapitata' ? (ultima.description ?? null) : null) };
}
