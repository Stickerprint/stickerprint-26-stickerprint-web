import { error } from '@sveltejs/kit';
import { xmlNota, type CreditNoteRow } from '$lib/server/note-credito';
import { buildZip } from '$lib/server/zip';
import type { RequestHandler } from './$types';

/** XML FatturaPA (TD04) delle note di credito selezionate (?ids=a,b): un file solo, oppure uno zip. Segna la data di
 *  generazione: da li' la nota non si modifica e non si elimina piu', come per le fatture. */
export const GET: RequestHandler = async ({ url, locals: { supabase } }) => {
	const ids = (url.searchParams.get('ids') ?? '').split(',').filter((x) => /^[0-9a-f-]{36}$/.test(x));
	if (!ids.length) error(400, 'Nessuna nota di credito selezionata');
	const { data } = await supabase.from('credit_notes').select('*').in('id', ids).order('number');
	if (!data?.length) error(404, 'Note di credito non trovate');
	const files: [string, string][] = (data as CreditNoteRow[]).map((n) => { const { xml, filename } = xmlNota(n); return [filename, xml]; });
	await supabase.from('credit_notes').update({ xml_generated_at: new Date().toISOString() }).in('id', ids).is('xml_generated_at', null);
	if (files.length === 1) return new Response(files[0][1], { headers: { 'Content-Type': 'application/xml', 'Content-Disposition': `attachment; filename="${files[0][0]}"` } });
	return new Response(new Blob([buildZip(files) as BlobPart]), { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="note-di-credito-xml-${new Date().toISOString().slice(0, 10)}.zip"` } });
};
