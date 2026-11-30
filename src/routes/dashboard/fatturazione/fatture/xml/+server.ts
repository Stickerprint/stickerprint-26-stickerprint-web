import { error } from '@sveltejs/kit';
import { xmlFattura } from '$lib/server/sdi';
import { buildZip } from '$lib/server/zip';
import type { RequestHandler } from './$types';

/** XML FatturaPA delle fatture selezionate (?ids=a,b): uno zip con un XML per fattura; segna la data di generazione (da lì la fattura non si modifica più) */
export const GET: RequestHandler = async ({ url, locals: { supabase } }) => {
	const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean);
	if (!ids.length) error(400, 'Nessuna fattura selezionata');
	const { data } = await supabase.from('invoices').select('*').in('id', ids);
	if (!data?.length) error(404, 'Fatture non trovate');
	const files: [string, string][] = [];
	for (const inv of data) { const { xml, filename } = await xmlFattura(supabase, inv); files.push([filename, xml]); }
	await supabase.from('invoices').update({ xml_generated_at: new Date().toISOString() }).in('id', ids);
	if (files.length === 1) return new Response(files[0][1], { headers: { 'Content-Type': 'application/xml', 'Content-Disposition': `attachment; filename="${files[0][0]}"` } });
	return new Response(new Blob([buildZip(files) as BlobPart]), { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="fatture-xml-${new Date().toISOString().slice(0, 10)}.zip"` } });
};
