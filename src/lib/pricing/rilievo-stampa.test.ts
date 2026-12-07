/** Adesivi in rilievo: dal 7/12/2026 si vende solo la stampa UV opaca (Mattia). */
import { describe, expect, it } from 'vitest';
import { DEFAULT_ENGINES, mergeConfig, showFinishStep, RILIEVO_NOTE } from './engine';

/* quello che c'e' salvato in dashboard dal 22/9/2026: tutte e due le voci visibili e la frase di prima */
const SALVATO = { version: 3, finishTitle: 'Stampa', finishNote: "L'effetto rilievo è sempre lucido.", finishes: [
	{ id: 'uv-opaca', label: 'UV opaca', description: 'Satinata, senza riflessi', tag: 'Consigliato', laminate: true, visible: true },
	{ id: 'uv-lucida', label: 'UV lucida', description: 'Brillante, riflette la luce', laminate: true, visible: true }
] };

describe('adesivi in rilievo: blocco «Stampa»', () => {
	it('si sceglie solo la UV opaca, anche con il listino salvato che dà la lucida per visibile', () => {
		for (const cfg of [DEFAULT_ENGINES.adesivi_rilievo, mergeConfig(DEFAULT_ENGINES.adesivi_rilievo, SALVATO)]) {
			expect(cfg.finishes.filter((f) => f.visible).map((f) => f.id)).toEqual(['uv-opaca']);
			/* la lucida resta nel listino per gli ordini già fatti */
			expect(cfg.finishes.find((f) => f.id === 'uv-lucida')).toMatchObject({ visible: false, ritirata: true, laminate: true });
		}
	});
	it('il blocco resta sul sito anche con una voce sola, con la nota riconosciuta', () => {
		const cfg = mergeConfig(DEFAULT_ENGINES.adesivi_rilievo, SALVATO);
		expect(showFinishStep(cfg)).toBe(true);
		expect(RILIEVO_NOTE).toContain(cfg.finishNote);
		expect(RILIEVO_NOTE).toContain(DEFAULT_ENGINES.adesivi_rilievo.finishNote);
	});
	it('gli altri prodotti non cambiano: tre finiture = passo visibile, solo «nessuna» o niente = nascosto', () => {
		expect(showFinishStep(DEFAULT_ENGINES.adesivi_personalizzati)).toBe(true);
		const solo = (ids: string[]) => ({ ...DEFAULT_ENGINES.adesivi_personalizzati, finishes: DEFAULT_ENGINES.adesivi_personalizzati.finishes.map((f) => ({ ...f, visible: ids.includes(f.id) })) });
		expect(showFinishStep(solo(['nessuna']))).toBe(false);
		expect(showFinishStep(solo([]))).toBe(false);
		expect(showFinishStep(DEFAULT_ENGINES.adesivi_resinati)).toBe(false);
	});
});
