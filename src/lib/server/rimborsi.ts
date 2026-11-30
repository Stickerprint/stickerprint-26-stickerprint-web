/**
 * Rimborsi dalla dashboard (Mattia, 30/11/2026): il denaro torna al cliente sul metodo con cui ha pagato.
 *  - Stripe (carta, wallet): rimborso sul PaymentIntent salvato sulla scadenza pagata;
 *  - PayPal: rimborso sull'incasso salvato sulla scadenza pagata;
 *  - bonifico e altri pagamenti a mano: il denaro lo muove lo staff dalla banca, qui si REGISTRA soltanto.
 * Ogni rimborso e' una riga in `refunds` (migrazione 0066), scritta PRIMA di chiamare il fornitore: se qualcosa va
 * storto resta la traccia. L'importo massimo e' quanto incassato meno quanto gia' rimborsato, ricontrollato sia sulle
 * nostre righe sia presso Stripe. Il rimborso NON cambia lo stato dell'ordine e non tocca credito o punti: lo decide lo staff.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatoValuta } from '$lib/lingua-cliente';
import { centesimiDaRimborsare, inCorsoVivo, r2, rimborsoVale, rimborsatoDelTutto, type CreditNoteRow, type PagamentoRimborsabile, type RefundRow, type RimborsoOrdine } from '$lib/dashboard/note-credito';
import { leggiTutto } from './leggi-tutto';
import { sendEmail } from './email';
import { refundEmail } from './email-templates';
import { getInvoice, linguaFattura, type InvoiceRow } from './fatture';
import { creaNotaDiCredito, getNota, linguaNota, pdfNota, tabellaMancante, MIGRAZIONE_MANCANTE } from './note-credito';
import { incassoPayPal, paypalConfigured, rimborsoPayPal } from './paypal';
import { pagamentoStripe, rimborsoStripe, stripeConfigured } from './stripe';

type DB = SupabaseClient;
const euro = (v: number) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' }).format(v);
const providerDi = (p: string | null | undefined, ref: string | null | undefined): PagamentoRimborsabile['provider'] => (ref && p === 'stripe' ? 'stripe' : ref && p === 'paypal' ? 'paypal' : 'manuale');

interface RigaPagata { seq: number; method: string; amount: number; status: string; paid_at: string | null; provider: string | null; provider_ref: string | null; checkout_group?: string; invoice_id?: string | null }

/** Rimborsi registrati per un ordine e/o per le sue fatture (dal piu' recente). Senza la tabella: nessuno. */
export async function rimborsiDi(db: DB, o: { groups?: string[]; invoiceIds?: string[]; creditNoteId?: string | null }): Promise<RefundRow[]> {
	const filtri = [
		...(o.groups?.length ? [`checkout_group.in.(${o.groups.map((g) => `"${g.replace(/"/g, '')}"`).join(',')})`] : []),
		...(o.invoiceIds?.length ? [`invoice_id.in.(${o.invoiceIds.join(',')})`] : []),
		...(o.creditNoteId ? [`credit_note_id.eq.${o.creditNoteId}`] : [])
	];
	if (!filtri.length) return [];
	const { data, error } = await db.from('refunds').select('*').or(filtri.join(',')).order('created_at', { ascending: false });
	return error ? [] : ((data ?? []) as RefundRow[]);
}

/**
 * I pagamenti incassati che si possono rimborsare, per un ordine (gruppo) o per una fattura.
 * Un ordine del sito ha l'incasso sulla scadenza dell'ordine (`order_payments`, con il riferimento Stripe/PayPal); la sua
 * fattura ha una riga-specchio "pagata al checkout" senza riferimento, che qui si scarta per non contare due volte.
 * Le fatture pagate dalla pagina della fattura hanno l'incasso su `invoice_payments`.
 */
