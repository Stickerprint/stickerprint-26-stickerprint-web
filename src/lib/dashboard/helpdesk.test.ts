import { describe, expect, it } from 'vitest';
import { KIND_CLIENTE, TICKET_FILTERS, TICKET_KIND, nelFiltro, pulizia, type TicketStatus } from './helpdesk';

const t = (status: TicketStatus) => ({ status });

describe('filtri delle richieste di aiuto', () => {
	it('il primo filtro, quello che si apre, è «Nuove»', () => expect(TICKET_FILTERS[0].key).toBe('nuove'));
	it('«Nuove» tiene solo le richieste nuove', () => {
		expect(nelFiltro(t('nuovo'), 'nuove')).toBe(true);
		expect(nelFiltro(t('in_carico'), 'nuove')).toBe(false);
	});
	it('«Da rispondere» tiene le nuove e quelle prese in carico', () => {
		expect(nelFiltro(t('nuovo'), 'da_rispondere')).toBe(true);
		expect(nelFiltro(t('in_carico'), 'da_rispondere')).toBe(true);
		for (const s of ['attesa_cliente', 'risolto', 'chiuso'] as const) expect(nelFiltro(t(s), 'da_rispondere')).toBe(false);
	});
	it('gli altri filtri seguono lo stato, «Tutti» prende tutto', () => {
		expect(nelFiltro(t('risolto'), 'risolto')).toBe(true);
		expect(nelFiltro(t('risolto'), 'chiuso')).toBe(false);
		expect(nelFiltro(t('chiuso'), 'tutti')).toBe(true);
	});
	it('il cliente sceglie fra cinque categorie, «preventivo» compresa, e tutte hanno etichetta', () => {
		expect(KIND_CLIENTE).toEqual(['domanda', 'problema', 'lamentela', 'reso', 'preventivo']);
		for (const k of KIND_CLIENTE) expect(TICKET_KIND[k].label).toBeTruthy();
	});
});

describe('pulizia automatica', () => {
	const ora = new Date('2026-12-29T05:00:00Z').getTime();
	const giorniFa = (g: number) => new Date(ora - g * 864e5).toISOString();
	const r = (id: string, status: TicketStatus, giorni: number, extra: Partial<{ updated_at: string; closed_at: string | null }> = {}) => ({ id, status, last_message_at: giorniFa(giorni), updated_at: giorniFa(giorni), closed_at: null, ...extra });

	it('chiude dopo 10 giorni le richieste in attesa del cliente e dopo 30 quelle risolte', () => {
		const esito = pulizia([r('a', 'attesa_cliente', 11), r('b', 'risolto', 45), r('c', 'attesa_cliente', 9), r('f', 'risolto', 20), r('d', 'nuovo', 200), r('e', 'in_carico', 200)], ora);
		expect(esito).toEqual({ daChiudere: ['a', 'b'], daEliminare: [] });
	});
	it('una modifica recente rimette a zero il conto, anche se l’ultimo messaggio è vecchio', () => {
		expect(pulizia([r('a', 'risolto', 60, { updated_at: giorniFa(2) })], ora).daChiudere).toEqual([]);
	});
	it('cancella le richieste chiuse solo dopo 12 mesi dalla chiusura', () => {
		const esito = pulizia([r('a', 'chiuso', 400, { closed_at: giorniFa(370) }), r('b', 'chiuso', 400, { closed_at: giorniFa(300) }), r('c', 'chiuso', 90)], ora);
		expect(esito).toEqual({ daChiudere: [], daEliminare: ['a'] });
	});
	it('una richiesta appena chiusa dalla pulizia non viene cancellata nello stesso giro', () => {
		expect(pulizia([r('a', 'attesa_cliente', 500)], ora)).toEqual({ daChiudere: ['a'], daEliminare: [] });
	});
});
