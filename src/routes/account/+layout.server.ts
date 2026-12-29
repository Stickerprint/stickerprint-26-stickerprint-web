import type { LayoutServerLoad } from './$types';
import type { Loyalty } from '$lib/account';
import { t } from '$lib/traduzioni';
import { collegaOrdiniOspite } from '$lib/server/ordini-ospite';

export const load: LayoutServerLoad = async ({ locals: { supabase, user, locale } }) => {
	const uid = user!.id;
	/* prima di contare: gli ordini fatti da ospite con la stessa email entrano nell'area personale (vedi ordini-ospite.ts) */
	await collegaOrdiniOspite(user!);
	const [{ data: profile }, { count: ordersCount }, { count: openCount }, { data: delivered }, { data: reviewed }, { data: loyalty }] = await Promise.all([
		supabase.from('profiles').select('full_name, email, created_at, role, avatar_url').eq('id', uid).maybeSingle(),
		supabase.from('orders').select('id', { count: 'exact', head: true }).eq('user_id', uid),
		supabase.from('orders').select('id', { count: 'exact', head: true }).eq('user_id', uid).in('status', ['attesa_pagamento', 'in_produzione', 'in_spedizione', 'spedito', 'in_consegna']),
		supabase.from('orders').select('id').eq('user_id', uid).eq('status', 'consegnato'),
		supabase.from('reviews').select('order_id').eq('user_id', uid),
		supabase.rpc('loyalty_status')
	]);
	const reviewedIds = new Set((reviewed ?? []).map((r) => r.order_id));
	const toReview = (delivered ?? []).filter((o) => !reviewedIds.has(o.id)).length;
	const raw = (profile?.full_name || user?.user_metadata?.full_name || '').trim();
	// senza nome salvato: dalla parte prima della @ (es. mario.rossi → Mario Rossi)
	const fromEmail = (user?.email ?? '').split('@')[0].split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
	const name = raw || fromEmail || t(locale, 'account.layout.cliente');
	return {
		profile: { name, email: profile?.email ?? user?.email ?? '', avatar: profile?.avatar_url ?? null, since: profile?.created_at ? new Date(profile.created_at).getFullYear() : new Date().getFullYear() },
		loyalty: (loyalty ?? null) as Loyalty | null,
		counts: { orders: ordersCount ?? 0, open: openCount ?? 0, toReview }
	};
};