export async function pagamentiRimborsabili(db: DB, o: { group?: string | null; invoice?: Pick<InvoiceRow, 'id' | 'checkout_group' | 'order_numbers'> | null }): Promise<{ pagamenti: PagamentoRimborsabile[]; rimborsi: RefundRow[]; groups: string[]; invoiceIds: string[] }> {
	const groups = new Set<string>();
	const invoiceIds = new Set<string>();
	if (o.group) groups.add(o.group);
	if (o.invoice) {
		invoiceIds.add(o.invoice.id);
		if (o.invoice.checkout_group) groups.add(o.invoice.checkout_group);
		const nums = (o.invoice.order_numbers ?? []).filter((n) => /^[A-Za-z0-9_-]+$/.test(n));
		if (nums.length) { const { data } = await db.from('orders').select('checkout_group').in('number', nums); for (const r of data ?? []) if (r.checkout_group) groups.add(r.checkout_group as string); }
	}
	if (o.group) {
		const { data: ords } = await db.from('orders').select('number').eq('checkout_group', o.group);
		const nums = [...new Set((ords ?? []).map((r) => r.number as string))].filter((n) => /^[A-Za-z0-9_-]+$/.test(n));
		const { data: invs } = await db.from('invoices').select('id').or(`checkout_group.eq.${o.group}${nums.length ? `,order_numbers.cs.{${nums.join(',')}}` : ''}`);
		for (const i of invs ?? []) invoiceIds.add(i.id as string);
	}
	const [op, ip, rimborsi] = await Promise.all([
		groups.size ? db.from('order_payments').select('*').in('checkout_group', [...groups]).eq('status', 'pagato').order('seq') : Promise.resolve({ data: [] }),
		invoiceIds.size ? db.from('invoice_payments').select('*').in('invoice_id', [...invoiceIds]).eq('status', 'pagato').order('seq') : Promise.resolve({ data: [] }),
		rimborsiDi(db, { groups: [...groups], invoiceIds: [...invoiceIds] })
	]);
	const pagamenti: PagamentoRimborsabile[] = [];
	const visti = new Set<string>();
	const aggiungi = (chiave: string, r: RigaPagata, group: string | null, invoiceId: string | null) => {
		const provider = providerDi(r.provider, r.provider_ref);
		if (r.provider_ref) { if (visti.has(r.provider_ref)) return; visti.add(r.provider_ref); }
		const miei = rimborsi.filter((x) => rimborsoVale(x) && (r.provider_ref ? x.payment_ref === r.provider_ref : x.payment_ref === chiave));
		const rimborsato = r2(miei.reduce((s, x) => s + Number(x.amount), 0));
		pagamenti.push({ chiave, group, invoiceId, seq: r.seq, provider, ref: r.provider_ref ?? null, metodo: r.method, pagato: r2(Number(r.amount)), pagatoIl: r.paid_at, rimborsato, residuo: Math.max(0, r2(Number(r.amount) - rimborsato)) });
	};
	for (const r of (op.data ?? []) as RigaPagata[]) aggiungi(`o:${r.checkout_group}:${r.seq}`, r, r.checkout_group ?? null, r.invoice_id ?? null);
	for (const r of (ip.data ?? []) as RigaPagata[]) {
		/* riga-specchio della fattura di un ordine pagato online: l'incasso vero e' sulla scadenza dell'ordine */
		if (!r.provider_ref && ['stripe', 'paypal', 'test', 'wallet', 'card'].includes(r.provider ?? '')) continue;
		aggiungi(`f:${r.invoice_id}:${r.seq}`, r, null, r.invoice_id ?? null);
	}
	return { pagamenti, rimborsi, groups: [...groups], invoiceIds: [...invoiceIds] };
}

export interface EsitoRimborso { ok: boolean; message: string; refund?: RefundRow; nota?: CreditNoteRow | null }

/**
 * Esegue un rimborso. `chiave` dice quale pagamento (da `pagamentiRimborsabili`), `importo` e' in euro.
 * Stripe e PayPal: il denaro parte subito e non si puo' richiamare. Pagamenti a mano: si registra soltanto.
 */
