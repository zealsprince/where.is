<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { formatBytes } from '#lib/bytes.ts'
  import Pigeonholes from '#lib/components/Pigeonholes.svelte'
  import ViewAs from '#lib/components/ViewAs.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  const { data }: PageProps = $props()
  const i18n = useI18n()
  const { t } = i18n

  const holes = $derived([
    {
      href: resolve('/admin/trips'),
      label: t('admin.trips.title'),
      figure: data.trips.total,
      line: data.trips.underway
        ? t('admin.home.onTheRoad', { title: data.trips.underway })
        : data.trips.next
          ? t('admin.home.next', { title: data.trips.next })
          : t('admin.home.nothingPlanned'),
    },
    {
      href: resolve('/admin/someday'),
      label: t('admin.someday.title'),
      figure: data.someday.total,
      line: data.pendingSuggestions
        ? t('admin.home.suggested', { count: data.pendingSuggestions })
        : t('admin.home.planned', { count: data.someday.planned }),
      urgent: data.pendingSuggestions > 0,
    },
    {
      href: resolve('/admin/guests'),
      label: t('admin.guests.title'),
      figure: data.guests,
      line: t('admin.home.withAccess'),
    },
    {
      href: resolve('/admin/invites'),
      label: t('admin.invites.title'),
      figure: data.openInvites,
      line: t('admin.home.openInvites'),
    },
    {
      href: resolve('/admin/requests'),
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
            href: resolve('/admin/site/outbox'),
            label: t('admin.notifications.title'),
            figure: data.notifications.waiting,
            line: data.notifications.gaveUp
              ? t('admin.home.gaveUp', { count: data.notifications.gaveUp })
              : data.notifications.waiting
                ? t('admin.home.queued')
                : t('admin.home.outboxEmpty'),
            urgent: data.notifications.gaveUp > 0,
          },
        ]
      : [],
    {
      href: resolve('/admin/keys'),
      label: t('admin.keys.title'),
      figure: data.activeKeys,
      line: t('admin.home.activeKeys'),
    },
  ])

  // My own pages are Settings once the site has an Admin of its own. On a site that's mine alone they're the Admin
  const name = $derived(data.user?.settings
    ? t('nav.settings')
    : t('admin.title'))
</script>

<svelte:head>
  <title>{name}</title>
</svelte:head>

<main class="page wide">
  <header>
    <h1>{name}</h1>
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

  <!-- With spaces on, looking as someone else is the site's and sits in its half -->
  {#if data.site.viewAs && !data.site.travellers}
    <ViewAs />
  {/if}

  <Pigeonholes {holes} />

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
</style>
