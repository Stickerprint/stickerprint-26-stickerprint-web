/**
 * IVA (9/12/2026): liquidazione TRIMESTRALE stimata dalle fatture emesse e ricevute. Regole pure, con test.
 * Serve a sapere prima quanto mettere da parte: la liquidazione ufficiale e l'F24 restano del commercialista.
 * - a debito: IVA di fatture e note di credito emesse nel trimestre (le note tolgono);
 * - a credito: IVA delle fatture dei fornitori con data nel trimestre (le loro note di credito arrivano gia' negative);
 * - un credito si porta al trimestre dopo; un debito fino a 25,82 € non si versa e si somma al trimestre dopo;
 * - i primi tre trimestri si versano con l'1% di interessi entro 16/5, 20/8, 16/11; il quarto con il saldo annuale
 *   entro il 16/3 dell'anno dopo (sempre con l'1%). Sabato e domenica la scadenza passa al lunedi'.
 * Non si inventa un numero: il credito dell'anno prima e l'acconto di dicembre non sono nelle fatture, entrano solo se dati.
 */
export interface DocIva { tipo: 'vendita' | 'nota_credito' | 'acquisto'; date: string; number: string; name: string; net: number; vat: number; nota?: string | null }
export interface Trimestre {
	n: 1 | 2 | 3 | 4; da: string; a: string;
	vendite: DocIva[]; acquisti: DocIva[];
	imponibileVendite: number; ivaDebito: number; imponibileAcquisti: number; ivaCredito: number;
	creditoPrecedente: number; debitoPrecedente: number;
	/** debito − credito − credito precedente + debito precedente: positivo = da versare, negativo = credito */
	saldo: number; interessi: number; daVersare: number; creditoDaRiportare: number; debitoDaRiportare: number;
	scadenza: string; stato: 'futuro' | 'in_corso' | 'da_versare' | 'chiuso';
}
export const MINIMO_VERSAMENTO = 25.82;
export const INTERESSI_TRIMESTRALI = 0.01;
const r2 = (v: number) => Math.round(v * 100) / 100;
const p2 = (n: number) => String(n).padStart(2, '0');

/** sabato e domenica: la scadenza passa al primo lunedi' (le feste infrasettimanali non sono considerate) */
export function giornoLavorativo(iso: string): string {
	const d = new Date(`${iso}T12:00:00Z`);
	while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
	return d.toISOString().slice(0, 10);
}
export const scadenzaTrimestre = (anno: number, n: number): string => giornoLavorativo([`${anno}-05-16`, `${anno}-08-20`, `${anno}-11-16`, `${anno + 1}-03-16`][n - 1]);
export const trimestreDi = (iso: string): 1 | 2 | 3 | 4 => (Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1) as 1 | 2 | 3 | 4;

export function liquidazione(anno: number, docs: DocIva[], oggi: string, o: { creditoIniziale?: number } = {}): Trimestre[] {
	let credito = Math.max(0, o.creditoIniziale ?? 0), debito = 0;
	return ([1, 2, 3, 4] as const).map((n) => {
		const da = `${anno}-${p2(n * 3 - 2)}-01`, a = `${anno}-${p2(n * 3)}-${n === 1 || n === 4 ? 31 : 30}`;
		const dentro = docs.filter((d) => d.date >= da && d.date <= a).sort((x, y) => y.date.localeCompare(x.date) || y.number.localeCompare(x.number));
		const vendite = dentro.filter((d) => d.tipo !== 'acquisto'), acquisti = dentro.filter((d) => d.tipo === 'acquisto');
		const segno = (d: DocIva) => (d.tipo === 'nota_credito' ? -1 : 1);
		const imponibileVendite = r2(vendite.reduce((s, d) => s + segno(d) * d.net, 0)), ivaDebito = r2(vendite.reduce((s, d) => s + segno(d) * d.vat, 0));
		const imponibileAcquisti = r2(acquisti.reduce((s, d) => s + d.net, 0)), ivaCredito = r2(acquisti.reduce((s, d) => s + d.vat, 0));
		const creditoPrecedente = credito, debitoPrecedente = debito;
		const saldo = r2(ivaDebito - ivaCredito - creditoPrecedente + debitoPrecedente);
		// sotto il minimo non si versa: il debito passa al trimestre dopo (nel quarto si chiude con la dichiarazione)
		const sottoMinimo = saldo > 0 && saldo <= MINIMO_VERSAMENTO && n < 4;
		const interessi = saldo > 0 && !sottoMinimo ? r2(saldo * INTERESSI_TRIMESTRALI) : 0;
		const daVersare = saldo > 0 && !sottoMinimo ? r2(saldo + interessi) : 0;
		credito = saldo < 0 ? r2(-saldo) : 0;
		debito = sottoMinimo ? saldo : 0;
		const scadenza = scadenzaTrimestre(anno, n);
		const stato: Trimestre['stato'] = oggi < da ? 'futuro' : oggi <= a ? 'in_corso' : oggi <= scadenza ? 'da_versare' : 'chiuso';
		return { n, da, a, vendite, acquisti, imponibileVendite, ivaDebito, imponibileAcquisti, ivaCredito, creditoPrecedente, debitoPrecedente, saldo, interessi, daVersare, creditoDaRiportare: credito, debitoDaRiportare: debito, scadenza, stato };
	});
}

/** il trimestre da mostrare per primo: quello da versare adesso, altrimenti quello in corso, altrimenti l'ultimo */
export const trimestreAttuale = (t: Trimestre[]): Trimestre => t.find((x) => x.stato === 'da_versare' && x.daVersare > 0) ?? t.find((x) => x.stato === 'in_corso') ?? t[t.length - 1];
