<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Passport from '#lib/components/Passport.svelte'
  import Postcard from '#lib/components/Postcard.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data }: PageProps = $props()
  const i18n = useI18n()
  const { t, formatDate } = i18n

  const { profile } = $derived(data)

  // The reader's own booklet: who they are to this site, and my trips as the stamps in it
  const fields = $derived([
    ...profile.name
      ? [
          {
            label: t('passport.name'),
            value: profile.name,
            wide: true,
          },
        ]
      : [],
    {
      label: t('passport.email'),
      value: profile.email,
      wide: true,
    },
    {
      label: t('passport.memberSince'),
      value: formatDate(profile.createdAt.slice(0, 10)),
      datetime: profile.createdAt,
    },
    {
      label: t('passport.language'),
      value: t(`passport.languages.${i18n.locale}`),
    },
  ])
</script>

<svelte:head>
  <title>{t('passport.title')}</title>
</svelte:head>

<main class="page wide">
  <Passport
    class="booklet"
    level={1}
    holder={profile.name ?? profile.email.split('@')[0]}
    {fields}
    code={`${profile.createdAt.slice(2, 10)}<${profile.role}<<${i18n.locale}`}
    role={t(`passport.roles.${profile.role}`)}
    trips={data.trips}
    href={trip => resolve('/trips/[slug]', { slug: trip.slug })}
  />

  {#if data.profile.role !== 'owner'}
    <Postcard tag="section" tilt={false} airmail class="postcards">
      <h2>{t('follow.postcards')}</h2>
      <form method="POST" action={data.followsEverything ? '?/unfollowAll' : '?/followAll'}>
        <button type="submit" class="check" aria-pressed={data.followsEverything}>
          <span class="box" aria-hidden="true"></span>
          {t('follow.all')}
        </button>
      </form>

      <h3>{t('follow.trips')}</h3>
      {#if data.followed.length}
        <ul class="plain-list followed">
          {#each data.followed as trip (trip.id)}
            <li>
              <a href={resolve('/trips/[slug]', { slug: trip.slug })}>{trip.title}</a>
              <form method="POST" action="?/unfollow">
                <input type="hidden" name="tripId" value={trip.id} />
                <button type="submit">{t('follow.stop')}</button>
              </form>
            </li>
          {/each}
        </ul>
      {:else}
        <p>{t('follow.none')}</p>
      {/if}

      <h3>{t('passport.someday')}</h3>
      {#if data.someday.length}
        <ul class="plain-list followed">
          {#each data.someday as place (place.id)}
            <li>
              <span>{#if place.plannedSlug}<a href={resolve('/trips/[slug]', { slug: place.plannedSlug })}>{place.name}</a>{:else}{place.name}{/if}{#if place.country}<span class="country">, {place.country}</span>{/if}</span>
              <form method="POST" action="?/unfollowSomeday">
                <input type="hidden" name="destinationId" value={place.id} />
                <button type="submit">{t('follow.stop')}</button>
              </form>
            </li>
          {/each}
        </ul>
      {:else}
        <p>{t('passport.noSomeday')}</p>
      {/if}
    </Postcard>
  {/if}
</main>

<style lang="scss">
  main :global(.booklet) {
    margin: 1.5rem 0 2.5rem;
  }

  :global(.postcards) {
    margin-bottom: 2rem;
  }

  h3 {
    margin: 1.5rem 0 0.75rem;
  }

  // A toggle that looks like a ticked box, so it works without JavaScript
  .check {
    display: flex;
    gap: 0.6rem;
    align-items: center;
    padding: 0;
    border: 0;
    color: var(--ink);
    font-family: var(--font-body);
    font-size: 1rem;
    letter-spacing: 0;
    text-align: left;

    &:hover:not(:disabled) {
      background: transparent;
      color: var(--stamp);
    }
  }

  .box {
    position: relative;
    flex: none;
    width: 1.2rem;
    height: 1.2rem;
    border: 1.5px solid var(--ink);
    border-radius: 2px;
    background: rgb(255 255 255 / 45%);
  }

  [aria-pressed='true'] .box::after {
    content: '';
    position: absolute;
    top: 0.05rem;
    left: 0.35rem;
    width: 0.35rem;
    height: 0.7rem;
    border: solid var(--stamp);
    border-width: 0 2.5px 2.5px 0;
    rotate: 40deg;
  }

  .followed {
    display: grid;
    gap: 0.5rem;

    li {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      align-items: center;
      justify-content: space-between;
    }

    button {
      padding: 0.25rem 0.7rem;
      font-size: 0.85rem;
    }
  }

  .country {
    color: var(--sepia);
  }
</style>
