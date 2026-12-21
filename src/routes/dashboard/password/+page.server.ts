import { fail, redirect } from '@sveltejs/kit';
import { createClient } from '@supabase/supabase-js';
import { PUBLIC_SUPABASE_ANON_KEY, PUBLIC_SUPABASE_URL } from '$env/static/public';
import { sendEmail } from '$lib/server/email';
import { passwordChangedEmail } from '$lib/server/email-templates';
import type { Actions, PageServerLoad } from './$types';

/** Cambio della propria password dall'area amministratore: vale per chi è dentro, staff o admin. */
export const load: PageServerLoad = async ({ locals: { user } }) => ({ email: user?.email ?? '' });

export const actions: Actions = {
	default: async ({ request, locals: { supabase, session, user } }) => {
		if (!session || !user?.email) redirect(303, '/dashboard/login');
		const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
		if (!profile || !['admin', 'staff'].includes(profile.role)) return fail(403, { error: 'Questo account non ha accesso all’area amministratore.' });

		const form = await request.formData();
		const attuale = String(form.get('attuale') ?? '');
		const password = String(form.get('password') ?? '');
		const confirm = String(form.get('confirm') ?? '');

		if (!attuale) return fail(400, { error: 'Scrivi la password attuale.' });
		if (password.length < 8) return fail(400, { error: 'La nuova password deve avere almeno 8 caratteri.' });
		if (password !== confirm) return fail(400, { error: 'Le due password nuove non sono uguali.' });
		if (password === attuale) return fail(400, { error: 'La nuova password è uguale a quella attuale.' });

		/* la password attuale si prova con un client a parte, senza cookie: la sessione di chi sta lavorando non si tocca.
		   Niente signOut su questo client: quello predefinito chiude TUTTE le sessioni dell'utente, anche questa. */
		const prova = createClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
		const { data: ok, error: errAttuale } = await prova.auth.signInWithPassword({ email: user.email, password: attuale });
		if (errAttuale || ok.user?.id !== user.id) return fail(400, { error: 'La password attuale non è corretta.' });

		const { error } = await supabase.auth.updateUser({ password });
		if (error) return fail(400, { error: `La password non è stata cambiata: ${error.message}` });

		sendEmail({ to: user.email, ...passwordChangedEmail({ email: user.email }, 'it') }).catch(() => {});
		return { success: true };
	}
};
