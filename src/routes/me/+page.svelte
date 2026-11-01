<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import PassportStamp from '#lib/components/postal/PassportStamp.svelte'
  import Postcard from '#lib/components/Postcard.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { inked } from '#lib/ink.ts'

  const { data }: PageProps = $props()
  const i18n = useI18n()
  const { t, formatDate, formatDateRange } = i18n

  const tones = ['stamp', 'ink', 'sepia'] as const
  const tilts = [-6, 4, -2, 7, -4, 3]
</script>

<svelte:head>
  <title>{t('passport.title')}</title>
</svelte:head>

<main class="page wide">
  <div class="passport">
    <section class="leaf details">
      <h1>{t('passport.title')}</h1>
      <dl>
        {#if data.profile.name}
          <div>
            <dt>{t('passport.name')}</dt>
            <dd>{data.profile.name}</dd>
          </div>
        {/if}
        <div>
          <dt>{t('passport.email')}</dt>
          <dd class="email">{data.profile.email}</dd>
        </div>
        <div>
          <dt>{t('passport.memberSince')}</dt>
          <dd><time datetime={data.profile.createdAt}>{formatDate(data.profile.createdAt.slice(0, 10))}</time></dd>
        </div>
        <div>
          <dt>{t('passport.language')}</dt>
          <dd>{t(`passport.languages.${i18n.locale}`)}</dd>
        </div>
        <div>
          <dt>{t('passport.role')}</dt>
          <dd><Stamp tone="ink" tilt={-4}>{t(`passport.roles.${data.profile.role}`)}</Stamp></dd>
        </div>
      </dl>
    </section>

    <section class="leaf stamps">
      <h2>{t('passport.stamps')}</h2>
      {#if data.trips.length}
        <ul class="plain-list">
          {#each data.trips as trip, index (trip.id)}
            <li>
              <a href={resolve('/trips/[slug]', { slug: trip.slug })}>
                <span class="entry inked {tones[index % tones.length]}" style:--tilt="{tilts[index % tilts.length]}deg" {@attach inked()}>
                  <PassportStamp />
                  <span class="trip">{trip.title}</span>
                  <span class="dates">{formatDateRange(trip.startDate, trip.endDate)}</span>
                </span>
              </a>
            </li>
          {/each}
        </ul>
      {:else}
        <p>{t('passport.noStamps')}</p>
      {/if}
    </section>
  </div>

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
  .passport {
    display: grid;
    margin: 1.5rem 0;
    padding: 0.6rem;
    border-radius: 10px;
    background: var(--ink);
    box-shadow: var(--shadow);

    @media (min-width: 40rem) {
      grid-template-columns: 1fr 1fr;
    }
  }

  .leaf {
    min-width: 0;
    padding: 1.5rem;
  }

  .details {
    border-radius: 6px 6px 0 0;
    background: var(--paper-deep);

    @media (min-width: 40rem) {
      border-right: 1.5px dashed var(--line);
      border-radius: 6px 0 0 6px;
    }
  }

  .stamps {
    border-radius: 0 0 6px 6px;
    background-color: var(--paper-light);
    background-image: radial-gradient(rgb(205 191 163 / 45%) 1px, transparent 1px);
    background-size: 14px 14px;

    @media (min-width: 40rem) {
      border-radius: 0 6px 6px 0;
    }

    ul {
      display: flex;
      flex-wrap: wrap;
      gap: 1.5rem 1.25rem;
      align-items: center;
      margin: 0;
      padding: 0.5rem 0;
    }

    a {
      display: inline-block;
      text-decoration: none;

      &:hover {
        opacity: 0.8;
      }
    }
  }

  h1,
  h2 {
    margin: 0 0 1rem;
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

  dl {
    display: grid;
    gap: 0.9rem;
    margin: 0;
  }

  dt {
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.8rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  dd {
    margin: 0.1rem 0 0;
  }

  .email {
    overflow-wrap: anywhere;
  }

  // An entry stamp from the border, struck in one of three inks
  .entry {
    --tone: var(--stamp);

    position: relative;
    display: block;
    width: 16rem;
    max-width: 100%;
    color: var(--tone);
    font-family: var(--font-type);
    line-height: 1.15;
    rotate: var(--tilt);

    &.ink {
      --tone: var(--ink);
    }

    &.sepia {
      --tone: var(--sepia);
    }

    :global(svg) {
      display: block;
      width: 100%;
    }
  }

  // Placed in percentages of the stamp art, and turned with its lines, which lean about 4 degrees
  .trip,
  .dates {
    position: absolute;
    overflow: hidden;
    text-align: center;
    translate: -50% -50%;
    rotate: -4.2deg;
  }

  // Beside the airplane, above the band
  .trip {
    top: 27%;
    left: 62%;
    display: -webkit-box;
    width: 53%;
    font-size: 0.8rem;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  // Between the two ruled lines
  .dates {
    top: 58%;
    left: 50.4%;
    width: 80%;
    font-size: 0.72rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
