/**
 * Fattura elettronica di un fornitore (XML FatturaPA, anche dentro un .p7m firmato) -> dati per lo scadenzario.
 * Si legge solo quello che serve: chi, numero, data, tipo, totali, scadenze. Un file puo' avere piu' fatture (lotto).
 * Regola: se nell'XML non ci sono le scadenze, la scadenza e' una sola, alla data della fattura, e lo si scrive.
 */
export interface ScadenzaPassiva { seq: number; due: string; amount: number; method: string | null; iban: string | null }
export interface FatturaPassiva { supplier_name: string; supplier_vat: string | null; number: string; issued_at: string; doc_type: string; net: number; vat: number; gross: number; description: string | null; scadenze: ScadenzaPassiva[]; scadenza_presunta: boolean }

const r2 = (v: number) => Math.round(v * 100) / 100;
const dec = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&').trim();
const tutti = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
const uno = (xml: string | undefined, tag: string) => (xml ? (tutti(xml, tag)[0] ?? null) : null);
const testo = (xml: string | undefined, tag: string) => { const v = uno(xml, tag); return v == null ? null : dec(v); };
const num = (xml: string | undefined, tag: string) => { const v = testo(xml, tag); const n = v == null ? NaN : Number(v); return Number.isFinite(n) ? n : null; };

/** .p7m (busta CAdES, binaria o in base64) o XML -> testo dell'XML. La busta spezza il contenuto in blocchi: si tolgono le intestazioni dei blocchi. */
export function xmlDaFile(bytes: Uint8Array): string | null {
	/* un carattere per byte, cosi' com'e': TextDecoder('latin1') in realta' e' windows-1252 e cambia i byte 0x80-0x9f */
	const bin = (x: Uint8Array) => { let o = ''; for (let i = 0; i < x.length; i += 0x8000) o += String.fromCharCode(...x.subarray(i, i + 0x8000)); return o; };
	let b = bytes;
	const inizio = bin(b.subarray(0, 200));
	if (!inizio.includes('<') && /^[A-Za-z0-9+/=\s]+$/.test(inizio)) {
		try { const chiaro = atob(bin(b).replace(/\s+/g, '')); b = Uint8Array.from(chiaro, (c) => c.charCodeAt(0)); } catch { return null; }
	}
	const grezzo = bin(b);
	const da = grezzo.search(/<\?xml|<[A-Za-z0-9]*:?FatturaElettronica[\s>]/);
	const fine = [...grezzo.matchAll(/<\/[A-Za-z0-9]*:?FatturaElettronica>/g)].pop();
	if (da < 0 || !fine) return null;
	let pezzo = grezzo.slice(da, fine.index! + fine[0].length);
	/* intestazioni dei blocchi OCTET STRING dentro il .p7m: byte 0x04 + lunghezza (1-4 byte). Lo 0x04 in un XML non esiste. */
	// eslint-disable-next-line no-control-regex
	pezzo = pezzo.replace(/\x04(?:[\x00-\x7f]|\x81[\s\S]|\x82[\s\S]{2}|\x83[\s\S]{3})/g, '');
	/* i byte erano UTF-8 (quasi sempre): si rileggono come tali, se non lo sono resta il latin1 */
	try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(pezzo, (c) => c.charCodeAt(0))); } catch { return pezzo; }
}

/** XML FatturaPA -> fatture (una per ogni corpo del file). Lancia un errore leggibile se il file non e' una fattura. */
export function leggiFatturaPassiva(xmlGrezzo: string): FatturaPassiva[] {
	/* via i prefissi di namespace (<p:FatturaElettronica>, <ns2:...>) e i commenti */
	const xml = xmlGrezzo.replace(/<!--[\s\S]*?-->/g, '').replace(/<(\/?)[A-Za-z0-9_]+:/g, '<$1');
	const testa = uno(xml, 'FatturaElettronicaHeader');
	const corpi = tutti(xml, 'FatturaElettronicaBody');
	if (!testa || !corpi.length) throw new Error('Il file non è una fattura elettronica (manca FatturaElettronicaHeader o FatturaElettronicaBody).');
	const ced = uno(testa, 'CedentePrestatore') ?? '';
	const ana = uno(ced, 'Anagrafica') ?? '';
	const nome = testo(ana, 'Denominazione') ?? [testo(ana, 'Nome'), testo(ana, 'Cognome')].filter(Boolean).join(' ');
	if (!nome) throw new Error('Nell’XML manca il nome del fornitore (CedentePrestatore).');
	const piva = testo(uno(ced, 'IdFiscaleIVA') ?? '', 'IdCodice') ?? testo(ced, 'CodiceFiscale');
	return corpi.map((corpo) => {
		const gen = uno(corpo, 'DatiGeneraliDocumento') ?? '';
		const numero = testo(gen, 'Numero'), quando = testo(gen, 'Data');
		if (!numero || !quando || !/^\d{4}-\d{2}-\d{2}/.test(quando)) throw new Error('Nell’XML mancano numero o data del documento.');
		const tipo = testo(gen, 'TipoDocumento') ?? 'TD01';
		const segno = tipo === 'TD04' ? -1 : 1;
		const riepiloghi = tutti(corpo, 'DatiRiepilogo');
		const net = r2(riepiloghi.reduce((a, r) => a + (num(r, 'ImponibileImporto') ?? 0), 0));
		const vat = r2(riepiloghi.reduce((a, r) => a + (num(r, 'Imposta') ?? 0), 0));
		const gross = r2(num(gen, 'ImportoTotaleDocumento') ?? net + vat);
		const dettagli = tutti(corpo, 'DettaglioPagamento');
		let scadenze: ScadenzaPassiva[] = dettagli.map((d, i) => ({ seq: i + 1, due: (testo(d, 'DataScadenzaPagamento') ?? quando).slice(0, 10), amount: r2(segno * Math.abs(num(d, 'ImportoPagamento') ?? 0)), method: testo(d, 'ModalitaPagamento'), iban: testo(d, 'IBAN') })).filter((s) => s.amount !== 0);
		const presunta = !scadenze.length || dettagli.every((d) => !testo(d, 'DataScadenzaPagamento'));
		if (!scadenze.length) scadenze = [{ seq: 1, due: quando.slice(0, 10), amount: r2(segno * Math.abs(gross)), method: null, iban: null }];
		const descr = testo(gen, 'Causale') ?? testo(uno(corpo, 'DettaglioLinee') ?? '', 'Descrizione');
		return { supplier_name: nome, supplier_vat: piva, number: numero, issued_at: quando.slice(0, 10), doc_type: tipo, net: r2(segno * Math.abs(net)), vat: r2(segno * Math.abs(vat)), gross: r2(segno * Math.abs(gross)), description: descr ? descr.slice(0, 300) : null, scadenze, scadenza_presunta: presunta };
	});
}

/** codici MPxx dell'XML in parole */
export const MODALITA: Record<string, string> = { MP01: 'Contanti', MP02: 'Assegno', MP05: 'Bonifico', MP08: 'Carta', MP12: 'RiBa', MP19: 'SEPA Direct Debit', MP20: 'SEPA Direct Debit CORE', MP21: 'SEPA Direct Debit B2B', MP23: 'PagoPA' };
