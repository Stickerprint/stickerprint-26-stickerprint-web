/**
 * Riconciliazione: per ogni movimento della banca, quali scadenze aperte puo' chiudere.
 * Entrate -> scadenze delle nostre fatture (attive); uscite -> scadenze delle fatture dei fornitori (passive).
 * Regole pure e con i test. Si PROPONE soltanto: a chiudere una scadenza e' sempre una persona, con un clic
 * (oppure «conferma le sicure», che prende solo le proposte con importo identico E numero o nome nella causale).
 */
export interface Scadenza { key: string; kind: 'attiva' | 'passiva'; amount: number; due: string; number: string; name: string; vat?: string | null; issued_at?: string | null }
export interface MovimentoBanca { id: string; amount: number; booked_on: string; description: string; counterparty?: string | null }
export interface Proposta { keys: string[]; total: number; score: number; sicura: boolean; perche: string[] }

const cent = (v: number) => Math.round(v * 100);
const piatto = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const soloAlfanum = (s: unknown) => piatto(s).replace(/[^A-Z0-9]/g, '');
/* parole che non distinguono un'azienda dall'altra */
const VUOTE = new Set(['SRL', 'SRLS', 'SPA', 'SAS', 'SNC', 'SOCIETA', 'DITTA', 'INDIVIDUALE', 'ITALIA', 'ITALY', 'GROUP', 'GRUPPO', 'STUDIO', 'DOTT', 'CON', 'UNICO', 'SOCIO', 'DELLA', 'DELLE', 'DEGLI', 'COMPANY', 'GMBH', 'LTD', 'SERVIZI', 'SERVICE', 'SERVICES']);
export const paroleNome = (nome: string) => piatto(nome).split(/[^A-Z0-9]+/).filter((p) => p.length >= 4 && !VUOTE.has(p));

/** Il numero della fattura compare nella causale? "SPF00123" si trova anche scritto "SPF 123", "fatt. 123", "FT 123/2026". */
export function numeroInCausale(numero: string, causale: string): boolean {
	const n = soloAlfanum(numero);
	if (!n) return false;
	const c = soloAlfanum(causale);
	if (n.length >= 4 && c.includes(n)) return true;
	/* la parte numerica senza zeri davanti, solo se preceduta da una parola che parla di fatture: un "123" da solo non basta */
	const cifre = (numero.match(/\d+/g) ?? []).map((x) => x.replace(/^0+/, '')).filter((x) => x.length >= 2).sort((a, b) => b.length - a.length)[0];
	if (!cifre) return false;
	return new RegExp(`(FATT(URA)?|FT|FAT|FATT\\.?|INVOICE|INV|DOC(UMENTO)?|NR|NUM(ERO)?|N|SALDO|RIF|SPF|NDC)[\\s.:°N/-]*0*${cifre}(?!\\d)`).test(piatto(causale));
}

function nomeInCausale(nome: string, testo: string): number {
	const parole = paroleNome(nome);
	if (!parole.length) return 0;
	const t = ` ${piatto(testo).replace(/[^A-Z0-9]+/g, ' ')} `;
	return parole.filter((p) => t.includes(` ${p} `)).length / parole.length;
}

/** somma esatta: quali scadenze (al massimo 6 su 18 candidate) fanno l'importo del movimento */
function sottoinsieme(cand: Scadenza[], bersaglio: number): Scadenza[] | null {
	const lista = cand.slice(0, 18);
	let passi = 0;
	const cerca = (da: number, resto: number, presi: Scadenza[]): Scadenza[] | null => {
		if (resto === 0 && presi.length > 1) return presi;
		if (resto <= 0 || presi.length >= 6 || ++passi > 20000) return null;
		for (let i = da; i < lista.length; i++) { const r = cerca(i + 1, resto - cent(lista[i].amount), [...presi, lista[i]]); if (r) return r; }
		return null;
	};
	return cerca(0, bersaglio, []);
}

