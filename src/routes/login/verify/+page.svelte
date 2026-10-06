<script lang="ts">
  import { resolve } from '$app/paths'
</script>

<svelte:head>
  <title>Link expired</title>
</svelte:head>

<main style="max-width: 40rem; margin: 0 auto; padding: 1rem;">
  <h1>That link didn't work</h1>
  <p>It's either been used already or it's expired. <a href={resolve('/login')}>Grab a fresh one</a>.</p>
</main>
