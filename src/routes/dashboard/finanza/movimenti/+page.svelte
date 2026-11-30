<script lang="ts">
	import { enhance } from '$app/forms';
	import { money, dmy } from '$lib/dashboard/orders';
	let { data, form } = $props();
	const stati = [['da_riconciliare', 'Da riconciliare'], ['riconciliato', 'Riconciliati'], ['senza_documento', 'Senza documento'], ['tutti', 'Tutti']] as const;
	const nomeConto = (id: string) => data.conti.find((c) => c.id === id)?.name ?? '';
	const link = (over: Record<string, string>) => { const p = new URLSearchParams({ ...data.filtri, ...over }); for (const [k, v] of [...p]) if (!v) p.delete(k); return `?${p}`; };
	const perChiave = $derived(new Map(data.scadenze.map((s) => [s.key, s])));
	/* quante scadenze aperte ha la stessa fattura: con piu' rate il bottone dice quale */
	const rate = (k: string) => { const s = perChiave.get(k); return s ? data.scadenze.filter((x) => x.kind === s.kind && x.number === s.number && x.name === s.name).length : 1; };
	const nSicure = $derived(Object.values(data.proposte).filter((p) => p.proposte.some((x) => x.sicura)).length);
	/* una riga aperta alla volta: scelta a mano delle scadenze oppure categoria senza documento */
	let aperto = $state<{ id: string; modo: 'mano' | 'categoria' } | null>(null);
	let cerca = $state('');
	let scelte = $state<Set<string>>(new Set());
	function apri(id: string, modo: 'mano' | 'categoria') { aperto = aperto?.id === id && aperto.modo === modo ? null : { id, modo }; cerca = ''; scelte = new Set(); }
	const candidate = (amount: number) => { const q = cerca.trim().toLowerCase(); return data.scadenze.filter((s) => s.kind === (amount > 0 ? 'attiva' : 'passiva') && (!q || `${s.number} ${s.name} ${s.amount.toFixed(2).replace('.', ',')}`.toLowerCase().includes(q))).slice(0, 80); };
	const sommaScelte = $derived([...scelte].reduce((a, k) => a + (perChiave.get(k)?.amount ?? 0), 0));
	function spunta(k: string) { const s = new Set(scelte); s.has(k) ? s.delete(k) : s.add(k); scelte = s; }
	let inCorso = $state(false);
	const carica = $derived(form && 'carica' in form ? form.carica : null);
	const invio = () => { inCorso = true; return async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => { await update({ reset: false }); inCorso = false; aperto = null; }; };
</script>

<svelte:head><title>Movimenti | Finanza</title></svelte:head>

<div><h1>Movimenti della banca</h1><p class="lead">Carica l'estratto scaricato dall'home banking: ogni entrata si abbina alla fattura che incassa, ogni uscita alla fattura del fornitore che paga. Quello che non ha una fattura (commissioni, stipendi, F24, accrediti Stripe) prende una categoria.</p></div>

