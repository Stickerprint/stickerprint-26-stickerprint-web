/**
 * Andamento dell'anno per la Panoramica di Finanza (9/12/2026). Regole pure, con test.
 * - imponibile: ricavi (fatture emesse meno note di credito) e costi (fatture dei fornitori), mese per mese;
 * - ordini: imponibile e numero degli ordini del sito e di quelli manuali, mese per mese. Un ordine e' un
 *   `checkout_group`, vale il listino meno il codice sconto, e sta nel mese in cui e' nato (ora italiana).
 */
import type { DocIva } from './iva';

const r2 = (v: number) => Math.round(v * 100) / 100;
const mesi = <T>(f: () => T): T[] => Array.from({ length: 12 }, f);

export interface MeseImponibile { ricavi: number; costi: number }
export interface Imponibile { mesi: MeseImponibile[]; ricavi: number; costi: number; differenza: number }
export function imponibileAnno(anno: number, docs: DocIva[]): Imponibile {
	const out = mesi<MeseImponibile>(() => ({ ricavi: 0, costi: 0 }));
	for (const d of docs) {
		if (Number(d.date.slice(0, 4)) !== anno) continue;
		const m = out[Number(d.date.slice(5, 7)) - 1];
		if (d.tipo === 'acquisto') m.costi += d.net; else m.ricavi += d.tipo === 'nota_credito' ? -d.net : d.net;
	}
	for (const m of out) { m.ricavi = r2(m.ricavi); m.costi = r2(m.costi); }
	const ricavi = r2(out.reduce((s, m) => s + m.ricavi, 0)), costi = r2(out.reduce((s, m) => s + m.costi, 0));
	return { mesi: out, ricavi, costi, differenza: r2(ricavi - costi) };
}

export interface RigaOrdine { id: string; checkout_group: string | null; channel: string; created_at: string; total_net: number; discount_amount: number | null }
export interface MeseOrdini { sito: number; manuali: number; nSito: number; nManuali: number }
export interface Ordini { mesi: MeseOrdini[]; sito: number; manuali: number; nSito: number; nManuali: number }
/** giorno italiano di un istante (AAAA-MM-GG): un ordine delle 00:30 del 1° non finisce nel mese prima */
export const giornoItalia = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });

export function ordiniAnno(anno: number, righe: RigaOrdine[]): Ordini {
	const gruppi = new Map<string, { channel: string; quando: string; net: number }>();
	for (const r of righe) {
		const k = r.checkout_group ?? r.id, g = gruppi.get(k) ?? { channel: r.channel, quando: r.created_at, net: 0 };
		g.net += Number(r.total_net) - Number(r.discount_amount ?? 0);
		if (r.created_at < g.quando) g.quando = r.created_at;
		gruppi.set(k, g);
	}
	const out = mesi<MeseOrdini>(() => ({ sito: 0, manuali: 0, nSito: 0, nManuali: 0 }));
	for (const g of gruppi.values()) {
		const giorno = giornoItalia(g.quando);
		if (Number(giorno.slice(0, 4)) !== anno) continue;
		const m = out[Number(giorno.slice(5, 7)) - 1];
		if (g.channel === 'manuale') { m.manuali += g.net; m.nManuali++; } else { m.sito += g.net; m.nSito++; }
	}
	for (const m of out) { m.sito = r2(m.sito); m.manuali = r2(m.manuali); }
	const tot = (k: keyof MeseOrdini) => r2(out.reduce((s, m) => s + m[k], 0));
	return { mesi: out, sito: tot('sito'), manuali: tot('manuali'), nSito: tot('nSito'), nManuali: tot('nManuali') };
}

/** tacche dell'asse: da zero a un massimo "tondo", quattro o cinque righe */
export function tacche(max: number): number[] {
	if (max <= 0) return [0, 1];
	const grezzo = max / 5, base = Math.pow(10, Math.floor(Math.log10(grezzo))), passo = [1, 2, 2.5, 5, 10].map((k) => k * base).find((p) => p >= grezzo)!;
	const out: number[] = [];
	for (let v = 0; v < max + passo - 1e-9; v += passo) out.push(r2(v));
	return out;
}
