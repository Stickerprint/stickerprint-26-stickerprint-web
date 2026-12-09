/**
 * Retrodatare e rinumerare le fatture, sul database VERO (migrazioni su Postgres embedded): il caso del 9/12/2026,
 * SPF00586-589 al 30/11 con le 33 e-commerce di dicembre che scalano.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { fakeClient, freshDb, setUser } from '$lib/production/testdb';
import { caricaPerPiano, eseguiRetrodata, leggiNumeri, pianoRetrodata, rigeneraPdfFatture, type FatturaBreve } from './fatture-retrodata';

let pg: PGlite; let db: ReturnType<typeof fakeClient>;
const ADMIN = '11111111-1111-1111-1111-111111111111';
const BILL = { first_name: 'Anna', last_name: 'Rossi', street: 'Via Roma 1', zip: '20100', city: 'Milano', province: 'MI', country: 'IT', fiscal_code: 'RSSNNA80A41F205X' };
const salvati = new Map<string, Uint8Array>();
const num = (n: number) => `SPF${String(n).padStart(5, '0')}`;

async function fattura(n: number, data: string, o: { xml?: boolean; cartella?: string; utente?: boolean } = {}) {
	const lines = [{ code: null, description: `Adesivi ${n}`, qty: 10, unit_net: 5, total_net: 50 }];
	await pg.query(`insert into public.invoices (user_id, number, issued_at, amount_gross, email, billing, lines, subtotal_net, discount_net, express_net, credit_used, vat_amount, payment_method, pdf_path, xml_generated_at)
		values (${o.utente ? `'${ADMIN}'` : 'null'}, '${num(n)}', '${data}', 61, 'anna@example.com', '${JSON.stringify(BILL)}'::jsonb, '${JSON.stringify(lines)}'::jsonb, 50, 0, 0, 0, 11, 'stripe', '${o.cartella ?? 'guest'}/${num(n)}.pdf', ${o.xml ? 'now()' : 'null'})`);
}
const stato = async () => (await pg.query<{ id: string; number: string; issued_at: string; pdf_path: string; lines: { description: string }[] }>(`select id, number, to_char(issued_at, 'YYYY-MM-DD') as issued_at, pdf_path, lines from public.invoices order by number`)).rows;

beforeAll(async () => {
	pg = await freshDb();
	db = fakeClient(pg);
	(db as unknown as { storage: unknown }).storage = { from: () => ({ upload: async (path: string, bytes: Uint8Array) => { salvati.set(path, bytes); return { error: null }; } }) };
	await pg.query(`insert into auth.users (id, email) values ('${ADMIN}', 'admin@test.it')`);
	await pg.query(`insert into public.profiles (id, email, full_name, role) values ('${ADMIN}', 'admin@test.it', 'Admin', 'admin') on conflict (id) do update set role = 'admin'`);
	await setUser(pg, ADMIN);
}, 120000);

beforeEach(async () => {
	salvati.clear();
	await pg.query(`delete from public.credit_notes`);
	await pg.query(`delete from public.invoices`);
	for (let n = 548; n <= 552; n++) await fattura(n, '2026-11-30', { xml: true });
	for (let n = 553; n <= 585; n++) await fattura(n, `2026-12-0${1 + Math.floor((n - 553) / 5)}`, { cartella: n % 3 ? 'guest' : 'utente-1', utente: n % 3 === 0 });
	for (let n = 586; n <= 589; n++) await fattura(n, '2026-12-09', { cartella: 'staff' });
});

describe('leggiNumeri', () => {
	it('intervalli, elenchi e numeri completi', () => {
		expect(leggiNumeri('586-589')).toEqual([num(586), num(587), num(588), num(589)]);
		expect(leggiNumeri('SPF00586, 588 spf00587-SPF00588')).toEqual([num(586), num(587), num(588)]);
		expect(leggiNumeri('abc, 9-3')).toEqual([]);
	});
});

describe('pianoRetrodata', () => {
	it('il caso di dicembre: 586-589 diventano 553-556 al 30/11, le 33 di dicembre scalano di quattro', async () => {
		const { fatture, note } = await caricaPerPiano(db, 2026);
		const p = pianoRetrodata(fatture, leggiNumeri('586-589'), '2026-11-30', note);
		if (!p.ok) throw new Error(p.error);
		expect(p.righe).toHaveLength(37);
		expect(p.righe.filter((r) => r.scelta).map((r) => [r.da, r.a, r.dataA, r.pdfA])).toEqual([586, 587, 588, 589].map((n, i) => [num(n), num(553 + i), '2026-11-30', `staff/${num(553 + i)}.pdf`]));
		const altre = p.righe.filter((r) => !r.scelta);
		expect(altre[0]).toMatchObject({ da: num(553), a: num(557), dataDa: '2026-12-01', dataA: '2026-12-01', pdfA: `guest/${num(557)}.pdf` });
		expect(altre[32]).toMatchObject({ da: num(585), a: num(589) });
		/* nessuna di novembre nel piano */
		expect(p.righe.some((r) => Number(r.da.slice(3)) < 553)).toBe(false);
	});
	it('rifiuta: XML già generato, buco, data non precedente, fattura che non esiste, anno diverso', async () => {
		const { fatture } = await caricaPerPiano(db, 2026);
		const con = (f: (x: FatturaBreve) => FatturaBreve | null) => fatture.map(f).filter((x): x is FatturaBreve => !!x);
		const xml = pianoRetrodata(con((x) => (x.number === num(560) ? { ...x, xml_generated_at: '2026-12-05' } : x)), [num(586)], '2026-11-30');
		expect(xml).toMatchObject({ ok: false }); expect(!xml.ok && xml.error).toContain(num(560));
		const buco = pianoRetrodata(con((x) => (x.number === num(570) ? null : x)), [num(586)], '2026-11-30');
		expect(!buco.ok && buco.error).toContain(num(570));
		expect(pianoRetrodata(fatture, [num(586)], '2026-12-09')).toMatchObject({ ok: false });
		expect(pianoRetrodata(fatture, [num(999)], '2026-11-30')).toMatchObject({ ok: false });
		expect(pianoRetrodata(fatture, [num(586)], '2025-12-31')).toMatchObject({ ok: false });
		expect(pianoRetrodata(fatture, [num(586)], '30/11/2026')).toMatchObject({ ok: false });
	});
	it('una fattura emessa dopo quelle scelte resta al suo numero', async () => {
		await fattura(590, '2026-12-09');
		const { fatture } = await caricaPerPiano(db, 2026);
		const p = pianoRetrodata(fatture, leggiNumeri('586-589'), '2026-11-30');
		if (!p.ok) throw new Error(p.error);
		expect(p.righe.some((r) => r.da === num(590))).toBe(false);
		expect(p.righe).toHaveLength(37);
	});
});

