<script lang="ts">
	import { enhance } from '$app/forms';
	import { money, dmy } from '$lib/dashboard/orders';
	import { ETICHETTA, SPIEGA } from '$lib/finanza/sdi-stati';
	let { data, form } = $props();
	let scelte = $state<Set<string>>(new Set());
	let inCorso = $state('');
	const c = $derived(data.collegamento);
	const collegato = $derived(c.stato === 'collegato');
	function spunta(k: string) { const s = new Set(scelte); s.has(k) ? s.delete(k) : s.add(k); scelte = s; }
	/* si inviano in ordine di data e numero, dal piu' vecchio */
	const inOrdine = $derived(data.daInviare.filter((d) => scelte.has(d.key)).sort((a, b) => a.issued_at.localeCompare(b.issued_at) || a.number.localeCompare(b.number)));
	const invio = (quale: string) => () => { inCorso = quale; return async ({ update }: { update: () => Promise<void> }) => { await update(); inCorso = ''; scelte = new Set(); }; };
	const colore: Record<string, string> = { consegnata: 'pill--on', scartata: 'pill--off', errore: 'pill--off', inviata: 'pill--soon', in_coda: 'pill--soon', non_recapitata: 'pill--soon' };
	const hrefDoc = (d: { invoice_id: string | null; credit_note_id: string | null }) => (d.invoice_id ? `/dashboard/fatturazione/fatture/${d.invoice_id}` : d.credit_note_id ? `/dashboard/fatturazione/note-di-credito/${d.credit_note_id}` : null);
	const conferma = (e: SubmitEvent) => { if (!confirm(`Invio allo SDI ${inOrdine.length} ${inOrdine.length === 1 ? 'documento' : 'documenti'}${c.stato === 'collegato' && c.ambiente === 'prova' ? ' (ambiente di prova)' : ''}? Dopo l'invio non si possono più modificare.`)) e.preventDefault(); };
</script>

<svelte:head><title>Fatture elettroniche (SDI) | Finanza</title></svelte:head>

<div><h1>Fatture elettroniche (SDI)</h1><p class="lead">Da qui le fatture e le note di credito partono verso il Sistema di Interscambio, tornano gli esiti e arrivano le fatture dei fornitori, che entrano da sole in Fatture fornitori e nello scadenzario.</p></div>

