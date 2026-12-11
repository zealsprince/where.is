<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { formatBytes } from '#lib/bytes.ts'
  import Meter from '#lib/components/Meter.svelte'
  import Pigeonholes from '#lib/components/Pigeonholes.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import ViewAs from '#lib/components/ViewAs.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

const { data }: PageProps = $props()
  const i18n = useI18n()
  const { t } = i18n

  const active = $derived(data.spaces.filter(space => space.state === 'active').length)
  const stored = $derived(data.spaces.reduce((total, space) => total + space.storage.used, 0))

  const holes = $derived([
    {
      href: resolve('/admin/site/travellers'),
      label: t('admin.travellers.title'),
      figure: active,
      line: data.asking
        ? t('admin.home.spacesAsked', { count: data.asking })
        : t('admin.home.travellers'),
      urgent: data.asking > 0,
    },
    ...data.outbox
      ? [
          {
            href: resolve('/admin/site/outbox'),
            label: t('admin.notifications.title'),
            figure: data.outbox.waiting,
            line: data.outbox.gaveUp
              ? t('admin.home.gaveUp', { count: data.outbox.gaveUp })
              : data.outbox.waiting
                ? t('admin.home.queued')
                : t('admin.home.outboxEmpty'),
            urgent: data.outbox.gaveUp > 0,
          },
        ]
      : [],
    // The accounts it counts are listed on the travellers page. Holes are keyed by where they lead, so it names the list
    {
      href: resolve('/admin/site/travellers#signed-up'),
      label: t('admin.site.settings.signUps'),
      figure: data.signUps.open
        ? t('admin.site.signUpsOpen')
        : t('admin.site.signUpsClosed'),
      line: t('admin.site.signedUp', { count: data.signUps.accounts }),
    },
    {
      href: resolve('/admin/site/settings'),
      label: t('admin.site.photos'),
      figure: formatBytes(stored, i18n.locale),
      line: t('admin.site.across', { count: data.spaces.length }),
    },
  ])
</script>

<svelte:head>
  <title>{t('admin.site.title')}</title>
</svelte:head>

<main class="page wide">
  <h1>{t('admin.site.heading')}</h1>
  <p class="muted">{t(`admin.travellers.modes.${data.mode}`)}</p>

  <!-- Until I pick a handle my space stays at the root, and the landing waits for it -->
  {#if !data.address}
    <p class="notice torn">{t('admin.site.atRoot')} <a href={resolve('/admin/site/settings')}>{t('admin.site.pickHandle')}</a></p>
  {/if}

  <ViewAs />

  <Pigeonholes {holes} />

  <section class="spaces">
    <h2>{t('admin.site.spaces')}</h2>
    <ul class="ledger cards">
      {#each data.spaces as space (space.id)}
        <li class:closed={space.state === 'closed'}>
          <p class="who">
            {#if space.state === 'closed'}
              <strong>{space.address}</strong>
            {:else}
              <a href={resolve('/[[space=space]]', { space: space.address ?? undefined })}><strong>{space.address ?? '/'}</strong></a>
            {/if}
            {#if space.name}
              <span class="muted">{space.name}</span>
            {/if}
          </p>
          {#if space.state === 'site'}
            <Stamp size="small" tone="ink" tilt={4} class="mark">{t('admin.site.yours')}</Stamp>
          {:else if space.state === 'closed'}
            <Stamp size="small" tone="sepia" tilt={-4} class="mark">{t('admin.travellers.closed')}</Stamp>
          {/if}
          <p class="muted">{t('admin.site.trips', { count: space.trips })}</p>
          <p class="muted">{space.storage.limit === null
            ? t('admin.travellers.storageUnlimited', {
                used: formatBytes(space.storage.used, i18n.locale),
              })
            : t('admin.travellers.storage', {
                used: formatBytes(space.storage.used, i18n.locale),
                limit: formatBytes(space.storage.limit, i18n.locale),
              })}</p>
          {#if space.storage.limit}
            <Meter value={space.storage.used / space.storage.limit} />
          {/if}
        </li>
      {/each}
    </ul>
    {#if data.spaces.length === 1}
      <p class="muted">{t('admin.travellers.none')} <a href={resolve('/admin/site/travellers')}>{t('admin.travellers.give')}</a></p>
    {/if}
  </section>
</main>

<style lang="scss">
  h1 {
    margin: 0.5rem 0 0.25rem;
  }

  .notice {
    margin: 1rem 0 1.5rem;
    padding: 0.8rem 1rem;
  }

  .spaces {
    margin-top: 2.5rem;
  }

  .cards {
    grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));

    li {
      position: relative;
    }

    p {
      margin: 0 0 0.35rem;
    }

    :global(.mark) {
      position: absolute;
      top: 0.6rem;
      right: 0.8rem;
    }
  }

  .who {
    display: grid;
    padding-right: 5rem;
  }

  .closed {
    opacity: 0.75;
  }
</style>
