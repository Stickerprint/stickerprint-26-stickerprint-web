<script lang="ts">
	import '$lib/styles/dashboard.css';
	import '$lib/styles/dashboard-telefono.css';
	import { page } from '$app/state';
	import { invalidateAll } from '$app/navigation';
	import LiveClock from '$lib/components/LiveClock.svelte';

	let { data, children } = $props();
	/* la pagina di login e la modalita' TV non hanno il menu' */
	const isLogin = $derived(page.url.pathname === '/dashboard/login');
	const path = $derived(page.url.pathname);
	/* telefono: il menu laterale diventa un pannello a scomparsa (☰), in basso la barra con le 5 voci piu' usate */
	let menuOpen = $state(false);
	$effect(() => { void path; menuOpen = false; });
	const tabs = $derived([
		{ label: 'Home', icon: '🏠', href: '/dashboard', exact: true },
		{ label: 'Ordini', icon: '🧾', href: '/dashboard/fatturazione/ordini', count: data.counts?.prove },
		{ label: 'Spedizioni', icon: '🚀', href: '/dashboard/produzione/spedizioni', count: data.counts?.spedizione },
		{ label: 'Aziende', icon: '🏢', href: '/dashboard/aziende/richieste', count: data.counts?.aziende },
		{ label: 'Aiuto', icon: '💬', href: '/dashboard/supporto/ticket', count: data.counts?.supporto }
	]);

	// Menù dal documento del gestionale: PRODUZIONE e DOCUMENTI (qui "Fatturazione"), più le altre sezioni
	const menu = $derived<{ id: string; title: string; items: { label: string; href: string; exact?: boolean; count?: number }[] }[]>([
		{ id: 'home', title: 'Home', items: [
			// il riepilogo del giorno: fatturato, ordini da far partire, nuovi ordini, assistenza, margini (src/lib/server/home.ts)
			{ label: 'Riepilogo di oggi', href: '/dashboard', exact: true }
		] },
		/* Spedizioni (era "Produzione"): due voci, le due viste della stessa pagina (Mattia, 25/11/2026).
		   "Da fare oggi" (/dashboard/produzione) e' tolta dal menu' per il momento: al suo posto c'e' il filtro
		   "Data partenza" in Ordini. La pagina esiste ancora, basta rimettere la voce qui. */
		{ id: 'produzione', title: 'Spedizioni', items: [
			{ label: 'In spedizione', href: '/dashboard/produzione/spedizioni', count: data.counts?.spedizione },
			{ label: 'Spediti', href: '/dashboard/produzione/spedizioni?vista=spediti' }
		] },
		{ id: 'richieste', title: 'Richieste', items: [
			{ label: 'Aziende', href: '/dashboard/aziende/richieste', count: data.counts?.aziende },
			{ label: 'Richieste di aiuto', href: '/dashboard/supporto/ticket', count: data.counts?.supporto },
			{ label: 'Posta → ordini', href: '/dashboard/richieste/posta', count: data.counts?.posta },
			{ label: 'Assistente automatico', href: '/dashboard/richieste/assistente' },
			{ label: 'Recensioni', href: '/dashboard/supporto/recensioni', count: data.counts?.recensioni }
		] },
		{ id: 'fatturazione', title: 'Fatturazione', items: [
			{ label: 'Ordini', href: '/dashboard/fatturazione/ordini', count: data.counts?.prove },
			{ label: 'Preventivi', href: '/dashboard/aziende/preventivi', count: data.counts?.preventivi },
			{ label: 'DDT', href: '/dashboard/fatturazione/ddt' },
			{ label: 'Fatture', href: '/dashboard/fatturazione/fatture', count: data.counts?.fatture },
			// storni di fatture gia' emesse (TD04 per lo SDI) e registro dei rimborsi (30/11/2026)
			{ label: 'Note di credito', href: '/dashboard/fatturazione/note-di-credito' }
		] },
		{ id: 'margini', title: 'Analisi margini', items: [
			// costo di produzione e guadagno di ogni ordine (src/lib/margini/costi.ts)
			{ label: 'Margini', href: '/dashboard/analisi-margini', exact: true }
		] },
		{ id: 'finanza', title: 'Finanza', items: [
			// conti, movimenti, scadenzario e fatture dei fornitori: al posto di Sibill (src/lib/server/finanza.ts)
			{ label: 'Panoramica', href: '/dashboard/finanza', exact: true },
			{ label: 'Fatture elettroniche (SDI)', href: '/dashboard/finanza/sdi' },
			{ label: 'Movimenti della banca', href: '/dashboard/finanza/movimenti' },
			{ label: 'Scadenzario', href: '/dashboard/finanza/scadenzario' },
			{ label: 'Fatture fornitori', href: '/dashboard/finanza/fornitori' },
			{ label: 'IVA', href: '/dashboard/finanza/iva' },
			{ label: 'Conti', href: '/dashboard/finanza/conti' }
		] },
		{ id: 'anagrafica', title: 'Anagrafica', items: [
			{ label: 'Clienti', href: '/dashboard/anagrafica/clienti' },
			{ label: 'Firma email', href: '/dashboard/firma' }
		] },
		{ id: 'marketing', title: 'Marketing', items: [
			// Area interna: canali letti dalle piattaforme (src/lib/server/ads/), consigli dalle regole + assistente
			{ label: 'Panoramica', href: '/dashboard/marketing', exact: true },
			{ label: 'Meta (Instagram e Facebook)', href: '/dashboard/marketing/meta' },
			{ label: 'Google Ads', href: '/dashboard/marketing/google' },
			{ label: 'TikTok Ads', href: '/dashboard/marketing/tiktok' },
			{ label: 'Sito (Google Analytics)', href: '/dashboard/marketing/analytics' },
			{ label: 'Impostazioni', href: '/dashboard/marketing/impostazioni' }
		] },
		{ id: 'blog', title: 'Blog', items: [{ label: 'Articoli', href: '/dashboard/blog' }] },
		/* un solo preventivatore: il listino 2027 vale per tutti i prodotti (sagome e misure per prodotto si aprono da li') */
		{ id: 'preventivatori', title: 'Preventivatore', items: [{ label: 'Listino prezzi 2027', href: '/dashboard/preventivatori' }] },
		{ id: 'setup', title: 'Setup', items: [
			{ label: 'Metodi di pagamento', href: '/dashboard/setup/metodi-pagamento' },
			{ label: 'Offerte (Promo)', href: '/dashboard/setup/promo' },
			{ label: 'Domande frequenti', href: '/dashboard/setup/faq' },
			{ label: 'Traduzioni dei contenuti', href: '/dashboard/setup/traduzioni' },
			{ label: 'Codici sconto', href: '/dashboard/setup/codici-sconto' },
			{ label: 'Codici prodotto', href: '/dashboard/setup/codici-prodotto' },
			{ label: 'Corrieri', href: '/dashboard/setup/corrieri' },
			{ label: 'Macchinari', href: '/dashboard/setup/macchinari' },
			{ label: 'Calendario di lavoro', href: '/dashboard/setup/calendario' }
		] }
	]);
	/* solo il percorso: per la barra in basso del telefono */
	const inPath = (href: string, exact = false) => { const p = href.split('?')[0]; return path === p || (!exact && path.startsWith(p + '/')); };
	/* voce del menu': conta anche la vista, perche' In spedizione e Spediti sono la stessa pagina con ?vista=spediti */
	const SPEDIZIONI = '/dashboard/produzione/spedizioni';
	const active = (href: string, exact = false) =>
		inPath(href, exact) && (href.split('?')[0] !== SPEDIZIONI || path !== SPEDIZIONI || (page.url.searchParams.get('vista') === 'spediti') === href.includes('vista=spediti'));
	const isClosed = (g: { id: string; items: { href: string; count?: number }[] }) => closed.has(g.id) && !g.items.some((it) => active(it.href) || (it.count ?? 0) > 0);

	// gruppi aperti/chiusi, ricordati nel browser
	let closed = $state<Set<string>>(new Set());
	$effect(() => {
		try { closed = new Set(JSON.parse(localStorage.getItem('sp-dash-closed') ?? '[]')); } catch { /* vuoto */ }
	});
	function toggle(id: string) {
		const s = new Set(closed);
		s.has(id) ? s.delete(id) : s.add(id);
		closed = s;
		try { localStorage.setItem('sp-dash-closed', JSON.stringify([...s])); } catch { /* niente */ }
	}

	/* TELEFONO: ogni tabella diventa un elenco di schede (dashboard-telefono.css) e ogni valore ha bisogno della sua
	   etichetta. La prendiamo dall'intestazione della colonna e la scriviamo in `data-l` su ogni cella: cosi' vale per
	   tutte le tabelle della dashboard, anche quelle nuove, senza toccarle una per una. Una cella che ha gia' `data-l`
	   (anche vuoto, per non avere etichetta) non viene toccata. Sul computer non fa niente. */
	$effect(() => {
		if (isLogin || typeof window === 'undefined') return;
		const radice = document.querySelector('.dash__content');
		if (!radice) return;
		const telefono = window.matchMedia('(max-width: 820px)');
		let inCoda = 0;
		const etichetteTabelle = () => {
			inCoda = 0;
			if (!telefono.matches) return;
			for (const t of radice.querySelectorAll<HTMLTableElement>('table.dtable')) {
				const nomi: string[] = [];
				for (const th of t.querySelectorAll<HTMLTableCellElement>('thead th')) { const n = (th.textContent ?? '').trim(); for (let k = 0; k < (th.colSpan || 1); k++) nomi.push(n); }
				if (!nomi.length) continue;
				for (const corpo of t.tBodies) for (const tr of corpo.rows) {
					let c = 0;
					for (const td of tr.cells) { if (td.colSpan === 1 && nomi[c] && !td.hasAttribute('data-l')) td.setAttribute('data-l', nomi[c]); c += td.colSpan || 1; }
				}
			}
		};
		const accoda = () => { if (!inCoda) inCoda = requestAnimationFrame(etichetteTabelle); };
		const oss = new MutationObserver(accoda);
		oss.observe(radice, { childList: true, subtree: true });
		telefono.addEventListener('change', accoda);
		etichetteTabelle();
		/* i testi di spiegazione sono tagliati a due righe: un tocco li apre */
		const apriTesto = (e: Event) => { if (telefono.matches) (e.target as HTMLElement | null)?.closest?.('.lead')?.classList.toggle('is-open'); };
		radice.addEventListener('click', apriTesto);
		return () => { oss.disconnect(); telefono.removeEventListener('change', accoda); radice.removeEventListener('click', apriTesto); if (inCoda) cancelAnimationFrame(inCoda); };
	});

	// nuovi ordini in tempo reale: avviso nella dashboard + notifica del browser
	let toasts = $state<{ id: string; text: string; href: string }[]>([]);
	let pushOn = $state(false);
	let pushMsg = $state('');
	$effect(() => {
		if (isLogin) return;
		const ch = data.supabase.channel('orders-live').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, (p) => {
			const o = p.new as { number: string; product_name: string; qty: number; total_gross: number; checkout_group: string; channel: string };
			if (o.channel === 'manuale') return;
			const text = `Nuovo ordine ${o.number}: ${o.qty} × ${o.product_name} · ${Number(o.total_gross).toFixed(2)} €`;
			toasts = [...toasts, { id: o.number, text, href: `/dashboard/fatturazione/ordini/${o.checkout_group}` }];
			setTimeout(() => (toasts = toasts.filter((t) => t.id !== o.number)), 15000);
			if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('Nuovo ordine Stickerprint', { body: text, icon: '/icons/icon-192.png' });
			invalidateAll();
		}).subscribe();
		return () => { data.supabase.removeChannel(ch); };
	});
	$effect(() => {
		if (isLogin || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
		navigator.serviceWorker.register('/sw.js').then(async (reg) => { pushOn = !!(await reg.pushManager.getSubscription()); }).catch(() => {});
	});
	async function enablePush() {
		pushMsg = '';
		try {
			if (!('serviceWorker' in navigator) || !('PushManager' in window)) { pushMsg = 'Questo browser non supporta le notifiche. Su iPhone aggiungi la dashboard alla schermata Home.'; return; }
			const perm = await Notification.requestPermission();
			if (perm !== 'granted') { pushMsg = 'Permesso negato dal browser.'; return; }
			const reg = await navigator.serviceWorker.ready;
			const key = Uint8Array.from(atob(data.vapid.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(data.vapid.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
			const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
			const r = await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON(), device: navigator.userAgent.slice(0, 120) }) }).then((r) => r.json());
			pushOn = !!r.ok;
			pushMsg = r.ok ? 'Notifiche attive su questo dispositivo.' : `Errore: ${r.error}`;
		} catch (e) {
			pushMsg = e instanceof Error ? e.message : 'Errore';
		}
	}
