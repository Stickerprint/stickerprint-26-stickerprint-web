<script lang="ts">
	import { money, dmy } from '$lib/dashboard/orders';
	import type { DocIva } from '$lib/finanza/iva';
	let { data } = $props();
	const t = $derived(data.trimestri.find((x) => x.n === data.scelto?.n) ?? null);
	const anni = $derived([data.annoOggi - 2, data.annoOggi - 1, data.annoOggi].filter((a) => a >= 2020));
	const max = $derived(Math.max(1, ...data.trimestri.flatMap((x) => [x.ivaDebito, x.ivaCredito])));
	const alto = (v: number) => `${Math.max(0, (v / max) * 100)}%`;
	const giorniA = (iso: string) => Math.round((Date.parse(iso) - Date.parse(data.oggi)) / 86400000);
	const STATO = { futuro: 'Non iniziato', in_corso: 'In corso', da_versare: 'Da versare', chiuso: 'Chiuso' } as const;
	const esito = (x: { saldo: number; daVersare: number; creditoDaRiportare: number }) => (x.daVersare > 0 ? money(x.daVersare) : x.creditoDaRiportare > 0 ? `credito ${money(x.creditoDaRiportare)}` : x.saldo > 0 ? `${money(x.saldo)} al prossimo` : money(0));
	const segno = (d: DocIva) => (d.tipo === 'nota_credito' ? -1 : 1);
</script>

<svelte:head><title>IVA | Finanza</title></svelte:head>

