import type { PageServerLoad } from './$types';
import { ivaAnno, oggiItalia } from '$lib/server/finanza';
import { trimestreAttuale } from '$lib/finanza/iva';

const MAX_RIGHE = 300;

export const load: PageServerLoad = async ({ url, locals: { supabase } }) => {
	const oggi = oggiItalia(), annoOggi = Number(oggi.slice(0, 4));
	const chiesto = Number(url.searchParams.get('anno'));
	const anno = chiesto >= 2020 && chiesto <= annoOggi ? chiesto : annoOggi;
	const iva = await ivaAnno(supabase, anno, oggi);
	if (iva.errore) return { errore: iva.errore, anno, annoOggi, oggi, mancanti: [], trimestri: [], scelto: null, max: MAX_RIGHE };
	const t = Number(url.searchParams.get('t'));
	const scelto = iva.trimestri.find((x) => x.n === t) ?? trimestreAttuale(iva.trimestri);
	// al browser vanno i numeri di tutti i trimestri ma i documenti solo di quello aperto
	const trimestri = iva.trimestri.map(({ vendite, acquisti, ...r }) => ({ ...r, nVendite: vendite.length, nAcquisti: acquisti.length }));
	return { errore: null, anno, annoOggi, oggi, mancanti: iva.mancanti, trimestri, max: MAX_RIGHE, scelto: { n: scelto.n, vendite: scelto.vendite.slice(0, MAX_RIGHE), acquisti: scelto.acquisti.slice(0, MAX_RIGHE) } };
};
