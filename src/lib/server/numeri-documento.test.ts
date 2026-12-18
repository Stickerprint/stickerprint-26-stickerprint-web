/**
 * Numeri di fatture e DDT a cavallo dell'anno, con il database VERO (migrazioni applicate su Postgres embedded, compresa
 * la 0067). Il contatore riparte da 1 ogni 1° gennaio e il numero non contiene l'anno: SPF00001 e SPD00001 esistono in
 * ogni anno. Prima della 0067 il numero era unico in assoluto e il primo documento dell'anno nuovo non si registrava.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fakeClient, freshDb } from '$lib/production/testdb';
import { percorsoPdfFattura } from './invoice';

let pg: PGlite; let db: ReturnType<typeof fakeClient>;
/* stesso anno del contatore (now() del database, in UTC) */
const anno = new Date().getUTCFullYear();
const prima = anno - 1;

beforeAll(async () => { pg = await freshDb(); db = fakeClient(pg); });

const fattura = (number: string, issued_at: string) => ({ number, issued_at, amount_gross: 12.2, email: 'cliente@example.com' });
const ddt = (number: string, issued_at: string) => ({ number, issued_at, checkout_group: `g-${number}-${issued_at}`, data: { lines: [] } });

describe('fatture: stesso numero in anni diversi', () => {
	it('la prima fattura dell’anno prende SPF00001 anche se esiste già nell’anno prima, e si registra', async () => {
		const vecchia = await db.from('invoices').insert(fattura('SPF00001', `${prima}-03-10`));
		expect(vecchia.error).toBeNull();
		/* come fa il sito: prima il numero dal contatore dell'anno, poi la riga */
		const { data: num } = await db.rpc('next_invoice_number');
		expect(num).toBe('SPF00001');
		const nuova = await db.from('invoices').insert(fattura(num as string, `${anno}-01-02`)).select('id').single();
		expect(nuova.error).toBeNull();
		const { data: tutte } = await db.from('invoices').select('number, issued_at').eq('number', 'SPF00001').order('issued_at');
		expect((tutte as { issued_at: string }[]).map((f) => f.issued_at)).toEqual([`${prima}-03-10`, `${anno}-01-02`]);
	});

	it('dentro lo stesso anno il numero resta unico', async () => {
		const doppia = await db.from('invoices').insert(fattura('SPF00001', `${anno}-06-30`));
		expect(doppia.error?.code).toBe('23505');
		expect(doppia.error?.message).toMatch(/invoices_number_year_idx/);
	});

	it('una fattura non si può spostare in un anno dove quel numero c’è già', async () => {
		const sposta = await db.from('invoices').update({ issued_at: `${prima}-12-31` }).eq('number', 'SPF00001').eq('issued_at', `${anno}-01-02`);
		expect(sposta.error?.code).toBe('23505');
	});

	it('numero e data insieme indicano una sola fattura (così il checkout segna l’invio su quella giusta)', async () => {
		const { data } = await db.from('invoices').update({ sent_at: new Date().toISOString() }).eq('number', 'SPF00001').eq('issued_at', `${anno}-01-02`).select('issued_at');
		expect(data).toHaveLength(1);
		const { data: vecchia } = await db.from('invoices').select('sent_at').eq('number', 'SPF00001').eq('issued_at', `${prima}-03-10`).single();
		expect((vecchia as { sent_at: string | null }).sent_at).toBeNull();
	});
});

describe('DDT: stesso numero in anni diversi', () => {
	it('il primo DDT dell’anno prende SPD00001 anche se esiste già nell’anno prima, e si registra', async () => {
		expect((await db.from('ddts').insert(ddt('SPD00001', `${prima}-02-01`))).error).toBeNull();
		const { data: num } = await db.rpc('next_ddt_number');
		expect(num).toBe('SPD00001');
		expect((await db.from('ddts').insert(ddt(num as string, `${anno}-01-05`)).select('id').single()).error).toBeNull();
	});

	it('dentro lo stesso anno il numero resta unico', async () => {
		const doppio = await db.from('ddts').insert(ddt('SPD00001', `${anno}-09-09`));
		expect(doppio.error?.code).toBe('23505');
		expect(doppio.error?.message).toMatch(/ddts_number_year_idx/);
	});
});

describe('migrazione 0067', () => {
	it('non lascia nessun indice unico sul solo numero di fatture e DDT', async () => {
		const { rows } = await pg.query<{ tabella: string; indice: string; colonne: number; espressione: boolean }>(`
			select i.indrelid::regclass::text as tabella, i.indexrelid::regclass::text as indice, i.indnatts::int as colonne, i.indexprs is not null as espressione
			from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
			where i.indrelid in ('public.invoices'::regclass, 'public.ddts'::regclass) and i.indisunique and a.attname = 'number'
			order by 1`);
		expect(rows).toEqual([
			{ tabella: 'ddts', indice: 'ddts_number_year_idx', colonne: 2, espressione: true },
			{ tabella: 'invoices', indice: 'invoices_number_year_idx', colonne: 2, espressione: true }
		]);
	});

	it('si può rieseguire senza errori e senza cambiare niente', async () => {
		const sql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/0067_numeri_documento_per_anno.sql'), 'utf8');
		await pg.exec(sql);
		const { rows } = await pg.query<{ n: number }>(`select count(*)::int as n from public.invoices where number = 'SPF00001'`);
		expect(rows[0].n).toBe(2);
	});
});

describe('percorso del PDF', () => {
	it('contiene l’anno: lo stesso numero in due anni non finisce sullo stesso file', () => {
		expect(percorsoPdfFattura('guest', 'SPF00001', '2026-01-07')).toBe('guest/2026/SPF00001.pdf');
		expect(percorsoPdfFattura('guest', 'SPF00001', '2027-01-04')).toBe('guest/2027/SPF00001.pdf');
		expect(percorsoPdfFattura('staff', 'SPF00012', '2027-02-01T10:00:00.000Z')).toBe('staff/2027/SPF00012.pdf');
	});

	it('la prima cartella resta quella del cliente (la guardano le policy dello storage)', () => {
		const utente = '11111111-1111-1111-1111-111111111111';
		expect(percorsoPdfFattura(utente, 'SPF00001', '2027-01-04').split('/')[0]).toBe(utente);
	});
});
