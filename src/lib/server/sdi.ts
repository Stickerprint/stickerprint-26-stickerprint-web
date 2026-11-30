/**
 * SDI dalla dashboard (1/12/2026): invio di fatture e note di credito, esiti, fatture ricevute dai fornitori.
 * L'intermediario e' Invoicetronic (`./sdi/invoicetronic.ts`); qui c'e' quello che fa il sito con i suoi dati:
 *  - invio: stesso XML del bottone «Genera XML», riga in `sdi_documents`, fattura bloccata;
 *  - esiti: se lo SDI scarta, la fattura torna modificabile per correggerla e rinviarla con lo stesso numero;
 *  - ricevute: l'XML del fornitore entra in `supplier_invoices` con le sue scadenze (quindi nello scadenzario).
 * Regola: una fattura non parte due volte. Se e' gia' in viaggio o consegnata l'invio viene rifiutato.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { buildFatturaPaXml } from './fatturapa';
import { getNota, xmlNota } from './note-credito';
import { salvaFatturaPassiva, tabellaMancante, MIGRAZIONE_MANCANTE } from './finanza';
import { leggiFatturaPassiva, xmlDaFile } from '$lib/finanza/fattura-passiva';
import { statoFinale, type StatoSdi } from '$lib/finanza/sdi-stati';
import * as it from './sdi/invoicetronic';

type DB = SupabaseClient;
export { configurato, ambiente } from './sdi/invoicetronic';
export interface SdiDoc { id: string; invoice_id: string | null; credit_note_id: string | null; number: string; filename: string | null; provider_id: string | null; sdi_id: string | null; status: StatoSdi; message: string | null; events: { at: string; state: string; description?: string | null }[]; sent_at: string; updated_at: string; sent_by: string | null }
const APERTI: StatoSdi[] = ['in_coda', 'inviata'];
const IN_VIAGGIO: StatoSdi[] = ['in_coda', 'inviata', 'consegnata', 'non_recapitata'];

/* eslint-disable @typescript-eslint/no-explicit-any */
/** XML FatturaPA di una fattura: lo stesso che esce dal bottone «Genera XML» */
export async function xmlFattura(db: DB, inv: any): Promise<{ xml: string; filename: string }> {
	const ddtIds: string[] = inv.ddt_ids?.length ? inv.ddt_ids : inv.ddt_id ? [inv.ddt_id] : [];
	const ddtDates: Record<string, string> = {};
	if (ddtIds.length) { const { data: ds } = await db.from('ddts').select('number, issued_at').in('id', ddtIds); for (const d of ds ?? []) ddtDates[d.number] = d.issued_at; }
	const ddtNumbers: string[] = inv.ddt_numbers?.length ? inv.ddt_numbers : inv.ddt_number ? [inv.ddt_number] : [];
	const prog = String(inv.number).replace(/\D/g, '').slice(-5) || '1';
	return buildFatturaPaXml({ vat_rate: inv.vat_rate != null ? Number(inv.vat_rate) : undefined, natura: inv.natura ?? null, number: inv.number, issued_at: inv.issued_at, email: inv.email, billing: inv.billing ?? {}, lines: inv.lines ?? [], discount_net: Number(inv.discount_net ?? 0), express_net: Number(inv.express_net ?? 0), credit_used: Number(inv.credit_used ?? 0), vat_amount: Number(inv.vat_amount ?? 0), amount_gross: Number(inv.amount_gross), payment_method: inv.payment_method, ddt_number: inv.ddt_number, ddt_numbers: ddtNumbers, ddt_dates: ddtDates, order_numbers: inv.order_numbers, payment_terms: inv.payment_terms, notes: inv.notes ?? null }, prog);
}

