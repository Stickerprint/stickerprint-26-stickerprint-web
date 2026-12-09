/**
 * Retrodatare delle fatture e far scalare la numerazione (richiesta di fine mese di Mattia, dal 13/10/2026).
 *
 * A inizio mese Mattia crea le fatture degli ordini manuali del mese prima e le vuole datate all'ultimo giorno di quel
 * mese «mantenendo la numerazione progressiva»: prendono i numeri subito dopo l'ultima fattura con quella data, e le
 * fatture emesse dopo (le e-commerce del mese nuovo) scalano in avanti. Prima lo si faceva a mano sul database: qui e'
 * un'azione della dashboard, con il piano mostrato prima di eseguire.
 *
 * Regole:
 * - non si tocca una fattura con l'XML gia' generato (e' partita verso lo SDI con quel numero e quella data);
 * - si lavora dentro un anno solo; il cambio d'anno (fatture di gennaio datate al 31/12) non e' gestito qui;
 * - la numerazione dopo la data scelta deve essere senza buchi, cosi' non si sposta niente di piu' di quello mostrato;
 * - insieme al numero cambia `pdf_path` e il PDF salvato viene rigenerato dai dati (copia del cliente);
 * - le note di credito che stornano una fattura spostata seguono il numero nuovo, se non hanno gia' l'XML.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { leggiTutto } from './leggi-tutto';
import { pdfFattura, type InvoiceRow } from './fatture';

type DB = SupabaseClient;

export interface FatturaBreve { id: string; number: string; issued_at: string; xml_generated_at: string | null; pdf_path: string | null; billing?: Record<string, string> | null; email?: string | null; user_id?: string | null }
export interface NotaBreve { id: string; number: string; invoice_id: string | null; xml_generated_at: string | null }
export interface Spostamento { id: string; da: string; a: string; dataDa: string; dataA: string; pdfDa: string | null; pdfA: string | null; scelta: boolean; chi: string; registrato: boolean; note: { id: string; number: string }[] }
export type Piano = { ok: true; data: string; righe: Spostamento[]; impronta: string } | { ok: false; error: string };

const NUM = /^([A-Za-z]+)(\d+)$/;
const giorno = (d: string) => String(d).slice(0, 10);
const valore = (n: string) => Number(NUM.exec(n)?.[2] ?? NaN);

/** «586-589», «SPF00586, 588 590» → numeri completi, senza doppioni, in ordine */
export function leggiNumeri(testo: string, prefisso = 'SPF', cifre = 5): string[] {
	const out = new Set<number>();
	for (const pezzo of testo.toUpperCase().split(/[,;\s]+/).filter(Boolean)) {
		const m = /^(?:[A-Z]+)?0*(\d+)(?:-(?:[A-Z]+)?0*(\d+))?$/.exec(pezzo);
		if (!m) continue;
		const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
		if (b < a || b - a > 500) continue;
		for (let i = a; i <= b; i++) out.add(i);
	}
	return [...out].sort((x, y) => x - y).map((i) => prefisso + String(i).padStart(cifre, '0'));
}

const chi = (f: FatturaBreve) => { const b = f.billing ?? {}; return (b.company || `${b.first_name ?? ''} ${b.last_name ?? ''}`.trim() || f.email || '').trim(); };
/** il percorso del PDF segue il numero: stessa cartella, nome con il numero nuovo */
const percorso = (p: string | null, da: string, a: string) => (p ? p.replace(new RegExp(`${da}(?=\\.pdf$)`), a) : p);

/**
 * Il piano: che numero e che data prende ogni fattura. Non scrive niente.
 * `tutte` = le fatture dell'anno (almeno), `scelte` = i numeri da retrodatare, `data` = AAAA-MM-GG.
 */
