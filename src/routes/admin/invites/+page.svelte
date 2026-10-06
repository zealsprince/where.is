<script lang="ts">
  import type { PageProps } from './$types'

  const { data, form }: PageProps = $props()

  function status(invite: PageProps['data']['invites'][number]) {
    if (invite.usedAt)
      return `Used by ${invite.usedBy ?? 'someone'} on ${invite.usedAt.slice(0, 10)}`
    if (invite.expiresAt && invite.expiresAt <= data.now)
      return `Expired ${invite.expiresAt.slice(0, 10)}`
    return invite.expiresAt
      ? `Open until ${invite.expiresAt.slice(0, 10)}`
      : 'Open, no expiry'
  }
</script>

<svelte:head>
  <title>Invites</title>
</svelte:head>

<main style="max-width: 40rem; margin: 0 auto; padding: 1rem;">
  <h1>Invites</h1>

  {#if form?.inviteUrl}
    <p>Here's the link. It only shows this once, so copy it now:</p>
    <p><input readonly value={form.inviteUrl} style="width: 100%;" onfocus={event => event.currentTarget.select()} /></p>
  {/if}

  <form method="POST" action="?/create" style="display: grid; gap: 0.75rem;">
    <label style="display: grid; gap: 0.25rem;">
      Who's it for?
      <input name="note" value={form?.note ?? ''} />
    </label>
    <label style="display: grid; gap: 0.25rem;">
      Expires in days (leave empty for never)
      <input name="days" type="number" min="1" step="1" value={form?.days ?? ''} />
    </label>
    {#if form?.error}
      <p role="alert">{form.error}</p>
    {/if}
    <button type="submit">Create invite</button>
  </form>

  <h2>All invites</h2>
  {#if data.invites.length}
    <ul>
      {#each data.invites as invite (invite.id)}
        <li>
          <strong>{invite.note ?? 'No note'}</strong>, created {invite.createdAt.slice(0, 10)}. {status(invite)}
          {#if !invite.usedAt && !(invite.expiresAt && invite.expiresAt <= data.now)}
            <form method="POST" action="?/revoke" style="display: inline;">
              <input type="hidden" name="id" value={invite.id} />
              <button type="submit">Revoke</button>
            </form>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p>No invites yet.</p>
  {/if}
</main>
