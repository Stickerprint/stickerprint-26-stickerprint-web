import { describe, expect, it } from 'vitest';
import { originePerEmail } from './seo';

/* I cron di Vercel chiamano l'indirizzo del deployment: i link delle email devono portare comunque al dominio vero */
describe('originePerEmail', () => {
	it("dall'indirizzo del deployment (cron di Vercel) scrive il dominio definitivo", () => {
		expect(originePerEmail(new URL('https://stickerprint-ko7rz2uci-stickerprint-26.vercel.app/api/reviews/remind'))).toBe('https://stickerprint.it');
		expect(originePerEmail(new URL('https://stickerprint-web.vercel.app/api/reviews/remind'))).toBe('https://stickerprint.it');
	});
	it('dal dominio vero e in locale lascia l\'origine della richiesta', () => {
		expect(originePerEmail(new URL('https://stickerprint.it/api/reviews/remind?orders=SP00726'))).toBe('https://stickerprint.it');
		expect(originePerEmail(new URL('http://localhost:5173/api/reviews/remind'))).toBe('http://localhost:5173');
	});
	it('non si fa ingannare da un nome che contiene vercel.app in mezzo', () => {
		expect(originePerEmail(new URL('https://vercel.app.esempio.it/x'))).toBe('https://vercel.app.esempio.it');
	});
});
