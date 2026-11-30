/**
 * Estratto conto dell'home banking (CSV o Excel) -> movimenti. Ogni banca esporta a modo suo: qui si cerca la riga di
 * intestazione e si riconoscono le colonne dal nome (data, valuta, importo oppure dare/avere, descrizione, controparte).
 * Regola: quello che non si capisce NON si inventa. Una riga senza data o senza importo leggibile finisce in `scartate`
 * con il motivo, e la pagina lo dice.
 */
export interface Movimento { booked_on: string; value_on: string | null; amount: number; description: string; counterparty: string | null; counterparty_iban: string | null; dedupe_key: string }
export interface Estratto { movimenti: Movimento[]; scartate: { riga: number; motivo: string }[]; colonne: Record<string, string>; errore?: string }

const norm = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** CSV -> tabella: separatore scelto tra ; , tab (quello che compare di piu' nelle prime righe), virgolette doppie rispettate */
export function tabellaDaCsv(testo: string): string[][] {
	const t = testo.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
	const testa = t.split('\n').slice(0, 15).join('\n');
	const conta = (c: string) => testa.split(c).length - 1;
	const sep = [';', '\t', ','].sort((a, b) => conta(b) - conta(a))[0];
	const righe: string[][] = [];
	let riga: string[] = [], cella = '', dentro = false;
	for (let i = 0; i < t.length; i++) {
		const c = t[i];
		if (dentro) {
			if (c === '"') { if (t[i + 1] === '"') { cella += '"'; i++; } else dentro = false; } else cella += c;
		} else if (c === '"' && cella === '') dentro = true;
		else if (c === sep) { riga.push(cella); cella = ''; }
		else if (c === '\n') { riga.push(cella); righe.push(riga); riga = []; cella = ''; }
		else cella += c;
	}
	if (cella !== '' || riga.length) { riga.push(cella); righe.push(riga); }
	return righe.map((r) => r.map((x) => x.trim()));
}

/** "1.234,56" · "-1234.56" · "1,234.56" · "€ 12,00" · "12,00-" -> numero; null se non e' un importo */
export function importo(v: unknown): number | null {
	if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
	let s = String(v ?? '').replace(/[€\s ]|eur/gi, '');
	if (!s) return null;
	let segno = 1;
	if (/^\(.*\)$/.test(s)) { segno = -1; s = s.slice(1, -1); }
	if (s.endsWith('-')) { segno = -1; s = s.slice(0, -1); }
	if (s.startsWith('-')) { segno = -segno; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
	if (!/^[\d.,']+$/.test(s) || !/\d/.test(s)) return null;
	s = s.replace(/'/g, '');
	const v0 = s.lastIndexOf(','), p0 = s.lastIndexOf('.');
	if (v0 >= 0 && p0 >= 0) s = v0 > p0 ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
	else if (v0 >= 0) s = /,\d{3}$/.test(s) && s.indexOf(',') !== v0 ? s.replace(/,/g, '') : s.replace(',', '.');
	else if (p0 >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
	const n = Number(s);
	return Number.isFinite(n) ? segno * Math.round(n * 100) / 100 : null;
}

/** "31/12/2026" · "31-12-26" · "2026-12-31" · "31.12.2026" · numero di serie di Excel -> YYYY-MM-DD */
export function data(v: unknown): string | null {
	if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
	const s = String(v ?? '').trim();
	let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
	if (m) return valida(+m[1], +m[2], +m[3]);
	m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})\b/);
	if (m) return valida(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
	if (/^\d{5}(\.\d+)?$/.test(s)) return data(Number(s));
	return null;
}
function valida(a: number, m: number, g: number): string | null {
	if (m < 1 || m > 12 || g < 1 || g > 31 || a < 2000 || a > 2100) return null;
	const d = new Date(Date.UTC(a, m - 1, g));
	return d.getUTCDate() === g ? d.toISOString().slice(0, 10) : null;
}

/* nomi di colonna delle banche italiane, dal piu' preciso al piu' generico */
const COLONNE: Record<string, RegExp[]> = {
	data: [/^data (contabile|operazione|registrazione|movimento|contabilizzazione)$/, /^data$/, /^date$/, /^booking date$/, /data/],
	valuta: [/^(data )?valuta$/, /^value date$/],
	importo: [/^importo( eur| euro| in euro)?$/, /^amount$/, /^movimento$/, /importo/],
	entrate: [/^(entrate|accrediti|avere|accredito|credit)( eur| euro)?$/],
	uscite: [/^(uscite|addebiti|dare|addebito|debit)( eur| euro)?$/],
	descrizione: [/^descrizione( operazione| estesa| completa| movimento)?$/, /^causale( descrizione)?$/, /^(dettagli|dettaglio|description|details|note)$/, /descrizione|causale/],
	controparte: [/^(controparte|beneficiario|ordinante|beneficiario ordinante|nome controparte|counterparty|payee)$/],
	iban: [/^iban( controparte| beneficiario| ordinante)?$/]
};

function trovaIntestazione(tab: string[][]): { riga: number; col: Record<string, number> } | null {
	for (let r = 0; r < Math.min(tab.length, 40); r++) {
		const nomi = tab[r].map(norm);
		const col: Record<string, number> = {};
		for (const [k, regole] of Object.entries(COLONNE)) {
			for (const re of regole) {
				const i = nomi.findIndex((n, idx) => n && re.test(n) && !Object.values(col).includes(idx));
				if (i >= 0) { col[k] = i; break; }
			}
		}
		if (col.data != null && (col.importo != null || col.entrate != null || col.uscite != null)) return { riga: r, col };
	}
	return null;
}

/** Tabella (righe di celle, da CSV o da Excel) -> movimenti */
export function leggiEstratto(tab: (string | number | null)[][]): Estratto {
	const testo = tab.map((r) => r.map((c) => (c == null ? '' : String(c))));
	const h = trovaIntestazione(testo);
	if (!h) return { movimenti: [], scartate: [], colonne: {}, errore: 'Non trovo la riga con i nomi delle colonne: servono almeno una colonna con la data e una con l’importo (oppure dare e avere).' };
	const c = h.col;
	const colonne = Object.fromEntries(Object.entries(c).map(([k, i]) => [k, testo[h.riga][i]]));
	const movimenti: Movimento[] = [], scartate: Estratto['scartate'] = [];
	const visti = new Map<string, number>();
	for (let r = h.riga + 1; r < tab.length; r++) {
		const riga = tab[r];
		if (!riga || riga.every((x) => x == null || String(x).trim() === '')) continue;
		const quando = data(riga[c.data]);
		if (!quando) { if (movimenti.length || String(riga[c.data] ?? '').trim()) scartate.push({ riga: r + 1, motivo: `data non leggibile («${String(riga[c.data] ?? '').slice(0, 30)}»)` }); continue; }
		let quanto: number | null = c.importo != null ? importo(riga[c.importo]) : null;
		if (quanto == null && (c.entrate != null || c.uscite != null)) {
			const e = c.entrate != null ? importo(riga[c.entrate]) : null, u = c.uscite != null ? importo(riga[c.uscite]) : null;
			if (e != null && e !== 0) quanto = Math.abs(e); else if (u != null && u !== 0) quanto = -Math.abs(u); else if (e === 0 || u === 0) quanto = 0;
		}
		if (quanto == null) { scartate.push({ riga: r + 1, motivo: 'importo non leggibile' }); continue; }
		if (quanto === 0) continue;
		const descrizione = String(c.descrizione != null ? (riga[c.descrizione] ?? '') : '').replace(/\s+/g, ' ').trim();
		const contro = c.controparte != null ? String(riga[c.controparte] ?? '').trim() || null : null;
		const iban = c.iban != null ? String(riga[c.iban] ?? '').replace(/\s/g, '').toUpperCase() || null : null;
		/* due movimenti uguali nello stesso giorno (due caffe' dallo stesso bar) restano due: conta l'ordine in cui compaiono */
		const base = `${quando}|${quanto.toFixed(2)}|${norm(descrizione)}|${norm(contro)}`;
		const n = (visti.get(base) ?? 0) + 1; visti.set(base, n);
		movimenti.push({ booked_on: quando, value_on: c.valuta != null ? data(riga[c.valuta]) : null, amount: quanto, description: descrizione, counterparty: contro, counterparty_iban: iban, dedupe_key: `${base}|${n}` });
	}
	if (!movimenti.length && !scartate.length) return { movimenti, scartate, colonne, errore: 'Il file ha le colonne giuste ma nessun movimento.' };
	return { movimenti, scartate, colonne };
}
