<script lang="ts">
	/**
	 * Grafico a colonne affiancate, due serie per mese (ricavi/costi, sito/manuali), con l'asse a sinistra.
	 * I mesi non ancora arrivati restano vuoti: `fino` e' l'ultimo mese con dati (1-12).
	 */
	import { tacche } from '$lib/finanza/andamento';
	import { MONTHS, money } from '$lib/dashboard/orders';
	let { a, b, nomeA, nomeB, coloreA, coloreB, fino = 12, sotto = null }: { a: number[]; b: number[]; nomeA: string; nomeB: string; coloreA: string; coloreB: string; fino?: number; sotto?: ((m: number) => string) | null } = $props();
	const assi = $derived(tacche(Math.max(0, ...a, ...b)));
	const top = $derived(assi[assi.length - 1]);
	const alto = (v: number) => `${Math.max(0, (v / top) * 100)}%`;
	const corto = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString('it-IT')}k` : v.toLocaleString('it-IT'));
</script>

<div class="cd">
	<div class="cd__asse" aria-hidden="true">{#each assi as t (t)}<span style="bottom:{alto(t)}">{corto(t)}</span>{/each}</div>
	<div class="cd__area" role="img" aria-label="{nomeA} e {nomeB} mese per mese">
		{#each assi as t (t)}<i class="cd__riga" style="bottom:{alto(t)}"></i>{/each}
		{#each MONTHS as mese, m (mese)}
			<div class="cd__mese" title="{mese}: {nomeA} {money(a[m])}, {nomeB} {money(b[m])}{sotto ? ` · ${sotto(m)}` : ''}">
				{#if m < fino}<b style="height:{alto(a[m])};background:{coloreA}"></b><b style="height:{alto(b[m])};background:{coloreB}"></b>{/if}
			</div>
		{/each}
	</div>
	<div></div>
	<div class="cd__mesi">{#each MONTHS as mese (mese)}<span>{mese}</span>{/each}</div>
</div>
<div class="cd__legenda"><span><i style="background:{coloreA}"></i>{nomeA}</span><span><i style="background:{coloreB}"></i>{nomeB}</span></div>

<style>
	.cd { display: grid; grid-template-columns: auto 1fr; gap: 6px 8px; margin-top: 14px; }
	.cd__asse { position: relative; height: 220px; min-width: 34px; font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums; }
	.cd__asse span { position: absolute; right: 0; transform: translateY(50%); white-space: nowrap; }
	.cd__area { position: relative; height: 220px; display: grid; grid-template-columns: repeat(12, 1fr); border-bottom: 1px solid var(--ink); border-left: 1px solid var(--ink); }
	.cd__riga { position: absolute; left: 0; right: 0; border-top: 1px dashed var(--line); }
	.cd__mese { position: relative; display: flex; align-items: flex-end; justify-content: center; gap: 1px; padding: 0 8%; }
	.cd__mese b { flex: 1; max-width: 26px; min-height: 1px; border-radius: 3px 3px 0 0; }
	.cd__mesi { display: grid; grid-template-columns: repeat(12, 1fr); text-align: center; font-size: 12px; color: var(--muted); }
	.cd__legenda { display: flex; gap: 16px; font-size: 12.5px; font-weight: 600; color: var(--muted); margin-top: 8px; }
	.cd__legenda i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; }
	@media (max-width: 700px) { .cd__mesi { font-size: 9.5px; } .cd__asse, .cd__area { height: 180px; } }
</style>