export async function eseguiRimborso(db: DB, o: { group?: string | null; invoiceId?: string | null; chiave: string; importo: number; motivo?: string | null; operator: string | null; creditNoteId?: string | null }): Promise<EsitoRimborso> {
	const { error: manca } = await db.from('refunds').select('id').limit(1);
	if (tabellaMancante(manca)) return { ok: false, message: MIGRAZIONE_MANCANTE };
	const invoice = o.invoiceId ? await getInvoice(db, o.invoiceId) : null;
	const { pagamenti } = await pagamentiRimborsabili(db, { group: o.group ?? null, invoice });
	const p = pagamenti.find((x) => x.chiave === o.chiave);
	if (!p) return { ok: false, message: 'Pagamento non trovato: ricarica la pagina.' };
	const importo = r2(o.importo);
	if (!(importo > 0)) return { ok: false, message: "L'importo del rimborso deve essere maggiore di zero." };
	if (importo > p.residuo + 0.005) return { ok: false, message: `Si possono rimborsare al massimo ${euro(p.residuo)}: pagati ${euro(p.pagato)}${p.rimborsato > 0 ? `, già rimborsati ${euro(p.rimborsato)}` : ''}.` };
	if (p.provider === 'stripe' && !stripeConfigured()) return { ok: false, message: 'Stripe non è configurato su questo sito: il rimborso non può partire.' };
	if (p.provider === 'paypal' && !paypalConfigured()) return { ok: false, message: 'PayPal non è configurato su questo sito: il rimborso non può partire.' };
	const paymentRef = p.ref ?? p.chiave;
	let ordini: string[] = [];
	if (p.group ?? o.group) { const { data } = await db.from('orders').select('number, email').eq('checkout_group', (p.group ?? o.group) as string); ordini = [...new Set((data ?? []).map((r) => r.number as string))]; }
	if (!ordini.length && invoice?.order_numbers?.length) ordini = invoice.order_numbers;

	/* 1. la riga nasce "in corso" prima di toccare il fornitore */
	const { data: riga, error: ei } = await db.from('refunds').insert({ checkout_group: p.group ?? o.group ?? invoice?.checkout_group ?? null, order_numbers: ordini, invoice_id: p.invoiceId ?? o.invoiceId ?? null, credit_note_id: o.creditNoteId ?? null, provider: p.provider, payment_ref: paymentRef, amount: importo, currency: 'EUR', amount_currency: importo, status: 'in_corso', reason: (o.motivo ?? '').trim() || null, email: invoice?.email ?? null, operator: o.operator }).select('*').single();
	if (ei || !riga) return { ok: false, message: ei?.message ?? 'Rimborso non registrato.' };
	const id = (riga as RefundRow).id;
	const chiudi = async (patch: Partial<RefundRow>): Promise<RefundRow> => {
		const { data } = await db.from('refunds').update({ ...patch, done_at: new Date().toISOString() }).eq('id', id).select('*').single();
		return (data as RefundRow | null) ?? ({ ...(riga as RefundRow), ...patch } as RefundRow);
	};
	/* 2. doppio invio (due clic, due schede): se sullo stesso pagamento c'e' gia' un rimborso in corso nato prima, questo si ferma */
	const { data: aperti } = await db.from('refunds').select('id, status, created_at').eq('payment_ref', paymentRef).eq('status', 'in_corso').order('created_at').order('id');
	const inCorso = ((aperti ?? []) as { id: string; status: string; created_at: string }[]).filter((x) => x.id === id || inCorsoVivo(x));
	if (inCorso.length && inCorso[0].id !== id) {
		await chiudi({ status: 'fallito', error: 'Doppio invio: un altro rimborso sullo stesso pagamento era già in corso.' });
		return { ok: false, message: 'Su questo pagamento c’è già un rimborso in corso: ricarica la pagina e controlla prima di riprovare.' };
	}
	try {
		if (p.provider === 'stripe') {
			const pag = await pagamentoStripe(p.ref as string);
			const { cents } = centesimiDaRimborsare({ importoEur: importo, pagatoEur: p.pagato, incassatoCents: pag.amountCents, rimborsatoCents: pag.refundedCents, valuta: pag.currency });
			const restano = pag.amountCents - pag.refundedCents;
			if (cents <= 0 || cents > restano) throw new Error(`Su Stripe restano da rimborsare ${(restano / 100).toFixed(2)} ${pag.currency.toUpperCase()}: l'importo chiesto è più alto. Controlla su Stripe se una parte è già stata rimborsata da lì.`);
			const r = await rimborsoStripe({ paymentIntent: pag.paymentIntent, amountCents: cents, chiave: id, ordine: ordini[0] ?? null });
			const status = r.status === 'succeeded' ? 'eseguito' : r.status === 'pending' || r.status === 'requires_action' ? 'in_attesa' : 'fallito';
			const fatto = await chiudi({ status, refund_ref: r.id, currency: r.currency.toUpperCase(), amount_currency: r2(r.amountCents / 100), error: status === 'fallito' ? `Stripe ha risposto: ${r.status}` : null });
			if (status === 'fallito') return { ok: false, message: `Stripe non ha eseguito il rimborso (${r.status}).`, refund: fatto };
			return { ok: true, message: `Rimborso di ${euro(importo)} ${status === 'eseguito' ? 'eseguito' : 'preso in carico'} su Stripe${pag.card ? ` (${pag.card})` : ''}.`, refund: fatto };
		}
		if (p.provider === 'paypal') {
			const inc = await incassoPayPal(p.ref as string);
			const eur = inc.currency === 'EUR';
			/* in euro: l'importo; in un'altra valuta: la stessa parte dell'incasso. Tutto il residuo in euro e mai rimborsato prima → rimborso intero (senza importo) */
			const intero = importo >= p.pagato - 0.005 && p.rimborsato === 0;
			const valore = eur ? importo : r2((importo / p.pagato) * inc.amount);
			const r = await rimborsoPayPal({ captureId: inc.captureId, amount: intero ? undefined : valore, currency: inc.currency, chiave: id, nota: ordini[0] ? `Stickerprint ${ordini[0]}` : null });
			const status = r.status === 'COMPLETED' ? 'eseguito' : r.status === 'PENDING' ? 'in_attesa' : 'fallito';
			const fatto = await chiudi({ status, refund_ref: r.id || null, currency: inc.currency, amount_currency: intero ? inc.amount : valore, error: status === 'fallito' ? `PayPal ha risposto: ${r.status}` : null });
			if (status === 'fallito') return { ok: false, message: `PayPal non ha eseguito il rimborso (${r.status}).`, refund: fatto };
			return { ok: true, message: `Rimborso di ${euro(importo)} ${status === 'eseguito' ? 'eseguito' : 'preso in carico'} su PayPal.`, refund: fatto };
		}
		/* pagamento a mano: il denaro lo muove lo staff, qui resta la registrazione */
		const fatto = await chiudi({ status: 'eseguito' });
		return { ok: true, message: `Rimborso di ${euro(importo)} registrato. Il denaro va mandato a mano (bonifico): da qui non parte niente.`, refund: fatto };
	} catch (e) {
		const testo = e instanceof Error ? e.message : 'errore sconosciuto';
		const fatto = await chiudi({ status: 'fallito', error: testo.slice(0, 500) });
		return { ok: false, message: `Rimborso non riuscito: ${testo}`, refund: fatto };
	}
}