{#if data.errore}
	<div class="dcard fz-avviso">{data.errore}</div>
{:else}
	<div class="dcard">
		<h3>Carica un estratto conto</h3>
		{#if !data.conti.length}
			<p>Prima serve un conto: <a href="/dashboard/finanza/conti">aggiungilo in Conti</a>.</p>
		{:else}
			<form method="POST" action="?/carica" enctype="multipart/form-data" use:enhance={invio} class="fz-carica">
				<label>Conto<select name="conto" required>{#each data.conti.filter((c) => c.active) as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
				<label>File (CSV o Excel .xlsx)<input type="file" name="file" accept=".csv,.txt,.xlsx" required /></label>
				<button class="btn btn--ghost" disabled={inCorso}>👁 Controlla il file</button>
				{#if carica && 'anteprima' in carica}<button class="btn btn--green" name="conferma" value="1" disabled={inCorso}>⬆ Carica {carica.n} movimenti</button>{/if}
			</form>
			<p class="osub" style="margin-top:8px">Puoi ricaricare periodi che si sovrappongono: un movimento già presente non si raddoppia. Prima si controlla, poi si carica.</p>
			{#if carica && 'errore' in carica}<div class="dcard fz-avviso" style="margin-top:10px">{carica.errore}</div>{/if}
			{#if carica && 'n' in carica}
				<div class="dcard {'caricati' in carica ? 'fz-ok' : ''}" style="margin-top:10px">
					{#if 'caricati' in carica}<b>✓ {carica.caricati} movimenti nuovi caricati</b>{#if carica.gia} · {carica.gia} c'erano già e non sono stati toccati{/if}
					{:else}<b>{carica.file}</b>: {carica.n} movimenti dal {dmy(carica.dal)} al {dmy(carica.al)} · entrate {money(carica.entrate)} · uscite {money(carica.uscite)}. Niente è ancora stato salvato.{/if}
					<div class="osub">Colonne riconosciute: {Object.entries(carica.colonne).map(([k, v]) => `${k} = «${v}»`).join(' · ')}</div>
					{#if carica.nScartate}<div class="osub is-late">{carica.nScartate} righe non lette: {carica.scartate.map((s) => `riga ${s.riga} (${s.motivo})`).join('; ')}{carica.nScartate > carica.scartate.length ? '…' : ''}</div>{/if}
					{#if 'anteprima' in carica}
						<table class="dtable" style="margin-top:8px"><tbody>{#each carica.anteprima as m, i (i)}<tr><td>{dmy(m.booked_on)}</td><td class="fz-causale">{m.description}{#if m.counterparty}<div class="osub">{m.counterparty}</div>{/if}</td><td style="text-align:right" class={m.amount > 0 ? 'fz-verde' : 'fz-rosso'}><b>{money(m.amount)}</b></td></tr>{/each}</tbody></table>
						<p class="osub">Sono le prime righe: se date, causali e importi sono giusti premi «Carica».</p>
					{/if}
				</div>
			{/if}
		{/if}
	</div>

	{#if form && 'ok' in form && form.ok}<div class="dcard fz-ok">{form.ok}</div>{/if}
	{#if form && 'errore' in form && form.errore}<div class="dcard fz-avviso">{form.errore}</div>{/if}

	<div class="toolbar" style="justify-content:space-between">
		<div class="year-bar">{#each stati as [k, l] (k)}<a href={link({ stato: k })} class:is-active={data.filtri.stato === k}>{l}</a>{/each}</div>
		<form method="GET" class="toolbar">
			<input type="hidden" name="stato" value={data.filtri.stato} />
			<select name="conto" onchange={(e) => e.currentTarget.form?.requestSubmit()} style="padding:9px 12px;border:1px solid var(--line);border-radius:8px"><option value="">Tutti i conti</option>{#each data.conti as c (c.id)}<option value={c.id} selected={data.filtri.conto === c.id}>{c.name}</option>{/each}</select>
			<input type="month" name="mese" value={data.filtri.mese} onchange={(e) => e.currentTarget.form?.requestSubmit()} style="padding:8px 12px;border:1px solid var(--line);border-radius:8px" />
			<input type="search" name="q" value={data.filtri.q} placeholder="Cerca nella causale…" style="padding:9px 12px;border:1px solid var(--line);border-radius:8px" />
		</form>
	</div>

	{#if nSicure && data.filtri.stato === 'da_riconciliare'}
		<form method="POST" action="?/sicure" use:enhance={invio} class="dcard fz-avviso fz-avviso--blu toolbar" style="justify-content:space-between">
			<span><b>{nSicure}</b> {nSicure === 1 ? 'movimento ha' : 'movimenti hanno'} un abbinamento sicuro: importo identico e numero della fattura o nome nella causale.</span>
			<button class="btn btn--green btn--xs" disabled={inCorso}>✓ Conferma i sicuri</button>
		</form>
	{/if}

	<div class="dcard" style="padding:0;overflow-x:auto">
		<table class="dtable fz-mov">
			<thead><tr><th>Data</th><th>Causale</th><th style="text-align:right">Importo</th><th>Abbinamento</th></tr></thead>
			<tbody>
				{#each data.movimenti as m (m.id)}
					{@const p = data.proposte[m.id]}
					<tr>
						<td style="white-space:nowrap">{dmy(m.booked_on)}<div class="osub">{nomeConto(m.account_id)}</div></td>
						<td class="fz-causale">{m.description || '—'}{#if m.counterparty}<div class="osub">{m.counterparty}</div>{/if}</td>
						<td style="text-align:right;white-space:nowrap" class={m.amount > 0 ? 'fz-verde' : 'fz-rosso'}><b>{m.amount > 0 ? '+' : ''}{money(m.amount)}</b></td>
						<td style="min-width:320px">
							{#if m.status === 'riconciliato'}
								<span class="pill pill--on">riconciliato</span> {(data.chiusi[m.id] ?? []).join(' + ')}
								<form method="POST" action="?/annulla" use:enhance={invio} style="display:inline"><input type="hidden" name="tx" value={m.id} /><button class="link-btn" disabled={inCorso}>annulla</button></form>
							{:else if m.status === 'senza_documento'}
								<span class="pill pill--soon">{m.category}</span>{#if m.note} <span class="osub">{m.note}</span>{/if}
								<form method="POST" action="?/annulla" use:enhance={invio} style="display:inline"><input type="hidden" name="tx" value={m.id} /><button class="link-btn" disabled={inCorso}>annulla</button></form>
							{:else}
								<div class="fz-proposte">
									{#each p?.proposte ?? [] as pr (pr.keys.join())}
										<form method="POST" action="?/riconcilia" use:enhance={invio} class="fz-proposta">
											<input type="hidden" name="tx" value={m.id} />{#each pr.keys as k (k)}<input type="hidden" name="key" value={k} />{/each}
											<button class="btn btn--xs {pr.sicura ? 'btn--green' : 'btn--ghost'}" disabled={inCorso}>✓ {pr.keys.map((k) => perChiave.get(k)?.number).join(' + ')}{#if pr.keys.length === 1 && rate(pr.keys[0]) > 1} · rata del {dmy(perChiave.get(pr.keys[0])?.due ?? null)}{/if}</button>
											<span><b>{perChiave.get(pr.keys[0])?.name}</b> · {money(pr.total)}{#if Math.abs(pr.total - Math.abs(m.amount)) > 0.005} <span class="fz-rosso">(differenza {money(Math.abs(m.amount) - pr.total)})</span>{/if}<div class="osub">{pr.perche.join(', ')}</div></span>
										</form>
									{:else}
										<span class="osub">Nessuna scadenza aperta combacia.{#if p?.categoria}&nbsp;Sembra: <b>{p.categoria}</b>.{/if}</span>
									{/each}
									<div class="toolbar">
										<button type="button" class="btn btn--ghost btn--xs" onclick={() => apri(m.id, 'mano')}>🔎 Scegli a mano</button>
										<button type="button" class="btn btn--ghost btn--xs" onclick={() => apri(m.id, 'categoria')}>🗂 Senza documento</button>
									</div>
								</div>
								{#if aperto?.id === m.id && aperto.modo === 'mano'}
									<form method="POST" action="?/riconcilia" use:enhance={invio} class="fz-mano">
										<input type="hidden" name="tx" value={m.id} />
										<input type="text" bind:value={cerca} placeholder={m.amount > 0 ? 'Cerca cliente, numero fattura o importo…' : 'Cerca fornitore, numero fattura o importo…'} />
										<div class="fz-lista">
											{#each candidate(m.amount) as s (s.key)}
												<label><input type="checkbox" name="key" value={s.key} checked={scelte.has(s.key)} onchange={() => spunta(s.key)} /><span><b>{s.number}</b> · {s.name} · scade il {dmy(s.due)}</span><span>{money(s.amount)}</span></label>
											{:else}<span class="osub" style="padding:6px">{m.amount > 0 ? 'Nessuna fattura da incassare trovata.' : 'Nessuna fattura di fornitore da pagare trovata: caricala in Fatture fornitori.'}</span>{/each}
										</div>
										<div class="toolbar" style="justify-content:space-between"><span>Scelte: <b>{money(sommaScelte)}</b> su {money(Math.abs(m.amount))}{#if scelte.size && Math.abs(sommaScelte - Math.abs(m.amount)) > 0.005} <span class="fz-rosso">· differenza {money(Math.abs(m.amount) - sommaScelte)}: le scadenze scelte si chiudono comunque per intero</span>{/if}</span><button class="btn btn--green btn--xs" disabled={!scelte.size || inCorso}>✓ Riconcilia</button></div>
									</form>
								{/if}
								{#if aperto?.id === m.id && aperto.modo === 'categoria'}
									<form method="POST" action="?/categoria" use:enhance={invio} class="fz-mano">
										<input type="hidden" name="tx" value={m.id} />
										<select name="categoria" required><option value="">Che cos'è questo movimento?</option>{#each data.categorie as c (c)}<option selected={p?.categoria === c}>{c}</option>{/each}</select>
										<input type="text" name="nota" placeholder="Nota (facoltativa)" />
										<div><button class="btn btn--green btn--xs" disabled={inCorso}>✓ Archivia senza documento</button></div>
									</form>
								{/if}
							{/if}
						</td>
					</tr>
				{:else}
					<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:30px">{data.filtri.stato === 'da_riconciliare' && !data.filtri.q && !data.filtri.mese ? 'Niente da riconciliare: tutti i movimenti caricati sono a posto.' : 'Nessun movimento con questi filtri.'}</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if data.troppi}<p class="osub">Sono mostrati i 300 movimenti più recenti: per vedere gli altri scegli un mese o cerca nella causale.</p>{/if}
{/if}
