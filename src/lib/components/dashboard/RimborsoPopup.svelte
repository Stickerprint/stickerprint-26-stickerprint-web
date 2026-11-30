<script lang="ts">
	/**
	 * Popup "Rimborsa" (30/11/2026): dalla scheda dell'ordine e dalla scheda della nota di credito.
	 * Con carta (Stripe) e PayPal il denaro parte davvero e non si richiama: per questo il bottone si accende solo
	 * dopo la casella di conferma, e non c'e' nessun invio automatico. Il lavoro lo fa l'azione `rimborsa` di
	 * /dashboard/fatturazione/note-di-credito (solo amministratori).
	 */
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { money, dmy } from '$lib/dashboard/orders';
	import { paymentLabel } from '$lib/dashboard/payments';
	import { PROVIDER_LABEL, r2, type PagamentoRimborsabile } from '$lib/dashboard/note-credito';

	interface Fattura { id: string; number: string; amount_gross: number; stornato?: number }
	interface Props {
		pagamenti: PagamentoRimborsabile[];
		/** fatture su cui si puo' emettere la nota di credito insieme al rimborso (scheda ordine) */
		fatture?: Fattura[];
		group?: string | null;
		/** aperto dalla scheda di una nota di credito: il rimborso si collega a quella nota, non se ne crea un'altra */
		nota?: { id: string; number: string; invoice_id: string | null; amount_gross: number } | null;
		cliente: string;
		/** lingua in cui parte l'email di avviso (nome per esteso) */
		lingua?: string;
		admin: boolean;
		/** le tabelle di note di credito e rimborsi esistono (migrazione 0066 eseguita) */
		pronta: boolean;
		onclose: () => void;
	}
	let { pagamenti, fatture = [], group = null, nota = null, cliente, lingua = 'italiano', admin, pronta, onclose }: Props = $props();

	const aperti = $derived(pagamenti.filter((p) => p.residuo > 0));
	let chiave = $state('');
	$effect(() => { if (!chiave && aperti.length) chiave = aperti[0].chiave; });
	const p = $derived(aperti.find((x) => x.chiave === chiave) ?? null);
	let importo = $state<number | null>(null);
	/* importo proposto: tutto quello che si puo' rimborsare su quel pagamento (dalla nota: l'importo della nota, se ci sta).
	   Si propone una volta per pagamento scelto: se poi il campo viene svuotato per scrivere un'altra cifra, non si riempie da solo. */
	let proposto = '';
	$effect(() => { if (p && proposto !== p.chiave) { proposto = p.chiave; importo = nota ? Math.min(r2(Number(nota.amount_gross)), p.residuo) : p.residuo; } });
	let motivo = $state('');
	let fatturaId = $state('');
	$effect(() => { if (!fatturaId && fatture.length) fatturaId = (fatture.find((f) => p?.invoiceId === f.id) ?? fatture.find((f) => p && Math.abs(Number(f.amount_gross) - p.pagato) < 0.01) ?? fatture[0]).id; });
	const fattura = $derived(fatture.find((f) => f.id === fatturaId) ?? null);
	let conNota = $state(true);
	let avvisa = $state(true);
	let conferma = $state(false);
	let invio = $state(false);
	let errore = $state('');
	let esito = $state<{ message: string; nota: { id: string; number: string } | null; avvisi: string[] } | null>(null);

	const online = $derived(p?.provider === 'stripe' || p?.provider === 'paypal');
	const valido = $derived(!!p && importo !== null && importo > 0 && importo <= p.residuo + 0.005);
	const parziale = $derived(!!p && importo !== null && importo < p.pagato - 0.005);
	const dove = $derived(p?.provider === 'stripe' ? 'sulla carta con cui ha pagato (Stripe)' : p?.provider === 'paypal' ? 'sul suo conto PayPal' : '');
</script>

