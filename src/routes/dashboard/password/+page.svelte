<script lang="ts">
	import { enhance } from '$app/forms';
	let { data, form } = $props();
	let invio = $state(false);
	let mostra = $state(false);
</script>

<svelte:head><title>Cambia password | Dashboard Stickerprint</title></svelte:head>

<div class="dhead"><h1>Cambia password</h1><p class="lead">È la password con cui entri nell’area amministratore e nello Studio con <b>{data.email}</b>.</p></div>

<div class="dcard" style="max-width:480px">
	{#if form?.success}
		<p class="success">Password cambiata. Dalla prossima volta entri con quella nuova. Ti abbiamo mandato un’email di conferma.</p>
		<p style="margin-top:14px"><a class="btn btn--blue btn--sm" href="/dashboard">Torna alla Home</a></p>
	{:else}
		<form method="POST" style="display:grid;gap:16px" use:enhance={() => { invio = true; return async ({ update }) => { await update(); invio = false; }; }}>
			<!-- per i portachiavi del browser: a quale account appartiene la password -->
			<input type="text" name="username" autocomplete="username" value={data.email} readonly hidden />
			<div class="field">
				<label for="attuale">Password attuale</label>
				<input class="input" id="attuale" name="attuale" type={mostra ? 'text' : 'password'} autocomplete="current-password" required />
			</div>
			<div class="field">
				<label for="password">Nuova password</label>
				<input class="input" id="password" name="password" type={mostra ? 'text' : 'password'} autocomplete="new-password" minlength="8" required />
				<small style="color:var(--muted)">Almeno 8 caratteri.</small>
			</div>
			<div class="field">
				<label for="confirm">Ripeti la nuova password</label>
				<input class="input" id="confirm" name="confirm" type={mostra ? 'text' : 'password'} autocomplete="new-password" minlength="8" required />
			</div>
			<label style="display:flex;gap:8px;align-items:center;font-size:13.5px"><input type="checkbox" bind:checked={mostra} /> Mostra le password</label>
			{#if form?.error}<p class="error">{form.error}</p>{/if}
			<div><button class="btn btn--blue" type="submit" disabled={invio}>{invio ? 'Salvo…' : 'Cambia password'}</button></div>
		</form>
	{/if}
</div>
