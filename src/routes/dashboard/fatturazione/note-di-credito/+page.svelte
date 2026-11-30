<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { money, dmy } from '$lib/dashboard/orders';
	import { fmtWhen } from '$lib/dashboard/produzione';
	import { PROVIDER_LABEL, REFUND_STATUS } from '$lib/dashboard/note-credito';
	let { data } = $props();
	let selected = $state<Set<string>>(new Set());
	let search = $state('');
	let numero = $state('');
	const cerca = $derived(search.trim().toLowerCase());
	const list = $derived(data.note.filter((n) => { if (!cerca) return true; const b = n.billing ?? {}; return `${n.number} ${n.invoice_number} ${b.company ?? ''} ${b.first_name ?? ''} ${b.last_name ?? ''} ${n.email ?? ''} ${(n.order_numbers ?? []).join(' ')}`.toLowerCase().includes(cerca); }));
	function toggle(id: string) { const s = new Set(selected); s.has(id) ? s.delete(id) : s.add(id); selected = s; }
	function genXml() { window.open(`/dashboard/fatturazione/note-di-credito/xml?ids=${[...selected].join(',')}`, '_blank'); setTimeout(() => { selected = new Set(); invalidateAll(); }, 1500); }
	const tot = $derived(list.reduce((s, n) => s + Number(n.amount_gross), 0));
	const net = $derived(list.reduce((s, n) => s + Number(n.subtotal_net), 0));
	const iva = $derived(list.reduce((s, n) => s + Number(n.vat_amount), 0));
	const chi = (b: Record<string, string> | null) => b?.company || `${b?.first_name ?? ''} ${b?.last_name ?? ''}`.trim() || '—';
	/* rimborsi collegati a una nota: per dire nell'elenco se il denaro e' gia' tornato al cliente */
	const rimborsoDi = (id: string) => data.rimborsi.filter((r) => r.credit_note_id === id && (r.status === 'eseguito' || r.status === 'in_attesa')).reduce((s, r) => s + Number(r.amount), 0);
	const notaDi = (id: string | null) => (id ? data.note.find((n) => n.id === id) : null);
	function nuova(ev: SubmitEvent) { ev.preventDefault(); const n = numero.trim().toUpperCase(); if (n) goto(`/dashboard/fatturazione/note-di-credito/nuova?numero=${encodeURIComponent(n)}`); }
</script>

<svelte:head><title>Note di credito {data.year} | Dashboard</title></svelte:head>

