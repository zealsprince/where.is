<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Mark from '#lib/components/postal/Mark.svelte'
  import Postcard from '#lib/components/Postcard.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import TripStamp from '#lib/components/TripStamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { tripLook } from '#lib/look.ts'

  const { data }: PageProps = $props()
  const i18n = useI18n()
  const { t, formatDate } = i18n

  const tilts = [-6, 4, -2, 7, -4, 3]

  const holder = $derived(data.profile.name ?? data.profile.email.split('@')[0])

  // The two lines of chevrons at the foot of a passport's photo page. Decoration, so it only has to look the part
  const MRZ_WIDTH = 36
  const mrz = (text: string) => text
    .toUpperCase()
    .normalize('NFD')
    .replace(/[^A-Z0-9]+/g, '<')
    .padEnd(MRZ_WIDTH, '<')
    .slice(0, MRZ_WIDTH)

  const machineLines = $derived([
    mrz(`P<WIS<<${holder}`),
    mrz(`${data.profile.createdAt.slice(2, 10)}<${data.profile.role}<<${i18n.locale}`),
  ])
</script>

<svelte:head>
  <title>{t('passport.title')}</title>
</svelte:head>

<main class="page wide">
  <div class="passport">
    <section class="leaf identity">
      <header>
        <Mark class="crest" />
        <h1>{t('passport.title')}</h1>
        <p class="issuer">where.is</p>
      </header>

      <div class="holder">
        <div class="portrait" aria-hidden="true">
          <span>{holder.slice(0, 1)}</span>
        </div>
        <dl>
          {#if data.profile.name}
            <div class="span">
              <dt>{t('passport.name')}</dt>
              <dd>{data.profile.name}</dd>
            </div>
          {/if}
          <div class="span">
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
        </dl>
        <Stamp tone="stamp" tilt={-9} class="role">{t(`passport.roles.${data.profile.role}`)}</Stamp>
      </div>

      <p class="machine" aria-hidden="true">
        {#each machineLines as line (line)}
          <span>{line}</span>
        {/each}
      </p>
    </section>

    <section class="leaf visas">
      <h2>{t('passport.stamps')}</h2>
      {#if data.trips.length}
        <ul class="plain-list">
          {#each data.trips as trip, index (trip.id)}
            {@const look = tripLook(trip)}
            <li>
              <a href={resolve('/trips/[slug]', { slug: trip.slug })}>
                <TripStamp title={trip.title} startDate={trip.startDate} endDate={trip.endDate} shape={look.stamp} color={look.color} tilt={tilts[index % tilts.length]} />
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
  // The navy cover shows as a rim around the two open pages
  .passport {
    display: grid;
    margin: 1.5rem 0 2.5rem;
    padding: 0.7rem;
    border-radius: 12px;
    background: var(--ink);
    box-shadow: var(--shadow), inset 0 0 0 1px rgb(255 255 255 / 12%);

    @media (min-width: 46rem) {
      grid-template-columns: 1fr 1fr;
    }
  }

  .leaf {
    position: relative;
    min-width: 0;
    padding: 1.6rem 1.6rem 1.4rem;
  }

  // Fine rings from both top corners cross into a guilloche, the pattern banknotes and passports are printed on
  .identity {
    display: grid;
    gap: 1.4rem;
    align-content: space-between;
    border-radius: 6px 6px 0 0;
    background-color: var(--paper-deep);
    background-image:
      repeating-radial-gradient(circle at 0 0, transparent 0 11px, rgb(107 79 58 / 7%) 11px 12px),
      repeating-radial-gradient(circle at 100% 0, transparent 0 11px, rgb(31 58 95 / 6%) 11px 12px);

    @media (min-width: 46rem) {
      border-radius: 6px 0 0 6px;
      // The shadow the page throws into the fold
      box-shadow: inset -18px 0 18px -18px rgb(31 58 95 / 35%);
    }
  }

  header {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0 0.8rem;
    align-items: center;

    :global(.crest) {
      grid-row: span 2;
      width: 2.6rem;
      height: 2.6rem;
    }
  }

  h1 {
    margin: 0;
    font-size: 1.9rem;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .issuer {
    margin: 0;
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.8rem;
    letter-spacing: 0.3em;
    text-transform: uppercase;
  }

  .holder {
    position: relative;
    display: grid;
    grid-template-columns: 6.5rem minmax(0, 1fr);
    gap: 1.2rem;
    align-items: start;

    // Struck across the corner of the photo, the way a border officer would
    :global(.role) {
      position: absolute;
      top: 6.6rem;
      left: 3.2rem;
    }
  }

  // No photo to show, so the frame holds the holder's initial over a hatched ground
  .portrait {
    display: grid;
    place-items: center;
    aspect-ratio: 4 / 5;
    border: 1.5px solid var(--ink-soft);
    border-radius: 3px;
    background:
      repeating-linear-gradient(135deg, rgb(31 58 95 / 7%) 0 2px, transparent 2px 7px),
      var(--paper-light);
    box-shadow: 0 0 0 4px var(--paper-light), 0 0 0 5px var(--line);

    span {
      color: var(--ink-soft);
      font-family: var(--font-type);
      font-size: 3.4rem;
      line-height: 1;
      text-transform: uppercase;
    }
  }

  dl {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.8rem 1rem;
    margin: 0;
  }

  .span {
    grid-column: 1 / -1;
  }

  dt {
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.7rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  dd {
    margin: 0.05rem 0 0;
    font-family: var(--font-type);
    font-size: 1.05rem;
    line-height: 1.3;
  }

  .email {
    overflow-wrap: anywhere;
  }

  .machine {
    display: grid;
    margin: 0;
    padding-top: 0.9rem;
    border-top: 1.5px dashed var(--line);
    overflow: hidden;
    color: var(--ink-soft);
    font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
    font-size: clamp(0.62rem, 2.6vw, 0.82rem);
    line-height: 1.5;
    letter-spacing: 0.14em;
    white-space: nowrap;
  }

  .visas {
    border-radius: 0 0 6px 6px;
    background-color: var(--paper-light);
    background-image: radial-gradient(rgb(205 191 163 / 45%) 1px, transparent 1px);
    background-size: 14px 14px;

    @media (min-width: 46rem) {
      border-radius: 0 6px 6px 0;
      box-shadow: inset 18px 0 18px -18px rgb(31 58 95 / 28%);
    }

    ul {
      display: flex;
      flex-wrap: wrap;
      gap: 1.4rem 1.1rem;
      align-items: center;
      justify-content: space-around;
      margin: 0;
      padding: 0.5rem 0;
    }

    a {
      display: block;
      text-decoration: none;
      transition: scale 160ms ease-out;

      &:hover {
        scale: 1.04;
      }
    }
  }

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
</style>
