<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { COUNTRIES, money, moneyUnit, dmy } from '$lib/dashboard/orders';
	import { paymentIcon, paymentLabel } from '$lib/dashboard/payments';
	let { data, form } = $props();
	const inv = $derived(data.inv);
	let editing = $state(false);
	let saving = $state(false);
	interface Line { code?: string | null; description: string; qty: number; unit_net: number; ddt?: string | null; ddt_date?: string | null }
	interface Term { method: string; due: string; amount: number; xml_code: string }
	let e = $state({ issued_at: '', email: '', billing: {} as Record<string, string>, lines: [] as Line[], terms: [] as Term[], notes: '' });
	function startEdit() {
		e = { issued_at: inv.issued_at, email: inv.email ?? '', billing: { company: '', first_name: '', last_name: '', street: '', zip: '', city: '', province: '', country: 'IT', vat: '', fiscal_code: '', sdi: '', pec: '', ...(inv.billing ?? {}) }, lines: (inv.lines ?? []).map((l: Line) => ({ code: l.code ?? null, description: l.description, qty: Number(l.qty), unit_net: Number(l.unit_net), ddt: l.ddt ?? null, ddt_date: l.ddt_date ?? null })), terms: (inv.payment_terms ?? []).map((t: Term) => ({ method: t.method, due: t.due, amount: Number(t.amount), xml_code: t.xml_code ?? 'MP05' })), notes: inv.notes ?? '' };
		if (Number(inv.express_net) > 0) e.lines.push({ description: 'Produzione express (+30%)', qty: 1, unit_net: Number(inv.express_net) });
		editing = true;
	}
	const r2 = (v: number) => Math.round(v * 100) / 100;
	const sub = $derived(r2(e.lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.unit_net || 0), 0)));
	/* aliquota registrata sulla fattura: 22% in Italia, 0% per l'estero senza IVA (natura N3.1 esportazione, N3.2 cessione UE) */
	const rate = $derived(inv.vat_rate != null && Number.isFinite(Number(inv.vat_rate)) ? Number(inv.vat_rate) : 0.22);
	const ivaLabel = $derived(rate === 0 ? `IVA 0% (${inv.natura ?? 'N3.1'}, non imponibile)` : `IVA ${Math.round(rate * 100)}%`);
	const totLabel = $derived(rate === 0 ? 'Totale (senza IVA)' : 'Totale IVA inclusa');
	const vat = $derived(r2(sub * rate));
	const gross = $derived(r2(sub + vat));
	const ddtNumbers = $derived((inv.ddt_numbers?.length ? inv.ddt_numbers : inv.ddt_number ? [inv.ddt_number] : []) as string[]);
	const b = $derived(inv.billing ?? {});
	const who = $derived(b.company || `${b.first_name ?? ''} ${b.last_name ?? ''}`.trim());
	const imponibile = $derived(Number(inv.subtotal_net) - Number(inv.discount_net) + Number(inv.express_net));
	function setMethod(i: number, name: string) { const m = data.methods.find((x) => x.name === name); e.terms[i].method = name; if (m) e.terms[i].xml_code = m.xml_code; }
	$effect(() => { if (form?.saved) { editing = false; invalidateAll(); } });

	/* fattura come pagina del cliente: popup dell'email, scadenze con stato, conversazione */
	import { PAYMENT_STATUS } from '$lib/dashboard/conferme';
	import { defaultInvoiceEmail, dueNow } from '$lib/dashboard/fatture';
	import { NOME_LINGUA } from '$lib/lingua-cliente';
	const linguaCliente = $derived(data.copiaCliente?.lang ?? 'it');
	import { fmtAgo, fmtWhen } from '$lib/dashboard/produzione';
	let sendOpen = $state(false);
	let to = $state(''); let cc = $state(''); let subject = $state(''); let message = $state(''); let sender = $state('');
	let sending = $state(false);
	const due = $derived(dueNow(data.payments));
	/* quanto di questa fattura e' gia' stato stornato con note di credito */
	const stornato = $derived(data.noteCredito.reduce((t: number, n: { amount_gross: number }) => t + n.amount_gross, 0));
	function openSend() {
		const def = defaultInvoiceEmail(inv, data.payments, data.sender, data.copiaCliente ?? { lang: 'it' });
		to = inv.email ?? ''; subject = inv.sent_subject ?? def.subject; message = inv.sent_message ?? def.body; sender = inv.sender_name ?? data.sender ?? '';
		sendOpen = true;
	}
	$effect(() => { if (data.openSend) openSend(); });
	$effect(() => { if (form?.sent) sendOpen = false; });
	const previewLines = $derived(message.split('\n'));
