import { describe, expect, it } from 'vitest';
import { DEFAULT_ENGINES, quoteWith, type EngineConfig } from '$lib/pricing/engine';
import { listinoIniziale, listinoPubblico, type Listino } from '$lib/pricing/listino';
import { componiPreventivo, leggiRichiesta, scontoIn } from './preventivo-auto';

const conListino = (L: Listino): Record<string, EngineConfig> => Object.fromEntries(Object.entries(DEFAULT_ENGINES).map(([slug, cfg]) => [slug, L.prodotti.some((p) => p.id === slug) ? { ...cfg, listino: { L: listinoPubblico(L, slug), slug } } : cfg]));
const engines = conListino(listinoIniziale());

/* la richiesta vera che Mattia ha portato come esempio (KLENKdesign, 15/12/2026) */
const KLENK = `iamo uno studio grafico e rivenditore e vorremmo richiedervi un preventivo per la produzione di 4 modelli, con una quantità di 1.000 pezzi per modello (totale 4.000 pezzi).
Ecco le misure richieste:
etichetta resinata : 5 × 1,5 cm – 1.000 pz
etichetta grande: 7 × 2 cm – 1.000 pz
etichetta media: 5 × 2 cm – 1.000 pz
etichetta piccola: 3,5 × 1,5 cm – 1.000 pz
Nota importante sull'adesione: tutti gli adesivi devono avere una tenuta / adesione estremamente forte
Restiamo a disposizione per eventuali chiarimenti e vi ringraziamo in anticipo per il riscontro.`;

describe('lettura a regole della richiesta', () => {
	it('legge i quattro modelli della richiesta KLENK con misura, quantità, prodotto e materiale', () => {
		const l = leggiRichiesta(KLENK);
		expect(l.righe.map((r) => [r.nome, r.prodotto, r.w, r.h, r.qty, r.materiale])).toEqual([
			['Etichetta resinata', 'adesivi_resinati', 50, 15, 1000, 'super'],
			['Etichetta grande', 'etichette', 70, 20, 1000, 'super'],
			['Etichetta media', 'etichette', 50, 20, 1000, 'super'],
			['Etichetta piccola', 'etichette', 35, 15, 1000, 'super']
		]);
		expect(l.note.join(' ')).toMatch(/adesione forte/);
		expect(l.sconto).toBeNull();
	});
	it('prende la quantità «per modello» quando la riga non la dice, e lo scrive', () => {
		const l = leggiRichiesta('Vorremmo 500 pezzi per soggetto.\nAdesivi:\n- 60x40 mm\n- 80x80 mm tondi su trasparente, laminazione opaca');
		expect(l.righe.map((r) => [r.w, r.h, r.qty, r.prodotto])).toEqual([[60, 40, 500, 'adesivi_personalizzati'], [80, 80, 500, 'adesivi_personalizzati']]);
		expect(l.righe[0].note.join(' ')).toMatch(/quantità presa da/);
		expect(l.righe[1]).toMatchObject({ forma: 'tondo', materiale: 'trasparente', finitura: 'opaca' });
	});
	it('più misure sulla stessa riga diventano più righe; i millimetri restano millimetri', () => {
		const l = leggiRichiesta('Etichette: 50x30 mm 1000 pz, 70x20 mm 2.000 pz');
		expect(l.righe.map((r) => [r.w, r.h, r.qty, r.prodotto])).toEqual([[50, 30, 1000, 'etichette'], [70, 20, 2000, 'etichette']]);
	});
	it('senza misure non inventa righe e lo dice', () => {
		const l = leggiRichiesta('Buongiorno, vorrei un preventivo per degli adesivi. Grazie, Mattia');
		expect(l.righe).toEqual([]);
		expect(l.note.join(' ')).toMatch(/non ho trovato misure/);
	});
	it('le indicazioni dello staff valgono per tutte le righe e vincono sul cliente', () => {
		const l = leggiRichiesta(KLENK, 'sconto rivenditore 40%, tutto su trasparente');
		expect(l.sconto).toBe(40);
		expect(new Set(l.righe.map((r) => r.materiale))).toEqual(new Set(['trasparente']));
		expect(scontoIn('15% di sconto')).toBe(15);
		expect(scontoIn('nessuno sconto')).toBeNull();
	});
});

describe('righe del preventivo con i prezzi del sito', () => {
	it('ogni riga costa quanto sul configuratore, IVA esclusa', () => {
		const c = componiPreventivo(leggiRichiesta(KLENK), engines);
		expect(c.scartate).toEqual([]);
		expect(c.righe.map((r) => r.codice)).toEqual(['ADR', 'EAT', 'EAT', 'EAT']);
		const sito = quoteWith(engines.etichette, { w: 70, h: 20, forma: 'rettangolare', materiale: 'super', finitura: 'nessuna', qty: 1000, vatIncluded: false }).net;
		expect(c.righe[1].listino).toBe(sito);
		expect(c.righe[1].totale).toBeCloseTo(sito, 1);
		expect(c.items[1]).toMatchObject({ code: 'EAT', qty: 1000, lamination: 'nessuna', description: 'Etichetta grande 70×20 mm, bianco super adesivo' });
		expect(c.items[0].description).toBe('Etichetta resinata 50×15 mm, bianco super adesivo');
		expect(c.netto).toBeCloseTo(c.righe.reduce((s, r) => s + r.totale, 0), 2);
		/* il super adesivo non e' in vendita sul sito per le etichette: il prezzo esce dal listino e la pagina lo dice */
		expect(c.righe[1].note.join(' ')).toMatch(/non è in vendita/);
		/* 15 mm e' sotto il minimo dei resinati rettangolari (20): si avvisa, non si blocca */
		expect(c.righe[0].note.join(' ')).toMatch(/misura minima/);
	});
	it('lo sconto dello staff abbassa il prezzo a pezzo', () => {
		const pieno = componiPreventivo(leggiRichiesta(KLENK), engines), scontato = componiPreventivo(leggiRichiesta(KLENK, 'sconto 40%'), engines);
		expect(scontato.sconto).toBe(40);
		expect(scontato.righe[1].cad).toBeCloseTo(pieno.righe[1].cad * 0.6, 3);
		expect(scontato.note.join(' ')).toMatch(/Sconto del 40%/);
	});
	it('una riga senza quantità o senza misura non entra nel preventivo', () => {
		const c = componiPreventivo(leggiRichiesta('adesivo 50x50 mm'), engines);
		expect(c.items).toEqual([]);
		expect(c.scartate).toEqual([{ testo: 'Adesivo · 50×50 mm', motivo: 'manca la quantità' }]);
	});
});
