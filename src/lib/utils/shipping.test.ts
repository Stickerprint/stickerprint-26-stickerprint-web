import { describe, expect, it } from 'vitest';
import { estimatedShipDate, giorniLavorativiDopo, giornoItalia, spedizioneFeste } from './shipping';

const g = (d: Date) => giornoItalia(d);
/** un istante a mezzogiorno italiano di quel giorno (d'inverno l'Italia e' a UTC+1) */
const il = (giorno: string, ora = '12:00') => new Date(`${giorno}T${ora}:00+01:00`);

describe('date di spedizione nelle feste di Natale 2026', () => {
	it('gli ordini di giovedì 17 seguono ancora il conto normale: giovedì 24', () => {
		expect(g(estimatedShipDate(5, il('2026-12-17', '18:30')))).toBe('2026-12-24');
	});
	it('gli ordini di venerdì 18 partono lunedì 28', () => {
		expect(g(estimatedShipDate(5, il('2026-12-18', '00:10')))).toBe('2026-12-28');
		expect(g(estimatedShipDate(5, il('2026-12-18', '23:50')))).toBe('2026-12-28');
	});
	it('gli ordini di sabato 19 e domenica 20 partono martedì 29', () => {
		expect(g(estimatedShipDate(5, il('2026-12-19', '00:20')))).toBe('2026-12-29');
		expect(g(estimatedShipDate(5, il('2026-12-20', '23:40')))).toBe('2026-12-29');
	});
	it('gli ordini dal 21 al 31 dicembre partono venerdì 8 gennaio', () => {
		expect(g(estimatedShipDate(5, il('2026-12-21', '00:20')))).toBe('2027-01-08');
		expect(g(estimatedShipDate(5, il('2026-12-24')))).toBe('2027-01-08');
		expect(g(estimatedShipDate(5, il('2026-12-31', '23:40')))).toBe('2027-01-08');
	});
	it('gli ordini del 1° gennaio (e del fine settimana 2 e 3) partono lunedì 11', () => {
		expect(g(estimatedShipDate(5, il('2027-01-01')))).toBe('2027-01-11');
		expect(g(estimatedShipDate(5, il('2027-01-02')))).toBe('2027-01-11');
		expect(g(estimatedShipDate(5, il('2027-01-03')))).toBe('2027-01-11');
	});
	it('express, campioni e kit seguono la stessa data', () => {
		expect(g(estimatedShipDate(3, il('2026-12-18')))).toBe('2026-12-28');
		expect(g(estimatedShipDate(3, il('2026-12-22')))).toBe('2027-01-08');
		expect(g(estimatedShipDate(6, il('2026-12-19')))).toBe('2026-12-29');
	});
	it('il conto normale non cade mai su Natale: il kit di giovedì 17 (6 giorni) va a lunedì 28', () => {
		expect(g(estimatedShipDate(6, il('2026-12-17')))).toBe('2026-12-28');
	});
	it('finite le feste torna il conto normale', () => {
		/* lunedì 4 gennaio + 5 giorni lavorativi = lunedì 11: è già oltre l'8, vince il conto normale */
		expect(g(estimatedShipDate(5, il('2027-01-04')))).toBe('2027-01-11');
		expect(g(estimatedShipDate(5, il('2027-01-11')))).toBe('2027-01-18');
		/* e prima delle feste non cambia niente */
		expect(g(estimatedShipDate(5, il('2026-12-09')))).toBe('2026-12-16');
	});
	it('la consegna si conta dalla spedizione, senza ricadere nella regola delle feste', () => {
		const ship = estimatedShipDate(5, il('2026-12-18'));
		expect(g(giorniLavorativiDopo(ship, 2))).toBe('2026-12-30');
		expect(g(giorniLavorativiDopo(estimatedShipDate(5, il('2026-12-21')), 2))).toBe('2027-01-12');
	});
	it('fuori dai periodi non c’è nessuna data fissata', () => {
		expect(spedizioneFeste('2026-12-17')).toBeNull();
		expect(spedizioneFeste('2026-12-18')).toBe('2026-12-28');
		expect(spedizioneFeste('2026-12-20')).toBe('2026-12-29');
		expect(spedizioneFeste('2026-12-21')).toBe('2027-01-08');
		expect(spedizioneFeste('2027-01-01')).toBe('2027-01-11');
		expect(spedizioneFeste('2027-01-04')).toBeNull();
	});
});