describe('eseguiRetrodata', () => {
	it('scrive numeri, date e percorsi; ogni fattura tiene le sue righe; i PDF salvati sono quelli nuovi', async () => {
		const prima = await stato();
		const { fatture, note } = await caricaPerPiano(db, 2026);
		const p = pianoRetrodata(fatture, leggiNumeri('586-589'), '2026-11-30', note);
		if (!p.ok) throw new Error(p.error);
		expect(await eseguiRetrodata(db, p.righe)).toEqual({ ok: true, spostate: 37 });
		const dopo = await stato();
		/* stessi numeri di prima, nessun doppione, nessun provvisorio */
		expect(dopo.map((r) => r.number)).toEqual(prima.map((r) => r.number));
		const perId = new Map(dopo.map((r) => [r.id, r]));
		for (const v of prima) {
			const n = Number(v.number.slice(3)), d = perId.get(v.id)!;
			const atteso = n >= 586 ? n - 33 : n >= 553 ? n + 4 : n;
			expect(d.number).toBe(num(atteso));
			expect(d.issued_at).toBe(n >= 586 ? '2026-11-30' : v.issued_at);
			expect(d.pdf_path).toBe(v.pdf_path.replace(v.number, num(atteso)));
			expect(d.lines[0].description).toBe(`Adesivi ${n}`);
		}
		/* in ordine di numero le date non tornano mai indietro */
		const date = dopo.map((r) => r.issued_at);
		expect([...date].sort()).toEqual(date);
		const pdf = await rigeneraPdfFatture(db, p.righe.map((r) => r.id));
		expect(pdf).toEqual({ fatti: 37, falliti: [] });
		expect([...salvati.keys()].sort()).toEqual(dopo.filter((r) => Number(r.number.slice(3)) >= 553).map((r) => r.pdf_path).sort());
		for (const b of salvati.values()) expect(new TextDecoder('latin1').decode(b.subarray(0, 5))).toBe('%PDF-');
		/* dopo, «586-589» sono altre fatture (le ultime e-commerce): il piano e' un altro e l'impronta non coincide,
		   quindi una seconda conferma dello stesso modulo viene respinta */
		const ancora = await caricaPerPiano(db, 2026);
		const p2 = pianoRetrodata(ancora.fatture, leggiNumeri('586-589'), '2026-11-30');
		expect(p2.ok && p2.impronta).not.toBe(p.impronta);
	}, 60000);
	it('se nel frattempo una fattura è cambiata si ferma e rimette tutto come prima', async () => {
		const prima = await stato();
		const { fatture } = await caricaPerPiano(db, 2026);
		const p = pianoRetrodata(fatture, leggiNumeri('586-589'), '2026-11-30');
		if (!p.ok) throw new Error(p.error);
		/* qualcuno elimina la 560 dopo il piano */
		const tolta = prima.find((r) => r.number === num(560))!;
		await pg.query(`delete from public.invoices where id = '${tolta.id}'`);
		const esito = await eseguiRetrodata(db, p.righe);
		expect(esito.ok).toBe(false);
		expect(!esito.ok && esito.error).toContain('tornate come prima');
		expect(await stato()).toEqual(prima.filter((r) => r.id !== tolta.id));
	});
	it('la nota di credito segue il numero nuovo della fattura', async () => {
		const f = (await stato()).find((r) => r.number === num(554))!;
		await pg.query(`insert into public.credit_notes (number, issued_at, invoice_id, invoice_number, invoice_date, amount_gross) values ('NDC00002', '2026-12-03', '${f.id}', '${num(554)}', '2026-12-01', 61)`);
		const { fatture, note } = await caricaPerPiano(db, 2026);
		const p = pianoRetrodata(fatture, leggiNumeri('586-589'), '2026-11-30', note);
		if (!p.ok) throw new Error(p.error);
		expect(p.righe.find((r) => r.da === num(554))!.note).toEqual([{ id: expect.any(String), number: 'NDC00002' }]);
		expect((await eseguiRetrodata(db, p.righe)).ok).toBe(true);
		expect((await pg.query<{ invoice_number: string }>(`select invoice_number from public.credit_notes where number = 'NDC00002'`)).rows[0].invoice_number).toBe(num(558));
		/* con l'XML della nota gia' generato il piano si rifiuta */
		await pg.query(`update public.credit_notes set xml_generated_at = now()`);
		for (let n = 590; n <= 591; n++) await fattura(n, '2026-12-10', { cartella: 'staff' });
		const di = await caricaPerPiano(db, 2026);
		const p2 = pianoRetrodata(di.fatture, leggiNumeri('590-591'), '2026-11-30', di.note);
		expect(!p2.ok && p2.error).toContain('NDC00002');
	});
});
