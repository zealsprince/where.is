<script lang="ts">
  import type { PageProps } from './$types'

  const { data, form }: PageProps = $props()

  const groups = $derived([
    { title: 'Pending', requests: data.pending },
    { title: 'Approved', requests: data.approved },
    { title: 'Denied', requests: data.denied },
  ])
</script>

<svelte:head>
  <title>Access requests</title>
</svelte:head>

<main style="max-width: 40rem; margin: 0 auto; padding: 1rem;">
  <h1>Access requests</h1>

  {#if form?.approved}
    <p>Approved {form.approved} and sent them a sign-in link.</p>
  {/if}
  {#if form?.error}
    <p role="alert">{form.error}</p>
  {/if}

  {#each groups as group (group.title)}
    <h2>{group.title}</h2>
    {#if group.requests.length}
      <ul>
        {#each group.requests as request (request.id)}
          <li>
            <strong>{request.email}</strong>, {request.createdAt.slice(0, 10)}
            {#if request.message}
              <p style="white-space: pre-wrap;">{request.message}</p>
            {/if}
            {#if request.status !== 'approved'}
              <form method="POST" action="?/approve" style="display: inline;">
                <input type="hidden" name="id" value={request.id} />
                <button type="submit">Approve</button>
              </form>
            {/if}
            {#if request.status === 'pending'}
              <form method="POST" action="?/deny" style="display: inline;">
                <input type="hidden" name="id" value={request.id} />
                <button type="submit">Deny</button>
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p>None.</p>
    {/if}
  {/each}
</main>