/** Dopo un rimborso riuscito: nota di credito sulla fattura per lo stesso importo (se richiesta), collegata al rimborso */
export async function notaPerRimborso(db: DB, refund: RefundRow, invoice: InvoiceRow, o: { motivo?: string | null; operator: string | null }): Promise<{ nota?: CreditNoteRow; error?: string }> {
	const r = await creaNotaDiCredito(db, { invoice, lordo: Number(refund.amount), reason: o.motivo, operator: o.operator });
	if (r.nota) await db.from('refunds').update({ credit_note_id: r.nota.id, invoice_id: invoice.id }).eq('id', refund.id);
	return r;
}

/**
 * Email al cliente nella sua lingua: rimborso disposto e/o nota di credito in allegato. Parte SOLO se lo staff lo chiede
 * (casella nel popup, bottone sulla nota): nessun invio automatico.
 */
export async function avvisaCliente(db: DB, o: { refund?: RefundRow | null; nota?: CreditNoteRow | null; to?: string | null }): Promise<{ ok: boolean; message: string }> {
	const refund = o.refund ?? null;
	const nota = o.nota ?? (refund?.credit_note_id ? await getNota(db, refund.credit_note_id) : null);
	const invoice = refund?.invoice_id ? await getInvoice(db, refund.invoice_id) : nota?.invoice_id ? await getInvoice(db, nota.invoice_id) : null;
	let email = (o.to ?? nota?.email ?? invoice?.email ?? refund?.email ?? '').trim().toLowerCase();
	let nome: string | null = nota?.billing?.first_name ?? invoice?.billing?.first_name ?? nota?.billing?.company ?? invoice?.billing?.company ?? null;
	const numeri = (refund?.order_numbers?.length ? refund.order_numbers : nota?.order_numbers) ?? [];
	let billing: Record<string, string> | null = nota?.billing ?? invoice?.billing ?? null;
	if ((!email || !nome || !billing) && refund?.checkout_group) {
		const { data } = await db.from('orders').select('email, billing').eq('checkout_group', refund.checkout_group).limit(1).maybeSingle();
		email ||= String(data?.email ?? '').trim().toLowerCase();
		billing ??= (data?.billing as Record<string, string> | null) ?? null;
		nome ??= billing?.first_name ?? billing?.company ?? null;
	}
	if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, message: 'Il cliente non ha un indirizzo email valido: avviso non inviato.' };
	/* lingua e valuta del cliente: quelle della fattura stornata (sito da cui ha ordinato o paese di fatturazione) */
	const lingua = nota ? await linguaNota(db, nota) : await linguaFattura(db, { order_numbers: numeri, billing, currency: invoice?.currency ?? null, amount_gross: invoice ? Number(invoice.amount_gross) : null });
	/* importo come lo vede il cliente: nella valuta in cui il rimborso e' partito davvero */
	const importo = refund ? (refund.currency && refund.currency !== 'EUR' && refund.amount_currency != null ? formatoValuta(Number(refund.amount_currency), refund.currency as 'USD', lingua.lang) : formatoValuta(Number(refund.amount), 'EUR', lingua.lang)) : null;
	const mail = refundEmail({ name: nome, order: numeri[0] ?? null, invoice: invoice?.number ?? nota?.invoice_number ?? null, refund: refund && importo ? { amount: importo, method: refund.provider === 'stripe' ? 'carta' : refund.provider === 'paypal' ? 'paypal' : 'bonifico' } : null, note: nota ? { number: nota.number, invoice: nota.invoice_number } : null }, lingua.lang);
	let attachments: { name: string; content: string; contentType: string }[] | undefined;
	if (nota) {
		try {
			const { bytes, nome: file } = await pdfNota(db, nota);
			let b = ''; for (let i = 0; i < bytes.length; i += 0x8000) b += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
			attachments = [{ name: file, content: btoa(b), contentType: 'application/pdf' }];
		} catch (e) { console.error('[nota di credito] pdf allegato', e); }
	}
	const r = await sendEmail({ to: email, ...mail, attachments, metadata: { ...(refund ? { refund: refund.id } : {}), ...(nota ? { credit_note: nota.number } : {}) } });
	if (!r.ok) return { ok: false, message: r.error ?? 'Email non inviata.' };
	const ora = new Date().toISOString();
	if (refund) await db.from('refunds').update({ notified_at: ora }).eq('id', refund.id);
	if (nota) await db.from('credit_notes').update({ sent_at: ora }).eq('id', nota.id);
	return { ok: true, message: r.skipped ? 'Postmark non configurato: email simulata.' : `Email inviata a ${email}.` };
}