<div class="dmodal-bg" role="presentation" onclick={(ev) => { if (ev.target === ev.currentTarget && !invio) onclose(); }}>
	{#if esito}
		<div class="dmodal dmodal--sm">
			<h3>✅ Rimborso fatto</h3>
			<p class="success" style="margin:0">{esito.message}</p>
			{#if esito.nota}<p class="small" style="margin:0">Nota di credito <a class="link" href="/dashboard/fatturazione/note-di-credito/{esito.nota.id}"><b>{esito.nota.number}</b></a> creata: aprila per controllarla e generare l'XML per lo SDI.</p>{/if}
			{#each esito.avvisi as a, i (i)}<p class="osub" style="margin:0">{a}</p>{/each}
			<div class="toolbar" style="justify-content:flex-end"><button type="button" class="btn btn--ghost btn--xs" onclick={onclose}>Chiudi</button></div>
		</div>
	{:else}
		<form class="dmodal rmb" method="POST" action="/dashboard/fatturazione/note-di-credito?/rimborsa"
			use:enhance={() => { invio = true; errore = ''; return async ({ result }) => {
				invio = false;
				if (result.type === 'success') { esito = result.data as typeof esito; conferma = false; await invalidateAll(); }
				else if (result.type === 'failure') { errore = String((result.data as { error?: string } | undefined)?.error ?? 'Rimborso non riuscito.'); conferma = false; await invalidateAll(); }
				else { errore = 'Rimborso non riuscito: ricarica la pagina e controlla lo stato prima di riprovare.'; conferma = false; }
			}; }}>
			<h3>↩️ Rimborsa {cliente}</h3>
			{#if !pronta}
				<p class="readonly-note">I rimborsi non sono ancora attivi: va eseguita la migrazione <b>0066_note_di_credito_rimborsi.sql</b> su Supabase.</p>
			{:else if !admin}
				<p class="readonly-note">Solo un amministratore può disporre un rimborso.</p>
			{:else if !aperti.length}
				<p class="readonly-note">{pagamenti.length ? 'Tutto quello che è stato incassato risulta già rimborsato.' : 'Non risulta nessun pagamento incassato: non c’è niente da rimborsare.'}</p>
			{:else}
				{#if errore}<p class="error" style="margin:0">{errore}</p>{/if}
				<input type="hidden" name="group" value={group ?? p?.group ?? ''} />
				<input type="hidden" name="nota_id" value={nota?.id ?? ''} />
				<div class="rmb__pag">
					{#each aperti as x (x.chiave)}
						<label class="rmb__riga" class:is-on={x.chiave === chiave}>
							<input type="radio" name="chiave" value={x.chiave} bind:group={chiave} onchange={() => (conferma = false)} />
							<span><b>{PROVIDER_LABEL[x.provider]}</b> · {paymentLabel(x.metodo)}<br /><span class="osub">Pagati {money(x.pagato)}{#if x.pagatoIl}{' '}il {dmy(x.pagatoIl)}{/if}{#if x.rimborsato > 0}{' '}· già rimborsati {money(x.rimborsato)}{/if}{' '}· rimborsabili <b>{money(x.residuo)}</b></span></span>
						</label>
					{/each}
				</div>
				{#if p}
					<div class="dform dform--1">
						<label>Importo da rimborsare (€)
							<span class="rmb__imp"><input name="importo" type="number" step="0.01" min="0.01" max={p.residuo} bind:value={importo} oninput={() => (conferma = false)} required /><button type="button" class="btn btn--ghost btn--xs" onclick={() => { importo = p.residuo; conferma = false; }}>Tutto ({money(p.residuo)})</button></span>
						</label>
						{#if importo !== null && importo > p.residuo + 0.005}<span class="osub" style="color:#b3261e">Al massimo {money(p.residuo)}.</span>{/if}
						<label>Motivo (resta scritto sul rimborso e sulla nota di credito)<input name="motivo" bind:value={motivo} maxlength="180" placeholder="Es. rimborso richiesto dal cliente, ordine annullato" /></label>
					</div>
					{#if nota}
						<input type="hidden" name="fattura" value={nota.invoice_id ?? ''} />
						<p class="osub" style="margin:0">Il rimborso resta collegato alla nota di credito <b>{nota.number}</b>.</p>
					{:else if fatture.length}
						<label class="rmb__check"><input type="checkbox" name="nota" value="si" bind:checked={conNota} /> <span>Emetti anche la <b>nota di credito</b>{#if fatture.length === 1}{' '}sulla fattura <b>{fatture[0].number}</b>{/if}{' '}per lo stesso importo{parziale ? ' (storno parziale, una riga)' : ''}</span></label>
						{#if fatture.length > 1}<label class="osub" style="display:grid;gap:4px">Fattura da stornare<select name="fattura" bind:value={fatturaId}>{#each fatture as f (f.id)}<option value={f.id}>{f.number} · {money(Number(f.amount_gross))}</option>{/each}</select></label>{:else}<input type="hidden" name="fattura" value={fatturaId} />{/if}
						{#if conNota && fattura && (fattura.stornato ?? 0) > 0}<p class="osub" style="margin:0">Su {fattura.number} sono già stati stornati {money(fattura.stornato ?? 0)}.</p>{/if}
					{:else}
						<p class="osub" style="margin:0">Questo ordine non ha ancora una fattura: nessuna nota di credito da emettere.</p>
					{/if}
					<label class="rmb__check"><input type="checkbox" name="avvisa" value="si" bind:checked={avvisa} /> <span>Avvisa il cliente con un'email in <b>{lingua}</b>{nota || (conNota && fatture.length) ? ', con la nota di credito in allegato' : ''}</span></label>
					<div class="rmb__warn">
						{#if online}
							<b>Il denaro parte subito e non si può richiamare.</b> {money(importo ?? 0)} tornano a {cliente} {dove}. Di solito li vede in 5-10 giorni lavorativi.
						{:else}
							<b>Da qui non parte nessun pagamento.</b> Questo incasso non è passato da Stripe o PayPal: il denaro lo mandi tu (bonifico dalla banca), qui il rimborso viene solo registrato.
						{/if}
					</div>
					<label class="rmb__check rmb__check--ok"><input type="checkbox" name="conferma" value="si" bind:checked={conferma} disabled={!valido} /> <span>Confermo: {online ? 'rimborsa' : 'registra il rimborso di'} <b>{money(importo ?? 0)}</b> a {cliente}</span></label>
				{/if}
			{/if}
			<div class="toolbar" style="justify-content:flex-end;gap:8px">
				<button class="btn btn--ghost btn--xs" type="button" onclick={onclose} disabled={invio}>Annulla</button>
				{#if pronta && admin && p}<button class="btn rmb__go" type="submit" disabled={invio || !valido || !conferma}>{invio ? 'Rimborso in corso…' : online ? `↩️ Rimborsa ${money(importo ?? 0)}` : `Registra ${money(importo ?? 0)}`}</button>{/if}
			</div>
		</form>
	{/if}
</div>

<style>
	.rmb { max-width: 560px; }
	.rmb__pag { display: grid; gap: 8px; }
	.rmb__riga { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; font-size: 13.5px; cursor: pointer; }
	.rmb__riga.is-on { border-color: var(--navy); background: #f6f7fd; }
	.rmb__riga input { margin-top: 3px; }
	.rmb__imp { display: flex; gap: 8px; align-items: center; }
	.rmb__imp input { max-width: 150px; font-weight: 800; }
	.rmb__check { display: flex; gap: 8px; align-items: flex-start; font-size: 13.5px; line-height: 1.4; cursor: pointer; }
	.rmb__check input { margin-top: 3px; flex: none; }
	.rmb__check--ok { padding: 10px 12px; border: 1px dashed #b3261e; border-radius: 10px; }
	.rmb__warn { background: #fef6db; color: #5c4400; padding: 10px 12px; border-radius: 10px; font-size: 13px; line-height: 1.45; }
	.rmb__go { background: #b3261e; color: #fff; }
	.rmb__go:disabled { opacity: .45; cursor: not-allowed; }
</style>
