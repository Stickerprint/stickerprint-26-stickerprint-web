import { describe, expect, it } from 'vitest';
import { KIND_CLIENTE, TICKET_FILTERS, TICKET_KIND, nelFiltro, type TicketStatus } from './helpdesk';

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
