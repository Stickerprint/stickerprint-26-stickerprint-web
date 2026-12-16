import { error, redirect } from '@sveltejs/kit';
import { loadEngine } from '$lib/server/pricing';
import { STUDIO_PRODUCTS, studioProduct } from '$lib/studio/products';
import type { FoglioLayout } from '$lib/studio/foglio';

/** foglio di adesivi composto sul sito: il PNG stampabile, la disposizione e i file dei singoli design */
type FoglioOrdine = { url: string; layout: FoglioLayout; designs: Record<string, { url: string; name: string }>; sfondo: string | null };
/** un pezzo del kit: il suo file, la sua anteprima approvata e le regolazioni del cliente (mancano negli ordini prima del 16/12/2026) */
type PezzoKit = { id: string; nome: string; cavallotto: boolean; url: string; file: string; prova: string | null; forma: string | null; w: number; h: number; stato: Record<string, unknown> | null };
import type { PageServerLoad } from './$types';

/** file dell'ordine: percorso nel bucket privato -> link firmato; un indirizzo completo resta com'e' */
async function signed(supabase: App.Locals['supabase'], path: string | null | undefined) {
	if (!path) return null;
	if (/^https?:\/\//.test(path)) return path;
	const { data } = await supabase.storage.from('order-files').createSignedUrl(path, 3600);
	return data?.signedUrl ?? null;
}

export const load: PageServerLoad = async ({ params, url, locals: { supabase } }) => {
	let product = studioProduct(params.product);
	if (!product) error(404, 'Prodotto non trovato');

	/* aperto dalla dashboard: /studio/<prodotto>?ordine=<id> */
	const orderId = url.searchParams.get('ordine');
	let order: null | {
		id: string; number: string; productName: string; forma: string | null; materiale: string | null; finitura: string | null;
		w: number; h: number; qty: number; fileUrl: string | null; fileName: string | null; previewUrl: string | null; engineState: Record<string, unknown> | null; folder: boolean;
		/** la prova e' quella uscita dal motore (non una caricata a mano dallo staff): si puo' pretendere che combaci */
		provaMotore: boolean;
		/** approvato prima che il contorno bianco del cliente restasse bianco (16/12/2026) */
		primaContorno: boolean;
		/** foglio di adesivi composto sul sito: il PNG stampabile e la disposizione degli adesivi */
		foglio: FoglioOrdine | null;
		/** kit: i pezzi della cartella, da lavorare uno alla volta */
		kit: PezzoKit[] | null;
	} = null;
	if (orderId) {
		const { data: o } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle();
		if (!o) error(404, 'Ordine non trovato');
		// il prodotto giusto per quell'ordine
		const target = o.product_slug === 'kit_adesivi' ? 'kit-adesivi' : STUDIO_PRODUCTS.find((p) => p.engineSlug === o.product_slug && !p.kit)?.id;
		if (target && target !== product.id) redirect(303, `/studio/${target}?ordine=${orderId}`);
		product = studioProduct(target ?? product.id) ?? product;
		const folder = typeof o.file_path === 'string' && o.file_path.endsWith('/');
		let foglio: FoglioOrdine | null = null;
		if (folder && o.product_slug === 'fogli_adesivi') {
			const dir = o.file_path as string;
			const [png, lay, lista] = await Promise.all([
				signed(supabase, dir + 'foglio.png'),
				supabase.storage.from('order-files').download(dir + 'layout.json'),
				supabase.storage.from('order-files').list(dir.replace(/\/$/, ''), { limit: 50 })
			]);
			if (png && lay.data) {
				try {
					const layout = JSON.parse(await lay.data.text()) as FoglioLayout;
					if (layout?.sheet?.w > 0 && Array.isArray(layout.stickers)) {
						/* i file dei singoli design: servono a ricostruire il tracciato negli ordini fatti prima che il sito lo salvasse */
						const designs: Record<string, { url: string; name: string }> = {};
						let sfondo: string | null = null;
						for (const f of lista.data ?? []) {
							if (/^sfondo\./.test(f.name)) { sfondo = await signed(supabase, dir + f.name); continue; }
							const m = /^design-(\d+)\./.exec(f.name);
							if (!m) continue;
							const u = await signed(supabase, dir + f.name);
							if (u) designs[m[1]] = { url: u, name: f.name };
						}
						foglio = { url: png, layout, designs, sfondo };
					}
				} catch { /* layout illeggibile: si lavora come cartella */ }
			}
		}
		let kit: PezzoKit[] | null = null;
		if (folder && o.product_slug === 'kit_adesivi') {
			const dir = o.file_path as string;
			const { data: lista } = await supabase.storage.from('order-files').list(dir.replace(/\/$/, ''), { limit: 50 });
			const nomi = (lista ?? []).map((f) => f.name);
			type Lay = { cavallotto?: { w?: number; h?: number; stato?: Record<string, unknown> | null }; pezzi?: { n: number; forma?: string; w?: number; h?: number; stato?: Record<string, unknown> | null }[] };
			let lay: Lay = {};
			if (nomi.includes('layout.json')) {
				try { const { data: l } = await supabase.storage.from('order-files').download(dir + 'layout.json'); if (l) lay = JSON.parse(await l.text()) as Lay; } catch { /* kit senza disposizione leggibile: si apre solo il file */ }
			}
			const pezzi = await Promise.all(nomi.map(async (f): Promise<PezzoKit | null> => {
				const m = /^(cavallotto|adesivo-(\d+))\./.exec(f);
				if (!m) return null;
				const url = await signed(supabase, dir + f);
				if (!url) return null;
				const cav = m[1] === 'cavallotto', n = Number(m[2]) || 0;
				const l = cav ? lay.cavallotto : lay.pezzi?.find((x) => x.n === n);
				const pv = cav ? 'prova-cavallotto.png' : `prova-${n}.png`;
				return { id: m[1], nome: cav ? 'Cavallotto' : `Adesivo ${n}`, cavallotto: cav, url, file: f, prova: nomi.includes(pv) ? await signed(supabase, dir + pv) : null, forma: cav ? null : ((l as { forma?: string } | undefined)?.forma ?? null), w: Number(l?.w) || 0, h: Number(l?.h) || 0, stato: l?.stato ?? null };
			}));
			kit = pezzi.filter((x): x is PezzoKit => !!x).sort((a, b) => Number(a.cavallotto) - Number(b.cavallotto) || a.id.localeCompare(b.id, 'it', { numeric: true }));
			if (!kit.length) kit = null;
		}
		/* riordini fatti prima che portassero con se' le regolazioni (16/12/2026): si prendono dall'ordine di partenza,
		   stesso file e stesso pezzo */
		let stato = (o.engine_state as Record<string, unknown> | null) ?? null;
		const origine = !stato && typeof o.notes === 'string' ? /Riordino di (SP[A-Z]*\d+)/.exec(o.notes)?.[1] : null;
		if (origine && o.file_path) {
			const { data: prima } = await supabase.from('orders').select('engine_state').eq('number', origine).eq('file_path', o.file_path).not('engine_state', 'is', null).limit(1).maybeSingle();
			stato = (prima?.engine_state as Record<string, unknown> | null) ?? null;
		}
		order = {
			id: o.id, number: o.number, productName: o.product_name, forma: o.forma, materiale: o.materiale, finitura: o.finitura,
			w: Number(o.width_mm) || 0, h: Number(o.height_mm) || 0, qty: Number(o.qty) || 0,
			fileUrl: folder ? null : await signed(supabase, o.file_path),
			fileName: typeof o.file_path === 'string' ? (o.file_path.split('/').pop() || null) : null,
			previewUrl: await signed(supabase, o.proof_url ?? o.preview_url),
			provaMotore: !!o.preview_url && (!o.proof_url || o.proof_url === o.preview_url),
			primaContorno: String(o.created_at ?? '') < '2026-12-16T18:00',
			engineState: stato,
			folder,
			foglio,
			kit
		};
	}
	const { config } = await loadEngine(supabase, product.engineSlug);
	return { product, cfg: config, order };
};
