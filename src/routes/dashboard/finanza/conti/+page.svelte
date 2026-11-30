<script lang="ts">
	import { enhance } from '$app/forms';
	import { money, dmy } from '$lib/dashboard/orders';
	let { data, form } = $props();
	let modifica = $state<string | null>(null);
</script>

<svelte:head><title>Conti | Finanza</title></svelte:head>

<div><h1>Conti bancari</h1><p class="lead">I conti dell'azienda. Il saldo parte da un saldo iniziale a una certa data e poi segue i movimenti caricati; quando ci sarà il collegamento diretto con la banca sarà quello letto dalla banca.</p></div>

{#if data.errore}
	<div class="dcard fz-avviso">{data.errore}</div>
{:else}
	{#if form?.ok}<div class="dcard fz-ok">{form.ok}</div>{/if}
	{#if form?.errore}<div class="dcard fz-avviso">{form.errore}</div>{/if}
	{#snippet modulo(c: (typeof data.conti)[number] | null)}
		<form method="POST" action="?/salva" class="dform" use:enhance={() => async ({ update }) => { await update(); modifica = null; }}>
			{#if c}<input type="hidden" name="id" value={c.id} />{/if}
			<label>Nome<input name="name" required value={c?.name ?? ''} placeholder="Intesa conto principale" /></label>
			<label>Banca<input name="bank" value={c?.bank ?? ''} /></label>
			<label>IBAN<input name="iban" value={c?.iban ?? ''} /></label>
			<label>Saldo iniziale (€)<input name="opening_balance" inputmode="decimal" value={c ? String(c.opening_balance).replace('.', ',') : ''} placeholder="0,00" /></label>
			<label>Saldo alla fine del giorno<input type="date" name="opening_date" value={c?.opening_date ?? ''} /></label>
			{#if c}<label>Stato<select name="active"><option value="si" selected={c.active}>In uso</option><option value="no" selected={!c.active}>Non più in uso</option></select></label>{/if}
			<button class="btn btn--green">{c ? 'Salva' : '＋ Aggiungi conto'}</button>
		</form>
		<p class="osub" style="margin-top:8px">Il saldo iniziale è quello scritto sull'estratto alla fine del giorno indicato: contano i movimenti dei giorni dopo. Senza data contano tutti i movimenti caricati.</p>
	{/snippet}
	{#each data.conti as c (c.id)}
		<div class="dcard">
			<div class="toolbar" style="justify-content:space-between">
				<div><h3 style="margin:0">{c.name} {#if !c.active}<span class="pill pill--off">non in uso</span>{/if}</h3><div class="osub">{[c.bank, c.iban].filter(Boolean).join(' · ') || 'banca e IBAN non indicati'}</div></div>
				<div style="text-align:right"><b style="font-size:22px">{money(c.saldo)}</b><div class="osub">{c.saldo_fonte === 'banca' ? 'saldo letto dalla banca' : 'saldo ricostruito dai movimenti'}{c.saldo_al ? ` · al ${dmy(c.saldo_al)}` : ''}</div></div>
			</div>
			<p style="margin:10px 0 0">{c.movimenti} movimenti caricati · {c.da_riconciliare} da riconciliare · collegamento con la banca: <b>{c.provider ? c.provider : 'non collegato, si carica l’estratto a mano'}</b>{#if c.sync_error} · <span class="fz-rosso">{c.sync_error}</span>{/if}</p>
			<div style="margin-top:10px"><button type="button" class="btn btn--ghost btn--xs" onclick={() => (modifica = modifica === c.id ? null : c.id)}>✏️ Modifica</button></div>
			{#if modifica === c.id}<div style="margin-top:12px">{@render modulo(c)}</div>{/if}
		</div>
	{/each}
	<div class="dcard"><h3>Aggiungi un conto</h3>{@render modulo(null)}</div>
{/if}
