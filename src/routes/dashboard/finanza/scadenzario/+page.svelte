<script lang="ts">
	import { enhance } from '$app/forms';
	import { money, dmy } from '$lib/dashboard/orders';
	let { data, form } = $props();
	let cerca = $state('');
	const incassi = $derived(data.vista === 'incassi');
	const fra = (g: number) => new Date(Date.parse(`${data.oggi}T12:00:00Z`) + g * 86400000).toISOString().slice(0, 10);
	const lista = $derived(data.scadenze.filter((s) => { const q = cerca.trim().toLowerCase(); return !q || `${s.number} ${s.name} ${s.vat ?? ''}`.toLowerCase().includes(q); }));
	const gruppi = $derived([
		{ titolo: 'Scadute', rosso: true, righe: lista.filter((s) => s.due < data.oggi) },
		{ titolo: 'Nei prossimi 7 giorni', rosso: false, righe: lista.filter((s) => s.due >= data.oggi && s.due <= fra(7)) },
		{ titolo: 'Entro 30 giorni', rosso: false, righe: lista.filter((s) => s.due > fra(7) && s.due <= fra(30)) },
		{ titolo: 'Più avanti', rosso: false, righe: lista.filter((s) => s.due > fra(30)) }
	].filter((g) => g.righe.length));
	const somma = (r: { amount: number }[]) => r.reduce((a, x) => a + x.amount, 0);
	const ritardo = (due: string) => Math.round((Date.parse(data.oggi) - Date.parse(due)) / 86400000);
</script>

<svelte:head><title>Scadenzario | Finanza</title></svelte:head>

<div class="toolbar" style="justify-content:space-between">
	<div><h1>Scadenzario</h1><p class="lead">{incassi ? 'Quello che i clienti devono ancora pagare, rata per rata. Una scadenza si chiude riconciliando il bonifico in Movimenti, oppure dalla pagina della fattura.' : 'Quello che dobbiamo ancora pagare ai fornitori, dalle fatture caricate in Fatture fornitori.'}</p></div>
	<div class="year-bar"><a href="?" class:is-active={incassi}>⬇ Da incassare</a><a href="?vista=pagamenti" class:is-active={!incassi}>⬆ Da pagare</a></div>
</div>

{#if data.errore}
	<div class="dcard fz-avviso">{data.errore}</div>
{:else}
	{#if form?.ok}<div class="dcard fz-ok">{form.ok}</div>{/if}
	<div class="dcard filters" style="grid-template-columns:1fr auto;align-items:center">
		<input type="text" placeholder={incassi ? 'Cerca cliente, numero fattura o P.IVA…' : 'Cerca fornitore, numero fattura o P.IVA…'} bind:value={cerca} />
		<b>{lista.length} scadenze · {money(somma(lista))}</b>
	</div>
	{#each gruppi as g (g.titolo)}
		<div class="dcard" style="padding:0;overflow-x:auto">
			<h3 style="padding:16px 22px 0" class:fz-rosso={g.rosso}>{g.titolo} · {money(somma(g.righe))}</h3>
			<table class="dtable">
				<thead><tr><th>Scadenza</th><th>{incassi ? 'Cliente' : 'Fornitore'}</th><th>Fattura</th><th>Pagamento</th><th style="text-align:right">Importo</th><th></th></tr></thead>
				<tbody>
					{#each g.righe as s (s.key)}
						<tr>
							<td style="white-space:nowrap">{dmy(s.due)}{#if s.due < data.oggi}<div class="osub is-late">da {ritardo(s.due)} {ritardo(s.due) === 1 ? 'giorno' : 'giorni'}</div>{/if}</td>
							<td><b>{s.name}</b>{#if s.vat}<div class="osub">P.IVA {s.vat}</div>{/if}</td>
							<td>{#if s.invoice_id}<a class="oid" href="/dashboard/fatturazione/fatture/{s.invoice_id}">{s.number}</a>{:else}<b>{s.number}</b>{/if}<div class="osub">del {dmy(s.issued_at ?? null)}{#if (s.seq ?? 1) > 1} · rata {s.seq}{/if}</div></td>
							<td>{s.method ?? '—'}{#if s.riba}<div class="osub">addebito alla scadenza</div>{/if}</td>
							<td style="text-align:right"><b>{money(s.amount)}</b></td>
							<td style="white-space:nowrap">
								{#if s.invoice_id}<a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/fatture/{s.invoice_id}">Apri</a>
								{:else if s.supplier_payment_id}<form method="POST" action="?/pagata" use:enhance onsubmit={(e) => { if (!confirm(`Segno come pagata la scadenza di ${s.name} da ${money(s.amount)}?`)) e.preventDefault(); }}><input type="hidden" name="id" value={s.supplier_payment_id} /><button class="btn btn--ghost btn--xs">✓ Pagata</button></form>{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<div class="soon"><b>{cerca ? 'Nessuna scadenza trovata' : incassi ? 'Niente da incassare' : 'Niente da pagare'}</b>{#if !cerca && !incassi}<span>Le scadenze nascono dalle fatture dei fornitori: caricale in <a href="/dashboard/finanza/fornitori">Fatture fornitori</a>.</span>{/if}</div>
	{/each}
{/if}