</script>

<svelte:head><title>Fattura {inv.number} | Dashboard</title></svelte:head>

<p class="lead" style="margin:0"><a class="link" href="/dashboard/fatturazione/fatture">← Torna alle fatture</a></p>
{#if form?.error && !(form as { sendError?: boolean }).sendError}<p class="error">{form.error}</p>{/if}
{#if form?.ok && form.message}<p class="success">{form.message}</p>{/if}

<div class="toolbar" style="justify-content:space-between;align-items:flex-start">
	<div>
		<h1>Fattura {inv.number}</h1>
		<p class="lead">{dmy(inv.issued_at)} · {who}{#if b.vat} · P.IVA {b.vat}{/if}</p>
		{#if data.locked}<p class="readonly-note">🔒 XML generato il {dmy(inv.xml_generated_at)}: la fattura è solo consultabile.</p>{/if}
		<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
			{#if !data.locked && !editing}<button type="button" class="btn btn--yellow btn--xs" onclick={startEdit}>✏️ Modifica</button>{/if}
			{#if data.pdf}<a class="btn btn--ghost btn--xs" href={data.pdf} target="_blank" rel="noopener" title="La nostra copia: in italiano e in euro, come la fattura elettronica">⬇ PDF</a>{/if}
			{#if data.copiaCliente}<a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/fatture/{inv.id}/pdf?cliente=1" target="_blank" rel="noopener" title="Quella che riceve il cliente: nella sua lingua{data.copiaCliente.valuta !== 'EUR' ? ' e in ' + data.copiaCliente.valuta : ''}">⬇ PDF del cliente ({data.copiaCliente.lang.toUpperCase()}{data.copiaCliente.valuta !== 'EUR' ? ' · ' + data.copiaCliente.valuta : ''})</a>{/if}
			{#if !editing}<button type="button" class="btn btn--blue btn--xs" onclick={openSend}>✉️ {inv.sent_at ? 'Reinvia al cliente' : 'Invia al cliente'}</button><a class="btn btn--ghost btn--xs" href="/fattura/{inv.token}?anteprima=1" target="_blank" rel="noopener">🔗 Pagina del cliente</a>{/if}
			{#if !data.locked}<a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/fatture/xml?ids={inv.id}" target="_blank" rel="noopener" onclick={() => setTimeout(invalidateAll, 1500)}>📤 Genera XML</a>{/if}
			{#if !editing && stornato < Number(inv.amount_gross) - 0.005}<a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/note-di-credito/nuova?fattura={inv.id}" title="Storna questa fattura in tutto o in parte: il numero viene assegnato solo quando salvi la nota">↩️ Nota di credito</a>{/if}
		</div>
		{#if data.noteCredito.length}<p class="osub" style="margin-top:6px">↩️ Stornata {stornato >= Number(inv.amount_gross) - 0.005 ? 'per intero' : `per ${money(stornato)} su ${money(Number(inv.amount_gross))}`} con {#each data.noteCredito as n, i (n.id)}{i ? ', ' : ''}<a class="link" href="/dashboard/fatturazione/note-di-credito/{n.id}">{n.number}</a> del {dmy(n.issued_at)} ({money(n.amount_gross)}){/each}.</p>{/if}
	</div>
	{#if !data.locked && !editing}<form method="POST" action="?/delete" use:enhance onsubmit={(ev) => { if (!confirm(`Eliminare la fattura ${inv.number}? I DDT collegati tornano da fatturare.`)) ev.preventDefault(); }}><button class="link-btn" type="submit" style="color:#b3261e">🗑️ Elimina fattura</button></form>{/if}
</div>

{#if editing}
	<form method="POST" action="?/save" class="editor" use:enhance={() => { saving = true; return async ({ update }) => { saving = false; await update({ reset: false }); }; }}>
		<input type="hidden" name="payload" value={JSON.stringify(e)} />
		<div class="grid3" style="grid-template-columns:1.2fr 1fr">
			<div class="dcard">
				<h3>👤 Intestatario</h3>
				<div class="dform dform--1">
					<label>Ragione sociale / azienda<input bind:value={e.billing.company} /></label>
					<div class="row2"><label>Nome<input bind:value={e.billing.first_name} /></label><label>Cognome<input bind:value={e.billing.last_name} /></label></div>
					<label>Indirizzo<input bind:value={e.billing.street} /></label>
					<div class="row3"><label>Comune<input bind:value={e.billing.city} /></label><label>CAP<input bind:value={e.billing.zip} /></label><label>Prov.<input bind:value={e.billing.province} maxlength="2" /></label></div>
					<label>Paese<select bind:value={e.billing.country}>{#each Object.entries(COUNTRIES) as [k, v] (k)}<option value={k}>{v.flag} {v.name}</option>{/each}</select></label>
					<div class="row2"><label>Partita IVA<input bind:value={e.billing.vat} /></label><label>Codice fiscale<input bind:value={e.billing.fiscal_code} /></label></div>
					<div class="row2"><label>Codice SDI<input bind:value={e.billing.sdi} maxlength="7" /></label><label>PEC<input bind:value={e.billing.pec} type="email" /></label></div>
					<label>Email<input bind:value={e.email} type="email" /></label>
				</div>
			</div>
			<div class="dcard">
				<h3>📄 Documento</h3>
				<div class="dform dform--1">
					<label>Data fattura<input type="date" bind:value={e.issued_at} /></label>
					<div class="sumrow"><span>Numero</span><b>{inv.number}</b></div>
					{#if ddtNumbers.length}<div class="sumrow"><span>DDT collegati</span><b>{ddtNumbers.join(', ')}</b></div>{/if}
					{#if inv.order_numbers?.length}<div class="sumrow"><span>Ordini</span><b>{inv.order_numbers.join(', ')}</b></div>{/if}
					<label>Nota visibile in fattura<textarea bind:value={e.notes} rows="3" placeholder="Es. Vs. ordine n. 4500123456 del 12/11/2026"></textarea>
						<small class="osub">Il cliente la legge sul PDF, sulla pagina della fattura e nella fattura elettronica (campo Causale). Serve per il numero d'ordine del cliente o altri riferimenti che ti chiedono. Una riga per riferimento.</small></label>
				</div>
			</div>
		</div>
		<div class="dcard" style="overflow-x:auto">
			<h3>📦 Righe</h3>
			<table class="dtable">
				<thead><tr><th>Codice</th><th>Descrizione</th><th>DDT</th><th>Q.tà</th><th>Prezzo unit.</th><th style="text-align:right">Imponibile</th><th></th></tr></thead>
				<tbody>
					{#each e.lines as l, i (i)}
						<tr>
							<td><input type="text" bind:value={l.code} maxlength="12" style="max-width:90px;text-transform:uppercase" placeholder="STK" /></td>
							<td><input type="text" bind:value={l.description} /></td>
							<td><span class="osub">{l.ddt ?? '—'}</span></td>
							<td><input type="number" min="1" bind:value={l.qty} style="max-width:100px" /></td>
							<td><input type="number" min="0" step="0.0001" bind:value={l.unit_net} style="max-width:120px" /></td>
							<td style="text-align:right"><b>{money(Number(l.qty || 0) * Number(l.unit_net || 0))}</b></td>
							<td><button type="button" class="ibtn" onclick={() => (e.lines = e.lines.filter((_, k) => k !== i))}>🗑️</button></td>
						</tr>
					{/each}
				</tbody>
			</table>
			<button type="button" class="btn btn--ghost btn--xs" style="margin-top:10px" onclick={() => (e.lines = [...e.lines, { description: '', qty: 1, unit_net: 0 }])}>+ Aggiungi riga</button>
		</div>
		<div class="dcard">
			<h3>🧾 Riepilogo</h3>
			<div class="riepilogo">
				<div>
					<div class="h4" style="margin-top:0">Scadenze di pagamento</div>
					<div class="terms">
						{#each e.terms as t, i (i)}
							<div class="term-row">
								<label>Metodo di pagamento<select value={t.method} onchange={(ev) => setMethod(i, (ev.currentTarget as HTMLSelectElement).value)}>{#if !data.methods.some((m) => m.name === t.method)}<option value={t.method}>{paymentLabel(t.method)}</option>{/if}{#each data.methods as m (m.id)}<option value={m.name}>{m.name}</option>{/each}</select></label>
								<label>Scadenza<input type="date" bind:value={t.due} /></label>
								<label>Importo €<input type="number" step="0.01" bind:value={t.amount} /></label>
								<button type="button" class="ibtn" onclick={() => (e.terms = e.terms.filter((_, k) => k !== i))}>🗑️</button>
							</div>
						{/each}
					</div>
					<button type="button" class="btn btn--ghost btn--xs" style="margin-top:10px" onclick={() => (e.terms = [...e.terms, { method: data.methods[0]?.name ?? 'Bonifico', due: e.issued_at, amount: r2(gross - e.terms.reduce((s, t) => s + Number(t.amount || 0), 0)), xml_code: data.methods[0]?.xml_code ?? 'MP05' }])}>＋ Suddividi pagamento</button>
					<span class="note" style="margin-left:10px">Rate: {money(e.terms.reduce((s, t) => s + Number(t.amount || 0), 0))} su {money(gross)}</span>
				</div>
				<div class="tot-box">
					<div class="sumrow"><span>Imponibile</span><b>{money(sub)}</b></div>
					<div class="sumrow"><span>{ivaLabel}</span><b>{money(vat)}</b></div>
					<div class="sumrow sumrow--tot"><span>{totLabel}</span><b>{money(gross)}</b></div>
				</div>
			</div>
		</div>
		<div class="editor-actions">
			<button type="button" class="btn btn--ghost btn--xs" onclick={() => (editing = false)}>Annulla</button>
			<button class="btn btn--green" type="submit" disabled={saving}>{saving ? 'Salvataggio…' : '💾 Salva fattura e rigenera PDF'}</button>
		</div>
	</form>
{:else}
	<div class="grid3" style="grid-template-columns:1fr 1fr">
		<div class="dcard">
			<h3>👤 Intestatario</h3>
			<p class="small"><b>{who}</b><br />{[b.street, b.street2].filter(Boolean).join(', ')}<br />{[b.zip, b.city, b.province ? `(${b.province})` : ''].filter(Boolean).join(' ')}<br />{COUNTRIES[b.country]?.name ?? b.country ?? 'Italia'}<br />{#if b.vat}P.IVA {b.vat}<br />{/if}{#if b.fiscal_code}C.F. {b.fiscal_code}<br />{/if}{#if b.sdi}SDI {b.sdi}<br />{/if}{#if b.pec}PEC {b.pec}<br />{/if}{inv.email ?? ''}</p>
		</div>
		<div class="dcard">
			<h3>📄 Documento</h3>
			<div class="sumrow"><span>Numero · data</span><b>{inv.number} · {dmy(inv.issued_at)}</b></div>
			<div class="sumrow"><span>DDT collegati</span><b>{#if data.ddts.length}{#each data.ddts as d (d.id)}<a class="link" href="/dashboard/fatturazione/ddt/{d.id}/pdf" target="_blank">{d.number}</a> del {dmy(d.issued_at)}{' '}{/each}{:else if ddtNumbers.length}{ddtNumbers.join(', ')}{:else}—{/if}</b></div>
			{#if inv.order_numbers?.length}<div class="sumrow"><span>Ordini</span><b>{#if inv.checkout_group}<a class="link" href="/dashboard/fatturazione/ordini/{inv.checkout_group}">{inv.order_numbers.join(', ')}</a>{:else}{inv.order_numbers.join(', ')}{/if}</b></div>{/if}
			<div class="sumrow"><span>Pagamento</span><b>{#if paymentIcon(inv.payment_method)}<img src={paymentIcon(inv.payment_method)} alt="" style="height:16px;vertical-align:middle;margin-right:6px" />{/if}{paymentLabel(inv.payment_method)}{#if inv.paid_at} · pagata{/if}</b></div>
			{#if inv.sent_at}<div class="sumrow"><span>Inviata al cliente</span><b>{fmtAgo(inv.sent_at)}{#if inv.sender_name} da {inv.sender_name}{/if} · 👁 {inv.opened_count ? `aperta ${inv.opened_count}×, ${fmtAgo(inv.opened_at)}` : 'mai aperta'}{#if inv.pdf_downloaded_at} · 📄 PDF scaricato{/if}</b></div>{/if}
			{#if inv.notes}<h4 class="h4">Nota visibile in fattura</h4><p class="small" style="white-space:pre-line">{inv.notes}</p>{/if}
		</div>
	</div>
	<div class="dcard" style="overflow-x:auto">
		<h3>📦 Righe</h3>
		<table class="dtable">
			<thead><tr><th>Codice</th><th>Descrizione</th><th>DDT</th><th>Q.tà</th><th>Prezzo unit.</th><th style="text-align:right">Imponibile</th></tr></thead>
			<tbody>
				{#each inv.lines ?? [] as l, i (i)}<tr><td><b>{l.code ?? ''}</b></td><td>{l.description}</td><td class="osub">{l.ddt ?? '—'}</td><td>{Number(l.qty).toLocaleString('it-IT')}</td><td>{moneyUnit(Number(l.unit_net))}</td><td style="text-align:right"><b>{money(Number(l.total_net))}</b></td></tr>{/each}
				{#if Number(inv.express_net) > 0}<tr><td>Produzione express (+30%)</td><td></td><td>1</td><td>{money(Number(inv.express_net))}</td><td style="text-align:right"><b>{money(Number(inv.express_net))}</b></td></tr>{/if}
			</tbody>
		</table>
	</div>
	<div class="dcard">
		<h3>🧾 Riepilogo</h3>
		<div class="riepilogo">
			<div>
				<div class="h4" style="margin-top:0">Scadenze di pagamento</div>
				{#if data.payments.length}
					<table class="dtable"><thead><tr><th>Metodo di pagamento</th><th>Scadenza</th><th style="text-align:right">Importo</th><th>Stato</th></tr></thead>
						<tbody>{#each data.payments as p (p.id)}{@const ps = PAYMENT_STATUS[p.status]}<tr><td>{paymentLabel(p.method)}{#if !p.payable} <span class="pr-chip" title="Addebito alla scadenza, niente bottone di pagamento">ricevuta</span>{:else} <span class="pr-chip" title="Il cliente puo' pagare online o con bonifico">pagabile online</span>{/if}</td><td>{dmy(p.due)}</td><td style="text-align:right"><b>{money(Number(p.amount))}</b></td><td><span class="pill" style="background:{ps.soft};color:{ps.color}">{ps.label}</span>{#if p.status === 'pagato'}<div class="osub">{fmtWhen(p.paid_at)}{#if p.provider_ref} · {p.provider_ref}{/if}</div><form method="POST" action="?/pagamento" use:enhance style="margin-top:4px"><input type="hidden" name="seq" value={p.seq} /><input type="hidden" name="stato" value="da_pagare" /><button class="link-btn" type="submit" style="font-size:12px">annulla</button></form>{:else}<form method="POST" action="?/pagamento" use:enhance class="pr-block" style="margin-top:4px"><input type="hidden" name="seq" value={p.seq} /><input type="hidden" name="stato" value="pagato" /><input name="rif" placeholder="rif. (facoltativo)" style="min-width:130px;font-size:12px" /><button class="btn btn--green btn--xs" type="submit">✓ Segna pagato</button></form>{/if}</td></tr>{/each}</tbody></table>
					{#if due > 0}<p class="osub" style="margin-top:8px">Da incassare online o con bonifico: <b>{money(due)}</b>.</p>{/if}
				{:else if inv.payment_terms?.length}
					<table class="dtable"><thead><tr><th>Metodo di pagamento</th><th>Scadenza</th><th style="text-align:right">Importo</th></tr></thead><tbody>{#each inv.payment_terms as t, i (i)}<tr><td>{paymentLabel(t.method)}</td><td>{dmy(t.due)}</td><td style="text-align:right"><b>{money(Number(t.amount))}</b></td></tr>{/each}</tbody></table>
				{:else}<p class="small">{paymentLabel(inv.payment_method)}</p>{/if}
			</div>
			<div class="tot-box">
				<div class="sumrow"><span>Imponibile</span><b>{money(imponibile)}</b></div>
				<div class="sumrow"><span>{ivaLabel}</span><b>{money(Number(inv.vat_amount))}</b></div>
				<div class="sumrow sumrow--tot"><span>{totLabel}</span><b>{money(Number(inv.amount_gross))}</b></div>
			</div>
		</div>
	</div>
	{#if data.messages.length || inv.sent_at}
		<div class="dcard">
			<h3>💬 Dalla pagina della fattura <span class="note">domande del cliente</span></h3>
			{#if data.messages.length === 0}<p class="osub">Nessun messaggio finora.</p>{/if}
			<div class="hd-thread" style="margin-bottom:12px">
				{#each data.messages as m (m.id)}
					<div class="hd-msg hd-msg--{m.direction}"><div class="hd-msg__head"><b>{m.direction === 'in' ? (m.author ?? 'Cliente') : `${m.author ?? 'Stickerprint'} · risposta`}</b><span class="osub">{fmtWhen(m.created_at)} · {fmtAgo(m.created_at)}</span></div><div class="hd-msg__body">{m.body}</div></div>
				{/each}
			</div>
			<form method="POST" action="?/rispondi" use:enhance class="pr-block"><input name="body" placeholder="Rispondi al cliente: riceve un'email con il link alla fattura…" required style="flex:1" /><button class="btn btn--blue btn--xs" type="submit">✉ Rispondi</button></form>
		</div>
	{/if}
{/if}

{#if sendOpen}
	<div class="dmodal-bg" role="presentation" onclick={(ev) => { if (ev.target === ev.currentTarget) sendOpen = false; }}>
		<form class="dmodal dmodal--lg qt-send" method="POST" action="?/invia" use:enhance={() => { sending = true; return async ({ update }) => { await update({ reset: false }); sending = false; }; }}>
			<h3>✉ Invia la fattura {inv.number}</h3>
			<p class="osub" style="margin:-6px 0 4px">Il cliente riceve solo questa email con il bottone "Apri la fattura": dettaglio, PDF e pagamento sono sulla pagina. Bonifici → può pagare subito con carta; ricevute bancarie → solo scadenza e importo.</p>
			{#if (form as { sendError?: boolean } | null)?.sendError}<p class="error">{form?.error}</p>{/if}
			<div class="qt-send__grid">
				<div class="qt-send__form">
					<label class="osub">A <input name="to" type="email" bind:value={to} required /></label>
					<label class="osub">Copia a (facoltativo) <input name="cc" bind:value={cc} placeholder="amministrazione@azienda.it" /></label>
					<label class="osub">Oggetto <input name="subject" bind:value={subject} required /></label>
					{#if linguaCliente !== 'it'}<span class="osub" style="padding:8px 10px;background:#eef4ff;border-radius:8px;color:#1d3a8a">🌍 Questo cliente riceve email e documenti in <b>{NOME_LINGUA[linguaCliente]}</b>: il testo proposto è già in {NOME_LINGUA[linguaCliente]}. Se lo cambi, scrivilo nella sua lingua.</span>{/if}
					<label class="osub">Testo <textarea name="message" bind:value={message} rows="11" required></textarea></label>
					<span class="osub">Firma: <b>Stickerprint-Staff</b>, sempre. Scrivi al plurale e non mettere il tuo nome nel testo.</span>
				</div>
				<div class="qt-send__preview">
					<div class="qt-mail">
						<div class="qt-mail__head">STICKERPRINT</div>
						<div class="qt-mail__body">
							<div class="qt-mail__subject">{subject || '…'}</div>
							<h4>La tua fattura {inv.number} <u>pronta</u> 🧾</h4>
							{#each previewLines as l, i (i)}<p>{l || '\u00a0'}</p>{/each}
							{#if due > 0}<p style="background:#fef6db;padding:10px 12px;border-radius:8px"><b>Da pagare: {money(due)}</b>. Nella pagina della fattura puoi pagare subito con carta o vedere i dati per il bonifico.</p>{/if}
							<p class="qt-mail__sig">Stickerprint-Staff · per qualsiasi cosa rispondi pure a questa email.</p>
							<span class="qt-mail__btn">APRI LA FATTURA</span>
						</div>
					</div>
				</div>
			</div>
			<div class="toolbar" style="justify-content:flex-end;gap:8px">
				<button class="btn btn--ghost btn--xs" type="button" onclick={() => (sendOpen = false)}>Annulla</button>
				<button class="btn btn--blue" type="submit" disabled={sending || !to || !subject.trim() || !message.trim()}>{sending ? 'Invio…' : '✉ Invia adesso'}</button>
			</div>
		</form>
	</div>
{/if}
