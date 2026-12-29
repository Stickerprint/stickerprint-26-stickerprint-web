import { adminClient } from './admin';

/** Le righe che hanno proprio quell'email (maiuscole e spazi a parte). Il filtro `ilike` del database fa solo da
 *  prima scrematura: lì il trattino basso, il percento e l'asterisco sono caratteri jolly, e `mario_rossi@…`
 *  prenderebbe anche gli ordini di `marioXrossi@…`. Il confronto vero si fa qui. */
export function soloSue<T extends { id: string; email: string | null }>(righe: T[], email: string): string[] {
	const e = email.trim().toLowerCase();
	return righe.filter((r) => (r.email ?? '').trim().toLowerCase() === e).map((r) => r.id);
}

/**
 * Collega all'account gli ordini e le fatture fatti da ospite con la stessa email (29/12/2026).
 *
 * Il collegamento esisteva solo alla nascita dell'account (`handle_new_user`): chi ordinava DOPO essersi registrato
 * ma senza aver fatto l'accesso (email non ancora confermata, sessione scaduta, un altro dispositivo) restava con
 * l'ordine fuori dall'area personale per sempre (HD00093, SP00844). Qui si ripete lo stesso collegamento ogni volta
 * che il cliente entra nell'area personale. Come alla registrazione, non si dà credito sugli ordini collegati dopo.
 *
 * Solo con l'email confermata: l'accesso prova che l'indirizzo è suo. Serve la chiave di servizio (le RLS non
 * lasciano toccare al cliente una riga senza proprietario); senza chiave non succede nulla.
 */
export async function collegaOrdiniOspite(user: { id: string; email?: string | null; email_confirmed_at?: string | null }): Promise<number> {
	if (!user.email || !user.email_confirmed_at) return 0;
	const admin = adminClient();
	if (!admin) return 0;
	const email = user.email.trim();
	const { data: ordini, error } = await admin.from('orders').select('id, email').is('user_id', null).ilike('email', email);
	if (error) { console.error('[ordini-ospite] ordini non letti:', error.message); return 0; }
	const ids = soloSue(ordini ?? [], email);
	if (ids.length) {
		const { error: e1 } = await admin.from('orders').update({ user_id: user.id }).in('id', ids).is('user_id', null);
		if (e1) { console.error('[ordini-ospite] ordini non collegati:', e1.message); return 0; }
	}
	const { data: fatture } = await admin.from('invoices').select('id, email').is('user_id', null).ilike('email', email);
	const idf = soloSue(fatture ?? [], email);
	if (idf.length) {
		const { error: e2 } = await admin.from('invoices').update({ user_id: user.id }).in('id', idf).is('user_id', null);
		if (e2) console.error('[ordini-ospite] fatture non collegate:', e2.message);
	}
	return ids.length;
}