{#if data.errore}
	<div class="dcard fz-avviso">{data.errore}</div>
{:else}
	{#if c.stato === 'non_collegato'}
		<div class="dcard fz-avviso"><b>Lo SDI non è ancora collegato.</b> Serve un account Invoicetronic e la sua chiave nella variabile <code>INVOICETRONIC_API_KEY</code> su Vercel. Finché manca, da questa pagina non parte e non arriva niente: le fatture si inviano come sempre scaricando l'XML.</div>
	{:else if c.stato === 'errore'}
		<div class="dcard fz-avviso"><b>Invoicetronic non risponde:</b> {c.errore}</div>
	{:else}
		<div class="dcard {c.ambiente === 'prova' ? 'fz-avviso' : 'fz-ok'}">
			{#if c.ambiente === 'prova'}<b>🧪 Ambiente di prova.</b> Gli invii NON arrivano allo SDI vero e gli esiti sono simulati: serve per collaudare. Per fare sul serio va messa la chiave reale (<code>ik_live_…</code>).
			{:else}<b>✓ Collegato allo SDI</b> tramite Invoicetronic.{/if}
			{#if c.operazioni != null} Operazioni rimaste sul conto Invoicetronic: <b>{c.operazioni}</b>{#if c.operazioni < 50} <span class="fz-rosso">· stanno finendo, vanno ricaricate</span>{/if}.{/if}
		</div>
	{/if}

	{#if form && 'ok' in form && form.ok}<div class="dcard fz-ok">{form.ok}</div>{/if}
	{#if form && 'errore' in form && form.errore}<div class="dcard fz-avviso">{form.errore}</div>{/if}
	{#if form && 'esiti' in form && form.esiti}
		<div class="dcard"><b>{form.esiti.filter((e) => e.ok).length} inviate · {form.esiti.filter((e) => !e.ok).length} non partite</b>
			<div class="fz-esiti">{#each form.esiti as e, i (i)}<div class:fz-rosso={!e.ok}>{e.ok ? '✓' : '✕'} {e.testo}</div>{/each}{#if form.saltate}<div>Altre {form.saltate} non inviate: al massimo 40 per volta.</div>{/if}</div>
		</div>
	{/if}

	<form method="POST" action="?/invia" use:enhance={invio('invia')} onsubmit={conferma} class="dcard" style="padding:0;overflow-x:auto">
		<div class="toolbar" style="justify-content:space-between;padding:16px 22px 6px">
			<div><h3 style="margin:0">Da inviare ({data.daInviare.length})</h3><div class="osub">Documenti di cui non è ancora stato generato l'XML. Quelli già mandati con Sibill non vanno rinviati: lo SDI li scarterebbe come doppi.</div></div>
			<button class="btn btn--green" disabled={!collegato || !scelte.size || !!inCorso}>{inCorso === 'invia' ? 'Invio in corso…' : `📤 Invia allo SDI (${scelte.size})`}</button>
		</div>
		{#each inOrdine as d (d.key)}<input type="hidden" name="key" value={d.key} />{/each}
		<table class="dtable">
			<thead><tr><th style="width:36px"></th><th>Documento</th><th>Data</th><th>Intestatario</th><th style="text-align:right">Totale</th></tr></thead>
			<tbody>
				{#each data.daInviare as d (d.key)}
					<tr>
						<td><input type="checkbox" checked={scelte.has(d.key)} onchange={() => spunta(d.key)} disabled={!collegato} /></td>
						<td><a class="oid" href={d.href}>{d.number}</a><div class="osub">{d.tipo}</div></td>
						<td>{dmy(d.issued_at)}</td><td><b>{d.name}</b></td>
						<td style="text-align:right"><b>{money(d.amount)}</b></td>
					</tr>
				{:else}<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:26px">Niente da inviare: tutti i documenti hanno già il loro XML.</td></tr>{/each}
			</tbody>
		</table>
	</form>

	<div class="dcard" style="padding:0;overflow-x:auto">
		<div class="toolbar" style="justify-content:space-between;padding:16px 22px 6px">
			<h3 style="margin:0">Inviate</h3>
			<form method="POST" action="?/aggiorna" use:enhance={invio('aggiorna')}><button class="btn btn--ghost btn--xs" disabled={!collegato || !!inCorso}>{inCorso === 'aggiorna' ? 'Controllo…' : '🔄 Aggiorna gli esiti'}</button></form>
		</div>
		<table class="dtable">
			<thead><tr><th>Documento</th><th>Inviata</th><th>Esito</th><th>Cosa vuol dire</th></tr></thead>
			<tbody>
				{#each data.inviati as d (d.id)}
					<tr>
						<td>{#if hrefDoc(d)}<a class="oid" href={hrefDoc(d)}>{d.number}</a>{:else}<b>{d.number}</b>{/if}<div class="osub">{d.filename ?? ''}{d.sdi_id ? ` · SDI ${d.sdi_id}` : ''}</div></td>
						<td style="white-space:nowrap">{dmy(d.sent_at)}<div class="osub">{d.sent_by ?? ''}</div></td>
						<td><span class="pill {colore[d.status]}">{ETICHETTA[d.status]}</span></td>
						<td class="fz-causale">{SPIEGA[d.status]}{#if d.message}<div class="osub" class:is-late={d.status === 'scartata'}>{d.message}</div>{/if}{#if d.status === 'scartata' && hrefDoc(d)}<div><a href={hrefDoc(d)}>Apri per correggerla</a>: è di nuovo modificabile e ricompare tra quelle da inviare.</div>{/if}</td>
					</tr>
				{:else}<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:26px">Ancora nessun invio da qui.</td></tr>{/each}
			</tbody>
		</table>
	</div>

	<div class="dcard" style="padding:0;overflow-x:auto">
		<div class="toolbar" style="justify-content:space-between;padding:16px 22px 6px">
			<div><h3 style="margin:0">Ricevute dai fornitori</h3><div class="osub">Arrivano da sole (avviso immediato e controllo ogni ora). Le ultime arrivate sono qui, tutte in <a href="/dashboard/finanza/fornitori">Fatture fornitori</a>.</div></div>
			<form method="POST" action="?/ricevi" use:enhance={invio('ricevi')}><button class="btn btn--ghost btn--xs" disabled={!collegato || !!inCorso}>{inCorso === 'ricevi' ? 'Scarico…' : '📥 Scarica adesso (ultimi 90 giorni)'}</button></form>
		</div>
		<table class="dtable">
			<thead><tr><th>Arrivata</th><th>Fornitore</th><th>Numero</th><th>Del</th><th style="text-align:right">Totale</th></tr></thead>
			<tbody>
				{#each data.ricevute as r (r.id)}<tr><td>{dmy(r.created_at)}</td><td><b>{r.supplier_name}</b></td><td>{r.number}</td><td>{dmy(r.issued_at)}</td><td style="text-align:right"><b>{money(r.gross)}</b></td></tr>
				{:else}<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:26px">{collegato ? 'Nessuna fattura arrivata dallo SDI finora. Arrivano qui solo dopo aver registrato il codice destinatario di Invoicetronic sul sito dell’Agenzia delle Entrate.' : 'Con lo SDI non collegato le fatture dei fornitori si caricano a mano in Fatture fornitori.'}</td></tr>{/each}
			</tbody>
		</table>
	</div>
{/if}
