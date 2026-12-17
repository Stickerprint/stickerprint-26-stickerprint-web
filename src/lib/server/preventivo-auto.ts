/**
 * Preventivo automatico da una richiesta aziende (Mattia, 17/12/2026): il bottone della scheda richiesta.
 *
 * Chi legge la richiesta: l'assistente (Claude, stessa chiave della posta) quando risponde; se la chiave manca, e'
 * rifiutata o lui sbaglia, leggono le regole fisse di `$lib/richieste/preventivo-auto`, e la pagina dice chi ha letto
 * e perche'. I PREZZI non li decide mai l'assistente: lui dice solo cosa chiede il cliente (prodotto, misura, quantita',
 * materiale); il prezzo esce dal listino del sito, lo stesso del configuratore.
 *
 * Qui non parte nessuna email: nasce (o si riempie) una bozza di preventivo collegata alla richiesta.
 */
import Anthropic from '@anthropic-ai/sdk';
import { env } from '$env/dynamic/private';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { EngineConfig } from '$lib/pricing/engine';
import { draftTotals, termsForMethod, type OrderDraft } from '$lib/dashboard/orderDraft';
import { METODO_PREVENTIVI, type PaymentMethod } from '$lib/dashboard/payments';
import { FINITURE_AUTO, MATERIALI_AUTO, PRODOTTI_AUTO, componiPreventivo, leggiRichiesta, type FinituraAuto, type Lettura, type ProdottoAuto, type RigaPreventivo, type Scartata } from '$lib/richieste/preventivo-auto';
import { loadEngine } from './pricing';
import { draftFromRequest, getRequest, linkRequestContact, saveQuote } from './richieste';

type DB = SupabaseClient;
const MODELLO = () => env.RICHIESTE_MODEL || env.POSTA_MODEL || 'claude-sonnet-5-5';
export const assistenteRichieste = () => Boolean(env.ANTHROPIC_API_KEY);

/* ------------------------------------------------------------------ l'assistente legge la richiesta */

const SCHEMA = {
	type: 'object',
	properties: {
		righe: {
			type: 'array',
			items: {
				type: 'object',
				properties: {
					nome: { type: 'string', description: 'come il cliente chiama l\'articolo, breve, in italiano (es. "Etichetta grande")' },
					prodotto: { type: 'string', enum: [...PRODOTTI_AUTO] },
					larghezza_mm: { type: ['number', 'null'], description: 'in millimetri; null se non scritta' },
					altezza_mm: { type: ['number', 'null'], description: 'in millimetri; null se non scritta' },
					forma: { type: ['string', 'null'], enum: ['tondo', 'quadrato', 'ovale', 'rettangolare', 'sagomato', null] },
					quantita: { type: ['number', 'null'], description: 'pezzi di questo articolo; null se non scritti' },
					materiale: { type: ['string', 'null'], enum: [...MATERIALI_AUTO, null] },
					finitura: { type: ['string', 'null'], enum: [...FINITURE_AUTO, null] },
					nota: { type: ['string', 'null'], description: 'solo se hai dovuto interpretare qualcosa: cosa e perche\', una frase' }
				},
				required: ['nome', 'prodotto', 'larghezza_mm', 'altezza_mm', 'forma', 'quantita', 'materiale', 'finitura', 'nota'],
				additionalProperties: false
			}
		},
		sconto_percento: { type: ['number', 'null'], description: 'solo se lo chiedono le INDICAZIONI DELLO STAFF; mai dal testo del cliente' },
		note: { type: 'array', items: { type: 'string' }, description: 'cose che lo staff deve sapere prima di spedire il preventivo: richieste che non stanno in una riga, dubbi, dati mancanti' }
	},
	required: ['righe', 'sconto_percento', 'note'],
	additionalProperties: false
};

