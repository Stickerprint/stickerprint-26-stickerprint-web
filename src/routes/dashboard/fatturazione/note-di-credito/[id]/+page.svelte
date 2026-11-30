<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { COUNTRIES, money, moneyUnit, dmy } from '$lib/dashboard/orders';
	import { fmtWhen } from '$lib/dashboard/produzione';
	import { NOME_LINGUA } from '$lib/lingua-cliente';
	import { PROVIDER_LABEL, REFUND_STATUS, r2, type NcLine } from '$lib/dashboard/note-credito';
	import RimborsoPopup from '$lib/components/dashboard/RimborsoPopup.svelte';
	let { data, form } = $props();
	const nota = $derived(data.nota);
	const inv = $derived(data.inv);
	const nuova = $derived(data.nuova);
	const locked = $derived(!!nota?.xml_generated_at);
	let editing = $state(false);
	let saving = $state(false);
	let numero = $state('');
	interface Riga { code?: string | null; description: string; description_c?: string | null; qty: number; unit_net: number }
	let e = $state({ issued_at: '', reason: '', lines: [] as Riga[] });
	let lordo = $state<number | null>(null);
	const daRighe = (ls: NcLine[]): Riga[] => ls.map((l) => ({ code: l.code ?? null, description: l.description, description_c: l.description_c ?? null, qty: Number(l.qty), unit_net: Number(l.unit_net) }));
	function startEdit() { if (!nota) return; e = { issued_at: nota.issued_at, reason: nota.reason ?? '', lines: daRighe(nota.lines ?? []) }; lordo = null; editing = true; }
	/* una nota nuova si apre gia' in modifica: il numero viene preso solo quando si salva */
	$effect(() => { if (nuova && nota && !editing && !e.lines.length) startEdit(); });
	$effect(() => { if (form?.saved) { editing = false; invalidateAll(); } });
	const rate = $derived(Number(nota?.vat_rate ?? 0.22));
	const sub = $derived(r2(e.lines.reduce((s, l) => s + r2(Number(l.qty || 0) * Number(l.unit_net || 0)), 0)));
	const vat = $derived(r2(sub * rate));
	const gross = $derived(r2(sub + vat));
	const ivaLabel = $derived(rate === 0 ? `IVA 0% (${nota?.natura ?? 'N3.1'}, non imponibile)` : `IVA ${Math.round(rate * 100)}%`);
	const totLabel = $derived(rate === 0 ? 'Totale (senza IVA)' : 'Totale IVA inclusa');
	const troppo = $derived(!!inv && gross > data.residuo + 0.01);
	function tutto() { e.lines = daRighe(data.piene); lordo = null; }
	/* storno parziale da un importo IVA inclusa: una riga sola con l'imponibile scorporato */
	function parziale() {
		if (!lordo || lordo <= 0) return;
		const netto = rate > 0 ? r2(lordo / (1 + rate)) : r2(lordo);
		const ordine = inv?.order_numbers?.length ? ` ordine ${inv.order_numbers.join(', ')}` : '';
		e.lines = [{ description: `Rimborso parziale${ordine} (fattura ${inv?.number ?? ''})`, qty: 1, unit_net: netto }];
	}
	const b = $derived(nota?.billing ?? {});
	const who = $derived(b.company || `${b.first_name ?? ''} ${b.last_name ?? ''}`.trim() || nota?.email || 'il cliente');
	const rimborsato = $derived(r2(data.rimborsi.filter((r) => r.status === 'eseguito' || r.status === 'in_attesa').reduce((s, r) => s + Number(r.amount), 0)));
	const rimborsabile = $derived(data.pagamenti.some((p) => p.residuo > 0));
	let popup = $state(false);
	let invio = $state(false);
	const lingua = $derived((data.copiaCliente?.lang ?? 'it') as keyof typeof NOME_LINGUA);
	function cerca(ev: SubmitEvent) { ev.preventDefault(); const n = numero.trim().toUpperCase(); if (n) goto(`/dashboard/fatturazione/note-di-credito/nuova?numero=${encodeURIComponent(n)}`); }