export function pianoRetrodata(tutte: FatturaBreve[], scelte: string[], data: string, note: NotaBreve[] = []): Piano {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || Number.isNaN(Date.parse(data))) return { ok: false, error: 'Data non valida.' };
	if (!scelte.length) return { ok: false, error: 'Indica le fatture da retrodatare (per esempio 586-589).' };
	const perNumero = new Map(tutte.map((f) => [f.number, f]));
	const mancanti = scelte.filter((n) => !perNumero.has(n));
	if (mancanti.length) return { ok: false, error: `Fatture non trovate: ${mancanti.join(', ')}.` };
	const S = scelte.map((n) => perNumero.get(n)!).sort((a, b) => valore(a.number) - valore(b.number));
	const prefisso = NUM.exec(S[0].number)?.[1];
	const cifre = NUM.exec(S[0].number)?.[2].length ?? 5;
	if (!prefisso || S.some((f) => NUM.exec(f.number)?.[1] !== prefisso)) return { ok: false, error: 'Numeri di fattura non riconosciuti.' };
	const anno = data.slice(0, 4);
	const altroAnno = S.filter((f) => giorno(f.issued_at).slice(0, 4) !== anno);
	if (altroAnno.length) return { ok: false, error: `Cambio d'anno non gestito da qui: ${altroAnno.map((f) => f.number).join(', ')} non ${altroAnno.length > 1 ? 'sono' : 'è'} del ${anno}.` };
	const gia = S.filter((f) => giorno(f.issued_at) <= data);
	if (gia.length) return { ok: false, error: `${gia.map((f) => f.number).join(', ')}: la data attuale non è successiva al ${data.split('-').reverse().join('/')}, non c'è niente da retrodatare.` };

	const scelteId = new Set(S.map((f) => f.id));
	const anno_ = tutte.filter((f) => NUM.exec(f.number)?.[1] === prefisso && giorno(f.issued_at).slice(0, 4) === anno && !scelteId.has(f.id));
	const prima = anno_.filter((f) => giorno(f.issued_at) <= data);
	const dopo = anno_.filter((f) => giorno(f.issued_at) > data).sort((a, b) => valore(a.number) - valore(b.number));
	const base = prima.reduce((m, f) => Math.max(m, valore(f.number)), 0);
	const fuori = dopo.filter((f) => valore(f.number) <= base);
	if (fuori.length) return { ok: false, error: `Numerazione non in ordine di data: ${fuori.map((f) => f.number).join(', ')} ha un numero più basso di una fattura datata prima. Va sistemata a mano.` };
	const insieme = [...S, ...dopo];
	const attuali = new Set(insieme.map((f) => valore(f.number)));
	const buchi: number[] = [];
	for (let i = 1; i <= insieme.length; i++) if (!attuali.has(base + i)) buchi.push(base + i);
	if (buchi.length) return { ok: false, error: `Buco nella numerazione dopo il ${data.split('-').reverse().join('/')}: manca ${buchi.slice(0, 5).map((n) => prefisso + String(n).padStart(cifre, '0')).join(', ')}. Va sistemata a mano.` };

	const notePer = new Map<string, NotaBreve[]>();
	for (const n of note) if (n.invoice_id) notePer.set(n.invoice_id, [...(notePer.get(n.invoice_id) ?? []), n]);
	const righe: Spostamento[] = insieme.map((f, i) => {
		const a = prefisso + String(base + i + 1).padStart(cifre, '0');
		const scelta = scelteId.has(f.id);
		return { id: f.id, da: f.number, a, dataDa: giorno(f.issued_at), dataA: scelta ? data : giorno(f.issued_at), pdfDa: f.pdf_path, pdfA: percorso(f.pdf_path, f.number, a), scelta, chi: chi(f), registrato: !!f.user_id, note: (notePer.get(f.id) ?? []).map((n) => ({ id: n.id, number: n.number })) };
	}).filter((r) => r.da !== r.a || r.dataDa !== r.dataA);
	if (!righe.length) return { ok: false, error: 'Niente da spostare.' };
	const toccate = new Set(righe.map((r) => r.id));
	const bloccate = insieme.filter((f) => toccate.has(f.id) && f.xml_generated_at);
	if (bloccate.length) return { ok: false, error: `XML già generato per ${bloccate.map((f) => f.number).join(', ')}: ${bloccate.length > 1 ? 'sono partite' : 'è partita'} verso lo SDI con quel numero e non si ${bloccate.length > 1 ? 'possono' : 'può'} rinumerare.` };
	const noteBloccate = note.filter((n) => n.invoice_id && toccate.has(n.invoice_id) && n.xml_generated_at);
	if (noteBloccate.length) return { ok: false, error: `Le note di credito ${noteBloccate.map((n) => n.number).join(', ')} hanno già l'XML e citano una fattura che cambierebbe numero.` };
	/* l'impronta lega la conferma a QUESTE fatture (id compreso): dopo una rinumerazione gli stessi numeri sono altre fatture,
	   e una seconda conferma dello stesso modulo non deve retrodatare quelle */
	return { ok: true, data, righe, impronta: righe.map((r) => `${r.id.slice(0, 8)}:${r.da}>${r.a}@${r.dataA}`).join('|') };
}

/** Legge dal database quello che serve al piano: le fatture dell'anno e le note di credito collegate */
export async function caricaPerPiano(db: DB, anno: number): Promise<{ fatture: FatturaBreve[]; note: NotaBreve[]; error: string | null }> {
	const { data, error } = await leggiTutto<FatturaBreve>((i, f) => db.from('invoices').select('id, number, issued_at, xml_generated_at, pdf_path, billing, email, user_id', { count: 'exact' }).gte('issued_at', `${anno}-01-01`).lt('issued_at', `${anno + 1}-01-01`).order('number', { ascending: true }).order('id').range(i, f));
	if (error) return { fatture: [], note: [], error: error.message };
	/* senza la tabella delle note di credito (migrazione 0066 non applicata) non ce ne sono */
	const n = await leggiTutto<NotaBreve>((i, f) => db.from('credit_notes').select('id, number, invoice_id, xml_generated_at', { count: 'exact' }).not('invoice_id', 'is', null).order('number', { ascending: true }).order('id').range(i, f));
	return { fatture: data, note: n.error ? [] : n.data, error: null };
}