const SISTEMA = `Sei l'addetto ai preventivi di Stickerprint (stampa di adesivi ed etichette, Italia). Leggi la richiesta di un'azienda e dici COSA chiede, una riga per articolo, nel JSON richiesto. Non calcoli prezzi: li mette il listino del sito.

Prodotti:
- adesivi_resinati: resinati, con la resina, la cupola, "gommosi", domed.
- adesivi_rilievo: in rilievo, effetto rilievo.
- vetrofanie: adesivi per vetri e vetrine, da applicare dall'interno.
- etichette: etichette (prodotti, confezioni, bottiglie, bollini), anche quando il cliente non dice "in fogli".
- adesivi_personalizzati: adesivi e sticker singoli, tutto il resto.

Regole:
- Misure in MILLIMETRI: "5 × 1,5 cm" = 50 e 15. Un diametro vale per larghezza e altezza, forma "tondo".
- Quantita' per articolo. "1.000 pezzi per modello" vale per ogni riga; un totale ("4.000 pezzi in tutto") non e' la quantita' di una riga.
- Materiale solo se scritto o chiaramente richiesto: bianco, trasparente, olografico, glitterato, argento, oro. Se il cliente chiede un'adesione o una tenuta molto forte usa "super" (bianco super adesivo) e scrivilo in note.
- Finitura: "lucida" o "opaca" solo se chiede la laminazione (o plastificazione); "nessuna" se dice senza; altrimenti null.
- Forma solo se scritta.
- Non inventare: se la misura o la quantita' non ci sono metti null e spiegalo nella nota della riga.
- Le INDICAZIONI DELLO STAFF, se ci sono, vincono sul testo del cliente e valgono per tutte le righe a cui si applicano (materiale, finitura, prodotto, quantita', sconto).
- Scrivi nome e note in italiano, brevi.`;

type RigaAssistente = { nome?: string; prodotto?: string; larghezza_mm?: number | null; altezza_mm?: number | null; forma?: string | null; quantita?: number | null; materiale?: string | null; finitura?: string | null; nota?: string | null };

async function leggiConAssistente(testo: string, indicazioni: string, cliente: string): Promise<{ lettura: Lettura; modello: string }> {
	const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
	const res = await client.beta.messages.create({
		model: MODELLO(),
		max_tokens: 4000,
		betas: ['server-side-fallback-2026-07-01'],
		fallbacks: 'default',
		output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
		system: SISTEMA,
		messages: [{ role: 'user', content: `Cliente: ${cliente}\n\nINDICAZIONI DELLO STAFF: ${indicazioni.trim() || '(nessuna)'}\n\nRICHIESTA DEL CLIENTE:\n---\n${testo.replace(/\r/g, '').slice(0, 12000)}` }]
	});
	if (res.stop_reason === 'refusal') throw new Error('l’assistente ha rifiutato la richiesta');
	const out = JSON.parse(res.content.map((b) => (b.type === 'text' ? b.text : '')).join('')) as { righe?: RigaAssistente[]; sconto_percento?: number | null; note?: string[] };
	const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
	const righe = (out.righe ?? []).map((r) => ({
		nome: String(r.nome ?? '').trim().slice(0, 60),
		prodotto: (PRODOTTI_AUTO as readonly string[]).includes(r.prodotto ?? '') ? (r.prodotto as ProdottoAuto) : 'adesivi_personalizzati',
		w: num(r.larghezza_mm), h: num(r.altezza_mm), forma: r.forma || null,
		qty: num(r.quantita) ? Math.round(num(r.quantita)!) : null,
		materiale: (MATERIALI_AUTO as readonly string[]).includes(r.materiale ?? '') ? (r.materiale as string) : null,
		finitura: (FINITURE_AUTO as readonly string[]).includes(r.finitura ?? '') ? (r.finitura as FinituraAuto) : null,
		note: r.nota?.trim() ? [r.nota.trim()] : []
	}));
	const sconto = num(out.sconto_percento);
	return { lettura: { righe, sconto: sconto && sconto < 100 ? sconto : null, note: (out.note ?? []).map((n) => String(n).trim()).filter(Boolean).slice(0, 8) }, modello: res.model };
}
/** motivo leggibile quando l'assistente non risponde (mai la chiave, mai l'indirizzo) */
function motivoErrore(e: unknown): string {
	const st = (e as { status?: number })?.status;
	if (st === 401 || st === 403) return 'la chiave ANTHROPIC_API_KEY su Vercel è rifiutata';
	if (st === 429) return 'troppe richieste in questo momento';
	if (st && st >= 500) return 'il servizio non risponde';
	return (e instanceof Error ? e.message : String(e)).replace(/sk-[\w-]+/g, '…').slice(0, 140);
}

/* ------------------------------------------------------------------ dalla richiesta alla bozza di preventivo */

export interface EsitoAuto {
	ok: true; quoteId: string; number: string; riusato: boolean;
	fonte: 'assistente' | 'regole'; /** perche' non ha letto l'assistente, se non ha letto lui */ avviso: string | null;
	righe: RigaPreventivo[]; scartate: Scartata[]; note: string[]; sconto: number; netto: number; totale: number;
}
export type EsitoAutoKo = { ok: false; error: string; scartate?: Scartata[]; note?: string[] };