/**
 * I rimborsi andati a buon fine, per ordine: chiave = `checkout_group` dell'ordine (o id della riga per gli ordini senza
 * gruppo, che e' quello che la scheda ordine passa al rimborso). Serve alla colonna Stato di Ordini: un ordine rimborsato
 * per intero mostra «Rimborsato NDC…» e il suo stato non si cambia piu' (Mattia, 30/11/2026).
 * Senza `chiavi` legge tutti i rimborsi; se la tabella non c'e' ancora risponde vuoto.
 */
export async function rimborsiPerOrdine(db: DB, chiavi?: string[]): Promise<Record<string, RimborsoOrdine>> {
	type R = { checkout_group: string | null; amount: number; status: string; credit_note_id: string | null };
	const { data, error } = await leggiTutto<R>((i, f) => {
		let q = db.from('refunds').select('checkout_group, amount, status, credit_note_id', { count: 'exact' }).in('status', ['eseguito', 'in_attesa']).not('checkout_group', 'is', null);
		if (chiavi?.length) q = q.in('checkout_group', chiavi);
		return q.order('created_at', { ascending: true }).order('id').range(i, f);
	});
	if (error || !data.length) return {};
	const out: Record<string, RimborsoOrdine> = {};
	const notaDi: Record<string, string[]> = {};
	for (const r of data) {
		const k = r.checkout_group as string;
		(out[k] ??= { importo: 0, pagato: 0, note: [] }).importo = r2(out[k].importo + Number(r.amount));
		if (r.credit_note_id) (notaDi[r.credit_note_id] ??= []).push(k);
	}
	const gruppi = Object.keys(out);
	const [note, pagati] = await Promise.all([
		Object.keys(notaDi).length ? db.from('credit_notes').select('id, number').in('id', Object.keys(notaDi)) : Promise.resolve({ data: [] as { id: string; number: string }[] }),
		db.from('order_payments').select('checkout_group, amount').in('checkout_group', gruppi).eq('status', 'pagato')
	]);
	for (const n of (note.data ?? []) as { id: string; number: string }[]) for (const k of notaDi[n.id] ?? []) if (!out[k].note.some((x) => x.id === n.id)) out[k].note.push({ id: n.id, number: n.number });
	for (const p of (pagati.data ?? []) as { checkout_group: string; amount: number }[]) if (out[p.checkout_group]) out[p.checkout_group].pagato = r2(out[p.checkout_group].pagato + Number(p.amount));
	for (const k of gruppi) out[k].note.sort((a, b) => a.number.localeCompare(b.number));
	return out;
}
/** l'ordine (chiave e totale IVA inclusa) e' rimborsato per intero? Lo chiedono le azioni che cambiano lo stato */
export async function ordineRimborsato(db: DB, chiave: string, lordo: number): Promise<boolean> {
	if (!chiave) return false;
	return rimborsatoDelTutto((await rimborsiPerOrdine(db, [chiave]))[chiave], lordo);
}
