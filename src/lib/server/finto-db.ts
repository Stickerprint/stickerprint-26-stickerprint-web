/**
 * Finto client Supabase in memoria, SOLO per i test: il sottoinsieme di query che usano Finanza e SDI
 * (select con filtri e relazioni, insert, upsert, update, delete, storage che dice sempre di si').
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
const FK: Record<string, Record<string, string>> = {
	supplier_invoice_payments: { supplier_invoice_id: 'supplier_invoices' },
	bank_reconciliations: { invoice_id: 'invoices', supplier_payment_id: 'supplier_invoice_payments', transaction_id: 'bank_transactions' },
	invoice_payments: { invoice_id: 'invoices' }
};
const DEFAULTS: Record<string, Row> = { bank_transactions: { status: 'da_riconciliare' }, supplier_invoice_payments: { status: 'da_pagare' }, invoice_payments: { status: 'da_pagare', payable: true } };

export function fintoDb(iniziale: Record<string, Row[]> = {}): { db: any; tabelle: Record<string, Row[]> } {
	const tabelle: Record<string, Row[]> = iniziale;
	const tab = (n: string) => (tabelle[n] ??= []);
	const spezza = (sel: string) => { const out: string[] = []; let liv = 0, cur = ''; for (const c of sel) { if (c === '(') liv++; if (c === ')') liv--; if (c === ',' && liv === 0) { out.push(cur.trim()); cur = ''; } else cur += c; } if (cur.trim()) out.push(cur.trim()); return out; };
	const proietta = (nome: string, riga: Row, sel: string): Row | null => {
		const parti = spezza(sel || '*');
		const out: Row = parti.includes('*') ? { ...riga } : {};
		for (const p of parti) {
			const m = p.match(/^(?:(\w+):)?(\w+)(!inner)?\(([\s\S]*)\)$/);
			if (!m) { if (p !== '*') out[p] = riga[p] ?? null; continue; }
			const [, alias, figlia, inner, dentro] = m;
			const verso = Object.entries(FK[nome] ?? {}).find(([, t]) => t === figlia)?.[0];
			let val: any;
			if (verso) { const r = tab(figlia).find((x) => x.id === riga[verso]); val = r ? proietta(figlia, r, dentro) : null; if (inner && !val) return null; }
			else { const col = Object.entries(FK[figlia] ?? {}).find(([, t]) => t === nome)?.[0]; val = col ? tab(figlia).filter((x) => x[col] === riga.id).map((x) => proietta(figlia, x, dentro)) : []; }
			out[alias ?? figlia] = val;
		}
		return out;
	};
	class Q {
		op = 'select'; sel = '*'; filtri: ((r: Row) => boolean)[] = []; ordini: [string, boolean][] = []; lim?: number; da = 0; carico: any; opz: any = {}; torna = false; uno: null | 'single' | 'maybe' = null; testa = false;
		constructor(public nome: string) {}
		select(sel = '*', o: any = {}) { if (this.op === 'select') { this.sel = sel; this.testa = !!o.head; } else { this.torna = true; this.sel = sel; } return this; }
		insert(r: any) { this.op = 'insert'; this.carico = r; return this; }
		upsert(r: any, o: any = {}) { this.op = 'upsert'; this.carico = r; this.opz = o; return this; }
		update(r: any) { this.op = 'update'; this.carico = r; return this; }
		delete() { this.op = 'delete'; return this; }
		eq(c: string, v: any) { this.filtri.push((r) => String(r[c]) === String(v)); return this; }
		neq(c: string, v: any) { this.filtri.push((r) => r[c] !== v); return this; }
		is(c: string, v: any) { this.filtri.push((r) => (r[c] ?? null) === v); return this; }
		in(c: string, v: any[]) { this.filtri.push((r) => v.includes(r[c])); return this; }
		not(c: string, op: string, v: string) { const l = v.replace(/[()]/g, '').split(','); this.filtri.push((r) => (op === 'in' ? !l.includes(r[c]) : true)); return this; }
		gte(c: string, v: any) { this.filtri.push((r) => r[c] >= v); return this; }
		/** solo la forma `col.neq.val,col.neq.val` */
		or(e: string) { const pezzi = e.split(',').map((x) => x.split('.')); this.filtri.push((r) => pezzi.some(([c, op, v]) => (op === 'neq' ? String(r[c]) !== v : String(r[c]) === v))); return this; }
		lte(c: string, v: any) { this.filtri.push((r) => r[c] <= v); return this; }
		range(da: number, a: number) { this.da = da; this.lim = a + 1; return this; }
		lt(c: string, v: any) { this.filtri.push((r) => r[c] < v); return this; }
		ilike(c: string, v: string) { const q = v.replace(/%/g, '').toLowerCase(); this.filtri.push((r) => String(r[c] ?? '').toLowerCase().includes(q)); return this; }
		order(c: string, o: any = {}) { this.ordini.push([c, o.ascending !== false]); return this; }
		limit(n: number) { this.lim = n; return this; }
		single() { this.uno = 'single'; return this; }
		maybeSingle() { this.uno = 'maybe'; return this; }
		esegui(): { data: any; error: any; count: number | null } {
			const t = tab(this.nome), passa = (r: Row) => this.filtri.every((f) => f(r));
			let righe: Row[] = [];
			if (this.op === 'select') {
				righe = t.filter(passa);
				for (const [c, asc] of [...this.ordini].reverse()) righe = [...righe].sort((a, b) => (a[c] === b[c] ? 0 : (a[c] > b[c] ? 1 : -1) * (asc ? 1 : -1)));
				const count = righe.length;
				if (this.lim != null || this.da) righe = righe.slice(this.da, this.lim ?? undefined);
				return this.testa ? { data: null, error: null, count } : this.fine(righe.map((r) => proietta(this.nome, r, this.sel)).filter(Boolean), count);
			}
			if (this.op === 'insert' || this.op === 'upsert') {
				const chiavi = this.op === 'upsert' ? String(this.opz.onConflict ?? 'id').split(',') : null;
				for (const r of Array.isArray(this.carico) ? this.carico : [this.carico]) {
					if (chiavi && t.some((x) => chiavi.every((k) => x[k] === r[k]))) continue;
					const nuova = { ...(DEFAULTS[this.nome] ?? {}), id: crypto.randomUUID(), created_at: new Date().toISOString(), ...r };
					t.push(nuova); righe.push(nuova);
				}
			} else if (this.op === 'update') { righe = t.filter(passa); for (const r of righe) Object.assign(r, this.carico); }
			else { righe = t.filter(passa); const via = new Set(righe); tabelle[this.nome] = t.filter((r) => !via.has(r)); }
			return this.torna ? this.fine(righe.map((r) => proietta(this.nome, r, this.sel)), righe.length) : { data: null, error: null, count: null };
		}
		fine(dati: any[], count: number) { if (this.uno) return dati.length ? { data: dati[0], error: null, count } : { data: null, error: this.uno === 'single' ? { message: 'nessuna riga' } : null, count }; return { data: dati, error: null, count }; }
		then(ok: (v: any) => any, ko?: (e: any) => any) { return Promise.resolve().then(() => this.esegui()).then(ok, ko); }
	}
	const si = async () => ({ data: {}, error: null });
	return { tabelle, db: { from: (n: string) => new Q(n), rpc: async () => ({ data: null, error: null }), storage: { from: () => ({ upload: si, remove: si, createSignedUrls: async (p: string[]) => ({ data: p.map((path) => ({ path, signedUrl: '#' })), error: null }) }) } } };
}
