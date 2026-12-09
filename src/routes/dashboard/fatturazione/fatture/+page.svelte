<script lang="ts">
	import { money, dmy, monthKey, MONTHS } from '$lib/dashboard/orders';
	import MonthBar from '$lib/components/dashboard/MonthBar.svelte';
	import { paymentIcon, paymentLabel } from '$lib/dashboard/payments';
	import { invalidateAll } from '$app/navigation';
	import { enhance } from '$app/forms';
	let { data, form } = $props();
	/* retrodatare e rinumerare (lavoro di fine mese): prima il piano, poi la conferma */
	const retro = $derived(form?.retro as { error?: string; numeri?: string; data?: string; piano?: { data: string; impronta: string; righe: Retro[] }; fatto?: { righe: Retro[]; pdf: { fatti: number; falliti: string[] } }; pdf?: { fatti: number; falliti: string[] } } | undefined);
	interface Retro { id: string; da: string; a: string; dataDa: string; dataA: string; scelta: boolean; chi: string; registrato: boolean; note: { number: string }[] }
	let retroAttesa = $state(false);
	/* ultimo giorno del mese scorso: la data che serve quasi sempre */
	const fineMeseScorso = (() => { const d = new Date(); d.setDate(0); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
	const attesa = () => { retroAttesa = true; return async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => { await update({ reset: false }); retroAttesa = false; }; };
	let selected = $state<Set<string>>(new Set());
	const ddtsOf = (inv: { ddt_numbers: string[] | null; ddt_number: string | null }) => inv.ddt_numbers?.length ? inv.ddt_numbers : inv.ddt_number ? [inv.ddt_number] : [];
	let search = $state('');
	/* e-commerce (pagate su Stripe/PayPal) o manuali (da DDT e ordini manuali, con scadenze) */
	let canale = $state<'tutte' | 'ecommerce' | 'manuali'>('tutte');
	const manuale = (i: { ddt_numbers: string[] | null; ddt_number: string | null; payment_method: string | null }) => ddtsOf(i).length > 0 || !['stripe', 'paypal'].includes((i.payment_method ?? '').toLowerCase());
	/* come negli ordini: si parte dal mese in corso, elenco e totali parlano di quel mese */
	let month = $state<string | null>(data.year === new Date().getFullYear() ? String(new Date().getMonth()) : null);
	/* con del testo nella ricerca si cerca in tutto l'anno: il mese scelto non conta (Mattia, 24/11/2026) */
	const cerca = $derived(search.trim());
	const mese = $derived(cerca ? null : month);
	const meseLabel = $derived(mese === null ? `tutto il ${data.year}` : mese === 'prev' ? `prima del ${data.year}` : mese === 'next' ? `dopo il ${data.year}` : `${MONTHS[+mese]} ${data.year}`);
	const list = $derived(data.invoices.filter((i) => { if (mese !== null && monthKey(i.issued_at, data.year) !== mese) return false; if (canale === 'manuali' && !manuale(i)) return false; if (canale === 'ecommerce' && manuale(i)) return false; const q = search.trim().toLowerCase(); if (!q) return true; const b = i.billing ?? {}; return `${i.number} ${b.company ?? ''} ${b.first_name ?? ''} ${b.last_name ?? ''} ${i.email ?? ''} ${b.vat ?? ''}`.toLowerCase().includes(q); }));
	function toggle(id: string) { const s = new Set(selected); s.has(id) ? s.delete(id) : s.add(id); selected = s; }
	/* distinta per la banca: solo le fatture manuali tra quelle selezionate */
	const selManuali = $derived([...selected].filter((id) => { const i = data.invoices.find((x) => x.id === id); return i && manuale(i); }));
	function distinta() { window.open(`/dashboard/fatturazione/fatture/distinta?ids=${selManuali.join(',')}`, '_blank'); }
	function genXml() { window.open(`/dashboard/fatturazione/fatture/xml?ids=${[...selected].join(',')}`, '_blank'); setTimeout(() => { selected = new Set(); invalidateAll(); }, 1500); }
	const tot = $derived(list.reduce((s, i) => s + Number(i.amount_gross), 0));
	/* imponibile di una fattura: lo stesso della colonna «Imponibile». Anche gli importi mese per mese della barra sono IVA esclusa (Mattia, 7/12/2026) */
	const imponibile = (i: { subtotal_net: number; discount_net: number; express_net: number }) => Number(i.subtotal_net) - Number(i.discount_net) + Number(i.express_net);
	const net = $derived(list.reduce((s, i) => s + imponibile(i), 0));
</script>

<svelte:head><title>Fatture {data.year} | Dashboard</title></svelte:head>

<div class="toolbar" style="justify-content:space-between">
	<div><h1>Fatture {data.year}</h1><p class="lead">Generate in automatico dagli ordini e-commerce; per gli ordini manuali nascono dai DDT. Apri una fattura per vederla o modificarla (finché non è stato generato l'XML).</p></div>
	<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
		<div class="year-bar">{#each data.years as y (y)}<a href="?anno={y}" class:is-active={y === data.year}>{y}</a>{/each}</div>
		<button type="button" class="btn btn--ghost" disabled={selManuali.length === 0} onclick={distinta} title="PDF con intestatario, P.IVA, importo e scadenza delle fatture manuali selezionate, da stampare per la banca">🏦 Distinta per la banca ({selManuali.length})</button>
		<button type="button" class="btn btn--green" disabled={selected.size === 0} onclick={genXml}>📤 Genera XML fatture elettroniche ({selected.size})</button>
	</div>
</div>
{#if data.admin}
	<details class="dcard" style="margin-bottom:14px" open={!!retro}>
		<summary style="cursor:pointer;font-weight:600">🗓 Retrodata e rinumera <span class="osub" style="font-weight:400">· fatture create a inizio mese da datare alla fine del mese prima</span></summary>
		<p class="osub" style="margin:10px 0">Le fatture indicate prendono la data scelta e i numeri subito dopo l'ultima fattura con quella data. Quelle emesse dopo scalano in avanti. Cambiano anche i PDF e l'area personale dei clienti. Non si tocca nessuna fattura con l'XML già generato. Ai clienti non parte nessun avviso.</p>
		<form method="POST" action="?/retrodata" use:enhance={attesa} style="display:flex;gap:10px;align-items:end;flex-wrap:wrap">
			<label>Fatture da retrodatare<br /><input type="text" name="numeri" placeholder="586-589" value={retro?.numeri ?? ''} required style="width:220px" /></label>
			<label>Nuova data<br /><input type="date" name="data" value={retro?.data ?? fineMeseScorso} required /></label>
			<button type="submit" class="btn btn--ghost" disabled={retroAttesa}>{retroAttesa ? 'Un momento…' : 'Mostra cosa cambia'}</button>
		</form>
		{#if retro?.error}<p style="color:#b91c1c;margin-top:10px"><b>{retro.error}</b></p>{/if}
		{#if retro?.piano}
			{@const p = retro.piano}
			{@const scelte = p.righe.filter((r) => r.scelta)}
			{@const altre = p.righe.filter((r) => !r.scelta)}
			<div style="margin-top:12px">
				<p><b>{scelte.length} {scelte.length === 1 ? 'fattura retrodatata' : 'fatture retrodatate'} al {dmy(p.data)}</b>{#if altre.length}, <b>{altre.length}</b> che {altre.length === 1 ? 'scala' : 'scalano'} di numero (da {altre[0].da} → {altre[0].a} a {altre[altre.length - 1].da} → {altre[altre.length - 1].a}){/if}.</p>
				<div style="max-height:320px;overflow:auto;border:1px solid var(--line, #e5e7eb);border-radius:8px">
					<table class="dtable">
						<thead><tr><th>Numero di adesso</th><th>Numero nuovo</th><th>Data</th><th>Intestatario</th><th></th></tr></thead>
						<tbody>
							{#each p.righe as r (r.id)}
								<tr style={r.scelta ? 'background:#fef9c3' : ''}><td>{r.da}</td><td><b>{r.a}</b></td><td>{#if r.dataDa !== r.dataA}{dmy(r.dataDa)} → <b>{dmy(r.dataA)}</b>{:else}{dmy(r.dataA)}{/if}</td><td>{r.chi}</td><td class="osub">{r.registrato ? 'area personale' : ''}{#if r.note.length}{' '}· nota di credito {r.note.map((n) => n.number).join(', ')}{/if}</td></tr>
							{/each}
						</tbody>
					</table>
				</div>
				<form method="POST" action="?/retrodata" use:enhance={attesa} style="margin-top:12px">
					<input type="hidden" name="numeri" value={retro.numeri} /><input type="hidden" name="data" value={retro.data} /><input type="hidden" name="conferma" value="1" /><input type="hidden" name="impronta" value={p.impronta} />
					<button type="submit" class="btn btn--green" disabled={retroAttesa}>{retroAttesa ? 'Sto rinumerando…' : `Conferma: rinumera ${p.righe.length} fatture`}</button>
				</form>
			</div>
		{/if}
		{#if retro?.fatto}
			<p style="color:#15803d;margin-top:10px"><b>Fatto: {retro.fatto.righe.length} fatture aggiornate, {retro.fatto.pdf.fatti} PDF rigenerati.</b></p>
			{#if retro.fatto.pdf.falliti.length}
				<p style="color:#b91c1c">PDF non rigenerati: {retro.fatto.pdf.falliti.join(', ')}.</p>
				<form method="POST" action="?/rigeneraPdf" use:enhance={attesa}><input type="hidden" name="ids" value={retro.fatto.righe.map((r) => r.id).join(',')} /><button type="submit" class="btn btn--ghost" disabled={retroAttesa}>Riprova i PDF</button></form>
			{/if}
		{/if}
		{#if retro?.pdf}<p style="margin-top:10px">PDF rigenerati: <b>{retro.pdf.fatti}</b>{#if retro.pdf.falliti.length}, non riusciti: {retro.pdf.falliti.join(', ')}{/if}.</p>{/if}
	</details>
{/if}
<MonthBar bind:month year={data.year} items={data.invoices} dateOf={(i: { issued_at: string }) => i.issued_at} amountOf={imponibile} unit="fatt." />
{#if cerca}<p class="stats5-rif">Ricerca di <b>«{cerca}»</b> in <b>tutto il {data.year}</b>, tutti i mesi insieme: elenco e totali qui sotto sono delle fatture trovate.</p>
{:else}<p class="stats5-rif">Stai guardando <b>{meseLabel}</b>: elenco e totali qui sotto sono solo di {meseLabel}. Gli importi dei mesi qui sopra sono <b>IVA esclusa</b>.</p>{/if}
<div class="dcard filters" style="grid-template-columns:1fr auto">
	<input type="text" placeholder="Cerca numero, intestatario, email o P.IVA…" bind:value={search} />
	<div class="year-bar" role="group" aria-label="Tipo di fattura">{#each [['tutte', 'Tutte'], ['ecommerce', '🛒 E-commerce'], ['manuali', '✏️ Manuali']] as [k, l] (k)}<a href="?" class:is-active={canale === k} onclick={(e) => { e.preventDefault(); canale = k as typeof canale; selected = new Set(); }}>{l}</a>{/each}</div>
</div>

<div class="dcard" style="padding:0;overflow-x:auto">
	<table class="dtable">
		<thead><tr><th><input type="checkbox" checked={selected.size > 0 && selected.size === list.length} onchange={() => (selected = selected.size === list.length ? new Set() : new Set(list.map((i) => i.id)))} /></th><th>Numero</th><th>Data</th><th>Intestatario</th><th>Imponibile</th><th>IVA</th><th style="text-align:right">Totale</th><th>Pagamento</th><th></th></tr></thead>
		<tbody>
			{#each list as inv (inv.id)}
				{@const b = inv.billing ?? {}}
				<tr>
					<td><input type="checkbox" checked={selected.has(inv.id)} onchange={() => toggle(inv.id)} /></td>
					<td><a class="oid" href="/dashboard/fatturazione/fatture/{inv.id}">{inv.number}</a>{#if ddtsOf(inv).length}<div class="osub">DDT {ddtsOf(inv).join(', ')}</div>{/if}{#if inv.xml_generated_at}<div class="osub" style="color:#15803d">🔒 XML generato il {dmy(inv.xml_generated_at)}</div>{/if}</td>
					<td>{dmy(inv.issued_at)}</td>
					<td><b>{b.company || `${b.first_name ?? ''} ${b.last_name ?? ''}`}</b><div class="osub">{inv.email}{#if b.vat} · P.IVA {b.vat}{/if}</div></td>
					<td>{money(imponibile(inv))}</td>
					<td>{money(Number(inv.vat_amount))}</td>
					<td style="text-align:right"><b>{money(Number(inv.amount_gross))}</b></td>
					<td>{#if paymentIcon(inv.payment_method)}<img src={paymentIcon(inv.payment_method)} alt={paymentLabel(inv.payment_method)} title={paymentLabel(inv.payment_method)} style="height:16px;vertical-align:middle" />{:else}{paymentLabel(inv.payment_method)}{/if}{#if inv.payment_terms?.length > 1}<div class="osub">{inv.payment_terms.length} rate</div>{/if}{#if inv.sent_at}<div class="osub">✉️ inviata</div>{/if}</td>
					<td style="white-space:nowrap"><a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/fatture/{inv.id}">{inv.xml_generated_at ? '👁 Apri' : '✏️ Apri'}</a> {#if inv.pdf}<a class="btn btn--ghost btn--xs" href={inv.pdf} target="_blank" rel="noopener">⬇ PDF</a>{/if}</td>
				</tr>
			{:else}
				<tr><td colspan="9" style="text-align:center;color:var(--muted);padding:30px">Nessuna fattura {cerca ? `con «${cerca}» nel ${data.year}` : `in ${meseLabel}`}.</td></tr>
			{/each}
		</tbody>
		{#if list.length}<tfoot><tr><td colspan="4"><b>Totale {cerca ? `delle ${list.length} trovate` : meseLabel}</b></td><td><b>{money(net)}</b></td><td></td><td style="text-align:right"><b>{money(tot)}</b></td><td colspan="2"></td></tr></tfoot>{/if}
	</table>
</div>