interface Passo { id: string; se: string; prima: Record<string, unknown>; dopo: Record<string, unknown> }

/**
 * Esegue il piano. `number` e' unico: le fatture scelte passano da un numero provvisorio, le altre salgono dalla piu'
 * alta alla piu' bassa, poi le scelte prendono numero e data definitivi. Ogni riga si aggiorna solo se ha ancora il
 * numero atteso; al primo intoppo si torna indietro su quello che era gia' stato scritto.
 */
export async function eseguiRetrodata(db: DB, righe: Spostamento[]): Promise<{ ok: true; spostate: number } | { ok: false; error: string }> {
	const ora = new Date().toISOString();
	const scelte = righe.filter((r) => r.scelta);
	const altre = righe.filter((r) => !r.scelta && r.da !== r.a).sort((a, b) => valore(b.da) - valore(a.da));
	const provvisorio = (r: Spostamento) => `T${r.da}`;
	const passi: Passo[] = [
		...scelte.map((r) => ({ id: r.id, se: r.da, prima: { number: r.da }, dopo: { number: provvisorio(r) } })),
		...altre.map((r) => ({ id: r.id, se: r.da, prima: { number: r.da, pdf_path: r.pdfDa }, dopo: { number: r.a, pdf_path: r.pdfA, updated_at: ora } })),
		...scelte.map((r) => ({ id: r.id, se: provvisorio(r), prima: { number: provvisorio(r), issued_at: r.dataDa, pdf_path: r.pdfDa }, dopo: { number: r.a, issued_at: r.dataA, pdf_path: r.pdfA, updated_at: ora } }))
	];
	const fatti: Passo[] = [];
	const scrivi = async (id: string, se: string, valori: Record<string, unknown>) => {
		const { data, error } = await db.from('invoices').update(valori).eq('id', id).eq('number', se).select('id');
		return error ? error.message : (data ?? []).length === 1 ? null : `la fattura ${se} non è più quella di prima`;
	};
	for (const p of passi) {
		const e = await scrivi(p.id, p.se, p.dopo);
		if (e) {
			/* si torna indietro, dall'ultimo passo al primo */
			let rimasti = 0;
			for (const f of fatti.reverse()) if (await scrivi(f.id, String(f.dopo.number), f.prima)) rimasti++;
			return { ok: false, error: `Rinumerazione interrotta (${e}). ${rimasti ? `ATTENZIONE: ${rimasti} righe non sono tornate al numero di prima, vanno controllate a mano.` : 'Niente è cambiato: tutte le fatture sono tornate come prima.'}` };
		}
		fatti.push(p);
	}
	/* le note di credito citano numero e data della fattura stornata: seguono la fattura */
	for (const r of righe) for (const n of r.note) await db.from('credit_notes').update({ invoice_number: r.a, invoice_date: r.dataA, updated_at: ora }).eq('id', n.id).is('xml_generated_at', null);
	return { ok: true, spostate: righe.length };
}

/**
 * Rigenera dai dati il PDF salvato delle fatture (la copia del cliente, quella che apre l'elenco della dashboard e la
 * pagina della fattura). Non registra nessun download. Restituisce i numeri per cui non e' riuscito.
 */
export async function rigeneraPdfFatture(db: DB, ids: string[], insieme = 4): Promise<{ fatti: number; falliti: string[] }> {
	let fatti = 0; const falliti: string[] = [];
	for (let i = 0; i < ids.length; i += insieme) {
		await Promise.all(ids.slice(i, i + insieme).map(async (id) => {
			const { data } = await db.from('invoices').select('*').eq('id', id).maybeSingle();
			const inv = data as InvoiceRow | null;
			if (!inv) { falliti.push(id); return; }
			try {
				const { bytes } = await pdfFattura(db, inv);
				const path = inv.pdf_path || `staff/${inv.number}.pdf`;
				const { error } = await db.storage.from('invoices').upload(path, bytes, { contentType: 'application/pdf', upsert: true });
				if (error) throw new Error(error.message);
				if (!inv.pdf_path) await db.from('invoices').update({ pdf_path: path }).eq('id', id);
				fatti++;
			} catch (e) { console.error('[retrodata] pdf', inv.number, e); falliti.push(inv.number); }
		}));
	}
	return { fatti, falliti };
}
