<script lang="ts">
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { REQUEST_FILTERS, REQUEST_STATUS, richiestaNelFiltro, type RequestFilter, type RequestStatus } from '$lib/dashboard/richieste';
	import { fmtAgo } from '$lib/dashboard/produzione';
	import { fmtDataOra } from '$lib/production/format';
	let { data, form } = $props();
	/* si apre su «Nuove», come le richieste di aiuto (Mattia, 29/12/2026); un indirizzo vecchio con ?stato=aperte cade lì */
	const filter = $derived<RequestFilter>(REQUEST_FILTERS.find((f) => f.key === page.url.searchParams.get('stato'))?.key ?? 'nuove');
	/* le più nuove in cima: la lista arriva già ordinata per data di ricezione */
	const list = $derived(data.requests.filter((r) => richiestaNelFiltro(r, filter)));
	const counts = $derived(Object.fromEntries(REQUEST_FILTERS.map((f) => [f.key, data.requests.filter((r) => richiestaNelFiltro(r, f.key)).length])) as Record<RequestFilter, number>);
	const hoursOpen = (r: { created_at: string }) => (Date.now() - new Date(r.created_at).getTime()) / 36e5;
</script>

<svelte:head><title>Richieste aziende | Dashboard</title></svelte:head>

<div class="toolbar" style="justify-content:space-between;align-items:flex-start">
	<div><h1>Richieste aziende</h1><p class="lead">Quello che arriva dal modulo Aziende. Si apre sulle nuove, le più recenti in cima. Regola: prima risposta entro un giorno lavorativo. Da qui si apre il preventivo e si segue la commessa fino all'ordine.</p></div>
	<a class="btn btn--xs" href="/dashboard/aziende/preventivi/nuovo">＋ Preventivo senza richiesta</a>
</div>

{#if form?.eliminata}<p class="ok">Richiesta di {form.eliminata} eliminata.{#if form.preventivi} I preventivi collegati restano in Preventivi.{/if}</p>
{:else if page.url.searchParams.get('eliminata')}<p class="ok">Richiesta di {page.url.searchParams.get('eliminata')} eliminata.{#if page.url.searchParams.get('preventivi')} I preventivi collegati restano in Preventivi.{/if}</p>{/if}
{#if form?.error}<p class="error">{form.error}</p>{/if}

<div class="tabs" aria-label="Stato">
	{#each REQUEST_FILTERS as f (f.key)}<a class="tab-link" class:is-active={filter === f.key} href="?stato={f.key}">{f.label} ({counts[f.key]})</a>{/each}
</div>

{#if list.length === 0}
	<div class="dcard" style="text-align:center;color:var(--muted)">Nessuna richiesta qui.</div>
{:else}
	<div class="rq-list">
		{#each list as r (r.id)}
			{@const st = REQUEST_STATUS[r.status as RequestStatus]}
			{@const late = r.status === 'new' && hoursOpen(r) > 24}
			{@const q = data.quoteByRequest[r.id]}
			<div class="rq-row rq-row--azioni" class:is-unread={!r.read_at} class:is-late={late}>
				<span class="rq-dot" title={r.read_at ? '' : 'Da leggere'}></span>
				<a class="rq-main" href="/dashboard/aziende/richieste/{r.id}">
					<div class="rq-head"><b>{r.company || r.name || r.email}</b>{#if r.company && r.name} · {r.name}{/if}{#if late}<span class="pr-chip pr-chip--late">oltre 24 h senza risposta</span>{/if}{#if r.file_path}<span class="pr-chip">📎 allegato</span>{/if}{#if q}<span class="pr-chip">📄 {q.number}</span>{/if}</div>
					<div class="rq-msg">{r.message.length > 180 ? r.message.slice(0, 177) + '…' : r.message}</div>
					<div class="osub">ricevuta il {fmtDataOra(r.created_at)} ({fmtAgo(r.created_at)}) · {r.email}{#if r.phone} · {r.phone}{/if}</div>
				</a>
				<!-- azioni veloci, come nelle richieste di aiuto: stato a mano e cestino -->
				<div class="rq-azioni">
					<form method="POST" action="?/stato" use:enhance class="stform"><input type="hidden" name="id" value={r.id} />
						<select name="status" class="st stsel" style="background:{st.soft};color:{st.color}" value={r.status} onchange={(e) => (e.currentTarget.form as HTMLFormElement).requestSubmit()} title="Cambia stato senza aprire la richiesta" aria-label="Stato della richiesta di {r.company || r.name || r.email}">
							{#each Object.entries(REQUEST_STATUS) as [sk, sv] (sk)}<option value={sk}>{sv.label}</option>{/each}
						</select>
					</form>
					<form method="POST" action="?/elimina" use:enhance onsubmit={(e) => { if (!confirm(`Eliminare la richiesta di ${r.company || r.name || r.email}? Si cancellano anche le risposte e gli allegati. I preventivi già creati restano in Preventivi.`)) e.preventDefault(); }}><input type="hidden" name="id" value={r.id} /><button type="submit" class="ibtn" title="Elimina la richiesta" aria-label="Elimina la richiesta">🗑️</button></form>
				</div>
			</div>
		{/each}
	</div>
{/if}
