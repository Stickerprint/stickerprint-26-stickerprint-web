import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const TOKEN = 'TOKEN-SEGRETO-DI-PROVA';
vi.mock('$env/dynamic/private', () => ({ env: { META_ADS_ACCESS_TOKEN: 'TOKEN-SEGRETO-DI-PROVA', META_ADS_ACCOUNT_ID: '123' } }));

const post = (n: number, tipo = 'IMAGE') => ({ id: `p${n}`, media_type: tipo, media_url: tipo === 'VIDEO' ? undefined : `https://cdn.example/${n}.jpg`, thumbnail_url: tipo === 'VIDEO' ? `https://cdn.example/${n}-copertina.jpg` : undefined, permalink: `https://www.instagram.com/p/${n}/`, caption: `Riga uno ${n}\nriga due` });
const risposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

/* ogni prova riparte da un modulo pulito: cache, conto trovato e ultimo stato stanno in memoria */
async function modulo() { vi.resetModules(); return await import('./instagram'); }
let chiamate: string[] = [];
function meta(rotte: Record<string, () => Response>) {
	chiamate = [];
	vi.stubGlobal('fetch', vi.fn(async (u: string | URL) => {
		const url = new URL(String(u));
		chiamate.push(url.pathname);
		const chiave = Object.keys(rotte).find((k) => url.pathname.endsWith(k));
		return chiave ? rotte[chiave]() : risposta({ error: { message: 'Unsupported get request', code: 100 } }, 400);
	}));
}
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('feed Instagram dal token Meta', () => {
	it('legge follower e foto quando il token vede la pagina con Instagram', async () => {
		meta({
			'/me/accounts': () => risposta({ data: [{ instagram_business_account: { id: '999', username: 'altro' } }, { instagram_business_account: { id: '178', username: 'stickerprint.it' } }] }),
			'/178/media': () => risposta({ data: [post(1), post(2, 'VIDEO'), post(3), post(4), post(5)] }),
			'/178': () => risposta({ username: 'stickerprint.it', followers_count: 9061 })
		});
		const { getInstagram, statoInstagram } = await modulo();
		const ig = await getInstagram({ attendi: true });
		expect(ig.source).toBe('meta');
		expect(ig.followers).toBe(9061);
		expect(ig.media).toHaveLength(5);
		expect(ig.media[1]).toMatchObject({ isVideo: true, image: 'https://cdn.example/2-copertina.jpg', caption: 'Riga uno 2' });
		expect(statoInstagram()).toMatchObject({ fonte: 'meta', follower: 9061, foto: 5, errore: null });
	});

	it('senza permessi non mostra foto, dice il motivo di Meta e non scrive mai il token', async () => {
		meta({ '/123': () => risposta({ business: { id: '55' } }) });
		const { getInstagram, statoInstagram } = await modulo();
		const ig = await getInstagram({ attendi: true });
		expect(ig.source).toBe('static');
		expect(ig.media).toEqual([]);
		const s = statoInstagram();
		expect(s.fonte).toBeNull();
		expect(s.errore).toContain('non vede l\'account Instagram');
		expect(s.errore).toContain('Unsupported get request');
		expect(s.errore).not.toContain(TOKEN);
		expect(JSON.stringify((console.warn as unknown as { mock: { calls: unknown[] } }).mock.calls)).not.toContain(TOKEN);
	});

	it('dopo un rifiuto non richiama Meta a ogni visita', async () => {
		meta({});
		const { getInstagram } = await modulo();
		await getInstagram({ attendi: true });
		const prima = chiamate.length;
		await getInstagram({ attendi: true });
		await getInstagram();
		expect(chiamate.length).toBe(prima);
	});

	it('con meno di 4 foto tiene i follower e lascia vuota la griglia', async () => {
		meta({
			'/me/accounts': () => risposta({ data: [{ instagram_business_account: { id: '178', username: 'stickerprint.it' } }] }),
			'/178/media': () => risposta({ data: [post(1), post(2)] }),
			'/178': () => risposta({ username: 'stickerprint.it', followers_count: 9100 })
		});
		const { getInstagram } = await modulo();
		const ig = await getInstagram({ attendi: true });
		expect(ig.followers).toBe(9100);
		expect(ig.media).toEqual([]);
	});
});
