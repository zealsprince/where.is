<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { useI18n } from '#lib/i18n/context.ts'
  import { spaceParam } from '#lib/spaces.ts'

  const { data, form }: PageProps = $props()
  const { t } = useI18n()

  const who = (row: { name: string | null, email: string }) => row.name
    ? `${row.name}, ${row.email}`
    : row.email

  // On the button and not the form, the way the rest of the admin guards a step that hides someone's things
  const confirmClose = (handle: string) => (event: MouseEvent) => {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard shutting someone's space
    if (!confirm(t('admin.travellers.confirmClose', { handle })))
      event.preventDefault()
  }
</script>

<svelte:head>
  <title>{t('admin.travellers.title')}</title>
</svelte:head>

<main class="page wide">
  <h1>{t('admin.travellers.title')}</h1>
  <p class="muted">{t(`admin.travellers.modes.${data.mode}`)}</p>

  {#if form?.error && form.scope !== 'give'}
    <p role="alert">{form.error}</p>
  {/if}

  {#if data.mode === 'request' || data.asking.length}
    <h2>{t('admin.travellers.asking')}</h2>
    {#if data.asking.length}
      <ul class="ledger cards">
        {#each data.asking as row (row.id)}
          <li>
            <p><strong>{row.handle && spaceParam(row.handle)}</strong></p>
            <p class="muted">{who(row)}</p>
            <div class="answer">
              <form method="POST" action="?/approve">
                <input type="hidden" name="id" value={row.id} />
                <button type="submit" class="yes">{t('admin.travellers.approve')}</button>
              </form>
              <form method="POST" action="?/deny">
                <input type="hidden" name="id" value={row.id} />
                <button type="submit">{t('admin.travellers.deny')}</button>
              </form>
            </div>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="muted">{t('admin.travellers.nobodyAsking')}</p>
    {/if}
  {/if}

  <h2>{t('admin.travellers.active')}</h2>
  {#if data.active.length}
    <ul class="ledger cards">
      {#each data.active as row (row.id)}
        {@const handle = spaceParam(row.handle ?? '')}
        <li>
          <p><a href={resolve('/[[space=space]]', { space: handle })}><strong>{handle}</strong></a></p>
          <p class="muted">{who(row)}</p>
          <div class="answer">
            <form method="POST" action="?/close">
              <input type="hidden" name="id" value={row.id} />
              <button type="submit" onclick={confirmClose(handle)}>{t('admin.travellers.close')}</button>
            </form>
          </div>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">{t('admin.travellers.none')}</p>
  {/if}

  {#if data.closed.length}
    <h2>{t('admin.travellers.closed')}</h2>
    <ul class="ledger cards">
      {#each data.closed as row (row.id)}
        <li>
          <p><strong>{row.handle && spaceParam(row.handle)}</strong></p>
          <p class="muted">{who(row)}</p>
          <div class="answer">
            <form method="POST" action="?/reopen">
              <input type="hidden" name="id" value={row.id} />
              <button type="submit">{t('admin.travellers.reopen')}</button>
            </form>
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  <h2>{t('admin.travellers.give')}</h2>
  {#if data.others.length}
    <form method="POST" action="?/give" class="form">
      <label>
        {t('admin.travellers.person')}
        <select name="id" required>
          {#each data.others as row (row.id)}
            <option value={row.id} selected={String(row.id) === form?.id}>{who(row)}</option>
          {/each}
        </select>
      </label>
      <label>
        {t('space.handle')}
        <input name="handle" required minlength="2" maxlength="30" pattern="[a-z0-9\-]+" autocomplete="off" value={form?.scope === 'give'
          ? form.handle ?? ''
          : ''} />
      </label>
      <p class="muted">{t('space.handleHint')}</p>
      {#if form?.scope === 'give' && form.error}
        <p role="alert">{form.error}</p>
      {:else if form?.given}
        <p role="status">{t('admin.travellers.given', {
          handle: spaceParam(form.given),
        })}</p>
      {/if}
      <button type="submit">{t('admin.travellers.giveSubmit')}</button>
    </form>
  {:else}
    <p class="muted">{t('admin.travellers.nobodyElse')}</p>
  {/if}
</main>

<style lang="scss">
  .cards {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 18rem), 1fr));
    align-items: start;
    margin-bottom: 2rem;

    p {
      margin: 0;
      overflow-wrap: anywhere;
    }
  }

  .answer {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.8rem;

    form {
      margin: 0;
    }

    button {
      padding: 0.3rem 0.75rem;
      font-size: 0.85rem;
    }
  }

  .yes {
    background: var(--ink);
    color: var(--paper-light);

    &:hover:not(:disabled) {
      border-color: var(--stamp);
      background: var(--stamp);
    }
  }
</style>
