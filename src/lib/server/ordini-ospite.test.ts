import { describe, expect, it } from 'vitest';
import { soloSue } from './ordini-ospite';

describe('soloSue', () => {
	const righe = [
		{ id: 'a', email: 'Mario_Rossi@Example.com ' },
		{ id: 'b', email: 'marioXrossi@example.com' }, // il jolly del database la prenderebbe: non è sua
		{ id: 'c', email: null },
		{ id: 'd', email: 'mario_rossi@example.com' }
	];
	it('tiene solo le righe con la stessa email, maiuscole e spazi a parte', () => expect(soloSue(righe, ' mario_rossi@example.com')).toEqual(['a', 'd']));
	it('nessuna riga, nessun collegamento', () => expect(soloSue([], 'x@example.com')).toEqual([]));
});
