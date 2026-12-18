import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { paginaRecensioneAperta } from './recensione-link';

const R = '11111111-2222-3333-4444-555555555555';
const GRUPPO = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const ORDINE = '99999999-8888-7777-6666-555555555555';
/** finto client: risponde con `riga` alla lettura di review_requests e ricorda con che id e' stato interrogato */
function finto(riga: unknown, chiesto: string[] = [], rompi = false): SupabaseClient {
	return { from: () => ({ select: () => ({ eq: (_c: string, v: string) => ({ maybeSingle: async () => { chiesto.push(v); if (rompi) throw new Error('giu'); return { data: riga }; } }) }) }) } as unknown as SupabaseClient;
}

describe('paginaRecensioneAperta', () => {
	it('porta alla pagina aperta del gruppo', async () => {
		const chiesto: string[] = [];
		expect(await paginaRecensioneAperta(finto({ order_id: ORDINE, checkout_group: GRUPPO }, chiesto), R)).toBe(`/recensione/${GRUPPO}`);
		expect(chiesto).toEqual([R]);
	});
	it('senza gruppo usa la riga dell’ordine', async () => {
		expect(await paginaRecensioneAperta(finto({ order_id: ORDINE, checkout_group: null }), R)).toBe(`/recensione/${ORDINE}`);
	});
	it('richiesta sconosciuta, id non valido, client assente o errore: null, senza interrogare con id sporchi', async () => {
		const chiesto: string[] = [];
		expect(await paginaRecensioneAperta(finto(null), R)).toBeNull();
		expect(await paginaRecensioneAperta(finto({ order_id: ORDINE }, chiesto), "x' or 1=1")).toBeNull();
		expect(await paginaRecensioneAperta(finto({ order_id: ORDINE }, chiesto), null)).toBeNull();
		expect(chiesto).toEqual([]);
		expect(await paginaRecensioneAperta(null, R)).toBeNull();
		expect(await paginaRecensioneAperta(finto({ order_id: null, checkout_group: null }), R)).toBeNull();
		expect(await paginaRecensioneAperta(finto({ order_id: ORDINE }, [], true), R)).toBeNull();
	});
});
