import type { PageServerLoad } from './$types';
import { trimestreAttuale } from '$lib/finanza/iva';
import { ivaAnno, loadConti, oggiItalia, riepilogoScadenze, scadenzeAttive, scadenzePassive } from '$lib/server/finanza';

export const load: PageServerLoad = async ({ locals: { supabase } }) => {
	const { conti, errore } = await loadConti(supabase);
	if (errore) return { errore, conti: [], oggi: oggiItalia(), incassi: null, pagamenti: null, prossime: [], iva: null };
	const oggi = oggiItalia();
	const [attive, passive, ivaDati] = await Promise.all([scadenzeAttive(supabase), scadenzePassive(supabase), ivaAnno(supabase, Number(oggi.slice(0, 4)), oggi)]);
	const ti = ivaDati.errore ? null : trimestreAttuale(ivaDati.trimestri);
	const iva = ti ? { n: ti.n, stato: ti.stato, ivaDebito: ti.ivaDebito, ivaCredito: ti.ivaCredito, daVersare: ti.daVersare, creditoDaRiportare: ti.creditoDaRiportare, scadenza: ti.scadenza, incompleta: ivaDati.mancanti.length > 0 } : null;
	const fra14 = new Date(Date.parse(`${oggi}T12:00:00Z`) + 14 * 86400000).toISOString().slice(0, 10);
	const prossime = [...attive, ...passive].filter((s) => s.due <= fra14).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 40)
		.map((s) => ({ key: s.key, kind: s.kind, due: s.due, amount: s.amount, number: s.number, name: s.name, invoice_id: s.invoice_id ?? null }));
	return { errore: null, conti: conti.filter((c) => c.active), oggi, incassi: riepilogoScadenze(attive, oggi), pagamenti: riepilogoScadenze(passive, oggi), prossime, iva };
};
