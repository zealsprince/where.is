<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import Stamp from '#lib/components/Stamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data }: PageProps = $props()
  const i18n = useI18n()
  const { t, formatDate } = i18n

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
                <Stamp tone={tones[index % tones.length]} tilt={tilts[index % tilts.length]}>
                  <span class="trip">{trip.title}</span>
                  <span class="year">{trip.startDate.slice(0, 4)}</span>
                </Stamp>
              </a>
            </li>
          {/each}
        </ul>
      {:else}
        <p>{t('passport.noStamps')}</p>
      {/if}
    </section>
  </div>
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

  .trip,
  .year {
    display: block;
    text-align: center;
  }

  .trip {
    max-width: 12rem;
  }

  .year {
    margin-top: 0.2rem;
    font-size: 1.2em;
  }
</style>
