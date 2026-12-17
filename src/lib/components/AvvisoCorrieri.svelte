<script lang="ts">
	/**
	 * Striscia gialla sopra l'header, solo in home: avviso sui corrieri congestionati (17/12/2026, chiesta da Mattia).
	 * Per toglierla basta levare la riga dal layout; il testo sta in comune.avvisoCorrieri (sei lingue).
	 */
	import { usaLingua } from '$lib/traduzioni';
	const { t } = usaLingua();
</script>

<div class="avviso-corrieri" role="status"><span aria-hidden="true">📦</span> {t('avvisoCorrieri')}</div>

<style>
	.avviso-corrieri { width: 100%; padding: 10px 16px; background: var(--yellow); color: var(--ink); font-size: 14px; font-weight: 700; line-height: 1.35; text-align: center; }
	@media (max-width: 700px) { .avviso-corrieri { font-size: 13px; padding: 8px 12px; } }
</style>
