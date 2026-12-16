import { env } from '$env/dynamic/private';

/**
 * Feed e follower di instagram.com/stickerprint.it, letti direttamente da Meta con le nostre chiavi.
 * 1) INSTAGRAM_ACCESS_TOKEN (accesso con Instagram, graph.instagram.com), se c'e';
 * 2) META_ADS_ACCESS_TOKEN, il token dell'area Marketing: serve che abbia anche i permessi
 *    instagram_basic, pages_show_list e pages_read_engagement e la pagina assegnata;
 * 3) se nessuna delle due risponde: nessuna foto e il numero di follower scritto a mano in home.
 * I dati sono tenuti in memoria mezz'ora: la home li rilegge ogni minuto per il contatore live.
 * Il motivo dell'ultimo tentativo fallito si legge in Marketing > Impostazioni (statoInstagram).
 */
export interface IgMedia { id: string; permalink: string; image: string; caption: string; isVideo: boolean }
export interface IgData { username: string; profileUrl: string; followers: number | null; media: IgMedia[]; live: boolean; source: 'graph' | 'meta' | 'static'; updatedAt: string }

const PROFILE = 'https://www.instagram.com/stickerprint.it/';
const TTL_MS = 30 * 60 * 1000;          // il feed si rinnova ogni 30 minuti, in sottofondo
let refreshing: Promise<void> | null = null;
/* senza feed vero non si mostra nessuna foto: la griglia in home sparisce e restano titolo e bottone (le foto fisse di una volta non erano nostre, tolte il 16/12/2026) */
const FALLBACK: IgData = { username: 'stickerprint.it', profileUrl: PROFILE, followers: null, media: [], live: false, source: 'static', updatedAt: new Date(0).toISOString() };
let cache: { at: number; data: IgData } | null = null;
const RIPROVA_MS = 5 * 60 * 1000;
let fallitoAt = 0;

type MediaGrezzo = { id: string; caption?: string; media_type: string; media_url?: string; thumbnail_url?: string; permalink: string };
type Conto = { id: string; username?: string };

/** Da post di Instagram a foto della griglia: i video mostrano la copertina, chi non ha un'immagine si salta. */
export function daMedia(lista: MediaGrezzo[] | undefined): IgMedia[] {
	return (lista ?? [])
		.map((m) => ({ id: m.id, permalink: m.permalink, image: (m.media_type === 'VIDEO' ? m.thumbnail_url ?? m.media_url : m.media_url ?? m.thumbnail_url) ?? '', caption: (m.caption ?? '').split('\n')[0].slice(0, 120), isVideo: m.media_type === 'VIDEO' }))
		.filter((m) => m.image)
		.slice(0, 8);
}
/** Fra gli account Instagram che il token vede, il nostro; se il nome non torna, il primo. */
export function scegliConto(conti: Conto[]): Conto | null {
	return conti.find((c) => (c.username ?? '').toLowerCase() === 'stickerprint.it') ?? conti[0] ?? null;
}
function componi(profilo: { username?: string; followers_count?: number }, media: MediaGrezzo[] | undefined, source: 'graph' | 'meta'): IgData {
	const list = daMedia(media);
	return { username: profilo.username ?? 'stickerprint.it', profileUrl: PROFILE, followers: profilo.followers_count ?? null, media: list.length >= 4 ? list : [], live: true, source, updatedAt: new Date().toISOString() };
}

/* una chiamata a Meta o a Instagram: l'errore porta le parole della piattaforma, mai l'indirizzo (che contiene il token) */
async function chiedi<T>(base: string, path: string, params: Record<string, string>, token: string): Promise<T> {
	let r: Response;
	try { r = await fetch(`${base}/${path}?${new URLSearchParams({ ...params, access_token: token })}`, { signal: AbortSignal.timeout(10000) }); }
	catch (e) { throw new Error(e instanceof Error && e.name === 'TimeoutError' ? 'nessuna risposta in 10 secondi' : 'rete non raggiungibile'); }
	const j = (await r.json().catch(() => ({}))) as { error?: { message?: string; code?: number } };
	if (!r.ok || j.error) throw new Error(j.error?.message ? `${j.error.message}${j.error.code ? ` (codice ${j.error.code})` : ''}` : `risposta ${r.status}`);
	return j as T;
}
const CAMPI_PROFILO = 'username,followers_count,media_count';
const CAMPI_MEDIA = 'id,caption,media_type,media_url,thumbnail_url,permalink';

/** Strada 1: token dell'accesso con Instagram (graph.instagram.com). Dura 60 giorni, va rinnovato. */
async function fromGraph(): Promise<IgData | null> {
	const token = env.INSTAGRAM_ACCESS_TOKEN;
	if (!token) return null;
	const base = 'https://graph.instagram.com/v21.0';
	const id = env.INSTAGRAM_USER_ID || 'me';
	const [profilo, media] = await Promise.all([
		chiedi<{ username?: string; followers_count?: number }>(base, id, { fields: CAMPI_PROFILO }, token),
		chiedi<{ data?: MediaGrezzo[] }>(base, `${id}/media`, { fields: CAMPI_MEDIA, limit: '12' }, token)
	]);
	return componi(profilo, media.data, 'graph');
}

