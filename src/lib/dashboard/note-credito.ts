/**
 * Note di credito e rimborsi: tipi e conti condivisi tra server e pagine della dashboard (niente dipendenze dal server).
 * Nota di credito = documento TD04 che storna in tutto o in parte una fattura. Rimborso = i soldi che tornano al cliente.
 */
export interface NcLine { code?: string | null; description: string; description_c?: string | null; qty: number; unit_net: number; total_net: number }
export interface CreditNoteRow {
	id: string; number: string; issued_at: string; invoice_id: string | null; invoice_number: string; invoice_date: string;
	user_id: string | null; email: string | null; billing: Record<string, string> | null; lines: NcLine[]; reason: string | null;
	subtotal_net: number; vat_rate: number; natura: string | null; vat_amount: number; amount_gross: number; currency: string;
	order_numbers: string[] | null; checkout_group: string | null; token: string; xml_generated_at: string | null; sent_at: string | null;
	created_by: string | null; created_at: string; updated_at: string | null;
}
export type RefundStatus = 'in_corso' | 'eseguito' | 'in_attesa' | 'fallito';
export interface RefundRow {
	id: string; checkout_group: string | null; order_numbers: string[] | null; invoice_id: string | null; credit_note_id: string | null;
	provider: 'stripe' | 'paypal' | 'manuale'; payment_ref: string | null; refund_ref: string | null; amount: number; currency: string;
	amount_currency: number | null; status: RefundStatus; error: string | null; reason: string | null; email: string | null;
	operator: string | null; notified_at: string | null; created_at: string; done_at: string | null;
}
/** Un pagamento incassato che si puo' rimborsare: una scadenza pagata dell'ordine o della fattura */
export interface PagamentoRimborsabile {
	/** "o:<gruppo>:<seq>" (scadenza dell'ordine) oppure "f:<id fattura>:<seq>" (scadenza della fattura) */
	chiave: string;
	group: string | null; invoiceId: string | null; seq: number;
	provider: 'stripe' | 'paypal' | 'manuale';
	/** riferimento del pagamento presso Stripe o PayPal; senza, il rimborso si puo' solo registrare a mano */
	ref: string | null;
	metodo: string; pagato: number; pagatoIl: string | null;
	rimborsato: number; residuo: number;
}
export const REFUND_STATUS: Record<RefundStatus, { label: string; color: string; soft: string }> = {
	in_corso: { label: 'In corso', color: '#b45309', soft: '#fef3c7' },
	eseguito: { label: 'Rimborsato', color: '#15803d', soft: '#dcfce7' },
	in_attesa: { label: 'In attesa del circuito', color: '#1d4ed8', soft: '#dbeafe' },
	fallito: { label: 'Non riuscito', color: '#b3261e', soft: '#fde8e6' }
};
export const PROVIDER_LABEL: Record<string, string> = { stripe: 'Carta (Stripe)', paypal: 'PayPal', manuale: 'A mano (bonifico o altro)' };

export const r2 = (v: number) => Math.round((Number(v) || 0) * 100) / 100;
/** Un rimborso «in corso» e' una chiamata a Stripe o PayPal partita e non ancora chiusa: dura secondi. Se resta cosi'
 *  (il server si e' fermato a meta') dopo 15 minuti non blocca piu' e non occupa piu' l'incasso: quanto e' davvero
 *  tornato al cliente lo dice il fornitore, che viene riletto prima di ogni rimborso. */
export const IN_CORSO_MIN = 15;
export const inCorsoVivo = (r: { status: string; created_at: string }, ora = Date.now()) => r.status === 'in_corso' && ora - Date.parse(r.created_at) < IN_CORSO_MIN * 60_000;
/** il rimborso occupa una parte dell'incasso? Eseguiti e in attesa del circuito si', i falliti no, quelli in corso finche' sono vivi */
export const rimborsoVale = (r: { status: string; created_at: string }, ora = Date.now()) => r.status === 'eseguito' || r.status === 'in_attesa' || inCorsoVivo(r, ora);

