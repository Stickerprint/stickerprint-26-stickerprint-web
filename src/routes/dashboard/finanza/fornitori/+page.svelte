<script lang="ts">
	import { enhance } from '$app/forms';
	import { money, dmy } from '$lib/dashboard/orders';
	import MonthBar from '$lib/components/dashboard/MonthBar.svelte';
	let { data, form } = $props();
	let cerca = $state('');
	let month = $state<string | null>(null);
	let inCorso = $state(false);
	const lista = $derived(data.fatture.filter((f) => { if (month !== null && !cerca.trim() && String(new Date(f.issued_at).getMonth()) !== month) return false; const q = cerca.trim().toLowerCase(); return !q || `${f.supplier_name} ${f.number} ${f.supplier_vat ?? ''} ${f.description ?? ''}`.toLowerCase().includes(q); }));
	const aperto = (f: { payments: { amount: number; status: string }[] }) => f.payments.filter((p) => p.status === 'da_pagare').reduce((a, p) => a + Number(p.amount), 0);
	const prossima = (f: { payments: { due: string; status: string }[] }) => f.payments.filter((p) => p.status === 'da_pagare').map((p) => p.due).sort()[0] ?? null;
</script>

<svelte:head><title>Fatture fornitori {data.year} | Finanza</title></svelte:head>

<div class="toolbar" style="justify-content:space-between">
	<div><h1>Fatture fornitori {data.year}</h1><p class="lead">Le fatture elettroniche che riceviamo. Per ora si caricano dagli XML scaricati (cassetto fiscale o gestionale); con il collegamento allo SDI arriveranno da sole.</p></div>
	<div class="year-bar">{#each data.years as y (y)}<a href="?anno={y}" class:is-active={y === data.year}>{y}</a>{/each}</div>
</div>

{#if data.errore}
	<div class="dcard fz-avviso">{data.errore}</div>
{:else}
	<div class="dcard">
		<h3>Carica fatture ricevute</h3>
		<form method="POST" action="?/carica" enctype="multipart/form-data" class="fz-carica" use:enhance={() => { inCorso = true; return async ({ update }) => { await update(); inCorso = false; }; }}>
			<label>File XML, .p7m o zip (anche tanti insieme, fino a 4 MB per volta)<input type="file" name="file" accept=".xml,.p7m,.zip" multiple required /></label>
			<button class="btn btn--green" disabled={inCorso}>{inCorso ? 'Carico…' : '⬆ Carica'}</button>
		</form>
		<p class="osub" style="margin-top:8px">Una fattura già presente (stesso fornitore, numero e data) non si raddoppia. Le scadenze si leggono dall'XML; se non ci sono, la scadenza è la data della fattura.</p>
		{#if form && 'esiti' in form && form.esiti}
			{@const nuove = form.esiti.filter((e) => e.esito === 'nuova').length}
			<div class="fz-esiti">
				<b>{nuove} {nuove === 1 ? 'fattura nuova' : 'fatture nuove'} · {form.esiti.filter((e) => e.esito === 'gia_presente').length} già presenti · {form.esiti.filter((e) => e.esito === 'errore').length} non lette</b>
				{#each form.esiti as e, i (i)}<div class:fz-rosso={e.esito === 'errore'}>{e.esito === 'nuova' ? '✓' : e.esito === 'gia_presente' ? '=' : '✕'} {e.file}: {e.testo}{e.esito === 'gia_presente' ? ' (c’era già)' : ''}</div>{/each}
			</div>
		{/if}
	</div>
	{#if form && 'ok' in form && form.ok}<div class="dcard fz-ok">{form.ok}</div>{/if}
	{#if form && 'errore' in form && form.errore}<div class="dcard fz-avviso">{form.errore}</div>{/if}

	<MonthBar bind:month year={data.year} items={data.fatture} dateOf={(f: { issued_at: string }) => f.issued_at} amountOf={(f: { gross: number }) => f.gross} unit="fatt." />
	<div class="dcard filters" style="grid-template-columns:1fr auto;align-items:center">
		<input type="text" placeholder="Cerca fornitore, numero, P.IVA o descrizione…" bind:value={cerca} />
		<b>{lista.length} fatture · imponibile {money(lista.reduce((a, f) => a + f.net, 0))} · totale {money(lista.reduce((a, f) => a + f.gross, 0))}</b>
	</div>
	<div class="dcard" style="padding:0;overflow-x:auto">
		<table class="dtable">
			<thead><tr><th>Data</th><th>Fornitore</th><th>Numero</th><th>Imponibile</th><th>IVA</th><th style="text-align:right">Totale</th><th>Pagamento</th><th></th></tr></thead>
			<tbody>
				{#each lista as f (f.id)}
					<tr>
						<td style="white-space:nowrap">{dmy(f.issued_at)}</td>
						<td><b>{f.supplier_name}</b><div class="osub">{f.supplier_vat ? `P.IVA ${f.supplier_vat}` : ''}{f.description ? ` · ${f.description.slice(0, 80)}` : ''}</div></td>
						<td>{f.number}{#if f.doc_type === 'TD04'}<div class="osub">nota di credito</div>{/if}</td>
						<td>{money(f.net)}</td><td>{money(f.vat)}</td>
						<td style="text-align:right"><b>{money(f.gross)}</b></td>
						<td>{#if aperto(f) === 0}<span class="pill pill--on">pagata</span>{:else}<span class="pill pill--off">da pagare {money(aperto(f))}</span><div class="osub">scade il {dmy(prossima(f))}{f.payments.length > 1 ? ` · ${f.payments.length} rate` : ''}</div>{/if}</td>
						<td style="white-space:nowrap">{#if f.xml}<a class="btn btn--ghost btn--xs" href={f.xml} target="_blank" rel="noopener">⬇ XML</a>{/if}
							<form method="POST" action="?/elimina" use:enhance style="display:inline" onsubmit={(e) => { if (!confirm(`Tolgo la fattura ${f.number} di ${f.supplier_name}?`)) e.preventDefault(); }}><input type="hidden" name="id" value={f.id} /><button class="btn btn--ghost btn--xs" title="Togli la fattura">🗑</button></form></td>
					</tr>
				{:else}<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:30px">Nessuna fattura di fornitore {cerca ? `con «${cerca}»` : 'caricata'} nel {data.year}.</td></tr>{/each}
			</tbody>
		</table>
	</div>
{/if}
