<script lang="ts">
	import { page } from '$app/state';
	import '$lib/styles/finanza.css';
	let { children } = $props();
	const schede = [
		{ href: '/dashboard/finanza', label: 'Panoramica', exact: true },
		{ href: '/dashboard/finanza/sdi', label: 'Fatture elettroniche (SDI)' },
		{ href: '/dashboard/finanza/movimenti', label: 'Movimenti' },
		{ href: '/dashboard/finanza/scadenzario', label: 'Scadenzario' },
		{ href: '/dashboard/finanza/fornitori', label: 'Fatture fornitori' },
		{ href: '/dashboard/finanza/iva', label: 'IVA' },
		{ href: '/dashboard/finanza/conti', label: 'Conti' }
	];
	const attiva = (s: { href: string; exact?: boolean }) => (s.exact ? page.url.pathname === s.href : page.url.pathname.startsWith(s.href));
</script>

<nav class="fz-schede" aria-label="Sezioni di Finanza">
	{#each schede as s (s.href)}<a href={s.href} class:is-active={attiva(s)}>{s.label}</a>{/each}
</nav>
{@render children()}
