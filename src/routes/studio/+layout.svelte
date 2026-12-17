<script lang="ts">
	import '$lib/styles/studio.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	let { data, children } = $props();

	/* Tutto quello che serve a generare i file si scarica subito, all'apertura. Prima arrivava al momento di premere il bottone:
	   se nel frattempo il sito era stato aggiornato, quel pezzo non c'era piu' e il file non usciva (17/12/2026, SP00774). */
	onMount(() => {
		void Promise.allSettled([
			import('$lib/foglio-spazio'), import('$lib/studio/contorno'), import('$lib/studio/fit'), import('$lib/studio/foglio-stampa'),
			import('$lib/studio/graphtec'), import('$lib/studio/path'), import('$lib/studio/pdf'), import('$lib/studio/readyPdf'),
			import('$lib/studio/vernice'), import('pdf-lib')
		]);
	});
</script>

<svelte:head><meta name="robots" content="noindex, nofollow" /></svelte:head>

<div class="st-app">
	<header class="st-top">
		<a class="st-brand" href="/studio">
			<img src="/images/splogo-400.png" alt="" width="34" height="34" />
			<span>Stickerprint <b>Studio</b></span>
		</a>
		<nav class="st-nav">
			{#if page.url.pathname !== '/studio'}<a href="/studio">← Prodotti</a>{/if}
			<a href="/dashboard">Dashboard</a>
			{#if data.fullName}<span class="st-user">{data.fullName}</span>{/if}
		</nav>
	</header>
	<div class="st-body">
		{@render children()}
	</div>
</div>
