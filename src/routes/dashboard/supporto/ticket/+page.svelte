<script lang="ts">
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { OPEN_TICKET, SLA_HOURS, TICKET_FILTERS, TICKET_KIND, TICKET_STATUS, nelFiltro, waitingHours, type TicketFilter, type TicketKind, type TicketStatus } from '$lib/dashboard/helpdesk';
	import { fmtAgo } from '$lib/dashboard/produzione';
	import { fmtDataOra } from '$lib/production/format';
	let { data, form } = $props();
	/* si apre su «Nuove» (Mattia, 29/12/2026); un indirizzo vecchio con ?stato=aperti cade sul filtro di partenza */
	const filter = $derived<TicketFilter>(TICKET_FILTERS.find((f) => f.key === page.url.searchParams.get('stato'))?.key ?? 'nuove');
	const kind = $derived(page.url.searchParams.get('tipo') ?? '');
	/* le più nuove in cima, le più vecchie in fondo (Mattia, 29/12/2026): conta l'ultimo messaggio, nostro o del cliente.
	   Chi aspetta noi si riconosce dal pallino blu e, oltre le 24 ore, dal bordo rosso. */
	const list = $derived(data.tickets
		.filter((t) => nelFiltro(t, filter))
		.filter((t) => (kind ? t.kind === kind : true))
		.sort((a, b) => b.last_message_at.localeCompare(a.last_message_at)));
	/* i numeri dei filtri: ogni stato conta dentro la categoria scelta, ogni categoria dentro lo stato scelto */
	const perStato = $derived(Object.fromEntries(TICKET_FILTERS.map((f) => [f.key, data.tickets.filter((t) => nelFiltro(t, f.key) && (kind ? t.kind === kind : true)).length])) as Record<TicketFilter, number>);
	const nelloStato = $derived(data.tickets.filter((t) => nelFiltro(t, filter)));
	const perCategoria = $derived(Object.fromEntries(Object.keys(TICKET_KIND).map((k) => [k, nelloStato.filter((t) => t.kind === k).length])) as Record<TicketKind, number>);
	/* «Altro» non si sceglie nel modulo: la casella compare solo se ci sono richieste di quel tipo */
	const categorie = $derived((Object.keys(TICKET_KIND) as TicketKind[]).filter((k) => k !== 'altro' || perCategoria.altro > 0 || kind === 'altro'));
	const waitingUs = $derived(data.tickets.filter((t) => OPEN_TICKET.includes(t.status) && (t.status === 'nuovo' || t.unread)));
	const overSla = $derived(waitingUs.filter((t) => (waitingHours(t) ?? 0) > SLA_HOURS));
</script>

<svelte:head><title>Richieste di aiuto | Dashboard</title></svelte:head>

<div class="toolbar" style="justify-content:space-between;align-items:flex-start">
	<div><h1>Richieste di aiuto</h1><p class="lead">Supporto, problemi sugli ordini, resi e lamentele dai moduli del sito. Si apre sulle nuove. Le più recenti in cima, le più vecchie in fondo. Il pallino blu segna chi aspetta una nostra risposta; ciò che aspetta da più di {SLA_HOURS} ore è rosso.</p></div>
	<div class="pr-kpis pr-kpis--side" style="min-width:260px">
		<div class="pr-kpi" class:is-warn={waitingUs.length > 0}><b>{waitingUs.length}</b><span>aspettano noi</span></div>
		<div class="pr-kpi" class:is-hot={overSla.length > 0}><b>{overSla.length}</b><span>oltre {SLA_HOURS} h</span></div>
		<div class="pr-kpi"><b>{data.tickets.filter((t) => OPEN_TICKET.includes(t.status)).length}</b><span>aperti</span></div>
	</div>
</div>

{#if form?.eliminata}<p class="ok">Richiesta {form.eliminata} eliminata.</p>{:else if page.url.searchParams.get('eliminata')}<p class="ok">Richiesta {page.url.searchParams.get('eliminata')} eliminata.</p>{/if}
{#if form?.error}<p class="error">{form.error}</p>{/if}

<div class="tabs" aria-label="Stato">
	{#each TICKET_FILTERS as f (f.key)}<a class="tab-link" class:is-active={filter === f.key} href="?stato={f.key}&tipo={kind}">{f.label} ({perStato[f.key]})</a>{/each}
</div>

<div class="rq-cats" aria-label="Categoria">
	<a class="rq-cat" class:is-active={kind === ''} href="?stato={filter}"><span class="rq-cat__ico">🗂️</span><span class="rq-cat__nome">Tutte le categorie</span><b>{nelloStato.length}</b></a>
	{#each categorie as k (k)}
		<a class="rq-cat" class:is-active={kind === k} class:is-vuota={perCategoria[k] === 0} href="?stato={filter}&tipo={k}"><span class="rq-cat__ico">{TICKET_KIND[k].icon}</span><span class="rq-cat__nome">{TICKET_KIND[k].label}</span><b>{perCategoria[k]}</b></a>
	{/each}
</div>

{#if list.length === 0}
	<div class="dcard" style="text-align:center;color:var(--muted)">Nessuna richiesta qui.</div>
{:else}
	<div class="rq-list">
		{#each list as t (t.id)}
			{@const st = TICKET_STATUS[t.status as TicketStatus]}
			{@const k = TICKET_KIND[t.kind as TicketKind]}
			{@const w = waitingHours(t)}
			<div class="rq-row rq-row--azioni" class:is-unread={t.status === 'nuovo' || t.unread} class:is-late={(w ?? 0) > SLA_HOURS}>
				<span class="rq-dot" title={t.unread || t.status === 'nuovo' ? 'Aspetta una risposta' : ''}></span>
				<a class="rq-main" href="/dashboard/supporto/ticket/{t.id}">
					<div class="rq-head"><span class="pr-chip">{t.number}</span><b>{t.name || t.email}</b><span class="pr-chip">{k.icon} {k.label}</span>{#if t.order_number}<span class="pr-chip">📦 {t.order_number}</span>{/if}{#if (w ?? 0) > SLA_HOURS}<span class="pr-chip pr-chip--late">aspetta da {w} h</span>{/if}</div>
					<div class="rq-msg">{t.subject ?? ''}</div>
					<div class="osub">ricevuta il {fmtDataOra(t.created_at)} · {t.email} · ultimo messaggio {fmtAgo(t.last_message_at)}{#if t.assigned} · {t.assigned}{/if}</div>
				</a>
				<!-- azioni veloci, come nella lista ordini: stato a mano e cestino -->
				<div class="rq-azioni">
					<form method="POST" action="?/stato" use:enhance class="stform"><input type="hidden" name="id" value={t.id} />
						<select name="status" class="st stsel" style="background:{st.soft};color:{st.color}" value={t.status} onchange={(e) => (e.currentTarget.form as HTMLFormElement).requestSubmit()} title="Cambia stato senza aprire la richiesta" aria-label="Stato della richiesta {t.number}">
							{#each Object.entries(TICKET_STATUS) as [sk, sv] (sk)}<option value={sk}>{sv.label}</option>{/each}
						</select>
					</form>
					<form method="POST" action="?/elimina" use:enhance onsubmit={(e) => { if (!confirm(`Eliminare la richiesta ${t.number}? Si cancellano anche la conversazione e gli allegati.`)) e.preventDefault(); }}><input type="hidden" name="id" value={t.id} /><button type="submit" class="ibtn" title="Elimina la richiesta" aria-label="Elimina la richiesta {t.number}">🗑️</button></form>
				</div>
			</div>
		{/each}
	</div>
{/if}