async function spedisci(db: DB, o: { tabella: 'invoices' | 'credit_notes'; colonna: 'invoice_id' | 'credit_note_id'; id: string; number: string; xml: string; filename: string; operator: string | null }): Promise<{ ok: boolean; testo: string }> {
	const { data: gia, error: e0 } = await db.from('sdi_documents').select('status').eq(o.colonna, o.id).in('status', IN_VIAGGIO).limit(1);
	if (e0) return { ok: false, testo: tabellaMancante(e0) ? MIGRAZIONE_MANCANTE : e0.message };
	if (gia?.length) return { ok: false, testo: `${o.number}: è già stata inviata allo SDI (${gia[0].status}).` };
	let send: it.ItSend;
	try {
		/* stessa fattura con lo stesso contenuto = stessa chiave: un doppio clic o un nuovo tentativo dopo un errore di rete non crea doppioni */
		send = await it.inviaXml(o.xml, `sp-${o.number}-${createHash('sha256').update(o.xml).digest('hex').slice(0, 24)}`);
	} catch (e) { return { ok: false, testo: `${o.number}: ${e instanceof Error ? e.message : 'invio non riuscito'}` }; }
	const ora = new Date().toISOString();
	const { error } = await db.from('sdi_documents').insert({ [o.colonna]: o.id, number: o.number, filename: send.file_name ?? o.filename, provider: 'invoicetronic', provider_id: String(send.id), sdi_id: send.identifier ?? null, status: 'inviata', events: [{ at: ora, state: 'Presa in carico', description: it.ambiente() === 'prova' ? 'ambiente di prova: non arriva allo SDI vero' : null }], sent_at: ora, updated_at: ora, sent_by: o.operator });
	/* partita: da qui il documento non si modifica piu' (come dopo «Genera XML») */
	await db.from(o.tabella).update({ xml_generated_at: ora }).eq('id', o.id);
	if (error && error.code !== '23505') return { ok: true, testo: `${o.number}: inviata, ma non sono riuscito a registrarla qui (${error.message}). Numero presso Invoicetronic: ${send.id}.` };
	return { ok: true, testo: `${o.number}: inviata.` };
}

export async function inviaFattura(db: DB, id: string, operator: string | null) {
	const { data: inv } = await db.from('invoices').select('*').eq('id', id).maybeSingle();
	if (!inv) return { ok: false, testo: 'Fattura non trovata.' };
	const { xml, filename } = await xmlFattura(db, inv);
	return spedisci(db, { tabella: 'invoices', colonna: 'invoice_id', id, number: inv.number, xml, filename, operator });
}
export async function inviaNota(db: DB, id: string, operator: string | null) {
	const nota = await getNota(db, id);
	if (!nota) return { ok: false, testo: 'Nota di credito non trovata.' };
	const { xml, filename } = xmlNota(nota);
	return spedisci(db, { tabella: 'credit_notes', colonna: 'credit_note_id', id, number: nota.number, xml, filename, operator });
}

/** Legge gli esiti dei documenti ancora in attesa. Scartata = il documento torna modificabile. */
export async function aggiornaEsiti(db: DB): Promise<{ controllati: number; cambiati: number; errore?: string }> {
	const { data, error } = await db.from('sdi_documents').select('*').eq('provider', 'invoicetronic').in('status', APERTI).order('sent_at').limit(200);
	if (error) return { controllati: 0, cambiati: 0, errore: tabellaMancante(error) ? MIGRAZIONE_MANCANTE : error.message };
	let cambiati = 0;
	for (const d of (data ?? []) as SdiDoc[]) {
		if (!d.provider_id) continue;
		let ups: it.ItUpdate[];
		try { ups = (await it.notifiche(d.provider_id)) ?? []; } catch (e) { return { controllati: data!.length, cambiati, errore: e instanceof Error ? e.message : 'lettura degli esiti non riuscita' }; }
		const fine = statoFinale(ups);
		if (!fine) continue;
		const eventi = [d.events[0], ...ups.map((u) => ({ at: u.last_update ?? new Date().toISOString(), state: u.state, description: u.description ?? null }))].filter(Boolean);
		if (fine.status === d.status && eventi.length === d.events.length) continue;
		await db.from('sdi_documents').update({ status: fine.status, message: fine.message, events: eventi, updated_at: new Date().toISOString() }).eq('id', d.id);
		if (fine.status !== d.status) cambiati++;
		if (fine.status === 'scartata') {
			if (d.invoice_id) await db.from('invoices').update({ xml_generated_at: null }).eq('id', d.invoice_id);
			if (d.credit_note_id) await db.from('credit_notes').update({ xml_generated_at: null }).eq('id', d.credit_note_id);
		}
	}
	return { controllati: data?.length ?? 0, cambiati };
}