</script>

<svelte:head><title>{nuova ? 'Nuova nota di credito' : `Nota di credito ${nota?.number ?? ''}`} | Dashboard</title></svelte:head>

<p class="lead" style="margin:0"><a class="link" href="/dashboard/fatturazione/note-di-credito">← Torna alle note di credito</a></p>
{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.ok && form.message}<p class="success">{form.message}</p>{/if}

{#if !data.pronta}
	<h1>Note di credito</h1>
	<p class="readonly-note">{data.avviso}</p>
{:else if !nota}
	<h1>Nuova nota di credito</h1>
	{#if data.avviso}<p class="error">{data.avviso}</p>{/if}
	<div class="dcard">
		<h3>Quale fattura vuoi stornare?</h3>
		<form class="toolbar" onsubmit={cerca}>
			<input type="text" bind:value={numero} placeholder="Numero fattura, es. SPF00533" style="padding:10px 12px;border:1px solid var(--line);border-radius:8px;min-width:260px" />
			<button class="btn btn--yellow" type="submit" disabled={!numero.trim()}>Continua</button>
		</form>
		<p class="osub" style="margin-top:10px">Oppure apri la fattura da Fatturazione → Fatture e premi «Nota di credito».</p>
	</div>
{:else}
	<div class="toolbar" style="justify-content:space-between;align-items:flex-start">
		<div>
			<h1>{nuova ? 'Nuova nota di credito' : `Nota di credito ${nota.number}`}</h1>
			<p class="lead">{nuova ? 'Il numero viene assegnato quando salvi' : dmy(nota.issued_at)} · {who} · storna la fattura {nota.invoice_number} del {dmy(nota.invoice_date)}</p>
			{#if locked}<p class="readonly-note">🔒 XML generato il {dmy(nota.xml_generated_at)}: la nota di credito è solo consultabile.</p>{/if}
			{#if !nuova}
				<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
					{#if !locked && !editing}<button type="button" class="btn btn--yellow btn--xs" onclick={startEdit}>✏️ Modifica</button>{/if}
					<a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/note-di-credito/{nota.id}/pdf" target="_blank" rel="noopener" title="La nostra copia: in italiano e in euro, come la nota elettronica">⬇ PDF</a>
					{#if data.copiaCliente}<a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/note-di-credito/{nota.id}/pdf?cliente=1" target="_blank" rel="noopener">⬇ PDF del cliente ({data.copiaCliente.lang.toUpperCase()}{data.copiaCliente.valuta !== 'EUR' ? ' · ' + data.copiaCliente.valuta : ''})</a>{/if}
					{#if !editing}
						<form method="POST" action="?/invia" use:enhance={() => { invio = true; return async ({ update }) => { await update({ reset: false }); invio = false; }; }} style="display:inline"><button class="btn btn--blue btn--xs" type="submit" disabled={invio} title="Email in {NOME_LINGUA[lingua]} a {nota.email ?? 'cliente senza email'}, con la nota di credito in allegato">{invio ? 'Invio…' : `✉️ ${nota.sent_at ? 'Reinvia al cliente' : 'Invia al cliente'}`}</button></form>
						<a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/note-di-credito/xml?ids={nota.id}" target="_blank" rel="noopener" onclick={() => setTimeout(invalidateAll, 1500)}>📤 {locked ? 'Scarica di nuovo l’XML' : 'Genera XML'}</a>
					{/if}
				</div>
				{#if nota.sent_at}<p class="osub" style="margin-top:6px">✉️ Inviata al cliente {fmtWhen(nota.sent_at)}.</p>{/if}
			{/if}
		</div>
		{#if !nuova && !locked && !editing}<form method="POST" action="?/delete" use:enhance onsubmit={(ev) => { if (!confirm(`Eliminare la nota di credito ${nota.number}? Il numero resta saltato nella numerazione.`)) ev.preventDefault(); }}><button class="link-btn" type="submit" style="color:#b3261e">🗑️ Elimina nota</button></form>{/if}
	</div>
	{#if data.avviso}<p class="error">{data.avviso}</p>{/if}

	{#if editing}
		<form method="POST" action="?/save" class="editor" use:enhance={() => { saving = true; return async ({ update }) => { saving = false; await update({ reset: false }); }; }}>
			<input type="hidden" name="payload" value={JSON.stringify({ fattura: inv?.id, rimborso: data.rimborsoDaCollegare, issued_at: e.issued_at, reason: e.reason, lines: e.lines })} />
			<div class="grid3" style="grid-template-columns:1fr 1fr">
				<div class="dcard">
					<h3>📄 Documento</h3>
					<div class="dform dform--1">
						<div class="sumrow"><span>Numero</span><b>{nuova ? 'alla creazione (NDC…)' : nota.number}</b></div>
						<div class="sumrow"><span>Fattura stornata</span><b>{nota.invoice_number} del {dmy(nota.invoice_date)}{#if inv}{' '}· {money(inv.amount_gross)}{/if}</b></div>
						{#if data.stornato > 0}<div class="sumrow"><span>Già stornati con altre note</span><b>{money(data.stornato)}</b></div>{/if}
						<label>Data della nota<input type="date" bind:value={e.issued_at} min={nota.invoice_date} /></label>
						<label>Motivo dello storno<textarea bind:value={e.reason} rows="2" maxlength="400" placeholder="Es. rimborso richiesto dal cliente · errore di fatturazione"></textarea>
							<small class="osub">Si legge sul PDF e nella nota elettronica (campo Causale), dopo il riferimento alla fattura.</small></label>
					</div>
				</div>
				<div class="dcard">
					<h3>↩️ Quanto stornare</h3>
					<p class="small" style="margin-top:0">Si possono stornare ancora <b>{money(data.residuo)}</b> su questa fattura.</p>
					<div class="toolbar" style="margin-bottom:10px"><button type="button" class="btn btn--ghost btn--xs" onclick={tutto}>Tutte le righe della fattura</button></div>
					<div class="dform dform--1">
						<label>Oppure un importo IVA inclusa (rimborso parziale)
							<span style="display:flex;gap:8px;align-items:center"><input type="number" step="0.01" min="0.01" max={data.residuo} bind:value={lordo} placeholder="es. 10,00" style="max-width:150px" /><button type="button" class="btn btn--ghost btn--xs" onclick={parziale} disabled={!lordo || lordo <= 0}>Fai una riga sola</button></span>
						</label>
					</div>
					<p class="osub" style="margin-top:10px">Le righe qui sotto si possono anche scrivere a mano. Gli importi sono positivi: è il tipo di documento a dire che è uno storno.</p>
				</div>
			</div>
			<div class="dcard" style="overflow-x:auto">
				<h3>📦 Righe</h3>
				<table class="dtable">
					<thead><tr><th>Codice</th><th>Descrizione</th><th>Q.tà</th><th>Prezzo unit.</th><th style="text-align:right">Imponibile</th><th></th></tr></thead>
					<tbody>
						{#each e.lines as l, i (i)}
							<tr>
								<td><input type="text" bind:value={l.code} maxlength="12" style="max-width:90px;text-transform:uppercase" /></td>
								<td><input type="text" bind:value={l.description} oninput={() => (l.description_c = null)} /></td>
								<td><input type="number" min="1" bind:value={l.qty} style="max-width:100px" /></td>
								<td><input type="number" min="0" step="0.0001" bind:value={l.unit_net} style="max-width:120px" /></td>
								<td style="text-align:right"><b>{money(r2(Number(l.qty || 0) * Number(l.unit_net || 0)))}</b></td>
								<td><button type="button" class="ibtn" onclick={() => (e.lines = e.lines.filter((_, k) => k !== i))}>🗑️</button></td>
							</tr>
						{/each}
					</tbody>
				</table>
				<button type="button" class="btn btn--ghost btn--xs" style="margin-top:10px" onclick={() => (e.lines = [...e.lines, { description: '', qty: 1, unit_net: 0 }])}>+ Aggiungi riga</button>
			</div>
			<div class="dcard">
				<div class="riepilogo">
					<div>{#if troppo}<p class="error" style="margin:0">La nota ({money(gross)}) supera quello che resta da stornare sulla fattura: {money(data.residuo)}.</p>{:else}<p class="osub" style="margin:0">Salvando non parte niente: né email al cliente, né XML allo SDI, né rimborso. Sono tre bottoni a parte.</p>{/if}</div>
					<div class="tot-box">
						<div class="sumrow"><span>Imponibile</span><b>{money(sub)}</b></div>
						<div class="sumrow"><span>{ivaLabel}</span><b>{money(vat)}</b></div>
						<div class="sumrow sumrow--tot"><span>{totLabel}</span><b>{money(gross)}</b></div>
					</div>
				</div>
			</div>
			<div class="editor-actions">
				{#if nuova}<a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/note-di-credito">Annulla</a>{:else}<button type="button" class="btn btn--ghost btn--xs" onclick={() => (editing = false)}>Annulla</button>{/if}
				<button class="btn btn--green" type="submit" disabled={saving || troppo || gross <= 0}>{saving ? 'Salvataggio…' : nuova ? '💾 Crea la nota di credito' : '💾 Salva la nota di credito'}</button>
			</div>
		</form>
	{:else}
		<div class="grid3" style="grid-template-columns:1fr 1fr">
			<div class="dcard">
				<h3>👤 Intestatario</h3>
				<p class="small"><b>{who}</b><br />{[b.street, b.street2].filter(Boolean).join(', ')}<br />{[b.zip, b.city, b.province ? `(${b.province})` : ''].filter(Boolean).join(' ')}<br />{COUNTRIES[b.country]?.name ?? b.country ?? 'Italia'}<br />{#if b.vat}P.IVA {b.vat}<br />{/if}{#if b.fiscal_code}C.F. {b.fiscal_code}<br />{/if}{#if b.sdi}SDI {b.sdi}<br />{/if}{nota.email ?? ''}</p>
				<p class="osub">Sono i dati della fattura stornata: sulla nota non si cambiano.</p>
			</div>
			<div class="dcard">
				<h3>📄 Documento</h3>
				<div class="sumrow"><span>Numero · data</span><b>{nota.number} · {dmy(nota.issued_at)}</b></div>
				<div class="sumrow"><span>Fattura stornata</span><b>{#if nota.invoice_id}<a class="link" href="/dashboard/fatturazione/fatture/{nota.invoice_id}">{nota.invoice_number}</a>{:else}{nota.invoice_number}{/if} del {dmy(nota.invoice_date)}{#if inv}{' '}· {money(inv.amount_gross)}{/if}</b></div>
				{#if nota.order_numbers?.length}<div class="sumrow"><span>Ordini</span><b>{#if nota.checkout_group}<a class="link" href="/dashboard/fatturazione/ordini/{nota.checkout_group}">{nota.order_numbers.join(', ')}</a>{:else}{nota.order_numbers.join(', ')}{/if}</b></div>{/if}
				{#if data.stornato > 0}<div class="sumrow"><span>Altre note sulla stessa fattura</span><b>{money(data.stornato)}</b></div>{/if}
				{#if nota.created_by}<div class="sumrow"><span>Creata da</span><b>{nota.created_by}</b></div>{/if}
				{#if nota.reason}<h4 class="h4">Motivo dello storno</h4><p class="small" style="white-space:pre-line">{nota.reason}</p>{/if}
				{#if inv && !inv.xml}<p class="osub" style="margin-top:8px">⚠️ Della fattura {inv.number} non risulta ancora generato l'XML: allo SDI vanno mandate tutte e due, prima la fattura e poi la nota.</p>{/if}
			</div>
		</div>
		<div class="dcard" style="overflow-x:auto">
			<h3>📦 Righe</h3>
			<table class="dtable">
				<thead><tr><th>Codice</th><th>Descrizione</th><th>Q.tà</th><th>Prezzo unit.</th><th style="text-align:right">Imponibile</th></tr></thead>
				<tbody>{#each nota.lines ?? [] as l, i (i)}<tr><td><b>{l.code ?? ''}</b></td><td>{l.description}</td><td>{Number(l.qty).toLocaleString('it-IT')}</td><td>{moneyUnit(Number(l.unit_net))}</td><td style="text-align:right"><b>{money(Number(l.total_net))}</b></td></tr>{/each}</tbody>
			</table>
		</div>
		<div class="dcard">
			<h3>🧾 Riepilogo</h3>
			<div class="riepilogo">
				<div>
					<div class="h4" style="margin-top:0">Rimborso al cliente</div>
					{#if data.rimborsi.length}
						<table class="dtable"><thead><tr><th>Quando</th><th>Metodo</th><th style="text-align:right">Importo</th><th>Stato</th></tr></thead>
							<tbody>{#each data.rimborsi as r (r.id)}{@const st = REFUND_STATUS[r.status]}<tr><td>{fmtWhen(r.created_at)}{#if r.operator}<div class="osub">{r.operator}</div>{/if}</td><td>{PROVIDER_LABEL[r.provider] ?? r.provider}{#if r.refund_ref}<div class="osub">{r.refund_ref}</div>{/if}</td><td style="text-align:right"><b>{money(Number(r.amount))}</b>{#if r.currency !== 'EUR' && r.amount_currency != null}<div class="osub">{Number(r.amount_currency).toFixed(2)} {r.currency}</div>{/if}</td><td><span class="pill" style="background:{st.soft};color:{st.color}">{st.label}</span>{#if r.error}<div class="osub" style="color:#b3261e">{r.error}</div>{/if}{#if r.notified_at}<div class="osub">✉️ cliente avvisato</div>{/if}</td></tr>{/each}</tbody></table>
					{:else}<p class="small" style="margin:0">Nessun rimborso collegato a questa nota.</p>{/if}
					{#if rimborsato < Number(nota.amount_gross) - 0.005}
						{#if rimborsabile}<button type="button" class="btn btn--ghost btn--xs" style="margin-top:10px" onclick={() => (popup = true)}>↩️ Rimborsa il cliente</button>
						{:else}<p class="osub" style="margin-top:8px">{data.pagamenti.length ? 'Tutto quello che è stato incassato su questa fattura risulta già rimborsato.' : 'Su questa fattura non risulta nessun incasso: niente da rimborsare (la nota riduce solo quanto il cliente deve pagare).'}</p>{/if}
					{/if}
				</div>
				<div class="tot-box">
					<div class="sumrow"><span>Imponibile</span><b>{money(Number(nota.subtotal_net))}</b></div>
					<div class="sumrow"><span>{ivaLabel}</span><b>{money(Number(nota.vat_amount))}</b></div>
					<div class="sumrow sumrow--tot"><span>{totLabel}</span><b>{money(Number(nota.amount_gross))}</b></div>
				</div>
			</div>
		</div>
	{/if}
{/if}

{#if popup && nota && !nuova}
	<RimborsoPopup pagamenti={data.pagamenti} nota={{ id: nota.id, number: nota.number, invoice_id: nota.invoice_id, amount_gross: r2(Number(nota.amount_gross) - rimborsato) }} cliente={who} lingua={NOME_LINGUA[lingua]} admin={data.admin} pronta={data.pronta} onclose={() => (popup = false)} />
{/if}
