/**
 * Link delle richieste di recensione gia' partite. Fino al 10/12/2026 chi aveva un account riceveva il link a
 * /account/recensioni?r=<richiesta>, che chiede l'accesso: chi non era entrato si fermava al login. Le email nuove
 * portano alla pagina aperta; questo serve a quelle vecchie: dalla richiesta si risale all'ordine e si manda il
 * cliente alla stessa pagina aperta, senza accesso.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** percorso della pagina aperta per la richiesta `r` (con ?r=, cosi' il clic viene contato), o null se non si trova */
export async function paginaRecensioneAperta(db: SupabaseClient | null, r: string | null): Promise<string | null> {
	if (!db || !r || !UUID.test(r)) return null;
	try {
		const { data } = await db.from('review_requests').select('order_id, checkout_group').eq('id', r).maybeSingle();
		const chiave = data?.checkout_group ?? data?.order_id;
		return chiave && UUID.test(chiave) ? `/recensione/${chiave}` : null;
	} catch {
		return null;
	}
}
