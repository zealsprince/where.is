<script lang="ts">
  import type { PageProps } from './$types'

  const { form }: PageProps = $props()
</script>

<svelte:head>
  <title>You've been invited</title>
</svelte:head>

<main style="max-width: 40rem; margin: 0 auto; padding: 1rem;">
  <h1>You've been invited</h1>

  {#if form?.sent}
    <p>Check your email, your sign-in link is on its way.</p>
  {:else}
    <p>I'd love for you to follow along. Tell me where to send your sign-in link.</p>
    <form method="POST" style="display: grid; gap: 0.75rem;">
      <label style="display: grid; gap: 0.25rem;">
        Email
        <input type="email" name="email" required autocomplete="email" value={form?.email ?? ''} />
      </label>
      {#if form?.error}
        <p role="alert">{form.error}</p>
      {/if}
      <button type="submit">Send me a link</button>
    </form>
  {/if}
</main>
