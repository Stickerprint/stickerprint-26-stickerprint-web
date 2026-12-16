import { env } from '$env/dynamic/private';

/**
 * Feed e follower di instagram.com/stickerprint.it.
 * 1) Instagram Graph API con INSTAGRAM_ACCESS_TOKEN (e INSTAGRAM_USER_ID);
 * 2) senza token, o se Instagram non risponde: nessuna foto e il numero di follower scritto a mano in home.
 * I dati sono tenuti in memoria mezz'ora: la home li rilegge ogni minuto per il contatore live.
 */
export interface IgMedia { id: string; permalink: string; image: string; caption: string; isVideo: boolean }
export interface IgData { username: string; profileUrl: string; followers: number | null; media: IgMedia[]; live: boolean; source: 'graph' | 'static'; updatedAt: string }

const PROFILE = 'https://www.instagram.com/stickerprint.it/';
const TTL_MS = 30 * 60 * 1000;          // il feed si rinnova ogni 30 minuti, in sottofondo
let refreshing: Promise<void> | null = null;
/* senza feed vero non si mostra nessuna foto: la griglia in home sparisce e restano titolo e bottone (le foto fisse di una volta non erano nostre, tolte il 16/12/2026) */
const FALLBACK: IgData = { username: 'stickerprint.it', profileUrl: PROFILE, followers: null, media: [], live: false, source: 'static', updatedAt: new Date(0).toISOString() };
let cache: { at: number; data: IgData } | null = null;

async function fromGraph(): Promise<IgData | null> {
	const token = env.INSTAGRAM_ACCESS_TOKEN;
	const userId = env.INSTAGRAM_USER_ID || 'me';
	if (!token) return null;
	const base = `https://graph.instagram.com/v21.0/${userId}`;
	const [profileRes, mediaRes] = await Promise.all([
		fetch(`${base}?fields=username,followers_count,media_count&access_token=${token}`),
		fetch(`${base}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink&limit=8&access_token=${token}`)
	]);
	if (!profileRes.ok || !mediaRes.ok) throw new Error(`Instagram API ${profileRes.status}/${mediaRes.status}`);
	const profile = (await profileRes.json()) as { username?: string; followers_count?: number };
	const media = (await mediaRes.json()) as { data?: { id: string; caption?: string; media_type: string; media_url?: string; thumbnail_url?: string; permalink: string }[] };
	const list = (media.data ?? []).filter((m) => m.media_url || m.thumbnail_url).slice(0, 8).map((m) => ({ id: m.id, permalink: m.permalink, image: (m.media_type === 'VIDEO' ? m.thumbnail_url : m.media_url) ?? m.media_url ?? '', caption: (m.caption ?? '').slice(0, 140), isVideo: m.media_type === 'VIDEO' }));
	return { username: profile.username ?? 'stickerprint.it', profileUrl: PROFILE, followers: profile.followers_count ?? null, media: list.length >= 4 ? list : [], live: true, source: 'graph', updatedAt: new Date().toISOString() };
}

async function aggiorna(): Promise<void> {
	try {
		const data = await fromGraph();
		if (data) cache = { at: Date.now(), data };
	} catch (e) { console.warn('[instagram] uso il feed statico:', e); }
}

/* La home non aspetta mai Instagram: se c'e' un feed in cache (anche vecchio) lo
   restituisce subito e lo rinnova in sottofondo; alla prima richiesta aspetta al
   massimo 2,5 secondi, poi mostra il feed statico e continua a caricare. */
export async function getInstagram(opts: { attendi?: boolean } = {}): Promise<IgData> {
	if (cache && Date.now() - cache.at < TTL_MS) return cache.data;
	if (!refreshing) refreshing = aggiorna().finally(() => { refreshing = null; });
	if (cache) return cache.data;
	/* la pagina non aspetta (mostra il feed statico e il browser lo rilegge subito da
	   /api/instagram); l'API invece aspetta Instagram fino a 14 secondi */
	if (!opts.attendi) return FALLBACK;
	await Promise.race([refreshing, new Promise((r) => setTimeout(r, 14000))]);
	const dopo = cache as { at: number; data: IgData } | null;
	return dopo?.data ?? FALLBACK;
}