<div class="toolbar" style="justify-content:space-between">
	<div><h1>Note di credito {data.year}</h1><p class="lead">Stornano in tutto o in parte una fattura già emessa: un cliente ha chiesto il rimborso, oppure abbiamo fatturato qualcosa di sbagliato. Ogni nota ha il suo XML da mandare allo SDI, come le fatture.</p></div>
	<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
		<div class="year-bar">{#each data.years as y (y)}<a href="?anno={y}" class:is-active={y === data.year}>{y}</a>{/each}</div>
		<button type="button" class="btn btn--green" disabled={selected.size === 0} onclick={genXml}>📤 Genera XML note di credito ({selected.size})</button>
	</div>
</div>

{#if !data.pronta}
	<p class="readonly-note">{data.avviso}</p>
{:else}
	<div class="dcard filters" style="grid-template-columns:1fr auto">
		<input type="text" placeholder="Cerca numero, fattura, ordine, intestatario o email…" bind:value={search} />
		<form class="ndc-nuova" onsubmit={nuova}>
			<input type="text" bind:value={numero} placeholder="Numero fattura, es. SPF00533" aria-label="Numero della fattura da stornare" />
			<button class="btn btn--yellow btn--xs" type="submit" disabled={!numero.trim()}>＋ Nuova nota di credito</button>
		</form>
	</div>
	<p class="stats5-rif">Per stornare una fattura scrivi il suo numero qui sopra, oppure apri la fattura e premi «Nota di credito». Per rimborsare un ordine pagato online apri l'ordine e premi «Rimborsa»: la nota di credito nasce insieme al rimborso.</p>

	<div class="dcard" style="padding:0;overflow-x:auto">
		<table class="dtable">
			<thead><tr><th><input type="checkbox" checked={selected.size > 0 && selected.size === list.length} onchange={() => (selected = selected.size === list.length ? new Set() : new Set(list.map((n) => n.id)))} /></th><th>Numero</th><th>Data</th><th>Intestatario</th><th>Fattura stornata</th><th>Imponibile</th><th>IVA</th><th style="text-align:right">Totale</th><th>Rimborso</th><th></th></tr></thead>
			<tbody>
				{#each list as n (n.id)}
					{@const rimb = rimborsoDi(n.id)}
					<tr>
						<td><input type="checkbox" checked={selected.has(n.id)} onchange={() => toggle(n.id)} /></td>
						<td><a class="oid" href="/dashboard/fatturazione/note-di-credito/{n.id}">{n.number}</a>{#if n.xml_generated_at}<div class="osub" style="color:#15803d">🔒 XML generato il {dmy(n.xml_generated_at)}</div>{/if}</td>
						<td>{dmy(n.issued_at)}</td>
						<td><b>{chi(n.billing)}</b><div class="osub">{n.email ?? ''}</div></td>
						<td>{#if n.invoice_id}<a class="link" href="/dashboard/fatturazione/fatture/{n.invoice_id}">{n.invoice_number}</a>{:else}{n.invoice_number}{/if} <span class="osub">del {dmy(n.invoice_date)}</span>{#if n.order_numbers?.length}<div class="osub">Ordine {n.order_numbers.join(', ')}</div>{/if}{#if n.reason}<div class="osub">{n.reason}</div>{/if}</td>
						<td>{money(Number(n.subtotal_net))}</td>
						<td>{money(Number(n.vat_amount))}</td>
						<td style="text-align:right"><b>{money(Number(n.amount_gross))}</b></td>
						<td>{#if rimb > 0}<span class="pill" style="background:#dcfce7;color:#15803d">Rimborsati {money(rimb)}</span>{:else}<span class="osub">nessun rimborso</span>{/if}{#if n.sent_at}<div class="osub">✉️ inviata</div>{/if}</td>
						<td style="white-space:nowrap"><a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/note-di-credito/{n.id}">{n.xml_generated_at ? '👁 Apri' : '✏️ Apri'}</a> <a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/note-di-credito/{n.id}/pdf" target="_blank" rel="noopener">⬇ PDF</a></td>
					</tr>
				{:else}
					<tr><td colspan="10" style="text-align:center;color:var(--muted);padding:30px">Nessuna nota di credito {cerca ? `con «${search.trim()}»` : ''} nel {data.year}.</td></tr>
				{/each}
			</tbody>
			{#if list.length}<tfoot><tr><td colspan="5"><b>Totale {list.length === 1 ? 'di 1 nota' : `delle ${list.length} note`}</b></td><td><b>{money(net)}</b></td><td><b>{money(iva)}</b></td><td style="text-align:right"><b>{money(tot)}</b></td><td colspan="2"></td></tr></tfoot>{/if}
		</table>
	</div>

	<h2 style="margin:26px 0 4px">Rimborsi {data.year}</h2>
	<p class="lead" style="margin:0 0 10px">Tutto il denaro tornato ai clienti: dalla carta (Stripe), da PayPal o registrato a mano.</p>
	<div class="dcard" style="padding:0;overflow-x:auto">
		<table class="dtable">
			<thead><tr><th>Quando</th><th>Ordine</th><th>Metodo</th><th style="text-align:right">Importo</th><th>Stato</th><th>Nota di credito</th><th>Motivo</th><th>Fatto da</th></tr></thead>
			<tbody>
				{#each data.rimborsi as r (r.id)}
					{@const st = REFUND_STATUS[r.status]}
					{@const nota = notaDi(r.credit_note_id)}
					<tr>
						<td>{fmtWhen(r.created_at)}</td>
						<td>{#if r.checkout_group}<a class="link" href="/dashboard/fatturazione/ordini/{r.checkout_group}">{r.order_numbers?.join(', ') || 'ordine'}</a>{:else}{r.order_numbers?.join(', ') || '—'}{/if}</td>
						<td>{PROVIDER_LABEL[r.provider] ?? r.provider}{#if r.refund_ref}<div class="osub">{r.refund_ref}</div>{/if}</td>
						<td style="text-align:right"><b>{money(Number(r.amount))}</b>{#if r.currency !== 'EUR' && r.amount_currency != null}<div class="osub">{Number(r.amount_currency).toFixed(2)} {r.currency}</div>{/if}</td>
						<td><span class="pill" style="background:{st.soft};color:{st.color}">{st.label}</span>{#if r.error}<div class="osub" style="color:#b3261e">{r.error}</div>{/if}{#if r.notified_at}<div class="osub">✉️ cliente avvisato</div>{/if}</td>
						<td>{#if nota}<a class="link" href="/dashboard/fatturazione/note-di-credito/{nota.id}">{nota.number}</a>{:else if r.credit_note_id}<a class="link" href="/dashboard/fatturazione/note-di-credito/{r.credit_note_id}">apri</a>{:else if r.status === 'eseguito' && r.invoice_id}<a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/note-di-credito/nuova?fattura={r.invoice_id}&rimborso={r.id}">＋ Crea</a>{:else}<span class="osub">—</span>{/if}</td>
						<td class="osub">{r.reason ?? ''}</td>
						<td class="osub">{r.operator ?? ''}</td>
					</tr>
				{:else}
					<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:24px">Nessun rimborso nel {data.year}.</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

<style>
	.ndc-nuova { display: flex; gap: 8px; align-items: center; }
	.ndc-nuova input { min-width: 230px; }
	@media (max-width: 700px) { .ndc-nuova { flex-wrap: wrap; } .ndc-nuova input { min-width: 0; flex: 1; } }
</style>
