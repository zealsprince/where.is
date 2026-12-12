<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Empty from '#lib/components/Empty.svelte'
  import Person from '#lib/components/Person.svelte'
  import Postdate from '#lib/components/Postdate.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate } = useI18n()

  function confirmRemove(event: SubmitEvent, who: string) {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard the cascade
    if (!confirm(t('admin.guests.confirmRemove', { who })))
      event.preventDefault()
  }
</script>

<svelte:head>
  <title>{t('admin.guests.title')}</title>
</svelte:head>

<main class="page">
  <h1>{t('admin.guests.title')}</h1>

  {#if form?.removed}
    <p role="status">{t('admin.guests.removed', { who: form.removed })}</p>
  {/if}

  {#if data.guests.length}
    <ul class="ledger guests">
      {#each data.guests as guest (guest.id)}
        {@const scope = `guest-${guest.id}`}
        {@const who = guest.name ?? guest.email}
        <li style:--tools={2}>
          <div class="card-body">
            <Person name={guest.name} email={guest.email} />
            <p class="dates">
              <Postdate text={t('admin.guests.joined', {
                date: formatDate(guest.createdAt),
              })} datetime={guest.createdAt} />
              {#if guest.lastLoginAt}
                <Postdate tone="ink" text={t('admin.guests.lastSignIn', {
                  date: formatDate(guest.lastLoginAt),
                })} datetime={guest.lastLoginAt} />
              {:else}
                <Postdate text={t('admin.guests.neverSignedIn')} />
              {/if}
            </p>
            <dl class="ledger-lines">
              <dt>{t('admin.guests.follows')}</dt>
              <dd>
                {#if guest.followsEverything}
                  {t('admin.guests.followsEverything')}
                {:else if guest.trips.length}
                  {guest.trips.join(', ')}
                {:else}
                  <span class="muted">{t('admin.guests.followsNothing')}</span>
                {/if}
              </dd>
              {#if guest.places.length}
                <dt>{t('admin.guests.waitingOn')}</dt>
                <dd>{guest.places.join(', ')}</dd>
              {/if}
              {#if guest.inviteNote}
                <dt>{t('admin.guests.invitedAs')}</dt>
                <dd>{guest.inviteNote}</dd>
              {/if}
            </dl>
          </div>

          {#if form?.scope === scope}
            {#if form.error}
              <p role="alert">{form.error}</p>
            {:else if form.saved}
              <p role="status">{t('admin.trips.saved')}</p>
            {/if}
          {/if}

          <form method="POST" action="?/remove" class="card-tool" onsubmit={event => confirmRemove(event, who)}>
            <input type="hidden" name="id" value={guest.id} />
            <button type="submit" class="glyph-button danger" title={t('admin.guests.removeGuest', { who })} aria-label={t('admin.guests.removeGuest', { who })}>
              <ToolGlyph tool="remove" />
            </button>
          </form>
          <details class="card-panel" open={form?.scope === scope && Boolean(form.error)}>
            <summary class="glyph-button card-tool" style:--slot={1} title={t('admin.guests.renameGuest', { who })} aria-label={t('admin.guests.renameGuest', { who })}>
              <ToolGlyph tool="edit" />
            </summary>
            <form method="POST" action="?/rename" class="form compact">
              <input type="hidden" name="id" value={guest.id} />
              <label class="bare visually-hidden" for="guest-name-{guest.id}">{t('admin.guests.name')}</label>
              <div class="joined">
                <input id="guest-name-{guest.id}" name="name" value={guest.name ?? ''} placeholder={t('admin.guests.name')} />
                <button type="submit">{t('admin.trips.save')}</button>
              </div>
            </form>
          </details>
        </li>
      {/each}
    </ul>
  {:else}
    <Empty size="page" glyph="people" text={t('admin.guests.empty')}>
      <a href={resolve('/admin/invites')}>{t('admin.guests.invite')}</a>
    </Empty>
  {/if}
</main>

<style lang="scss">
  .guests {
    display: grid;
    gap: 0.75rem;
  }

  .dates {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 0.75rem;
  }
</style>