<div class="toolbar" style="justify-content:space-between">
	<div><h1>IVA</h1><p class="lead">Liquidazione trimestrale stimata dalle fatture emesse e ricevute: serve a sapere prima quanto mettere da parte. La liquidazione ufficiale e l'F24 restano del commercialista.</p></div>
	<div class="year-bar">{#each anni as a (a)}<a href="?anno={a}" class:is-active={a === data.anno}>{a}</a>{/each}</div>
</div>

{#if data.errore}
	<div class="dcard fz-avviso">{data.errore}</div>
{:else if t && data.scelto}
	{#each data.mancanti as m (m)}<div class="dcard fz-avviso">{m}</div>{/each}

	<div class="fz-quattro">
		{#each data.trimestri as x (x.n)}
			<a class="dcard fz-num fz-periodo" class:is-active={x.n === t.n} href="?anno={data.anno}&t={x.n}">
				<small>{x.n}° trimestre</small>
				<b class:fz-verde={x.creditoDaRiportare > 0}>{x.stato === 'futuro' ? '—' : esito(x)}</b>
				<div class="osub">{STATO[x.stato]}{x.stato === 'da_versare' && x.daVersare > 0 ? ` entro il ${dmy(x.scadenza)}` : x.stato === 'in_corso' ? ', stima a oggi' : ''}</div>
			</a>
		{/each}
	</div>

	<div class="fz-due">
		<div class="dcard">
			<h3>{t.n}° trimestre {data.anno} · dal {dmy(t.da)} al {dmy(t.a)}</h3>
			<div class="fz-calc">
				<div><span>IVA sulle vendite ({t.nVendite} documenti, imponibile {money(t.imponibileVendite)})</span><b>{money(t.ivaDebito)}</b></div>
				<div><span>IVA sugli acquisti ({t.nAcquisti} documenti, imponibile {money(t.imponibileAcquisti)})</span><b>− {money(t.ivaCredito)}</b></div>
				{#if t.creditoPrecedente}<div><span>Credito del trimestre prima</span><b>− {money(t.creditoPrecedente)}</b></div>{/if}
				{#if t.debitoPrecedente}<div><span>Debito del trimestre prima (sotto 25,82 € non si versava)</span><b>{money(t.debitoPrecedente)}</b></div>{/if}
				<div><span>Saldo</span><b>{money(t.saldo)}</b></div>
				{#if t.interessi}<div><span>Interessi 1% del versamento trimestrale</span><b>{money(t.interessi)}</b></div>{/if}
				<div class="fz-calc__tot">
					{#if t.daVersare > 0}<span>Da versare{t.stato === 'in_corso' ? ' (stima a oggi)' : ''}</span><span class="fz-rosso">{money(t.daVersare)}</span>
					{:else if t.creditoDaRiportare > 0}<span>Credito da riportare</span><span class="fz-verde">{money(t.creditoDaRiportare)}</span>
					{:else if t.debitoDaRiportare > 0}<span>Non si versa: passa al trimestre dopo</span><span>{money(t.debitoDaRiportare)}</span>
					{:else}<span>Niente da versare</span><span>{money(0)}</span>{/if}
				</div>
			</div>
			<p class="osub">Scadenza dell'F24: <b>{dmy(t.scadenza)}</b>{#if t.stato !== 'chiuso'} (tra {giorniA(t.scadenza)} giorni){:else} (passata){/if}.{#if t.n === 4} Il quarto trimestre si versa con il saldo della dichiarazione annuale.{/if}</p>
		</div>
		<div class="dcard">
			<h3>A debito e a credito nel {data.anno}</h3>
			<div class="fz-barre" role="img" aria-label="IVA a debito e a credito per trimestre">
				{#each data.trimestri as x (x.n)}
					<div class="fz-barre__col">
						<div class="fz-barre__area"><i style="height:{alto(x.ivaDebito)}" title="A debito: {money(x.ivaDebito)}"></i><i class="is-credito" style="height:{alto(x.ivaCredito)}" title="A credito: {money(x.ivaCredito)}"></i></div>
						<b>T{x.n}</b>
						<div class="osub">{money(x.ivaDebito)}<br />{money(x.ivaCredito)}</div>
					</div>
				{/each}
			</div>
			<div class="osub"><i class="fz-punto"></i> a debito (vendite) &nbsp; <i class="fz-punto is-credito"></i> a credito (acquisti)</div>
		</div>
	</div>

	{#if t.n === 4}
		<div class="dcard fz-avviso"><b>Acconto IVA entro il 27/12/{data.anno}.</b> Con il metodo storico è l'88% di quanto versato per il quarto trimestre del {data.anno - 1}: quel versamento non è tra i dati della dashboard, quindi qui la cifra non c'è. Chiedila al commercialista.</div>
	{/if}

	{#snippet elenco(titolo: string, chi: string, righe: DocIva[], totale: number)}
		<div class="dcard" style="padding:0;overflow-x:auto">
			<h3 style="padding:18px 22px 0">{titolo} ({totale})</h3>
			<table class="dtable">
				<thead><tr><th>Data</th><th>Numero</th><th>{chi}</th><th style="text-align:right">Imponibile</th><th style="text-align:right">IVA</th></tr></thead>
				<tbody>
					{#each righe as d (d.tipo + d.number + d.date + d.name)}
						<tr>
							<td style="white-space:nowrap">{dmy(d.date)}</td>
							<td><b>{d.number}</b>{#if d.tipo === 'nota_credito'}<div class="osub">nota di credito</div>{/if}</td>
							<td>{d.name}{#if d.nota}<div class="osub">{d.nota}</div>{/if}</td>
							<td style="text-align:right">{money(segno(d) * d.net)}</td>
							<td style="text-align:right"><b>{money(segno(d) * d.vat)}</b></td>
						</tr>
					{:else}<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:26px">Nessun documento in questo trimestre.</td></tr>{/each}
				</tbody>
			</table>
			{#if totale > righe.length}<p class="osub" style="padding:0 22px 16px">Si vedono i {righe.length} più recenti su {totale}: i totali qui sopra li contano tutti.</p>{/if}
		</div>
	{/snippet}
	{@render elenco('Vendite del trimestre', 'Cliente', data.scelto.vendite, t.nVendite)}
	{@render elenco('Acquisti del trimestre', 'Fornitore', data.scelto.acquisti, t.nAcquisti)}

	<div class="dcard">
		<h3>Che cosa c'è e che cosa manca in questo conto</h3>
		<ul class="fz-note">
			<li>Le vendite sono tutte le fatture e le note di credito emesse, per data del documento.</li>
			<li>Gli acquisti sono le fatture dei fornitori arrivate dallo SDI o caricate in <a href="/dashboard/finanza/fornitori">Fatture fornitori</a>, per data del documento. Quello che non è lì non è contato.</li>
			<li>Gli acquisti dall'estero in inversione contabile (pubblicità, software) non passano dallo SDI: di solito aggiungono la stessa IVA a debito e a credito, quindi il saldo non cambia.</li>
			<li>Il credito IVA dell'anno prima e l'acconto di dicembre non sono nelle fatture: non sono contati.</li>
			<li>Costi con IVA non detraibile del tutto (auto, telefono, rappresentanza) qui sono contati per intero.</li>
		</ul>
	</div>
{/if}
