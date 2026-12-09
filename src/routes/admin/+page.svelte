<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { formatBytes } from '#lib/bytes.ts'
  import Stamp from '#lib/components/Stamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data }: PageProps = $props()
  const i18n = useI18n()
  const { t } = i18n

  // One pigeonhole per corner of the admin: how much is in it, and one line about what's on top
  const holes = $derived([
    {
      path: '/admin/trips',
      label: t('admin.trips.title'),
      figure: data.trips.total,
      line: data.trips.underway
        ? t('admin.home.onTheRoad', { title: data.trips.underway })
        : data.trips.next
          ? t('admin.home.next', { title: data.trips.next })
          : t('admin.home.nothingPlanned'),
    },
    {
      path: '/admin/someday',
      label: t('admin.someday.title'),
      figure: data.someday.total,
      line: data.pendingSuggestions
        ? t('admin.home.suggested', { count: data.pendingSuggestions })
        : t('admin.home.planned', { count: data.someday.planned }),
      urgent: data.pendingSuggestions > 0,
    },
    {
      path: '/admin/guests',
      label: t('admin.guests.title'),
      figure: data.guests,
      line: t('admin.home.withAccess'),
    },
    {
      path: '/admin/invites',
      label: t('admin.invites.title'),
      figure: data.openInvites,
      line: t('admin.home.openInvites'),
    },
    {
      path: '/admin/requests',
      label: t('admin.requests.title'),
      figure: data.pendingRequests,
      line: data.pendingRequests
        ? t('admin.home.pending')
        : t('admin.home.nothingWaiting'),
      urgent: data.pendingRequests > 0,
    },
    ...data.notifications
      ? [
          {
            path: '/admin/notifications',
            label: t('admin.notifications.title'),
            figure: data.notifications.waiting,
            line: data.notifications.gaveUp
              ? t('admin.home.gaveUp', { count: data.notifications.gaveUp })
              : data.notifications.waiting
                ? t('admin.home.queued')
                : t('admin.home.outboxEmpty'),
            urgent: data.notifications.gaveUp > 0,
          },
        ] as const
      : [],
    {
      path: '/admin/keys',
      label: t('admin.keys.title'),
      figure: data.activeKeys,
      line: t('admin.home.activeKeys'),
    },
    ...data.site.travellers
      ? [
          {
            path: '/admin/travellers',
            label: t('admin.travellers.title'),
            figure: data.travellers,
            line: data.pendingSpaces
              ? t('admin.home.spacesAsked', { count: data.pendingSpaces })
              : t('admin.home.travellers'),
            urgent: data.pendingSpaces > 0,
          },
        ] as const
      : [],
  ] as const)
</script>

<svelte:head>
  <title>{t('admin.title')}</title>
</svelte:head>

<main class="page wide">
  <header>
    <h1>{t('admin.title')}</h1>
    <p class="actions">
      <a class="action" href={resolve('/admin/trips')}>{t('admin.trips.new')}</a>
    </p>
  </header>

  {#if data.storage}
    <p class="muted room">{t('admin.storage.used', {
      used: formatBytes(data.storage.used, i18n.locale),
      limit: formatBytes(data.storage.limit, i18n.locale),
    })}</p>
  {/if}

  <!-- Looks through someone else's eyes until I switch back from the strip that appears under the header -->
  {#if data.site.viewAs}
    <form class="view-as" method="POST" action={resolve('/view-as')}>
      <span>{t('preview.seeAs')}</span>
      <button type="submit" name="as" value="guest">{t('preview.asGuest')}</button>
      <button type="submit" name="as" value="public">{t('preview.asPublic')}</button>
    </form>
  {/if}

  <ul class="holes plain-list">
    {#each holes as hole (hole.path)}
      <li>
        <a class="hole torn" href={resolve(hole.path)}>
          <span class="label">{hole.label}</span>
          <span class="figure">{hole.figure}</span>
          <span class="line">{hole.line}</span>
          {#if 'urgent' in hole && hole.urgent}
            <Stamp size="small" tilt={6} class="flag">{t('admin.home.needsYou')}</Stamp>
          {/if}
        </a>
      </li>
    {/each}
  </ul>

  <section class="export">
    <h2>{t('admin.export.title')}</h2>
    <p>{t('admin.export.intro')} {t('admin.export.noFiles')}</p>
    <!-- A plain link, so the file downloads without the router stepping in -->
    <a class="action" href={resolve('/admin/export')} download data-sveltekit-reload>{t('admin.export.download')}</a>
  </section>
</main>

<style lang="scss">
  header {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.5rem;
    align-items: center;
    justify-content: space-between;
    margin: 0.5rem 0 1.5rem;
  }

  h1 {
    margin: 0;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin: 0;
  }

  // A link dressed as a button, for the two things I come here to do most
  .action {
    padding: 0.5rem 1rem;
    border: 1.5px solid var(--ink);
    border-radius: var(--radius);
    font-family: var(--font-type);
    font-size: 0.95rem;
    letter-spacing: 0.04em;
    text-decoration: none;

    &:hover {
      background: var(--ink);
      color: var(--paper);
    }
  }

  .room {
    margin: -0.75rem 0 1.5rem;
    font-family: var(--font-type);
  }

  .export {
    margin-top: 2.5rem;

    p {
      max-width: 40rem;
      color: var(--ink-soft);
    }

    .action {
      display: inline-block;
    }
  }

  .view-as {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 0.6rem;
    align-items: center;
    margin: 0 0 1.5rem;
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.9rem;

    button {
      padding: 0.3rem 0.75rem;
      font-size: 0.85rem;
    }
  }

  .holes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(13.5rem, 1fr));
    gap: 1rem;
    margin: 0;
  }

  // A pigeonhole in a sorting frame: a label on the rail, then what's inside
  .hole {
    position: relative;
    display: grid;
    gap: 0.15rem;
    height: 100%;
    padding: 0 1rem 0.9rem;
    color: inherit;
    text-decoration: none;
    transition: translate 160ms ease-out;

    &:hover,
    &:focus-visible {
      --torn-lift: 0 12px 16px color-mix(in srgb, var(--shade) 22%, transparent);

      color: inherit;
      translate: 0 -2px;
    }

    :global(.flag) {
      position: absolute;
      top: 2.6rem;
      right: 0.9rem;
    }
  }

  .label {
    margin: 0 -1rem 0.5rem;
    padding: 0.45rem 1rem 0.35rem;
    border-bottom: 1.5px dashed var(--line);
    background-color: var(--paper-light);
    background-image: linear-gradient(color-mix(in srgb, var(--paper-light) 70%, transparent), color-mix(in srgb, var(--paper-light) 70%, transparent)), var(--grain-kraft);
    background-size: auto, 512px;
    background-blend-mode: normal, var(--grain-blend);
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.82rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .figure {
    font-family: var(--font-type);
    font-size: 2.6rem;
    line-height: 1.1;
  }

  .line {
    color: var(--ink-soft);
    font-size: 0.95rem;
    line-height: 1.35;
  }

  @media (prefers-reduced-motion: reduce) {
    .hole {
      transition: none;

      &:hover,
      &:focus-visible {
        translate: none;
      }
    }
  }
</style>
