import { error, fail, redirect } from '@sveltejs/kit';
import { allegatoPreventivo, deleteRequest, draftFromRequest, getQuote, getRequest, linkRequestContact, listRequestMessages, markQuoteSent, markRequestRead, quotePdf, replyRequest, rispostaStandardRichiesta, saveQuote, signedRequestFiles, toB64, type RequestFile, setRequestNotes, setRequestStatus } from '$lib/server/richieste';
import { assistenteRichieste, preventivoAutomatico } from '$lib/server/preventivo-auto';
import { linguaContatto } from '$lib/server/lingua-db';
import { adminClient } from '$lib/server/admin';
import { operatorName } from '$lib/server/produzione';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals: { supabase } }) => {
	const r = await getRequest(supabase, params.id);
	if (!r || r.kind !== 'aziende') error(404, 'Richiesta non trovata');
	await markRequestRead(supabase, r.id);
	let file: string | null = null;
	if (r.file_path) { const { data } = await supabase.storage.from('requests').createSignedUrl(r.file_path, 3600, { download: r.file_path.split('/').pop() }); file = data?.signedUrl ?? null; }
	const { data: quotes } = await supabase.from('quotes').select('id, number, version, status, total_gross, created_at, order_group').eq('request_id', r.id).order('created_at', { ascending: false });
	const { data: contact } = r.contact_id ? await supabase.from('contacts').select('id, name, email, phone, city').eq('id', r.contact_id).maybeSingle() : { data: null };
	// altre richieste e ticket dello stesso indirizzo
	const { data: others } = await supabase.from('contact_requests').select('id, created_at, status, message').eq('kind', 'aziende').eq('email', r.email).neq('id', r.id).order('created_at', { ascending: false }).limit(5);
	const messages = await listRequestMessages(supabase, r.id);
	const files = await signedRequestFiles(supabase, messages);
	/* risposta standard col preventivo allegato, nella lingua del cliente (quella del modulo, altrimenti del suo ultimo ordine) */
	const L = await linguaContatto(adminClient() ?? supabase, r as { lang?: string | null; email: string });
	return { r, file, quotes: quotes ?? [], contact, others: others ?? [], messages, files, standard: rispostaStandardRichiesta(L.lang), assistente: assistenteRichieste() };
};

