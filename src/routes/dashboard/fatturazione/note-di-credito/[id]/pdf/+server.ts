import { error } from '@sveltejs/kit';
import { getNota, pdfNota } from '$lib/server/note-credito';
import type { RequestHandler } from './$types';

/**
 * PDF della nota di credito, generato dai dati registrati. Senza parametri e' la NOSTRA copia (italiano ed euro, come
 * l'XML per lo SDI); con `?cliente=1` e' quella che riceve il cliente, nella sua lingua e nella valuta in cui aveva pagato.
 */
export const GET: RequestHandler = async ({ params, url, locals: { supabase } }) => {
	const nota = await getNota(supabase, params.id);
	if (!nota) error(404, 'Nota di credito non trovata');
	const delCliente = url.searchParams.get('cliente') === '1';
	const { bytes, nome } = await pdfNota(supabase, nota, { interna: !delCliente });
	return new Response(bytes as unknown as BodyInit, { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${delCliente ? nome : `Nota-di-credito-${nota.number}.pdf`}"`, 'cache-control': 'no-store' } });
};
