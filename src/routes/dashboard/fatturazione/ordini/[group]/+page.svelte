<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import OrderEditor from '$lib/components/dashboard/OrderEditor.svelte';
	import { ORDER_STATUS, statiPerTendina, PROD_STAGES, CATS, COUNTRIES, money, moneyUnit, dmy, itemMeta, thumbOf, DEVICE_ICON, CHANNEL_ICON } from '$lib/dashboard/orders';
	/* solo gli stati che si scelgono a mano: spedito e in consegna arrivano da Qapla, un ordine annullato si elimina */
	const statusOptions = (cur: string) => statiPerTendina(cur);
	import { draftFromGroup } from '$lib/dashboard/orderDraft';
	import { studioOrderHref } from '$lib/studio/products';
	import { paymentLabel, paymentIcon } from '$lib/dashboard/payments';
	let { data, form } = $props();
	const g = $derived(data.group);
	let editing = $state(false);
	/* integrazione di pagamento: modifica delle righe → ricalcolo → richiesta al cliente */
	let integ = $state(false);
	let integRows = $state<Record<string, { width_mm: number | null; height_mm: number | null; materiale: string; finitura: string; qty: number }>>({});
	let integAmount = $state('');
	let integReason = $state('');
	let integBusy = $state(false);
	const MATERIALI = ['bianco', 'super', 'trasparente', 'olografico', 'glitterato', 'argento', 'oro'];
	const FINITURE = ['nessuna', 'lucida', 'opaca', 'uv-lucida', 'uv-opaca'];
	function openInteg() { integRows = Object.fromEntries(g.items.map((i) => [i.id, { width_mm: i.width_mm, height_mm: i.height_mm, materiale: i.materiale ?? 'bianco', finitura: i.finitura ?? 'nessuna', qty: i.qty }])); integAmount = ''; integReason = ''; integ = true; }
	const integChanges = $derived(JSON.stringify(g.items.map((i) => ({ order_id: i.id, ...integRows[i.id] })).filter((c) => c.qty)));
	const integOpen = $derived(data.payments.find((p) => p.kind === 'integrazione' && p.status === 'da_pagare'));
	const st = (s: string) => ORDER_STATUS[s] ?? { label: s, color: '#6b7280', soft: '#eceef3' };
	const addr = (a: Record<string, string> | null) => a ? [a.company, [a.first_name, a.last_name].filter(Boolean).join(' '), [a.street, a.street2].filter(Boolean).join(', '), [a.zip, a.city, a.province ? `(${a.province})` : ''].filter(Boolean).join(' '), COUNTRIES[a.country]?.name ?? a.country].filter(Boolean) : [];
	const first = $derived(g.items[0]);
	/* "Inizia produzione": ordine non ancora in coda (manuale appena creato, in attesa dell'anticipo, o del vecchio flusso) */
	const canStart = $derived(!data.rimborso.chiuso && ['attesa_pagamento', 'in_attesa', 'attesa_file', 'attesa_prova', 'modifiche_richieste', 'approvazione'].includes(g.status) || (g.status === 'in_produzione' && !first.prod_stage));
	const vat = $derived(g.gross - g.net);
	const terms = $derived(first.payment_terms ?? []);
	// dopo un salvataggio dall'editor si torna alla vista
	$effect(() => { if (form?.saved) { editing = false; invalidateAll(); } });

	/* conferma d'ordine: popup dell'email (si scrive prima di inviare), scadenze, conversazione */
	import { PAYMENT_STATUS, defaultConfirmEmail, upfrontDue } from '$lib/dashboard/conferme';
	import { NOME_LINGUA, linguaOrdine } from '$lib/lingua-cliente';
	/* lingua in cui il cliente riceve email e documenti: il sito da cui ha ordinato o, per gli ordini inseriti da noi, il paese di fatturazione */
	const linguaCliente = $derived(linguaOrdine(data.group.items[0]).lang);
	/* rimborso: il denaro torna al cliente sul metodo con cui ha pagato (popup, solo amministratori) */
	import RimborsoPopup from '$lib/components/dashboard/RimborsoPopup.svelte';
	import { PROVIDER_LABEL, REFUND_STATUS } from '$lib/dashboard/note-credito';
	let rimborsoOpen = $state(false);
	const rimborsato = $derived(data.rimborso.rimborsi.filter((r) => r.status === 'eseguito' || r.status === 'in_attesa').reduce((t, r) => t + Number(r.amount), 0));
	import { fmtAgo, fmtWhen } from '$lib/dashboard/produzione';
	let sendOpen = $state(false);
	let to = $state(''); let cc = $state(''); let subject = $state(''); let message = $state(''); let sender = $state('');
	let sending = $state(false);
	const due = $derived(upfrontDue(data.payments));
	function openSend() {
		const def = defaultConfirmEmail(g, data.payments, data.sender);
		to = g.email; subject = data.conf.sent_subject ?? def.subject; message = data.conf.sent_message ?? def.body; sender = data.conf.sender_name ?? data.sender ?? '';
		sendOpen = true;
	}
	$effect(() => { if (data.openSend) openSend(); });
	$effect(() => { if (form?.sent) sendOpen = false; });
	const previewLines = $derived(message.split('\n'));

	/* «Genera DDT» (Mattia, 25/11/2026): facoltativo, solo sugli ordini inseriti a mano. Quantita' consegnate, colli e peso */
	let ddtOpen = $state(false);
	let ddtColli = $state(1);
	let ddtPeso = $state<number | null>(null);
	let ddtQty = $state<Record<string, number>>({});
	let ddtInvio = $state(false);
	const puoFareDdt = $derived(g.channel !== 'ecommerce' && g.status !== 'annullato' && !data.ddts.length);
	const ddtTotale = $derived(g.items.reduce((s, i) => s + Number(i.unit_net ?? Number(i.total_net) / i.qty) * Number(ddtQty[i.id] ?? i.qty), 0));
	function apriDdt() { ddtColli = first.parcels ?? 1; ddtPeso = first.weight_kg ?? null; ddtQty = Object.fromEntries(g.items.map((i) => [i.id, i.qty])); ddtOpen = true; }
	const ddtFatto = $derived((form as { ddtFatto?: { id: string; number: string } } | null)?.ddtFatto ?? null);
	$effect(() => { if (ddtFatto) ddtOpen = false; });
