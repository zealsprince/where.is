<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { formatBytes } from '#lib/bytes.ts'
  import Empty from '#lib/components/Empty.svelte'
  import HandleTag from '#lib/components/HandleTag.svelte'
  import Person from '#lib/components/Person.svelte'
  import Pigeonholes from '#lib/components/Pigeonholes.svelte'
  import Room from '#lib/components/Room.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import Tally from '#lib/components/Tally.svelte'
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
      count: data.asking || undefined,
      line: data.asking
        ? t('admin.home.spacesAsked')
        : t('admin.home.travellers'),
      urgent: data.asking > 0,
    },
    ...data.outbox
      ? [
          {
            href: resolve('/admin/site/outbox'),
            label: t('admin.notifications.title'),
            figure: data.outbox.waiting,
            count: data.outbox.gaveUp || undefined,
            line: data.outbox.gaveUp
              ? t('admin.home.gaveUp')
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
      figure: data.signUps.accounts,
      line: t('admin.site.signedUp'),
      mark: data.signUps.open
        ? {
            text: t('admin.site.signUpsOpen'),
            tone: 'ink' as const,
          }
        : {
            text: t('admin.site.signUpsClosed'),
            tone: 'sepia' as const,
          },
    },
    {
      href: resolve('/admin/site/settings'),
      label: t('admin.site.photos'),
      figure: formatBytes(stored, i18n.locale),
      line: t('admin.site.across'),
    },
  ])
</script>

<svelte:head>
  <title>{t('admin.title')}</title>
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
          <div class="card-body">
            <div class="card-head">
              {#if space.state === 'closed'}
                <HandleTag handle={space.address ?? ''} struck />
              {:else}
                <HandleTag handle={space.address ?? '/'} href={resolve('/[[space=space]]', { space: space.address ?? undefined })} />
              {/if}
              {#if space.state === 'site'}
                <Stamp size="small" tone="ink" tilt={4}>{t('admin.site.yours')}</Stamp>
              {:else if space.state === 'closed'}
                <Stamp size="small" tone="sepia" tilt={-4}>{t('admin.travellers.closed')}</Stamp>
              {/if}
            </div>
            {#if space.name}
              <Person name={space.name} />
            {/if}
            <div class="card-figures">
              <Tally glyph="route" figure={space.trips} caption={t('admin.site.trips')} stacked />
              <div class="grow">
                <Room used={space.storage.used} limit={space.storage.limit} stacked />
              </div>
            </div>
          </div>
        </li>
      {/each}
    </ul>
    {#if data.spaces.length === 1}
      <Empty glyph="compass" text={t('admin.travellers.none')}>
        <a href={resolve('/admin/site/travellers')}>{t('admin.travellers.give')}</a>
      </Empty>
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
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr));
    align-items: start;
  }

  .closed {
    opacity: 0.75;
  }
</style>
