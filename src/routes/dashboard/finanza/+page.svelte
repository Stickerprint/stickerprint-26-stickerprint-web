<script lang="ts">
	import { money, dmy } from '$lib/dashboard/orders';
	import ColonneDoppie from '$lib/components/finanza/ColonneDoppie.svelte';
	let { data } = $props();
	const liquidita = $derived(data.conti.reduce((a, c) => a + c.saldo, 0));
	const daRiconciliare = $derived(data.conti.reduce((a, c) => a + c.da_riconciliare, 0));
	const fino = $derived(data.anno === data.annoOggi ? Number(data.oggi.slice(5, 7)) : 12);
	const anni = $derived([data.annoOggi - 2, data.annoOggi - 1, data.annoOggi].filter((a) => a >= 2020));
</script>

<svelte:head><title>Finanza | Dashboard</title></svelte:head>

<div><h1>Finanza</h1><p class="lead">Conti, incassi da ricevere e pagamenti da fare, in un posto solo. I numeri vengono dai movimenti della banca e dalle fatture: dove un dato manca c'è scritto perché.</p></div>

{#if data.errore}
	<div class="dcard fz-avviso">{data.errore}</div>
{:else}
	<div class="fz-tre">
		<div class="dcard fz-num">
			<small>Liquidità sui conti</small>
			{#if data.conti.length}
				<b>{money(liquidita)}</b>
				{#each data.conti as c (c.id)}
					<div class="fz-riga"><span>{c.name}</span><span>{money(c.saldo)}</span></div>
					<div class="osub">{c.saldo_fonte === 'banca' ? 'saldo letto dalla banca' : c.movimenti ? 'saldo ricostruito dai movimenti caricati' : 'solo saldo iniziale: nessun movimento caricato'}{c.saldo_al ? ` · al ${dmy(c.saldo_al)}` : ''}</div>
				{/each}
			{:else}
				<b>—</b><p class="osub">Nessun conto: aggiungine uno in <a href="/dashboard/finanza/conti">Conti</a> e carica l'estratto in <a href="/dashboard/finanza/movimenti">Movimenti</a>.</p>
			{/if}
		</div>
		<a class="dcard fz-num" href="/dashboard/finanza/scadenzario">
			<small>Da incassare dai clienti</small>
			<b>{money(data.incassi?.totale ?? 0)}</b>
			<div class="fz-riga" class:is-late={(data.incassi?.nScaduto ?? 0) > 0}><span>Già scaduto ({data.incassi?.nScaduto ?? 0})</span><span>{money(data.incassi?.scaduto ?? 0)}</span></div>
			<div class="fz-riga"><span>Entro 7 giorni ({data.incassi?.nSette ?? 0})</span><span>{money(data.incassi?.sette ?? 0)}</span></div>
			<div class="fz-riga"><span>Entro 30 giorni ({data.incassi?.nTrenta ?? 0})</span><span>{money(data.incassi?.trenta ?? 0)}</span></div>
			<div class="osub">Fatture con bonifico o ricevuta bancaria non ancora saldate. Quelle pagate con carta o PayPal non compaiono.</div>
		</a>
		<a class="dcard fz-num" href="/dashboard/finanza/scadenzario?vista=pagamenti">
			<small>Da pagare ai fornitori</small>
			<b>{money(data.pagamenti?.totale ?? 0)}</b>
			<div class="fz-riga" class:is-late={(data.pagamenti?.nScaduto ?? 0) > 0}><span>Già scaduto ({data.pagamenti?.nScaduto ?? 0})</span><span>{money(data.pagamenti?.scaduto ?? 0)}</span></div>
			<div class="fz-riga"><span>Entro 7 giorni ({data.pagamenti?.nSette ?? 0})</span><span>{money(data.pagamenti?.sette ?? 0)}</span></div>
			<div class="fz-riga"><span>Entro 30 giorni ({data.pagamenti?.nTrenta ?? 0})</span><span>{money(data.pagamenti?.trenta ?? 0)}</span></div>
			<div class="osub">Solo le fatture dei fornitori caricate in <u>Fatture fornitori</u>: quello che non è stato caricato qui non si vede.</div>
		</a>
		<a class="dcard fz-num" href="/dashboard/finanza/iva">
			<small>IVA del {data.iva?.n ?? '—'}° trimestre</small>
			{#if data.iva}
				<b>{data.iva.daVersare > 0 ? money(data.iva.daVersare) : data.iva.creditoDaRiportare > 0 ? money(data.iva.creditoDaRiportare) : money(0)}</b>
				<div class="fz-riga"><span>{data.iva.daVersare > 0 ? 'Da versare' : data.iva.creditoDaRiportare > 0 ? 'A credito' : 'Niente da versare'}{data.iva.stato === 'in_corso' ? ', stima a oggi' : ''}</span><span>entro il {dmy(data.iva.scadenza)}</span></div>
				<div class="fz-riga"><span>Sulle vendite</span><span>{money(data.iva.ivaDebito)}</span></div>
				<div class="fz-riga"><span>Sugli acquisti</span><span>− {money(data.iva.ivaCredito)}</span></div>
				<div class="osub">{data.iva.incompleta ? 'Conto incompleto: nella pagina IVA c’è scritto che cosa manca.' : 'Stima dalle fatture emesse e ricevute, con l’1% del versamento trimestrale.'}</div>
			{:else}<b>—</b><p class="osub">Le fatture non si leggono: apri la pagina IVA per il motivo.</p>{/if}
		</a>
	</div>

	<div class="fz-grafici">
		<div class="dcard">
			<div class="fz-testa"><h3>Imponibile {data.anno}</h3><div class="year-bar">{#each anni as a (a)}<a href="?anno={a}" class:is-active={a === data.anno}>{a}</a>{/each}</div></div>
			{#if data.imponibile}
				{@const im = data.imponibile}
				<ColonneDoppie a={im.mesi.map((m) => m.costi)} b={im.mesi.map((m) => m.ricavi)} nomeA="Costi" nomeB="Ricavi" coloreA="#f87171" coloreB="#22b573" {fino} />
				<div class="fz-totali">
					<div><b>{money(im.ricavi)}</b><span class="fz-verde">↗ Ricavi</span></div>
					<div><b>{money(im.costi)}</b><span class="fz-rosso">↘ Costi</span></div>
					<div><b>{money(im.differenza)}</b><span>Differenza</span></div>
				</div>
				<p class="osub">Ricavi: imponibile delle fatture emesse, meno le note di credito. Costi: imponibile delle fatture dei fornitori arrivate dallo SDI o caricate; stipendi, imposte e spese senza fattura non ci sono.{#if data.costiMancanti} <b>{data.costiMancanti}</b>{/if}</p>
			{:else}<p class="osub">Il grafico non si può fare: {data.costiMancanti ?? 'le fatture non si leggono'}.</p>{/if}
		</div>
		<div class="dcard">
			<div class="fz-testa"><h3>Ordini del sito e ordini manuali {data.anno}</h3></div>
			{#if data.ordini}
				{@const o = data.ordini}
				<ColonneDoppie a={o.mesi.map((m) => m.sito)} b={o.mesi.map((m) => m.manuali)} nomeA="Sito" nomeB="Manuali" coloreA="#2563eb" coloreB="#f5b400" {fino} sotto={(m) => `${o.mesi[m].nSito} ordini dal sito, ${o.mesi[m].nManuali} manuali`} />
				<div class="fz-totali">
					<div><b>{money(o.sito)}</b><span>Sito · {o.nSito} ordini</span></div>
					<div><b>{money(o.manuali)}</b><span>Manuali · {o.nManuali} ordini</span></div>
					<div><b>{o.sito + o.manuali > 0 ? `${Math.round((o.sito / (o.sito + o.manuali)) * 100)}%` : '—'}</b><span>Quota del sito</span></div>
				</div>
				<p class="osub">Imponibile degli ordini (listino meno codice sconto) nel mese in cui sono nati. Fuori gli annullati e quelli del sito mai pagati.</p>
			{:else}<p class="osub">Il grafico non si può fare: {data.erroreOrdini}</p>{/if}
		</div>
	</div>

	{#if daRiconciliare}<a class="dcard fz-avviso fz-avviso--blu" href="/dashboard/finanza/movimenti">🏦 <b>{daRiconciliare}</b> {daRiconciliare === 1 ? 'movimento della banca è' : 'movimenti della banca sono'} da riconciliare →</a>{/if}

	<div class="dcard" style="padding:0;overflow-x:auto">
		<h3 style="padding:18px 22px 0">Scadute e in scadenza nei prossimi 14 giorni</h3>
		<table class="dtable">
			<thead><tr><th>Scadenza</th><th>Tipo</th><th>Chi</th><th>Documento</th><th style="text-align:right">Importo</th></tr></thead>
			<tbody>
				{#each data.prossime as s (s.key)}
					<tr>
						<td class:fz-rosso={s.due < data.oggi}>{dmy(s.due)}{#if s.due < data.oggi}<div class="osub is-late">scaduta</div>{/if}</td>
						<td>{s.kind === 'attiva' ? '⬇ incasso' : '⬆ pagamento'}</td>
						<td><b>{s.name}</b></td>
						<td>{#if s.invoice_id}<a class="oid" href="/dashboard/fatturazione/fatture/{s.invoice_id}">{s.number}</a>{:else}{s.number}{/if}</td>
						<td style="text-align:right" class={s.kind === 'attiva' ? 'fz-verde' : 'fz-rosso'}><b>{s.kind === 'attiva' ? '+' : '−'}{money(s.amount)}</b></td>
					</tr>
				{:else}<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:26px">Niente di scaduto e niente in scadenza nei prossimi 14 giorni.</td></tr>{/each}
			</tbody>
		</table>
	</div>
{/if}