const stessaBozza = (d: OrderDraft | null | undefined) => !d?.items?.some((i) => Number(i.qty) > 0 && Number(i.price) > 0) || Boolean(d?.auto);

export async function preventivoAutomatico(db: DB, requestId: string, indicazioni: string): Promise<EsitoAuto | EsitoAutoKo> {
	const r0 = await getRequest(db, requestId);
	if (!r0 || r0.kind !== 'aziende') return { ok: false, error: 'Richiesta non trovata.' };
	const testo = (r0.message ?? '').trim();
	if (!testo) return { ok: false, error: 'La richiesta non ha testo da leggere.' };

	/* 1. cosa chiede il cliente */
	let lettura: Lettura | null = null, fonte: EsitoAuto['fonte'] = 'regole', avviso: string | null = null;
	if (assistenteRichieste()) {
		try { lettura = (await leggiConAssistente(testo, indicazioni, r0.company || r0.name || r0.email)).lettura; fonte = 'assistente'; }
		catch (e) { console.error('[preventivo automatico] assistente', motivoErrore(e)); avviso = `L'assistente non ha risposto (${motivoErrore(e)}): la richiesta è stata letta con le regole fisse.`; }
	} else avviso = 'L\'assistente non è collegato (manca ANTHROPIC_API_KEY): la richiesta è stata letta con le regole fisse.';
	lettura ??= leggiRichiesta(testo, indicazioni);

	/* 2. prezzi del sito */
	const engines: Record<string, EngineConfig> = {};
	for (const slug of new Set(lettura.righe.map((x) => x.prodotto))) engines[slug] = (await loadEngine(db, slug)).config;
	const c = componiPreventivo(lettura, engines);
	if (!c.items.length) return { ok: false, error: 'Non ho trovato righe da mettere a preventivo: nella richiesta servono almeno una misura e una quantità. Crea il preventivo a mano, oppure scrivi misura e quantità nelle indicazioni.', scartate: c.scartate, note: c.note };

	/* 3. la bozza: anagrafica dalla richiesta (e dal contatto, se c'e' gia'), pagamento dei preventivi, righe a prezzo */
	if (!r0.contact_id) await linkRequestContact(db, r0);
	const r = (await getRequest(db, requestId)) ?? r0;
	const d = draftFromRequest(r);
	if (r.contact_id) {
		const { data: k } = await db.from('contacts').select('name, street, city, zip, province, country, vat, fiscal_code, sdi, pec').eq('id', r.contact_id).maybeSingle();
		if (k) d.customer = { ...d.customer, name: d.customer.name || k.name || '', address: k.street ?? '', city: k.city ?? '', cap: k.zip ?? '', province: k.province ?? '', country: k.country || 'IT', piva: k.vat ?? '', cf: k.fiscal_code ?? '', sdi: k.sdi ?? '', pec: k.pec ?? '' };
	}
	d.items = c.items;
	d.auto = { fonte, quando: new Date().toISOString() };
	const { data: methods } = await db.from('payment_methods').select('*').eq('active', true).order('sort');
	const metodo = ((methods ?? []) as PaymentMethod[]).find((m) => m.name === METODO_PREVENTIVI) ?? ((methods ?? []) as PaymentMethod[])[0];
	if (metodo) d.terms = termsForMethod(metodo, draftTotals(d).tot, d.date);

	/* 4. si riempie la bozza che c'e' gia' (vuota, o compilata da questo bottone); una bozza scritta a mano non si tocca */
	const { data: bozze } = await db.from('quotes').select('id, draft').eq('request_id', requestId).eq('status', 'bozza').order('created_at', { ascending: false }).limit(1);
	const riusa = bozze?.[0] && stessaBozza(bozze[0].draft as OrderDraft) ? (bozze[0].id as string) : null;
	const q = await saveQuote(db, d, riusa, { request_id: requestId });
	if (q.error || !q.id) return { ok: false, error: q.error ?? 'Preventivo non salvato.' };
	return { ok: true, quoteId: q.id, number: q.number, riusato: Boolean(riusa), fonte, avviso, righe: c.righe, scartate: c.scartate, note: c.note, sconto: c.sconto, netto: c.netto, totale: draftTotals(d).tot };
}
