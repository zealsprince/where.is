<script lang="ts">
  import type { PageProps } from './$types'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data, form }: PageProps = $props()
  const { t, formatDate } = useI18n()

  const day = (timestamp: string) => formatDate(timestamp.slice(0, 10))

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
        <li>
          <strong>{who}</strong>{#if guest.name}, {guest.email}{/if}
          <br />{t('admin.guests.joined', {
            date: day(guest.createdAt),
          })}, {guest.lastLoginAt
            ? t('admin.guests.lastSignIn', {
                date: day(guest.lastLoginAt),
              })
            : t('admin.guests.neverSignedIn')}
          {#if guest.inviteNote}
            <br />{t('admin.guests.invitedAs', { note: guest.inviteNote })}
          {/if}

          <br />
          {#if guest.followsEverything}
            {t('admin.guests.followsEverything')}
          {:else if guest.trips.length}
            {t('admin.guests.followsTrips', {
              trips: guest.trips.join(', '),
            })}
          {:else}
            {t('admin.guests.followsNothing')}
          {/if}
          {#if guest.places.length}
            <br />{t('admin.guests.waitingOn', {
              places: guest.places.join(', '),
            })}
          {/if}

          {#if form?.scope === scope}
            {#if form.error}
              <p role="alert">{form.error}</p>
            {:else if form.saved}
              <p role="status">{t('admin.trips.saved')}</p>
            {/if}
          {/if}

          <form method="POST" action="?/rename" class="rename">
            <input type="hidden" name="id" value={guest.id} />
            <label>
              {t('admin.guests.name')}
              <input name="name" value={guest.name ?? ''} />
            </label>
            <button type="submit">{t('admin.trips.save')}</button>
          </form>
          <form method="POST" action="?/remove" onsubmit={event => confirmRemove(event, who)}>
            <input type="hidden" name="id" value={guest.id} />
            <button type="submit">{t('admin.guests.remove')}</button>
          </form>
        </li>
      {/each}
    </ul>
  {:else}
    <p>{t('admin.guests.empty')}</p>
  {/if}
</main>

<style lang="scss">
  .guests {
    display: grid;
    gap: 1.25rem;

    form {
      margin-top: 0.5rem;
    }
  }

  .rename {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: end;

    label {
      display: grid;
      gap: 0.25rem;
    }
  }
</style>