export const actions: Actions = {
	/** Risposta al cliente direttamente dal sito (Mattia, 7/11/2026), come nelle richieste di aiuto */
	rispondi: async ({ request, params, url, locals }) => {
		const f = await request.formData();
		/* allegati: il browser li ha gia' caricati nel bucket requests (cartella di questa richiesta) e qui arriva solo l'elenco */
		let files: RequestFile[] = [];
		try {
			const raw: unknown = JSON.parse(String(f.get('files') ?? '[]'));
			const dentro = new RegExp(`^aziende/out/${params.id}/[a-z0-9-]+\\.[a-z0-9]{1,8}$`);
			if (Array.isArray(raw)) files = raw.filter((x): x is RequestFile => !!x && typeof x.path === 'string' && dentro.test(x.path) && typeof x.name === 'string' && !!x.name.trim())
				.slice(0, 5).map((x) => ({ path: x.path, name: x.name.trim().slice(0, 120), size: Number(x.size) || 0, type: typeof x.type === 'string' ? x.type.slice(0, 100) : undefined }));
		} catch { return fail(400, { error: 'Elenco degli allegati non valido.' }); }
		/* preventivo allegato (17/12/2026): il PDF si genera adesso dalla bozza salvata e parte con la risposta, insieme al
		   bottone che apre la pagina del preventivo; a email partita il preventivo risulta inviato */
		const body = String(f.get('body') ?? '');
		const quoteId = String(f.get('quote') ?? '');
		const all = quoteId && body.trim() ? await allegatoPreventivo(locals.supabase, params.id, quoteId, url.origin) : null;
		if (all && !all.ok) return fail(400, { error: all.error });
		if (all?.ok) files = [all.file, ...files];
		const autore = await operatorName(locals.supabase, locals.user);
		const res = await replyRequest(locals.supabase, params.id, body, autore, files, { quoteHref: all?.ok ? all.href : null });
		if (!res.ok) return fail(400, { error: res.error });
		if (all?.ok) await markQuoteSent(locals.supabase, all.q, { subject: res.subject, message: body, sender: autore, autoRemind: f.get('auto_remind') === 'on' });
		return { ok: true, message: `Risposta inviata a ${res.email}${files.length ? ` con ${files.length === 1 ? 'un allegato' : files.length + ' allegati'}` : ''}.${all?.ok ? ` Il preventivo ${all.q.number} risulta inviato.` : ''}` };
	},
	/** Preventivo automatico (17/12/2026): legge la richiesta, mette i prezzi del sito e riempie una bozza. Non spedisce niente. */
	automatico: async ({ request, params, locals: { supabase } }) => {
		const f = await request.formData();
		const esito = await preventivoAutomatico(supabase, params.id, String(f.get('indicazioni') ?? '').slice(0, 600));
		return esito.ok ? { ok: true, auto: esito, message: `Preventivo ${esito.number} ${esito.riusato ? 'compilato' : 'creato'}: controllalo qui sotto prima di spedire.` } : fail(400, { error: esito.error, scartate: esito.scartate ?? [], note: esito.note ?? [] });
	},
	/** PDF di un preventivo di questa richiesta, da guardare prima di spedirlo */
	pdf: async ({ request, params, locals: { supabase } }) => {
		const id = String((await request.formData()).get('quote') ?? '');
		const q = /^[0-9a-f-]{36}$/.test(id) ? await getQuote(supabase, id) : null;
		if (!q || q.request_id !== params.id) return fail(404, { error: 'Preventivo non trovato.' });
		return { ok: true, pdf: toB64(await quotePdf(q)), pdfName: `Preventivo-${q.number}.pdf` };
	},
	/** Elimina la richiesta (risposte e allegati compresi) e torna all'elenco */
	elimina: async ({ params, locals: { supabase } }) => {
		const res = await deleteRequest(supabase, params.id);
		if (!res.ok) return fail(400, { error: res.error });
		redirect(303, `/dashboard/aziende/richieste?eliminata=${encodeURIComponent(res.name)}${res.quotes ? `&preventivi=${res.quotes}` : ''}`);
	},
	stato: async ({ request, params, locals: { supabase } }) => {
		const e = await setRequestStatus(supabase, params.id, String((await request.formData()).get('status')));
		return e ? fail(400, { error: e }) : { ok: true, message: 'Stato aggiornato.' };
	},
	note: async ({ request, params, locals: { supabase } }) => {
		const e = await setRequestNotes(supabase, params.id, String((await request.formData()).get('notes') ?? ''));
		return e ? fail(400, { error: e }) : { ok: true, message: 'Note salvate.' };
	},
	anagrafica: async ({ params, locals: { supabase } }) => {
		const r = await getRequest(supabase, params.id);
		if (!r) return fail(404, { error: 'Richiesta non trovata.' });
		const res = await linkRequestContact(supabase, r);
		return res.error ? fail(400, { error: res.error }) : { ok: true, message: 'Cliente salvato in anagrafica.' };
	},
	/** Nuovo preventivo precompilato dalla richiesta → editor */
	preventivo: async ({ params, locals: { supabase } }) => {
		const r = await getRequest(supabase, params.id);
		if (!r) return fail(404, { error: 'Richiesta non trovata.' });
		if (!r.contact_id) await linkRequestContact(supabase, r);
		const fresh = (await getRequest(supabase, params.id)) ?? r;
		const q = await saveQuote(supabase, draftFromRequest(fresh), null, { request_id: r.id });
		if (q.error) return fail(400, { error: q.error });
		const created = await getQuote(supabase, q.id);
		redirect(303, `/dashboard/aziende/preventivi/${created?.id ?? q.id}`);
	}
};