/** Righe di una nota di credito ripulite: descrizione obbligatoria, quantita' positiva, totale = quantita' × prezzo al centesimo */
export function righePulite(lines: Partial<NcLine>[]): NcLine[] {
	return (lines ?? []).filter((l) => String(l.description ?? '').trim() && Number(l.qty) > 0 && Number(l.unit_net) > 0).map((l) => {
		const qty = Number(l.qty), unit = Math.round(Number(l.unit_net) * 10000) / 10000;
		const out: NcLine = { code: l.code ? String(l.code).trim().toUpperCase().slice(0, 12) : null, description: String(l.description).trim(), qty, unit_net: unit, total_net: r2(qty * unit) };
		if (l.description_c) out.description_c = l.description_c;
		return out;
	});
}
/** Totali di una nota: imponibile dalle righe, IVA con l'aliquota della fattura stornata (0 per l'estero senza IVA) */
export function totaliNota(lines: NcLine[], rate: number): { subtotal: number; vat: number; gross: number } {
	const subtotal = r2(lines.reduce((s, l) => s + Number(l.total_net), 0));
	const vat = r2(subtotal * rate);
	return { subtotal, vat, gross: r2(subtotal + vat) };
}
/** Storno totale: le stesse righe della fattura (la produzione express, che in fattura e' un campo a parte, diventa una riga) */
export function righeStorno(inv: { lines: NcLine[] | null; express_net?: number | null }): NcLine[] {
	const lines: NcLine[] = (inv.lines ?? []).map((l) => {
		const out: NcLine = { code: l.code ?? null, description: l.description, qty: Number(l.qty), unit_net: Number(l.unit_net), total_net: r2(Number(l.total_net)) };
		if (l.description_c) out.description_c = l.description_c;
		return out;
	});
	const express = r2(Number(inv.express_net ?? 0));
	if (express > 0) lines.push({ code: null, description: 'Produzione express (+30%)', qty: 1, unit_net: express, total_net: express });
	return lines;
}
/**
 * Storno parziale da un importo IVA inclusa (quello che torna al cliente): una riga sola, con l'imponibile scorporato.
 * L'IVA e' la differenza, cosi' il totale della nota e' ESATTAMENTE l'importo rimborsato (lo scorporo arrotondato puo'
 * spostare un centesimo tra imponibile e IVA, mai il totale).
 */
export function rigaParziale(lordo: number, rate: number, descrizione: string): { lines: NcLine[]; subtotal: number; vat: number; gross: number } {
	const gross = r2(lordo);
	const subtotal = rate > 0 ? r2(gross / (1 + rate)) : gross;
	return { lines: [{ code: null, description: descrizione, qty: 1, unit_net: subtotal, total_net: subtotal }], subtotal, vat: r2(gross - subtotal), gross };
}
/** Importo da mandare al fornitore nella valuta in cui il cliente ha pagato. In euro e' l'importo stesso; in un'altra valuta
 *  (sito USA) si rimborsa la stessa PARTE dell'incasso: 10 € su 87,09 € pagati 103,46 $ sono 11,88 $. In centesimi. */
export function centesimiDaRimborsare(o: { importoEur: number; pagatoEur: number; incassatoCents: number; rimborsatoCents: number; valuta: string }): { cents: number; tutto: boolean } {
	const restano = Math.max(0, o.incassatoCents - o.rimborsatoCents);
	const eur = o.valuta.toLowerCase() === 'eur';
	let cents = eur ? Math.round(o.importoEur * 100) : Math.round((o.importoEur / (o.pagatoEur || o.importoEur)) * o.incassatoCents);
	/* un centesimo di scarto per gli arrotondamenti del cambio: se si sta rimborsando (quasi) tutto quel che resta, si chiude a zero */
	const tutto = Math.abs(cents - restano) <= (eur ? 0 : 1);
	if (tutto) cents = restano;
	return { cents, tutto };
}

/** Quanto di un ordine e' tornato al cliente e con quali note di credito (colonna Stato di Ordini, scheda ordine) */
export interface RimborsoOrdine { importo: number; pagato: number; note: { id: string; number: string }[] }
/** l'ordine e' rimborsato per intero? Conta l'incassato sulle scadenze dell'ordine; se non ce n'e', il totale dell'ordine */
export const rimborsatoDelTutto = (r: RimborsoOrdine | null | undefined, lordo: number): boolean => {
	if (!r || !(r.importo > 0)) return false;
	const dovuto = r.pagato > 0 ? r.pagato : r2(lordo);
	return dovuto > 0 && r.importo >= dovuto - 0.005;
};
export const ORDINE_RIMBORSATO = 'Ordine rimborsato: lo stato non si cambia più.';