/** Scarica le fatture dei fornitori arrivate dallo SDI che non abbiamo ancora. Non dipende dal segno «letta» dell'intermediario. */
export async function scaricaRicevute(db: DB, giorni = 0): Promise<{ nuove: number; gia: number; errori: string[]; errore?: string }> {
	const { data: ultima, error } = await db.from('supplier_invoices').select('created_at').eq('source', 'sdi').order('created_at', { ascending: false }).limit(1);
	if (error) return { nuove: 0, gia: 0, errori: [], errore: tabellaMancante(error) ? MIGRAZIONE_MANCANTE : error.message };
	/* dal l'ultima arrivata meno una settimana di margine; la prima volta (o a richiesta) si torna indietro di piu' */
	const dal = new Date(giorni ? Date.now() - giorni * 86400000 : ultima?.[0] ? Date.parse(ultima[0].created_at) - 7 * 86400000 : Date.now() - 60 * 86400000).toISOString();
	let nuove = 0, gia = 0; const errori: string[] = [];
	try {
		for (let pagina = 1; pagina <= 10; pagina++) {
			const lista = (await it.ricevute(dal, pagina)) ?? [];
			if (!lista.length) break;
			const ids = lista.map((r) => r.identifier).filter((x): x is string => !!x);
			const { data: presenti } = ids.length ? await db.from('supplier_invoices').select('sdi_id').in('sdi_id', ids) : { data: [] };
			const visti = new Set((presenti ?? []).map((p) => p.sdi_id as string));
			for (const r of lista) {
				if (r.identifier && visti.has(r.identifier)) { gia++; continue; }
				const nome = r.file_name ?? `ricevuta ${r.id}`;
				try {
					const piena = await it.ricevuta(r.id);
					const bytes = piena.encoding && /base64/i.test(piena.encoding) ? Uint8Array.from(atob(String(piena.payload ?? '').replace(/\s+/g, '')), (c) => c.charCodeAt(0)) : new TextEncoder().encode(String(piena.payload ?? ''));
					const xml = xmlDaFile(bytes);
					if (!xml) { errori.push(`${nome}: non contiene una fattura leggibile`); continue; }
					for (const f of leggiFatturaPassiva(xml)) {
						const esito = await salvaFatturaPassiva(db, f, { xml, source: 'sdi', sdi_id: r.identifier ?? null });
						if (esito === 'nuova') nuove++; else if (esito === 'gia_presente') gia++; else errori.push(`${nome}: ${esito}`);
					}
				} catch (e) { errori.push(`${nome}: ${e instanceof Error ? e.message : 'non letta'}`); }
			}
			if (lista.length < 200) break;
		}
	} catch (e) { return { nuove, gia, errori, errore: e instanceof Error ? e.message : 'lettura delle fatture ricevute non riuscita' }; }
	return { nuove, gia, errori };
}

/** Stato del collegamento per la pagina: non collegato, collegato (con i crediti rimasti) oppure errore */
export async function statoCollegamento(): Promise<{ stato: 'non_collegato' } | { stato: 'collegato'; ambiente: 'prova' | 'reale'; operazioni: number | null } | { stato: 'errore'; ambiente: 'prova' | 'reale'; errore: string }> {
	const amb = it.ambiente();
	if (!amb) return { stato: 'non_collegato' };
	try { const s = await it.stato(); return { stato: 'collegato', ambiente: amb, operazioni: s?.operation_left ?? null }; }
	catch (e) { return { stato: 'errore', ambiente: amb, errore: e instanceof Error ? e.message : 'Invoicetronic non risponde' }; }
}
