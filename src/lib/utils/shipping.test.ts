import { describe, expect, it } from 'vitest';
import { estimatedShipDate, giorniLavorativiDopo, giornoItalia, spedizioneFeste } from './shipping';

const g = (d: Date) => giornoItalia(d);
/** un istante a mezzogiorno italiano di quel giorno (d'inverno l'Italia e' a UTC+1) */
const il = (giorno: string, ora = '12:00') => new Date(`${giorno}T${ora}:00+01:00`);

describe('date di spedizione nelle feste di Natale 2026', () => {
	it('gli ordini di giovedì 17 e venerdì 18 dicembre partono martedì 29', () => {
		expect(g(estimatedShipDate(5, il('2026-12-17', '18:30')))).toBe('2026-12-29');
		expect(g(estimatedShipDate(5, il('2026-12-18')))).toBe('2026-12-29');
		expect(g(estimatedShipDate(5, il('2026-12-18', '23:50')))).toBe('2026-12-29');
	});
	it('da sabato 19 dicembre partono venerdì 8 gennaio', () => {
		expect(g(estimatedShipDate(5, il('2026-12-19', '00:20')))).toBe('2027-01-08');
		expect(g(estimatedShipDate(5, il('2026-12-23')))).toBe('2027-01-08');
		expect(g(estimatedShipDate(5, il('2026-12-31')))).toBe('2027-01-08');
		expect(g(estimatedShipDate(5, il('2027-01-02')))).toBe('2027-01-08');
	});
	it('express, campioni e kit seguono la stessa data', () => {
		expect(g(estimatedShipDate(3, il('2026-12-18')))).toBe('2026-12-29');
		expect(g(estimatedShipDate(3, il('2026-12-22')))).toBe('2027-01-08');
		expect(g(estimatedShipDate(6, il('2026-12-18')))).toBe('2026-12-29');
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
		expect(g(giorniLavorativiDopo(ship, 2))).toBe('2026-12-31');
		expect(g(giorniLavorativiDopo(estimatedShipDate(5, il('2026-12-21')), 2))).toBe('2027-01-12');
	});
	it('fuori dai periodi non c’è nessuna data fissata', () => {
		expect(spedizioneFeste('2026-12-16')).toBeNull();
		expect(spedizioneFeste('2026-12-18')).toBe('2026-12-29');
		expect(spedizioneFeste('2026-12-19')).toBe('2027-01-08');
		expect(spedizioneFeste('2027-01-09')).toBeNull();
	});
});
