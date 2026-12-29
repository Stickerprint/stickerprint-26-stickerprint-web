/** Costanti e tipi dell'helpdesk (condivisi tra server e browser). */

export type TicketKind = 'domanda' | 'problema' | 'lamentela' | 'reso' | 'preventivo' | 'altro';
export type TicketStatus = 'nuovo' | 'in_carico' | 'attesa_cliente' | 'risolto' | 'chiuso';
export const TICKET_KIND: Record<TicketKind, { label: string; icon: string }> = {
	domanda: { label: 'Domanda', icon: '💬' }, problema: { label: 'Problema sull’ordine', icon: '⚠️' }, lamentela: { label: 'Lamentela', icon: '😠' }, reso: { label: 'Reso', icon: '↩️' }, preventivo: { label: 'Preventivo', icon: '🧾' }, altro: { label: 'Altro', icon: '📎' }
};
export const TICKET_STATUS: Record<TicketStatus, { label: string; color: string; soft: string }> = {
	nuovo: { label: 'Nuovo', color: '#b45309', soft: '#fef3c7' },
	in_carico: { label: 'Preso in carico', color: '#1d4ed8', soft: '#dbeafe' },
	attesa_cliente: { label: 'In attesa del cliente', color: '#6d28d9', soft: '#ede9fe' },
	risolto: { label: 'Risolto', color: '#15803d', soft: '#dcfce7' },
	chiuso: { label: 'Chiuso', color: '#6b7280', soft: '#e5e7eb' }
};
export const COMPLAINT_REASONS = ['Qualità di stampa', 'Taglio o misura', 'Ritardo di consegna', 'Pacco danneggiato', 'Ordine incompleto', 'Comunicazione', 'Altro'];
/** richieste ancora aperte: quelle risolte stanno fra le concluse (29/12/2026) */
export const OPEN_TICKET = ['nuovo', 'in_carico', 'attesa_cliente'];
export const SLA_HOURS = 24;
/** categorie fra cui il cliente sceglie nel modulo «Scrivi al servizio clienti» (29/12/2026); «altro» resta solo per lo staff */
export const KIND_CLIENTE: TicketKind[] = ['domanda', 'problema', 'lamentela', 'reso', 'preventivo'];

/* Filtri della lista (Mattia, 29/12/2026). «Nuove» è la vista che si apre; «Da rispondere» sono le richieste che
   aspettano noi: quelle nuove e quelle prese in carico (quando il cliente riscrive, la richiesta torna «Preso in carico»).
   «Concluso» raccoglie in una voce sola le richieste risolte e quelle chiuse: i due stati restano, cambia solo la voce
   sotto cui si trovano. */
export type TicketFilter = 'nuove' | 'da_rispondere' | 'attesa_cliente' | 'concluso' | 'tutti';
export const TICKET_FILTERS: { key: TicketFilter; label: string }[] = [
	{ key: 'nuove', label: 'Nuove' }, { key: 'da_rispondere', label: 'Da rispondere' }, { key: 'attesa_cliente', label: 'In attesa del cliente' },
	{ key: 'concluso', label: 'Concluso' }, { key: 'tutti', label: 'Tutti' }
];
export const daRispondere = (t: Pick<Ticket, 'status'>) => t.status === 'nuovo' || t.status === 'in_carico';
export const concluso = (t: Pick<Ticket, 'status'>) => t.status === 'risolto' || t.status === 'chiuso';
export function nelFiltro(t: Pick<Ticket, 'status'>, f: TicketFilter): boolean {
	if (f === 'tutti') return true;
	if (f === 'nuove') return t.status === 'nuovo';
	if (f === 'da_rispondere') return daRispondere(t);
	if (f === 'concluso') return concluso(t);
	return t.status === f;
}
/** il filtro scritto nell'indirizzo: i vecchi `?stato=risolto` e `?stato=chiuso` portano a «Concluso», il resto a «Nuove» */
export function filtroDa(v: string | null): TicketFilter {
	if (v === 'risolto' || v === 'chiuso') return 'concluso';
	return TICKET_FILTERS.find((f) => f.key === v)?.key ?? 'nuove';
}

export interface Ticket {
	id: string; number: string; kind: TicketKind; status: TicketStatus; name: string | null; email: string; phone: string | null; order_number: string | null;
	subject: string | null; complaint_reason: string | null; contact_id: string | null; request_id: string | null; token: string; unread: boolean; assigned: string | null;
	last_message_at: string; closed_at: string | null; created_at: string; updated_at: string;
}
export interface TicketMessage { id: number; ticket_id: string; direction: 'in' | 'out' | 'note'; author: string | null; body: string; file_path: string | null; files?: TicketFile[] | null; created_at: string }
export interface TicketFile { path: string; name: string; size?: number; type?: string }
export interface ReplyTemplate { id: string; title: string; body: string; sort: number; kind?: 'supporto' | 'preventivo'; subject?: string | null }

/* Pulizia automatica (Mattia, 29/12/2026), una volta al giorno:
   - una richiesta «in attesa del cliente» da 10 giorni senza risposta passa a «chiusa», cioè fra le concluse;
   - una richiesta conclusa (risolta o chiusa) da 12 mesi si cancella, conversazione e allegati compresi.
   «Ferma» = nessun messaggio e nessuna modifica: vale la data più recente fra ultimo messaggio, ultima modifica e chiusura.
   Le richieste nuove e quelle prese in carico non si toccano mai. */
export const PULIZIA_ATTESA_GIORNI = 10;
export const PULIZIA_ELIMINA_MESI = 12;
export function pulizia(tickets: Pick<Ticket, 'id' | 'status' | 'last_message_at' | 'updated_at' | 'closed_at'>[], now = Date.now()): { daChiudere: string[]; daEliminare: string[] } {
	const ferma = (t: (typeof tickets)[number]) => Math.max(...[t.last_message_at, t.updated_at, t.closed_at].map((d) => (d ? new Date(d).getTime() : 0)));
	const limiteAttesa = now - PULIZIA_ATTESA_GIORNI * 864e5;
	const d = new Date(now); d.setMonth(d.getMonth() - PULIZIA_ELIMINA_MESI);
	const limiteElimina = d.getTime();
	const daChiudere: string[] = [], daEliminare: string[] = [];
	for (const t of tickets) {
		const f = ferma(t);
		if (!f) continue; // senza date non si decide nulla
		if (t.status === 'attesa_cliente' && f < limiteAttesa) daChiudere.push(t.id);
		else if (concluso(t) && f < limiteElimina) daEliminare.push(t.id);
	}
	return { daChiudere, daEliminare };
}

/** ore di attesa del cliente: dall'ultimo messaggio in entrata senza risposta */
export function waitingHours(t: Ticket, now = Date.now()): number | null {
	if (!(t.status === 'nuovo' || t.unread)) return null;
	return Math.round((now - new Date(t.last_message_at).getTime()) / 36e5);
}
