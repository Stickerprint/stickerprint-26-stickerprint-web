import { materialLabel } from '$lib/account';
import { thumbOf, type OrderRow } from '$lib/dashboard/orders';
import { isWorkingDay, shiftWorkDays, todayIso } from '$lib/production/calendar';
import { loadSetup } from '$lib/server/produzione';
import { laminazione } from '$lib/studio/giornata';
import { studioOrderHref } from '$lib/studio/products';
import type { PageServerLoad } from './$types';

/** quanti giorni lavorativi si guarda avanti: gli ordini che partono domani e nei due giorni dopo */
const GIORNI = 3;
/** un ordine «in produzione» con la partenza passata da piu' di tanti giorni lavorativi non si ristampa da solo:
 *  quasi sempre e' gia' uscito e nessuno ha cambiato lo stato */
const ARRETRATO = 5;

export interface OrdineGiorno {
	id: string; numero: string; cliente: string; contatti: string[]; lavoro: string[]; pezzi: number; parte: string | null; express: boolean; note: string[];
	studio: string | null; prova: string | null; arretrato: boolean; kit: boolean;
}

/** `?stato=in_spedizione` legge (anche) gli ordini gia' passati in spedizione, `?tutte=1` senza limite di data: per rifare a mano
 *  i file di ordini gia' avanzati (Mattia, 18/12/2026). Senza parametri: il giro delle 9 di sempre. */
const STATI = ['in_produzione', 'in_spedizione'];

export const load: PageServerLoad = async ({ url, locals: { supabase } }) => {
	const stati = (url.searchParams.get('stato') ?? 'in_produzione').split(',').filter((s) => STATI.includes(s));
	const tutte = url.searchParams.get('tutte') === '1';
	const { calendar } = await loadSetup(supabase);
	const oggi = todayIso(calendar), fino = shiftWorkDays(oggi, GIORNI, calendar), vecchio = shiftWorkDays(oggi, -ARRETRATO, calendar);
	const { data } = await (() => { const q = supabase.from('orders').select('*').in('status', stati.length ? stati : ['in_produzione']); return tutte ? q : q.or(`ship_by.lte.${fino},ship_by.is.null`); })().order('ship_by', { ascending: true, nullsFirst: false }).order('created_at', { ascending: true }).order('id');
	const ordini = ((data ?? []) as OrderRow[])
		/* le spese di trasporto e simili non si stampano */
		.filter((r) => !/spese di trasporto|spedizione/i.test(r.description ?? ''))
		.map((r): OrdineGiorno => {
			const s = r.shipping ?? r.billing ?? {};
			const nome = [s.first_name, s.last_name].filter(Boolean).join(' ') || s.name || '';
			const misura = r.width_mm && r.height_mm ? `${String(r.width_mm).replace('.', ',')} × ${String(r.height_mm).replace('.', ',')} mm` : '';
			return {
				id: r.id, numero: r.number, cliente: r.customer_name || s.company || nome || r.email || '', pezzi: r.qty, parte: r.ship_by ?? null, express: !!r.express,
				contatti: [
					[s.company, nome].filter((x) => x && x !== r.customer_name).join(' · '),
					[s.street, [s.zip, s.city, s.province ? `(${s.province})` : ''].filter(Boolean).join(' '), s.country && s.country !== 'IT' ? s.country : ''].filter(Boolean).join(', '),
					[s.phone, r.email].filter(Boolean).join(' · ')
				].filter(Boolean),
				lavoro: [
					[r.product_name, misura, r.forma].filter(Boolean).join(' · '),
					r.materiale ? [materialLabel(r.materiale), laminazione(r.finitura ?? r.lamination)].join(' · ') : '',
					r.description && r.description !== r.product_name ? r.description : ''
				].filter(Boolean),
				note: [r.notes, r.internal_notes].filter((x): x is string => !!x),
				studio: studioOrderHref(r.product_slug, r.id), prova: thumbOf(r), arretrato: !!r.ship_by && r.ship_by < vecchio, kit: r.product_slug === 'kit_adesivi'
			};
		});
	return { oggi, fino, lavorativo: isWorkingDay(oggi, calendar), ordini };
};
