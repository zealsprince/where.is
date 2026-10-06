<script lang="ts">
  import { resolve } from '$app/paths'
</script>

<svelte:head>
  <title>Admin</title>
</svelte:head>

<main style="max-width: 40rem; margin: 0 auto; padding: 1rem;">
  <h1>Admin</h1>
  <ul>
    <li><a href={resolve('/admin/invites')}>Invites</a></li>
    <li><a href={resolve('/admin/requests')}>Access requests</a></li>
  </ul>
</main>