/** Proposte per un movimento, la migliore per prima. Soglia: sotto 50 punti non si propone niente. */
export function proponi(m: MovimentoBanca, scadenze: Scadenza[]): Proposta[] {
	const tipo = m.amount > 0 ? 'attiva' : 'passiva';
	const quanto = cent(Math.abs(m.amount));
	const testo = `${m.description} ${m.counterparty ?? ''}`;
	const aperte = scadenze.filter((s) => s.kind === tipo && s.amount > 0);
	const out: Proposta[] = [];
	for (const s of aperte) {
		const perche: string[] = [];
		let score = 0;
		const uguale = cent(s.amount) === quanto;
		const numero = numeroInCausale(s.number, m.description);
		const nome = nomeInCausale(s.name, testo);
		if (uguale) { score += 50; perche.push('stesso importo'); }
		if (numero) { score += 35; perche.push(`numero ${s.number} nella causale`); }
		if (nome >= 0.5) { score += 25; perche.push('nome nella causale'); }
		const giorni = Math.abs((Date.parse(m.booked_on) - Date.parse(s.due)) / 86400000);
		if (giorni <= 10) score += 5;
		/* importo diverso: si propone solo se il numero della fattura e' scritto (pagamento parziale o con commissioni) */
		if (!uguale && !numero) continue;
		if (score < 50) continue;
		out.push({ keys: [s.key], total: s.amount, score, sicura: uguale && (numero || nome >= 0.5), perche });
	}
	/* bonifico cumulativo: piu' scadenze dello stesso nome che insieme fanno l'importo */
	if (!out.some((p) => p.sicura)) {
		const perNome = new Map<string, Scadenza[]>();
		for (const s of aperte) if (nomeInCausale(s.name, testo) >= 0.5) { const k = soloAlfanum(s.vat || s.name); perNome.set(k, [...(perNome.get(k) ?? []), s]); }
		for (const gruppo of perNome.values()) {
			if (gruppo.length < 2) continue;
			const trovate = sottoinsieme([...gruppo].sort((a, b) => a.due.localeCompare(b.due)), quanto);
			if (trovate) out.push({ keys: trovate.map((s) => s.key), total: trovate.reduce((a, s) => a + s.amount, 0), score: 80, sicura: false, perche: [`${trovate.length} scadenze di ${trovate[0].name} fanno l'importo`] });
		}
	}
	/* due proposte «sicure» per lo stesso movimento non sono sicure: sceglie una persona */
	const sicure = out.filter((p) => p.sicura);
	if (sicure.length > 1) {
		/* fanno eccezione le rate uguali della STESSA fattura: si chiude la prima che scade, le altre restano proposte */
		const rate = sicure.map((p) => aperte.find((s) => s.key === p.keys[0])!);
		const stessa = rate.every((s) => s.number === rate[0].number && s.name === rate[0].name);
		const prima = stessa ? [...rate].sort((a, b) => a.due.localeCompare(b.due))[0].key : null;
		for (const p of sicure) if (p.keys[0] !== prima) p.sicura = false; else p.score += 1;
	}
	return out.sort((a, b) => b.score - a.score).slice(0, 5);
}

/** Proposte per tutti i movimenti: una scadenza gia' promessa come «sicura» a un movimento non lo e' per un altro */
export function proponiTutti(movimenti: MovimentoBanca[], scadenze: Scadenza[]): Map<string, Proposta[]> {
	const out = new Map<string, Proposta[]>();
	const prese = new Map<string, string>();
	for (const m of movimenti) {
		const p = proponi(m, scadenze);
		out.set(m.id, p);
		const s = p.find((x) => x.sicura);
		if (s) for (const k of s.keys) { const altro = prese.get(k); if (altro) { s.sicura = false; const a = out.get(altro)?.find((x) => x.sicura && x.keys.includes(k)); if (a) a.sicura = false; } else prese.set(k, m.id); }
	}
	return out;
}

/* Movimenti che non hanno una fattura dietro: la categoria si propone dalla causale, e resta da confermare */
export const CATEGORIE = ['Accredito Stripe', 'Accredito PayPal', 'Commissioni e spese bancarie', 'Stipendi', 'Imposte e contributi (F24)', 'Affitto e utenze', 'Finanziamenti e leasing', 'Giroconto tra conti', 'Pubblicità', 'Corrieri', 'Carta di credito', 'Prelievi e versamenti', 'Rimborsi ai clienti', 'Altro'] as const;
const REGOLE: [RegExp, (typeof CATEGORIE)[number]][] = [
	[/\bSTRIPE\b/, 'Accredito Stripe'], [/\bPAYPAL\b/, 'Accredito PayPal'],
	[/COMMISSION|SPESE (DI )?(TENUTA|GESTIONE|INCASSO)|CANONE (MENSILE|CONTO)|IMPOSTA DI BOLLO|COMPETENZE/, 'Commissioni e spese bancarie'],
	[/STIPEND|EMOLUMENT|RETRIBUZION/, 'Stipendi'],
	[/\bF24\b|DELEGA UNIFICATA|AGENZIA (DELLE )?ENTRATE|\bINPS\b|\bINAIL\b/, 'Imposte e contributi (F24)'],
	[/AFFITTO|LOCAZIONE|\bENEL\b|\bENI\b|PLENITUDE|\bA2A\b|\bHERA\b|\bIREN\b|\bTIM\b|VODAFONE|FASTWEB|WINDTRE/, 'Affitto e utenze'],
	[/LEASING|RATA (MUTUO|FINANZIAMENTO)|\bMUTUO\b|FINANZIAMENTO/, 'Finanziamenti e leasing'],
	[/GIROCONTO|GIRO FONDI/, 'Giroconto tra conti'],
	[/FACEBK|FACEBOOK|\bMETA\b|GOOGLE ?ADS|TIKTOK/, 'Pubblicità'],
	[/\bGLS\b|\bBRT\b|BARTOLINI|\bDHL\b|\bFEDEX\b|\bTNT\b|\bUPS\b|\bSDA\b/, 'Corrieri'],
	[/PRELIEVO|VERSAMENTO (CONTANTI|ASSEGN)/, 'Prelievi e versamenti']
];
export function categoriaProposta(m: Pick<MovimentoBanca, 'description' | 'counterparty'>): string | null {
	const t = piatto(`${m.description} ${m.counterparty ?? ''}`);
	return REGOLE.find(([re]) => re.test(t))?.[1] ?? null;
}