/** Strada 2: lo stesso token Meta dell'area Marketing (utente di sistema, senza scadenza), se puo' leggere l'account Instagram. */
let contoMeta: string | null = null;
async function trovaContoMeta(base: string, token: string): Promise<string> {
	if (contoMeta) return contoMeta;
	if (/^\d+$/.test(env.INSTAGRAM_USER_ID ?? '')) return (contoMeta = env.INSTAGRAM_USER_ID as string);
	const motivi: string[] = [];
	const conti: Conto[] = [];
	/* tre posti dove Meta elenca gli account Instagram: le pagine del token, l'account pubblicitario, il Business Manager */
	try {
		const p = await chiedi<{ data?: { instagram_business_account?: Conto }[] }>(base, 'me/accounts', { fields: 'instagram_business_account{id,username}', limit: '50' }, token);
		for (const x of p.data ?? []) if (x.instagram_business_account) conti.push(x.instagram_business_account);
		if (!conti.length) motivi.push('pagine: nessuna pagina con Instagram assegnata al token');
	} catch (e) { motivi.push(`pagine: ${(e as Error).message}`); }
	const acc = (env.META_ADS_ACCOUNT_ID ?? '').trim();
	if (!conti.length && acc) {
		const act = acc.startsWith('act_') ? acc : `act_${acc}`;
		try {
			const b = await chiedi<{ business?: { id: string } }>(base, act, { fields: 'business' }, token);
			if (b.business?.id) {
				const p = await chiedi<{ data?: Conto[] }>(base, `${b.business.id}/instagram_business_accounts`, { fields: 'id,username', limit: '50' }, token);
				conti.push(...(p.data ?? []));
			}
			if (!conti.length) motivi.push('Business Manager: nessun account Instagram');
		} catch (e) { motivi.push(`Business Manager: ${(e as Error).message}`); }
	}
	if (!conti.length && acc) {
		const act = acc.startsWith('act_') ? acc : `act_${acc}`;
		try {
			const p = await chiedi<{ data?: Conto[] }>(base, `${act}/instagram_accounts`, { fields: 'id,username', limit: '50' }, token);
			conti.push(...(p.data ?? []));
			if (!conti.length) motivi.push('account pubblicitario: nessun account Instagram');
		} catch (e) { motivi.push(`account pubblicitario: ${(e as Error).message}`); }
	}
	const scelto = scegliConto(conti);
	if (!scelto) throw new Error(`il token Meta non vede l'account Instagram (${motivi.join('; ')})`);
	return (contoMeta = scelto.id);
}
async function fromMeta(): Promise<IgData | null> {
	const token = env.META_ADS_ACCESS_TOKEN;
	if (!token) return null;
	const base = `https://graph.facebook.com/${env.META_API_VERSION || 'v25.0'}`;
	const id = await trovaContoMeta(base, token);
	try {
		const [profilo, media] = await Promise.all([
			chiedi<{ username?: string; followers_count?: number }>(base, id, { fields: CAMPI_PROFILO }, token),
			chiedi<{ data?: MediaGrezzo[] }>(base, `${id}/media`, { fields: CAMPI_MEDIA, limit: '12' }, token)
		]);
		return componi(profilo, media.data, 'meta');
	} catch (e) { contoMeta = null; throw new Error(`il token Meta trova l'account ma non puo' leggerlo: ${(e as Error).message}`); }
}

/* l'ultimo tentativo, per la scheda in Marketing > Impostazioni: collegato, non collegato o il motivo dell'errore */
export interface IgStato { quando: string | null; fonte: 'graph' | 'meta' | null; follower: number | null; foto: number; errore: string | null; configurato: boolean }
let stato: IgStato = { quando: null, fonte: null, follower: null, foto: 0, errore: null, configurato: false };
export const statoInstagram = (): IgStato => ({ ...stato, configurato: Boolean(env.INSTAGRAM_ACCESS_TOKEN || env.META_ADS_ACCESS_TOKEN) });

async function aggiorna(): Promise<void> {
	const errori: string[] = [];
	let data: IgData | null = null;
	for (const strada of [fromGraph, fromMeta]) {
		try { data = await strada(); } catch (e) { errori.push(e instanceof Error ? e.message : 'errore'); }
		if (data) break;
	}
	const quando = new Date().toISOString();
	if (data) {
		cache = { at: Date.now(), data }; fallitoAt = 0;
		stato = { quando, fonte: data.source as 'graph' | 'meta', follower: data.followers, foto: data.media.length, errore: null, configurato: true };
	} else {
		fallitoAt = Date.now();
		stato = { quando, fonte: null, follower: null, foto: 0, errore: errori.join(' · ') || null, configurato: errori.length > 0 };
		if (errori.length) console.warn('[instagram] feed non letto:', errori.join(' · '));
	}
}

/* La home non aspetta mai Instagram: se c'e' un feed in cache (anche vecchio) lo
   restituisce subito e lo rinnova in sottofondo; alla prima richiesta aspetta al
   massimo 2,5 secondi, poi mostra il feed statico e continua a caricare. */
export async function getInstagram(opts: { attendi?: boolean } = {}): Promise<IgData> {
	if (cache && Date.now() - cache.at < TTL_MS) return cache.data;
	/* dopo un rifiuto si riprova ogni 5 minuti, non a ogni visita: Meta conta le chiamate */
	if (!refreshing && Date.now() - fallitoAt < RIPROVA_MS) return cache?.data ?? FALLBACK;
	if (!refreshing) refreshing = aggiorna().finally(() => { refreshing = null; });
	if (cache) return cache.data;
	/* la pagina non aspetta (mostra il feed statico e il browser lo rilegge subito da
	   /api/instagram); l'API invece aspetta Instagram fino a 14 secondi */
	if (!opts.attendi) return FALLBACK;
	await Promise.race([refreshing, new Promise((r) => setTimeout(r, 14000))]);
	const dopo = cache as { at: number; data: IgData } | null;
	return dopo?.data ?? FALLBACK;
}
