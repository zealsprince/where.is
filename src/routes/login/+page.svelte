<script lang="ts">
  import type { PageProps } from './$types'

  const { form }: PageProps = $props()
</script>

<svelte:head>
  <title>Sign in</title>
</svelte:head>

<main style="max-width: 40rem; margin: 0 auto; padding: 1rem;">
  <h1>Sign in</h1>

  {#if form?.sent}
    <p>If you're on the list, a sign-in link is on its way. If not, I've got your request.</p>
  {:else}
    <p>Pop in your email and I'll send you a link. If you're not on the list yet, it goes to me as a request.</p>
    <form method="POST" style="display: grid; gap: 0.75rem;">
      <label style="display: grid; gap: 0.25rem;">
        Email
        <input type="email" name="email" required autocomplete="email" value={form?.email ?? ''} />
      </label>
      <label style="display: grid; gap: 0.25rem;">
        Anything you want to add?
        <textarea name="message" rows="3">{form?.message ?? ''}</textarea>
      </label>
      {#if form?.error}
        <p role="alert">{form.error}</p>
      {/if}
      <button type="submit">Send me a link</button>
    </form>
  {/if}
</main>
