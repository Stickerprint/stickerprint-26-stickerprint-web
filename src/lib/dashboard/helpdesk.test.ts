import { describe, expect, it } from 'vitest';
import { KIND_CLIENTE, TICKET_FILTERS, TICKET_KIND, filtroDa, nelFiltro, pulizia, type TicketStatus } from './helpdesk';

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
	it('«Concluso» raccoglie risolte e chiuse in una voce sola', () => {
		expect(TICKET_FILTERS.map((f) => f.key)).toEqual(['nuove', 'da_rispondere', 'attesa_cliente', 'concluso', 'tutti']);
		expect(nelFiltro(t('risolto'), 'concluso')).toBe(true);
		expect(nelFiltro(t('chiuso'), 'concluso')).toBe(true);
		expect(nelFiltro(t('attesa_cliente'), 'concluso')).toBe(false);
		expect(nelFiltro(t('attesa_cliente'), 'attesa_cliente')).toBe(true);
		expect(nelFiltro(t('chiuso'), 'tutti')).toBe(true);
	});
	it('i vecchi indirizzi con risolto o chiuso portano a «Concluso», il resto a «Nuove»', () => {
		expect(filtroDa('risolto')).toBe('concluso');
		expect(filtroDa('chiuso')).toBe('concluso');
		expect(filtroDa('aperti')).toBe('nuove');
		expect(filtroDa(null)).toBe('nuove');
		expect(filtroDa('da_rispondere')).toBe('da_rispondere');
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

	it('chiude dopo 10 giorni solo le richieste in attesa del cliente; le risolte restano risolte', () => {
		const esito = pulizia([r('a', 'attesa_cliente', 11), r('b', 'risolto', 45), r('c', 'attesa_cliente', 9), r('d', 'nuovo', 200), r('e', 'in_carico', 200)], ora);
		expect(esito).toEqual({ daChiudere: ['a'], daEliminare: [] });
	});
	it('una modifica recente rimette a zero il conto, anche se l’ultimo messaggio è vecchio', () => {
		expect(pulizia([r('a', 'attesa_cliente', 60, { updated_at: giorniFa(2) })], ora).daChiudere).toEqual([]);
	});
	it('cancella le richieste concluse, risolte o chiuse, solo dopo 12 mesi', () => {
		const esito = pulizia([r('a', 'chiuso', 400, { closed_at: giorniFa(370) }), r('b', 'chiuso', 400, { closed_at: giorniFa(300) }), r('c', 'chiuso', 90), r('d', 'risolto', 380, { closed_at: giorniFa(380) })], ora);
		expect(esito).toEqual({ daChiudere: [], daEliminare: ['a', 'd'] });
	});
	it('una richiesta appena chiusa dalla pulizia non viene cancellata nello stesso giro', () => {
		expect(pulizia([r('a', 'attesa_cliente', 500)], ora)).toEqual({ daChiudere: ['a'], daEliminare: [] });
	});
});
