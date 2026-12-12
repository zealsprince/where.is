<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { exactBytes, formatBytes } from '#lib/bytes.ts'
  import Empty from '#lib/components/Empty.svelte'
  import HandleTag from '#lib/components/HandleTag.svelte'
  import Person from '#lib/components/Person.svelte'
  import Postdate from '#lib/components/Postdate.svelte'
  import Room from '#lib/components/Room.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { spaceParam } from '#lib/spaces.ts'

  const { data, form }: PageProps = $props()
  const i18n = useI18n()
  const { t } = i18n

  const who = (row: { name: string | null, email: string }) => row.name
    ? `${row.name}, ${row.email}`
    : row.email

  // On the button and not the form, the way the rest of the admin guards a step that hides someone's things
  const confirmClose = (handle: string) => (event: MouseEvent) => {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard shutting someone's space
    if (!confirm(t('admin.travellers.confirmClose', { handle })))
      event.preventDefault()
  }

  const confirmRemove = (email: string) => (event: MouseEvent) => {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard removing an account
    if (!confirm(t('admin.travellers.confirmRemove', { email })))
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
  {:else if form?.deleted}
    <p role="status">{t('admin.travellers.deleted', {
      handle: spaceParam(form.deleted),
    })}</p>
  {:else if form?.removed}
    <p role="status">{t('admin.travellers.removed', {
      email: form.removed,
    })}</p>
  {/if}

  <!-- A card's two tools, one open at a time. Deleting can't be undone, so it sits folded away behind its own glyph and
       wants the handle typed back -->
  {#snippet tools(row: { id: number, handle: string | null, storageLimit: number | null })}
    {#if row.handle}
      {@const handle = spaceParam(row.handle)}
      <details class="card-panel" name="traveller-{row.id}">
        <summary class="glyph-button card-tool" style:--slot={1} title={t('admin.travellers.storageLimit', { handle })} aria-label={t('admin.travellers.storageLimit', { handle })}>
          <ToolGlyph tool="edit" />
        </summary>
        <form method="POST" action="?/storageLimit" class="form compact">
          <input type="hidden" name="id" value={row.id} />
          <div class="field">
            <label for="limit-{row.id}">{t('admin.travellers.limit')}</label>
            <div class="joined">
              <input id="limit-{row.id}" name="limit" value={row.storageLimit === null
                ? ''
                : exactBytes(row.storageLimit, i18n.locale)} placeholder={exactBytes(data.storageLimit, i18n.locale)} />
              <button type="submit">{t('admin.travellers.setLimit')}</button>
            </div>
          </div>
          <p class="hint">{t('admin.travellers.limitHint', {
            limit: formatBytes(data.storageLimit, i18n.locale),
          })}</p>
        </form>
      </details>
      <details class="card-panel" name="traveller-{row.id}">
        <summary class="glyph-button danger card-tool" title={t('admin.travellers.deleteSpace', { handle })} aria-label={t('admin.travellers.deleteSpace', { handle })}>
          <ToolGlyph tool="remove" />
        </summary>
        <form method="POST" action="?/deleteSpace" class="form compact">
          <input type="hidden" name="id" value={row.id} />
          <p class="muted">{t('admin.travellers.deleteIntro')}</p>
          <div class="field">
            <label for="delete-{row.id}">{t('admin.travellers.typeHandle', { handle: row.handle })}</label>
            <div class="joined">
              <input id="delete-{row.id}" name="handle" required autocomplete="off" pattern={row.handle} />
              <button type="submit" class="danger">{t('admin.travellers.deleteSubmit')}</button>
            </div>
          </div>
        </form>
      </details>
    {/if}
  {/snippet}

  {#if data.mode === 'request' || data.asking.length}
    <h2>{t('admin.travellers.asking')}</h2>
    {#if data.asking.length}
      <ul class="ledger cards">
        {#each data.asking as row (row.id)}
          <li>
            <div class="card-body">
              {#if row.handle}
                <div class="card-head">
                  <HandleTag handle={spaceParam(row.handle)} />
                </div>
              {/if}
              <Person name={row.name} email={row.email} />
              <div class="card-actions">
                <form method="POST" action="?/approve">
                  <input type="hidden" name="id" value={row.id} />
                  <button type="submit" class="yes">{t('admin.travellers.approve')}</button>
                </form>
                <form method="POST" action="?/deny">
                  <input type="hidden" name="id" value={row.id} />
                  <button type="submit">{t('admin.travellers.deny')}</button>
                </form>
              </div>
            </div>
          </li>
        {/each}
      </ul>
    {:else}
      <Empty glyph="bell" text={t('admin.travellers.nobodyAsking')} />
    {/if}
  {/if}

  <h2>{t('admin.travellers.active')}</h2>
  {#if data.active.length}
    <ul class="ledger cards">
      {#each data.active as row (row.id)}
        {@const handle = spaceParam(row.handle ?? '')}
        <li style:--tools={2}>
          <div class="card-body">
            <div class="card-head">
              <HandleTag {handle} href={resolve('/[[space=space]]', { space: handle })} />
            </div>
            <Person name={row.name} email={row.email} />
            <div class="card-figures">
              <div class="grow">
                <Room used={row.storage.used} limit={row.storage.limit} />
              </div>
            </div>
            <div class="card-actions">
              <form method="POST" action="?/close">
                <input type="hidden" name="id" value={row.id} />
                <button type="submit" onclick={confirmClose(handle)}>{t('admin.travellers.close')}</button>
              </form>
            </div>
          </div>
          {@render tools(row)}
        </li>
      {/each}
    </ul>
  {:else}
    {#if data.others.length}
      <Empty glyph="compass" text={t('admin.travellers.none')}>{t('admin.travellers.giveBelow')}</Empty>
    {:else}
      <Empty glyph="compass" text={t('admin.travellers.none')} />
    {/if}
  {/if}

  {#if data.closed.length}
    <h2>{t('admin.travellers.closed')}</h2>
    <ul class="ledger cards">
      {#each data.closed as row (row.id)}
        <li style:--tools={2} class="closed">
          <div class="card-body">
            <div class="card-head">
              {#if row.handle}
                <HandleTag handle={spaceParam(row.handle)} struck />
              {/if}
              <Stamp size="small" tone="sepia" tilt={-4}>{t('admin.travellers.closed')}</Stamp>
            </div>
            <Person name={row.name} email={row.email} />
            <div class="card-figures">
              <div class="grow">
                <Room used={row.storage.used} limit={row.storage.limit} />
              </div>
            </div>
            <div class="card-actions">
              <form method="POST" action="?/reopen">
                <input type="hidden" name="id" value={row.id} />
                <button type="submit">{t('admin.travellers.reopen')}</button>
              </form>
            </div>
          </div>
          {@render tools(row)}
        </li>
      {/each}
    </ul>
  {/if}

  <h2>{t('admin.travellers.give')}</h2>
  {#if data.others.length}
    <form method="POST" action="?/give" class="form give">
      <div class="form-row">
        <label class="grow">
          {t('admin.travellers.person')}
          <select name="id" required>
            {#each data.others as row (row.id)}
              <option value={row.id} selected={String(row.id) === form?.id}>{who(row)}</option>
            {/each}
          </select>
        </label>
        <div class="field grow">
          <label for="give-handle">{t('space.handle')}</label>
          <div class="joined">
            <input id="give-handle" name="handle" required minlength="2" maxlength="30" pattern="[a-z0-9\-]+" autocomplete="off" value={form?.scope === 'give'
              ? form.handle ?? ''
              : ''} />
            <button type="submit">{t('admin.travellers.giveSubmit')}</button>
          </div>
        </div>
      </div>
      <p class="hint">{t('space.handleHint')}</p>
      {#if form?.scope === 'give' && form.error}
        <p role="alert">{form.error}</p>
      {:else if form?.given}
        <p role="status">{t('admin.travellers.given', {
          handle: spaceParam(form.given),
        })}</p>
      {/if}
    </form>
  {:else}
    <Empty glyph="people" text={t('admin.travellers.nobodyElse')} />
  {/if}

  <!-- Accounts nobody let in, made by signing in while sign-ups were open -->
  {#if data.signUps || data.signedUp.length}
    <h2 id="signed-up">{t('admin.travellers.signedUp')}</h2>
    <p class="muted">{t(data.signUps
      ? 'admin.travellers.signUpsOpen'
      : 'admin.travellers.signUpsClosed')} <a href={resolve('/admin/site/settings')}>{t('admin.site.settings.title')}</a></p>
    {#if data.signedUp.length}
      <ul class="ledger cards">
        {#each data.signedUp as row (row.id)}
          <li>
            <div class="card-body">
              <div class="card-head">
                <Person name={row.name} email={row.email} />
                <Postdate text={t('admin.travellers.signedUpOn', {
                  date: i18n.formatDate(row.signedUpAt),
                })} datetime={row.signedUpAt} />
              </div>
              {#if row.handle}
                <div>
                  <HandleTag handle={spaceParam(row.handle)} />
                </div>
              {/if}
              {#if row.removable}
                <div class="card-actions">
                  <form method="POST" action="?/removeAccount">
                    <input type="hidden" name="id" value={row.id} />
                    <button type="submit" class="danger" onclick={confirmRemove(row.email)}>{t('admin.travellers.remove')}</button>
                  </form>
                </div>
              {:else}
                <p class="card-note">{t('admin.travellers.spaceFirst')}</p>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {:else}
      <Empty glyph="people" text={t('admin.travellers.nobodySignedUp')} />
    {/if}
  {/if}
</main>

<style lang="scss">
  .cards {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 18rem), 1fr));
    align-items: start;
    margin-bottom: 2rem;
  }

  // The tools sit in the corner the way a card tool does, so the text keeps clear of them the same way
  .cards > li:has(> .card-panel) {
    padding-right: calc(1rem + var(--tools, 1) * 2rem);
  }

  .give {
    max-width: 46rem;
    margin-bottom: 2rem;
  }

  .closed .card-body {
    opacity: 0.8;
  }
</style>