</script>

<svelte:head>
	{#if !isLogin}<link rel="manifest" href="/manifest.webmanifest" /><meta name="theme-color" content="#0b0b3b" /><link rel="apple-touch-icon" href="/icons/icon-180.png" />{/if}
</svelte:head>

{#if isLogin}
	{@render children()}
{:else}
	<div class="dash" class:menu-open={menuOpen}>
		<!-- telefono: barra in alto -->
		<div class="dash__mtop">
			<button type="button" class="dash__burger" aria-label="Menu" aria-expanded={menuOpen} onclick={() => (menuOpen = !menuOpen)}>{menuOpen ? '✕' : '☰'}</button>
			<a class="dash__mbrand" href="/dashboard"><img src="/images/splogo-400.png" alt="Stickerprint" width="60" height="48" /></a>
			<div class="dash__mclock"><LiveClock /></div>
		</div>
		<button type="button" class="dash__backdrop" aria-label="Chiudi menu" onclick={() => (menuOpen = false)}></button>
		<aside class="dash__side">
			<a class="dash__brand" href="/dashboard">
				<img src="/images/splogo-400.png" alt="Stickerprint" width="120" height="96" />
				<span>Area amministratore</span>
			</a>
			<nav class="dash__nav">
				{#each menu as group (group.id)}
					<div class="dash__group" class:is-closed={isClosed(group)}>
						<button type="button" class="dash__gtitle" onclick={() => toggle(group.id)} aria-expanded={!isClosed(group)}>
							<span>{group.title}</span><i class="dash__chev">{isClosed(group) ? '▸' : '▾'}</i>
						</button>
						{#if !isClosed(group)}
							{#each group.items as it (it.href)}
								<a href={it.href} class:is-active={active(it.href, 'exact' in it && it.exact)}>{it.label}{#if it.count}<span class="dash__cnt">{it.count}</span>{/if}</a>
							{/each}
						{/if}
					</div>
				{/each}
			</nav>
			<div class="dash__user">
				<span class="avatar">{(data.fullName ?? 'A').split(/\s+/).map((s: string) => s[0]).join('').slice(0, 2).toUpperCase()}</span>
				<span class="dash__user-name">{data.fullName ?? 'Amministratore'}<small>{data.role}</small></span>
				<form method="POST" action="/logout"><button class="link-btn" type="submit">Esci</button></form>
			</div>
		</aside>
		<div class="dash__main">
			<div class="dash__top">
				<div style="display:flex;gap:14px;align-items:center">
					<button type="button" class="btn btn--xs {pushOn ? 'btn--ghost' : 'btn--yellow'}" onclick={enablePush} title="Ricevi una notifica su questo dispositivo a ogni nuovo ordine">{pushOn ? '🔔 Notifiche attive' : '🔔 Attiva notifiche'}</button>
					{#if pushMsg}<small style="color:var(--muted)">{pushMsg}</small>{/if}
					<a class="link" href="/" target="_blank" rel="noopener">Vai al sito ↗</a>
				</div>
				<LiveClock />
			</div>
			<div class="dash__content">
				{@render children()}
			</div>
		</div>
		<!-- telefono: barra in basso con le voci piu' usate -->
		<nav class="dash__tabs" aria-label="Sezioni principali">
			{#each tabs as t (t.href)}<a href={t.href} class:is-active={inPath(t.href, 'exact' in t && !!t.exact)}><span class="dash__tab-ico">{t.icon}{#if t.count}<i class="dash__tab-n">{t.count}</i>{/if}</span><span>{t.label}</span></a>{/each}
			<button type="button" class:is-active={menuOpen} onclick={() => (menuOpen = !menuOpen)}><span class="dash__tab-ico">☰</span><span>Menu</span></button>
		</nav>
		{#if toasts.length}
			<div class="toasts">
				{#each toasts as t (t.id)}<a class="toast" href={t.href}>🛒 {t.text}</a>{/each}
			</div>
		{/if}
	</div>
{/if}