</script>

<svelte:head><title>Ordine {g.number} | Dashboard</title></svelte:head>

<p class="lead" style="margin:0"><a class="link" href="/dashboard/fatturazione/ordini">← Torna agli ordini</a></p>
{#if data.created}<p class="success">Ordine {data.created} creato.{#if data.mail} {data.mail}{/if}</p>{/if}
{#if form?.error && !(form as { sendError?: boolean }).sendError}<p class="error">{form.error}</p>{/if}
{#if form?.ok && form.message}<p class="success">{form.message}</p>{/if}
{#if ddtFatto}<p class="success">DDT {ddtFatto.number} creato: <a class="link" href="/dashboard/fatturazione/ddt/{ddtFatto.id}/pdf" target="_blank" rel="noopener">⬇ PDF</a> · <a class="link" href="/dashboard/produzione/spedizioni/etichette?ddt={ddtFatto.id}" target="_blank" rel="noopener">🏷️ etichette dei colli</a>. Per fatturarlo vai in <a class="link" href="/dashboard/fatturazione/ddt">Fatturazione → DDT</a>.</p>{/if}


{#if integOpen}
	<div class="dcard" style="border-color:#f59e0b;background:#fffbeb;margin-top:12px">
		<b>💶 Integrazione in attesa: {money(Number(integOpen.amount))}</b> · {integOpen.reason}
		<div class="osub" style="margin-top:4px">L'ordine è fermo (fasi bloccate) finché il cliente non paga dalla sua pagina. Appena paga: modifiche applicate, fattura emessa e inviata, produzione ripartita.</div>
		<form method="POST" action="?/integrazioneAnnulla" use:enhance style="margin-top:8px"><button class="btn btn--ghost btn--xs" type="submit">Annulla richiesta (l'ordine riparte com'era)</button></form>
	</div>
{/if}

{#if integ}
	<div class="dmodal-bg"><div class="dmodal dmodal--lg">
		<h3>💶 Integrazione di pagamento · {g.number}</h3>
		<p class="note">Cambia misura, materiale, finitura o quantità: il listino ricalcola e ti mostra la differenza rispetto a quanto il cliente ha già pagato. Poi invii la richiesta: lui paga dalla sua pagina ordine (carta o PayPal).</p>
		<div class="tscroll"><table class="dtable">
			<thead><tr><th>Articolo</th><th>Larg. mm</th><th>Alt. mm</th><th>Materiale</th><th>Finitura</th><th>Q.tà</th><th style="text-align:right">Pagato</th></tr></thead>
			<tbody>{#each g.items as it (it.id)}{#if integRows[it.id]}<tr>
				<td><b>{it.product_name}</b><div class="osub">{it.forma}</div></td>
				<td><input class="sel-sm" type="number" step="0.5" min="5" style="width:80px" bind:value={integRows[it.id].width_mm} /></td>
				<td><input class="sel-sm" type="number" step="0.5" min="5" style="width:80px" bind:value={integRows[it.id].height_mm} /></td>
				<td><select class="sel-sm" bind:value={integRows[it.id].materiale}>{#each MATERIALI as m (m)}<option value={m}>{m}</option>{/each}</select></td>
				<td><select class="sel-sm" bind:value={integRows[it.id].finitura}>{#each FINITURE as f (f)}<option value={f}>{f}</option>{/each}</select></td>
				<td><input class="sel-sm" type="number" min="1" style="width:90px" bind:value={integRows[it.id].qty} /></td>
				<td style="text-align:right">{money(Number(it.total_gross))}</td>
			</tr>{/if}{/each}</tbody>
		</table></div>
		<form method="POST" action="?/integrazionePreview" use:enhance={() => { integBusy = true; return async ({ update }) => { integBusy = false; await update({ reset: false }); }; }} style="margin-top:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
			<input type="hidden" name="changes" value={integChanges} />
			<button class="btn btn--blue btn--xs" type="submit" disabled={integBusy}>🧮 Calcola la differenza</button>
			{#if form?.preview}<span><b>Nuovo totale {money(form.preview.newGross)}</b> · già pagato {money(form.preview.paid)} → <b style="color:{form.preview.diff > 0 ? '#b45309' : '#15803d'}">differenza {money(form.preview.diff)}</b>{#if !form.preview.engine} <span class="osub">(proporzionale, nessun listino per questo prodotto)</span>{/if}</span>{/if}
		</form>
		{#if form?.preview}<ul class="osub" style="margin:8px 0 0 18px">{#each form.preview.changes as c (c.order_id)}<li>{c.label} · {money(c.total_gross)}</li>{/each}</ul>{/if}
		<form method="POST" action="?/integrazione" use:enhance={() => { integBusy = true; return async ({ update }) => { integBusy = false; await update(); integ = false; }; }} style="margin-top:14px;display:grid;gap:10px">
			<input type="hidden" name="changes" value={integChanges} />
			<div class="row3">
				<label>Importo da chiedere (€)<input name="amount" class="sel-sm" placeholder={form?.preview ? String(form.preview.diff.toFixed(2)) : 'dal ricalcolo'} bind:value={integAmount} /><small class="osub">vuoto = la differenza calcolata</small></label>
				<label style="grid-column:span 2">Motivo (lo legge il cliente)<input name="reason" class="sel-sm" placeholder="es. misura 100×100 mm invece di 70×70" bind:value={integReason} /></label>
			</div>
			<div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn btn--ghost btn--xs" onclick={() => (integ = false)}>Annulla</button><button class="btn btn--green" type="submit" disabled={integBusy || !form?.preview}>✉️ Invia la richiesta al cliente</button></div>
		</form>
	</div></div>
{/if}

{#if editing}
	<OrderEditor draft={draftFromGroup(g, data.methods)} methods={data.methods} codes={data.codes} contacts={data.contacts} supabase={data.supabase} mode="edit" {form} title="Modifica ordine {g.number}" oncancel={() => (editing = false)} />
{:else}
	<div class="ohead">
		<div class="ohead__title">
			<h1>Ordine {g.number}{#if g.discount > 0} <span class="disc-badge" title="Il cliente ha usato un codice sconto al checkout">🏷️ Codice sconto {g.discountCode ?? ''} · −{money(g.discount)}</span>{/if}</h1>
			<p class="lead">{dmy(g.created_at)} · {g.customer} · <span title={CHANNEL_ICON[g.channel]?.label}>{CHANNEL_ICON[g.channel]?.icon} {CHANNEL_ICON[g.channel]?.label}</span>{#if g.device} · {DEVICE_ICON[g.device]} da {g.device}{/if} · {COUNTRIES[g.country]?.flag ?? ''} {COUNTRIES[g.country]?.name ?? g.country}</p>
			{#if data.quote}<p class="lead" style="margin-top:4px">📄 Collegato al preventivo <a class="link" href="/dashboard/aziende/preventivi/{data.quote.id}">{data.quote.number}{#if data.quote.version > 1} rev. {data.quote.version}{/if}</a></p>{/if}
		</div>
		<!-- stato: lo porta avanti la produzione (reparti) e la pagina Spedizioni; da qui si cambia solo nei casi eccezionali -->
		{#if data.rimborso.chiuso}
		<!-- rimborsato per intero: lo stato non si cambia piu' (Mattia, 30/11/2026) -->
		<div class="ostate" style="background:#dc2626;color:#fff;border-color:#dc2626">
			<small>Stato attuale</small>
			<b>Rimborsato{#each data.rimborso.note as n (n.id)}{' '}<a href="/dashboard/fatturazione/note-di-credito/{n.id}" style="color:#fff">{n.number}</a>{/each}</b>
			<span style="font-size:12px;opacity:.9">Non più modificabile · prima del rimborso: {st(g.status).label}</span>
		</div>
		{:else}
		<div class="ostate" style="background:{st(g.status).soft};color:{st(g.status).color};border-color:{st(g.status).color}">
			<small>Stato attuale</small>
			<b>{st(g.status).label}{#if g.status === 'in_produzione' && first.prod_stage} · {PROD_STAGES[first.prod_stage] ?? first.prod_stage}{/if}</b>
			<details class="ostate__more">
				<summary>Cambia a mano</summary>
				<form method="POST" action="?/status" use:enhance class="ostate__form">
					<select name="status" value={g.status} class="sel-sm">{#each statusOptions(g.status) as k (k)}<option value={k}>{ORDER_STATUS[k]?.label ?? k}</option>{/each}</select>
					<input type="hidden" name="prod_stage" value={first.prod_stage ?? ''} />
					<button class="btn btn--ghost btn--xs" type="submit">Applica</button>
				</form>
			</details>
		</div>
		{/if}
	</div>
	<!-- tutti i comandi dell'ordine: solo qui, mai in fondo alla pagina -->
	<div class="obar">
		{#if canStart}<form method="POST" action="?/produzione" use:enhance><button class="btn btn--green btn--xs" type="submit" title="L'ordine va in produzione e compare subito nel reparto Stampa">▶ Metti in stampa</button></form>{/if}
		<button type="button" class="btn btn--blue btn--xs" onclick={openSend} disabled={!g.email} title={g.email ? '' : 'L’ordine non ha un’email'}>✉️ {data.conf.sent_at ? 'Reinvia conferma' : 'Invia conferma'}</button>
		<button type="button" class="btn btn--yellow btn--xs" onclick={() => (editing = true)}>✏️ Modifica</button>
		{#if ['in_produzione', 'attesa_pagamento', 'attesa_integrazione', 'in_attesa'].includes(g.status)}<button type="button" class="btn btn--pink btn--xs" onclick={openInteg} title="Il cliente vuole misura, finitura o quantità diverse: ricalcolo e richiesta della differenza">💶 Integrazione</button>{/if}
		{#if puoFareDdt}<button type="button" class="btn btn--ghost btn--xs" onclick={apriDdt} title="Documento di trasporto di questo ordine: facoltativo, non cambia lo stato dell'ordine">🚚 Genera DDT</button>
		{:else if data.ddts.length}{#each data.ddts as d (d.id)}<a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/ddt/{d.id}/pdf" target="_blank" rel="noopener" title="DDT già generato per questo ordine">🚚 DDT {d.number}</a>{/each}{/if}
		<a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/ordini/nuovo?da={g.key}" title="Ordine nuovo, con numero nuovo, gia' compilato con questi dati">⧉ Duplica</a>
		<a class="btn btn--ghost btn--xs" href="/dashboard/fatturazione/ordini/{g.key}/pdf" target="_blank" rel="noopener">⬇ PDF conferma</a>
		<a class="btn btn--ghost btn--xs" href="/conferma/{data.conf.token}?anteprima=1" target="_blank" rel="noopener">🔗 Pagina del cliente</a>
		{#if data.conf.sent_at}<span class="osub">✉ inviata {fmtAgo(data.conf.sent_at)}{#if data.conf.sender_name} da {data.conf.sender_name}{/if} · 👁 {data.conf.opened_count ? `aperta ${data.conf.opened_count}×, ${fmtAgo(data.conf.opened_at)}` : 'mai aperta'}{#if data.conf.pdf_downloaded_at} · 📄 PDF scaricato{/if}</span>{/if}
		<form method="POST" action="?/delete" use:enhance onsubmit={(e) => { if (!confirm('Eliminare questo ordine?')) e.preventDefault(); }} style="margin-left:auto"><button class="link-btn" type="submit" style="color:#b3261e">🗑️ Elimina ordine</button></form>
	</div>

	<div class="grid3" style="grid-template-columns:1fr 1fr">
		<div class="dcard">
			<h3>👤 Cliente</h3>
			<p><b>{g.customer}</b><br />{#if g.email}<a class="link" href="mailto:{g.email}">{g.email}</a><br />{/if}{#if first.billing?.phone ?? first.shipping?.phone}{first.billing?.phone ?? first.shipping?.phone}{/if}</p>
			{#if first.user_id}
				<p class="osub">✅ Cliente registrato: vede l'ordine nella sua area personale.</p>
			{:else}
				<!-- ordine da ospite: se il cliente si e' registrato (magari con un'altra email) lo si collega qui -->
				<details class="collega">
					<summary class="osub">👤 Ordine da ospite (non collegato a un account) · collega a un account registrato</summary>
					<form method="POST" action="?/collega" use:enhance style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">
						<input type="email" name="email" placeholder="email dell'account registrato" value={g.email} required style="flex:1;min-width:220px;padding:6px 10px;border:1px solid var(--line);border-radius:8px;font:inherit;font-size:13px" />
						<button class="btn btn--ghost btn--xs" type="submit">Collega</button>
					</form>
				</details>
			{/if}
			<div class="row2">
				<div><h4 class="h4">Fatturazione</h4><p class="small">{#each addr(first.billing) as l, k (k)}{l}<br />{/each}{#if first.billing?.vat}P.IVA {first.billing.vat}<br />{/if}{#if first.billing?.fiscal_code}C.F. {first.billing.fiscal_code}<br />{/if}{#if first.billing?.sdi}SDI {first.billing.sdi}{/if}</p></div>
				<div><h4 class="h4">Spedizione</h4><p class="small">{#each addr(first.shipping) as l, k (k)}{l}<br />{/each}</p></div>
			</div>
		</div>
		<div class="dcard">
			<h3>🚚 Spedizione e documenti</h3>
			<div class="sumrow"><span>Metodo</span><b>{g.shipping_method ?? 'Corriere espresso'}</b></div>
			<div class="sumrow"><span>Spedizione prevista</span><b>{dmy(g.delivery_date)}</b></div>
			{#if first.courier}<div class="sumrow"><span>Corriere</span><b>{first.courier}{#if first.parcels} · {first.parcels} {first.parcels === 1 ? 'collo' : 'colli'}{/if}</b></div>{/if}
			<form method="POST" action="?/tracking" use:enhance class="sumrow" style="align-items:flex-start">
				<span>Tracking</span>
				<span style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">
					<span style="display:flex;gap:6px;align-items:center"><input name="tracking" class="sel-sm" style="max-width:220px" placeholder="link o numero FedEx / UPS" value={first.tracking_url ?? ''} /><button class="ibtn" type="submit" title="Salva solo il link, senza email">💾</button>{#if first.tracking_url}<a class="link" href={first.tracking_url} target="_blank" rel="noopener">↗</a>{/if}</span>
					{#if !['consegnato', 'annullato'].includes(g.status)}
						<span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end">
							<button class="btn btn--ghost btn--xs" type="submit" name="avvisa" value="1" disabled={!g.email} title="Salva il link, mette l'ordine in Spedito e manda al cliente l'email «il tuo ordine è partito»">✉ Salva e avvisa il cliente</button>
							{#if first.shipping_notified?.includes('spedito')}<span class="pr-chip">già avvisato</span>{/if}
						</span>
					{/if}
				</span>
			</form>
			{#if data.ddts.length}<div class="sumrow"><span>DDT</span><b style="text-align:right">{#each data.ddts as d, i (d.id)}{#if i > 0} · {/if}<a class="link" href="/dashboard/fatturazione/ddt/{d.id}/pdf" target="_blank">{d.number}</a>{/each}</b></div>{/if}
			{#if data.invoices.length}<div class="sumrow"><span>Fatture</span><b style="text-align:right">{#each data.invoices as inv, i (inv.id)}{#if i > 0}<br />{/if}<a class="link" href="/dashboard/fatturazione/fatture/{inv.id}">{inv.number}</a> · {money(Number(inv.amount_gross))}{/each}</b></div>{/if}
			{#if !['spedito', 'in_consegna', 'consegnato', 'annullato'].includes(g.status)}
				<details class="delay">
					<summary>🙏 Avvisa il cliente di un nostro ritardo{#if first.shipping_notified?.includes('ritardo_nostro')} <span class="pr-chip">già avvisato</span>{/if}</summary>
					<form method="POST" action="?/ritardo" use:enhance style="display:grid;gap:8px;margin-top:8px">
						<label class="osub delay__field">Nuova data di spedizione <input type="date" name="nuova_data" class="sel-sm" /></label>
						<label class="osub delay__field delay__field--col">Motivo (come lo legge il cliente)<textarea name="motivo" rows="6" class="sel-sm delay__text">Durante il controllo qualità sulla tua tiratura abbiamo trovato un dettaglio di stampa che non ci convinceva, e abbiamo preferito rifarla piuttosto che spedirti qualcosa di imperfetto.</textarea></label>
						<button class="btn btn--ghost btn--xs" type="submit" style="justify-self:start" disabled={!g.email}>✉ Invia le scuse{#if first.user_id} (con link all'ordine){/if}</button>
					</form>
				</details>
			{/if}
			<div class="sumrow"><span>Stato pagamento</span><b>{first.payment_status === 'paid' ? 'Pagato' : first.payment_status === 'test' ? 'Test (nessun addebito)' : 'In attesa'}</b></div>
			{#if first.currency && first.currency !== 'EUR'}
				<!-- ordine dall'estero (sito in lingua): quanto ha pagato il cliente nella sua valuta; i totali in euro restano la base contabile -->
				<div class="sumrow"><span>Valuta cliente</span><b>{first.currency} · pagato {new Intl.NumberFormat('en-US', { style: 'currency', currency: first.currency }).format(data.group.items.reduce((s, i) => s + Number(i.total_paid_currency ?? 0), 0))} (sito {first.locale ?? '?'}, cambio {first.fx_rate ?? '?'}, IVA {Math.round(Number(first.vat_rate ?? 0.22) * 100)}%)</b></div>
			{:else if first.locale && first.locale !== 'it'}
				<div class="sumrow"><span>Sito</span><b>{first.locale} · IVA {Math.round(Number(first.vat_rate ?? 0.22) * 100)}%</b></div>
			{/if}
			{#if first.internal_notes}<h4 class="h4">Note interne</h4><p class="small">{first.internal_notes}</p>{/if}
			{#if first.notes}<h4 class="h4">Note del cliente</h4><p class="small">{first.notes}</p>{/if}
		</div>
	</div>

	<div class="dcard">
		<h3>📦 Articoli e file</h3>
		<div class="items">
			{#each g.items as it (it.id)}
				{@const img = thumbOf(it)}
				<div class="oitem">
					<div class="oitem__file">
						{#if img}<img src={img} alt="Anteprima {it.product_name}" />{:else}<div class="oitem__nofile">Nessuna anteprima</div>{/if}
						<span class="oitem__tag">{it.auto_proof ? 'Prova automatica confermata dal cliente' : it.channel === 'manuale' ? 'Mockup' : 'In attesa di prova'}</span>
					</div>
					<div class="oitem__body">
						<div class="toolbar" style="justify-content:space-between">
							<div><b class="oid">{it.number}</b> · <b>{it.product_name}</b><div class="osub">{itemMeta(it)}{#if it.product_code} · codice {it.product_code}{/if}{#if it.lamination && it.lamination !== 'nessuna'} · laminazione {it.lamination}{/if}</div></div>
							<span class="cat" style="background:{CATS[it.product_slug]?.soft};color:{CATS[it.product_slug]?.color}">{CATS[it.product_slug]?.name ?? it.product_slug}</span>
						</div>
						<div class="sumrow"><span>Quantità</span><b>{it.qty.toLocaleString('it-IT')} pz</b></div>
						<div class="sumrow"><span>Prezzo unitario</span><b>{moneyUnit(Number(it.unit_net ?? Number(it.total_net) / it.qty))}</b></div>
						<div class="sumrow"><span>Imponibile</span><b>{money(Number(it.total_net))}</b></div>
						<div class="ofiles">
							{#if (data.files[it.id] || data.fileLists[it.id]?.some((f) => f.name === 'foglio.png' || f.name.startsWith('adesivo-'))) && studioOrderHref(it.product_slug, it.id)}<a class="btn btn--blue btn--xs" href={studioOrderHref(it.product_slug, it.id)} target="_blank" rel="noopener">Passa il file su Stickerprint Studio</a>{/if}
							{#if data.fileLists[it.id]?.length}
								{#each data.fileLists[it.id] as f, k (f.name)}<a class="btn btn--ghost btn--xs" href={f.url} target="_blank" rel="noopener" download={f.name}>⬇ {f.name.startsWith('cavallotto') ? 'Cavallotto' : f.name.startsWith('foglio') ? 'Foglio composto (anteprima)' : f.name.startsWith('layout') ? 'Disposizione' : f.name.startsWith('sfondo') ? 'Sfondo' : f.name.startsWith('design') ? 'Design ' + f.name.replace(/\D/g, '') : f.name.startsWith('prova-cav') ? 'Anteprima cavallotto' : f.name.startsWith('prova-') ? 'Anteprima ' + f.name.replace(/\D/g, '') : 'Adesivo ' + f.name.replace(/\D/g, '')} ({f.name.split('.').pop()?.toUpperCase()})</a>{/each}
							{:else if data.files[it.id]}<a class="btn btn--ghost btn--xs" href={data.files[it.id]} target="_blank" rel="noopener" download>⬇ Scarica file cliente</a>{:else}<span class="btn btn--ghost btn--xs is-off">File cliente non presente</span>{/if}
						</div>
						{#if g.items.length > 1 && !data.rimborso.chiuso}
							<form method="POST" action="?/status" use:enhance class="oitem__status">
								<input type="hidden" name="item" value={it.id} />
								<label>Stato<select name="status" value={it.status} class="sel-sm">{#each statusOptions(it.status) as k (k)}<option value={k}>{ORDER_STATUS[k]?.label ?? k}</option>{/each}</select></label>
								<input type="hidden" name="prod_stage" value={it.prod_stage ?? ''} />
								<button class="btn btn--ghost btn--xs" type="submit">Salva</button>
							</form>
						{/if}
					</div>
				</div>
			{/each}
		</div>
	</div>

	<div class="dcard">
		<h3>🧾 Riepilogo <span class="note">Compare nella conferma d'ordine in PDF</span></h3>
		<div class="riepilogo">
			<div>
				<div class="h4" style="margin-top:0">Scadenze di pagamento</div>
				{#if data.payments.length}
					<table class="dtable"><thead><tr><th>Metodo di pagamento</th><th>Scadenza</th><th style="text-align:right">Importo</th><th>Stato</th></tr></thead>
						<tbody>{#each data.payments as p (p.id)}{@const ps = PAYMENT_STATUS[p.status]}<tr><td>{#if paymentIcon(p.method)}<img src={paymentIcon(p.method)} alt="" style="height:16px;vertical-align:middle;margin-right:6px" />{/if}{paymentLabel(p.method)}{#if p.upfront} <span class="pr-chip" title="Si incassa prima di produrre">anticipato</span>{/if}</td><td>{dmy(p.due)}</td><td style="text-align:right"><b>{money(Number(p.amount))}</b></td><td><span class="pill" style="background:{ps.soft};color:{ps.color}">{ps.label}</span>{#if p.status === 'pagato'}<div class="osub">{fmtWhen(p.paid_at)}{#if p.provider_ref} · {p.provider_ref}{/if}</div><form method="POST" action="?/pagamento" use:enhance style="margin-top:4px"><input type="hidden" name="seq" value={p.seq} /><input type="hidden" name="stato" value="da_pagare" /><button class="link-btn" type="submit" style="font-size:12px">annulla</button></form>{:else}<form method="POST" action="?/pagamento" use:enhance class="pr-block" style="margin-top:4px"><input type="hidden" name="seq" value={p.seq} /><input type="hidden" name="stato" value="pagato" /><input name="rif" placeholder="rif. bonifico (facoltativo)" style="min-width:150px;font-size:12px" /><button class="btn btn--green btn--xs" type="submit">✓ Segna pagato</button></form>{/if}</td></tr>{/each}</tbody></table>
					{#if due > 0}<div class="osub" style="margin-top:8px">⏳ Anticipo da incassare: <b>{money(due)}</b>. La produzione parte quando è pagato.{#if data.conf.sent_at} <form method="POST" action="?/promemoria" use:enhance style="display:inline"><button class="link-btn" type="submit" style="font-size:12px">Manda un promemoria</button></form>{/if}</div>{/if}
				{:else if terms.length}
					<table class="dtable"><thead><tr><th>Metodo di pagamento</th><th>Scadenza</th><th style="text-align:right">Importo</th></tr></thead>
						<tbody>{#each terms as t, i (i)}<tr><td>{#if paymentIcon(t.method)}<img src={paymentIcon(t.method)} alt="" style="height:16px;vertical-align:middle;margin-right:6px" />{/if}{paymentLabel(t.method)}</td><td>{dmy(t.due)}</td><td style="text-align:right"><b>{money(Number(t.amount))}</b></td></tr>{/each}</tbody></table>
				{:else}
					<div class="sumrow"><span>Metodo di pagamento</span><b>{#if paymentIcon(g.payment_method)}<img src={paymentIcon(g.payment_method)} alt="" style="height:18px;vertical-align:middle;margin-right:6px" />{/if}{paymentLabel(g.payment_method)}</b></div>
				{/if}
				{#if data.rimborso.pagamenti.length || data.rimborso.rimborsi.length}
					<div class="h4">Rimborsi{#if rimborsato > 0}{' '}<span class="pr-chip" style="background:#dcfce7;color:#15803d">rimborsati {money(rimborsato)}</span>{/if}</div>
					{#if data.rimborso.rimborsi.length}
						<table class="dtable"><thead><tr><th>Quando</th><th>Metodo</th><th style="text-align:right">Importo</th><th>Stato</th></tr></thead>
							<tbody>{#each data.rimborso.rimborsi as r (r.id)}{@const rs = REFUND_STATUS[r.status]}<tr><td>{fmtWhen(r.created_at)}{#if r.operator}<div class="osub">{r.operator}</div>{/if}</td><td>{PROVIDER_LABEL[r.provider] ?? r.provider}{#if r.reason}<div class="osub">{r.reason}</div>{/if}</td><td style="text-align:right"><b>{money(Number(r.amount))}</b>{#if r.currency !== 'EUR' && r.amount_currency != null}<div class="osub">{Number(r.amount_currency).toFixed(2)} {r.currency}</div>{/if}</td><td><span class="pill" style="background:{rs.soft};color:{rs.color}">{rs.label}</span>{#if r.error}<div class="osub" style="color:#b3261e">{r.error}</div>{/if}{#if r.credit_note_id}<div class="osub"><a class="link" href="/dashboard/fatturazione/note-di-credito/{r.credit_note_id}">nota di credito</a></div>{/if}{#if r.notified_at}<div class="osub">✉️ cliente avvisato</div>{/if}</td></tr>{/each}</tbody></table>
					{/if}
					{#if data.rimborso.pagamenti.some((p) => p.residuo > 0)}<button type="button" class="btn btn--ghost btn--xs" style="margin-top:8px" onclick={() => (rimborsoOpen = true)} title="Rimanda il denaro al cliente sul metodo con cui ha pagato">↩️ Rimborsa</button>{/if}
				{/if}
			</div>
			<div class="tot-box">
				{#if g.discount > 0}
					<div class="sumrow"><span>Listino</span><b>{money(g.listNet)}</b></div>
					<div class="sumrow" style="color:#b45309"><span>Sconto {g.discountCode ?? ''}</span><b>−{money(g.discount)}</b></div>
				{/if}
				<div class="sumrow"><span>Imponibile</span><b>{money(g.net)}</b></div>
				<div class="sumrow"><span>{Number(first.vat_rate ?? 0.22) === 0 ? 'IVA 0% (estero, non imponibile)' : `IVA ${Math.round(Number(first.vat_rate ?? 0.22) * 100)}%`}</span><b>{money(vat)}</b></div>
				<div class="sumrow sumrow--tot"><span>{Number(first.vat_rate ?? 0.22) === 0 ? 'Totale (senza IVA)' : 'Totale IVA inclusa'}</span><b>{money(g.gross)}</b></div>
				{#if g.credit > 0}<div class="sumrow"><span>Credito Stickerprint usato</span><b>−{money(g.credit)}</b></div>{/if}
				{#if g.paid > 0 && Math.abs(g.paid - g.gross + g.credit) > 0.01}<div class="sumrow"><span>Incassato (con spedizione)</span><b>{money(g.paid)}</b></div>{/if}
			</div>
		</div>
	</div>

	{#if data.messages.length || data.conf.sent_at}
		<div class="dcard">
			<h3>💬 Dalla pagina della conferma <span class="note">domande e segnalazioni del cliente</span></h3>
			{#if data.messages.length === 0}<p class="osub">Nessun messaggio finora.</p>{/if}
			<div class="hd-thread" style="margin-bottom:12px">
				{#each data.messages as m (m.id)}
					<div class="hd-msg hd-msg--{m.direction}"><div class="hd-msg__head"><b>{m.direction === 'in' ? `${m.author ?? 'Cliente'}${m.kind === 'errore' ? ' · ⚠ segnala un errore' : ''}` : `${m.author ?? 'Stickerprint'} · risposta`}</b><span class="osub">{fmtWhen(m.created_at)} · {fmtAgo(m.created_at)}</span></div><div class="hd-msg__body">{m.body}</div></div>
				{/each}
			</div>
			<form method="POST" action="?/rispondi" use:enhance class="pr-block"><input name="body" placeholder="Rispondi al cliente: riceve un'email con il link alla conferma…" required style="flex:1" /><button class="btn btn--blue btn--xs" type="submit">✉ Rispondi</button></form>
		</div>
	{/if}

	{#if sendOpen}
		<div class="dmodal-bg" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) sendOpen = false; }}>
			<form class="dmodal dmodal--lg qt-send" method="POST" action="?/invia" use:enhance={() => { sending = true; return async ({ update }) => { await update({ reset: false }); sending = false; }; }}>
				<h3>✉ Invia la conferma d'ordine {g.number}</h3>
				<p class="osub" style="margin:-6px 0 4px">Il cliente riceve solo questa email con il bottone "Apri la conferma d'ordine": dettagli, PDF, scadenze e pagamento sono sulla pagina.</p>
				{#if (form as { sendError?: boolean } | null)?.sendError}<p class="error">{form?.error}</p>{/if}
				<div class="qt-send__grid">
					<div class="qt-send__form">
						<label class="osub">A <input name="to" type="email" bind:value={to} required /></label>
						<label class="osub">Copia a (facoltativo) <input name="cc" bind:value={cc} placeholder="altro@azienda.it" /></label>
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
								<h4>Conferma d'ordine {g.number} <u>pronta</u> 📦</h4>
								{#each previewLines as l, i (i)}<p>{l || '\u00a0'}</p>{/each}
								{#if due > 0}<p style="background:#fef6db;padding:10px 12px;border-radius:8px"><b>Da pagare adesso: {money(due)}</b>. Trovi le istruzioni e i bottoni di pagamento nella pagina della conferma.</p>{/if}
								<p class="qt-mail__sig">Stickerprint-Staff · seguiamo noi il tuo ordine: rispondi pure a questa email.</p>
								<span class="qt-mail__btn">APRI LA CONFERMA D'ORDINE</span>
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
{/if}

{#if ddtOpen}
	<div class="dmodal-bg" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) ddtOpen = false; }}><div class="dmodal dmodal--lg">
		<h3>🚚 Genera il DDT dell'ordine {g.number} · {g.customer}</h3>
		<p class="note">Controlla le quantità consegnate: se sono diverse da quelle ordinate (es. ordinate 1.000, prodotte 1.200) l'ordine e la fattura seguono quelle consegnate. Il DDT prende il prossimo numero SPD. L'ordine resta nello stato in cui è.</p>
		<form method="POST" action="?/ddt" use:enhance={() => { ddtInvio = true; return async ({ update }) => { ddtInvio = false; await update(); }; }} style="display:grid;gap:12px">
			<input type="hidden" name="qtys" value={JSON.stringify(ddtQty)} />
			<div class="tscroll"><table class="dtable">
				<thead><tr><th>Articolo</th><th>Q.tà ordinata</th><th>Q.tà consegnata</th><th>Prezzo unit.</th><th style="text-align:right">Imponibile</th></tr></thead>
				<tbody>
					{#each g.items as it (it.id)}
						{@const unit = Number(it.unit_net ?? Number(it.total_net) / it.qty)}
						<tr>
							<td><div class="item-cell">{#if thumbOf(it)}<img src={thumbOf(it)} alt="" />{/if}<div><b>{it.product_name}</b><div class="osub">{itemMeta(it)}</div></div></div></td>
							<td>{it.qty.toLocaleString('it-IT')}</td>
							<td><input type="number" min="1" class="sel-sm" style="width:100px" bind:value={ddtQty[it.id]} /></td>
							<td>{moneyUnit(unit)}</td>
							<td style="text-align:right"><b>{money(unit * Number(ddtQty[it.id] ?? it.qty))}</b></td>
						</tr>
					{/each}
				</tbody>
				<tfoot><tr><td colspan="4"><b>Imponibile</b> · IVA {money(ddtTotale * 0.22)} · totale {money(ddtTotale * 1.22)}</td><td style="text-align:right"><b>{money(ddtTotale)}</b></td></tr></tfoot>
			</table></div>
			<div class="row3" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,2fr)">
				<label>Colli<input type="number" name="parcels" min="1" bind:value={ddtColli} /></label>
				<label>Peso (kg)<input type="number" name="weight" step="0.1" min="0" bind:value={ddtPeso} placeholder="es. 2.4" /></label>
				<div><span class="osub">Trasporto scritto sul DDT</span><br /><b>{first.shipping_method ?? 'Corriere a carico del mittente'}</b><div class="osub">è il metodo di spedizione dell'ordine: si cambia con ✏️ Modifica</div></div>
			</div>
			<div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn btn--ghost btn--xs" onclick={() => (ddtOpen = false)}>Annulla</button><button class="btn btn--green" type="submit" disabled={ddtInvio}>{ddtInvio ? 'Creo il DDT…' : '🚚 Genera DDT'}</button></div>
		</form>
	</div></div>
{/if}

<style>
	.disc-badge { display:inline-block; vertical-align:middle; margin-left:10px; padding:4px 10px; border-radius:999px; background:#fef3c7; color:#92400e; font-size:13px; font-weight:800; }
</style>

{#if rimborsoOpen}
	<RimborsoPopup pagamenti={data.rimborso.pagamenti} fatture={data.rimborso.fatture} group={g.key} cliente={g.customer} lingua={NOME_LINGUA[linguaCliente]} admin={data.rimborso.admin} pronta={data.rimborso.pronta} onclose={() => (rimborsoOpen = false)} />
{/if}
