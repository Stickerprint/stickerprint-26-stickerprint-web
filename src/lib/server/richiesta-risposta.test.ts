import { describe, expect, it } from 'vitest';
import { FIRMA_STAFF, requestReplyEmail } from './email-templates';
import { rispostaStandardRichiesta } from '$lib/dashboard/richieste';

/* Mattia, 17/12/2026: la risposta standard col preventivo allegato saluta e si firma da sola; l'email non deve ripeterli */
const LINGUE = ['it', 'en', 'es', 'fr', 'de', 'nl'] as const;
const conta = (s: string, x: string) => s.split(x).length - 1;

describe('risposta a una richiesta aziende', () => {
	it('il testo standard in italiano è quello scritto da Mattia', () => {
		const t = rispostaStandardRichiesta('it');
		expect(t.startsWith('Ciao! grazie di averci contattato')).toBe(true);
		expect(t).toContain('ti alleghiamo alla presente il preventivo richiesto');
		expect(t).toContain('🚀');
		expect(t.endsWith(FIRMA_STAFF)).toBe(true);
	});
	it.each(LINGUE)('con il testo standard niente doppio saluto e una sola firma (%s)', (lang) => {
		const e = requestReplyEmail({ name: 'Monika', body: rispostaStandardRichiesta(lang), author: 'Mario Bianchi', quoteHref: 'https://stickerprint.it/preventivo/abc' }, lang);
		expect(e.html).not.toContain('Monika');
		expect(conta(e.html, FIRMA_STAFF)).toBe(1);
		expect(e.html).toContain('href="https://stickerprint.it/preventivo/abc"');
		expect(e.html).not.toContain('Mario Bianchi');
	});
	it('una risposta scritta a mano tiene saluto, firma e nessun bottone', () => {
		const e = requestReplyEmail({ name: 'Monika', body: 'Ti confermiamo che si può fare.', author: 'Mario Bianchi' }, 'it');
		expect(e.html).toContain('Monika');
		expect(conta(e.html, FIRMA_STAFF)).toBe(1);
		expect(e.html).not.toContain('/preventivo/');
	});
});
