<script lang="ts">
  import type { SubmitFunction } from '$app/forms'
  import type { PageData } from '../../routes/me/$types'
  import { enhance } from '$app/forms'
  import { resolve } from '$app/paths'
  import Empty from '#lib/components/Empty.svelte'
  import Passport from '#lib/components/Passport.svelte'
  import Postcard from '#lib/components/Postcard.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { POSTCARDS } from '#lib/postcards.ts'
  import { spaceName, spaceParam } from '#lib/spaces.ts'

  interface Props {
    data: PageData
    /** The passport is the page's subject on /me and a side piece in the dialog */
    level?: 1 | 2
    /** Shown over another page, a saved change has to be fetched by whoever is showing it */
    saved?: () => Promise<void>
  }

  const { data, level = 2, saved }: Props = $props()
  const i18n = useI18n()
  const { t, formatDate } = i18n

  const { profile } = $derived(data)

  // A stamp leads to the trips that went there: the holder's own space where they keep one, mine otherwise
  const stampsAt = $derived(resolve('/[[space=space]]', {
    space: data.space?.handle
      ? spaceParam(data.space.handle)
      : undefined,
  }))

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
      value: formatDate(profile.createdAt),
      datetime: profile.createdAt,
    },
    {
      label: t('passport.language'),
      value: t(`passport.languages.${i18n.locale}`),
    },
  ])

  // The forms post to /me wherever the passport is shown. Its trips span every space, so each link carries its own
  const me = resolve('/me')

  const submit: SubmitFunction = () => ({ result, update }) => result.type === 'success' && saved
    ? saved()
    : update()

  // On the button and not the form: enhance sends the form whatever a submit listener says
  const confirmLeave = (title: string) => (event: MouseEvent) => {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard taking myself off a trip
    if (!confirm(t('passport.confirmLeave', { title })))
      event.preventDefault()
  }
</script>

<div class="reader">
  <Passport
    class="booklet"
    {level}
    holder={profile.name ?? profile.email.split('@')[0]}
    {fields}
    code={`${profile.createdAt.slice(2, 10)}<${profile.role}<<${i18n.locale}`}
    role={t(`passport.roles.${profile.role}`)}
    countries={data.stamps}
    tripCount={data.tripCount}
    href={country => `${stampsAt}?country=${encodeURIComponent(country)}`}
  />

  {#if data.tagged.length}
    <Postcard tag="section" tilt={false} class="tagged">
      <h2>{t('passport.tagged')}</h2>
      <ul class="plain-list followed">
        {#each data.tagged as trip (trip.id)}
          <li>
            <span><a href={resolve('/[[space=space]]/trips/[slug]', { space: trip.space, slug: trip.slug })}>{trip.title}</a><span class="country">, {t(`passport.kinds.${trip.kind}`)}</span></span>
            <form method="POST" action="{me}?/leave" use:enhance={submit}>
              <input type="hidden" name="tripId" value={trip.id} />
              <button type="submit" onclick={confirmLeave(trip.title)}>{t('passport.leave')}</button>
            </form>
          </li>
        {/each}
      </ul>
    </Postcard>
  {/if}

  {#if data.space}
    <Postcard tag="section" tilt={false} class="tagged">
      <h2>{t('space.title')}</h2>
      {#if data.space.handle}
        <p>{t('space.yours')} <a href={resolve('/[[space=space]]', {
          space: spaceParam(data.space.handle),
        })}>/{spaceParam(data.space.handle)}</a></p>
      {/if}
      <p><a href={resolve('/space')}>{data.space.handle
        ? t('space.manage')
        : t('space.offer')}</a></p>
    </Postcard>
  {/if}

  {#if !data.profile.owner && POSTCARDS}
    <Postcard tag="section" tilt={false} airmail class="postcards">
      <h2>{t('follow.postcards')}</h2>
      <!-- One box for each space, since following everything is everything in the one it names. Mine comes first and
           reads as it always has -->
      {#each data.everything as space (space.handle ?? '')}
        <form method="POST" action="{me}?/{space.following ? 'unfollowAll' : 'followAll'}" use:enhance={submit}>
          {#if space.handle}
            <input type="hidden" name="space" value={space.handle} />
          {/if}
          <button type="submit" class="check" aria-pressed={space.following}>
            <span class="box" aria-hidden="true"></span>
            {space.handle
              ? t('follow.allIn', {
                  who: spaceName({ handle: space.handle, name: space.name }),
                })
              : t('follow.all')}
          </button>
        </form>
      {/each}

      <h3>{t('follow.trips')}</h3>
      {#if data.followed.length}
        <ul class="plain-list followed">
          {#each data.followed as trip (trip.id)}
            <li>
              <a href={resolve('/[[space=space]]/trips/[slug]', { space: trip.space, slug: trip.slug })}>{trip.title}</a>
              <form method="POST" action="{me}?/unfollow" use:enhance={submit}>
                <input type="hidden" name="tripId" value={trip.id} />
                <button type="submit">{t('follow.stop')}</button>
              </form>
            </li>
          {/each}
        </ul>
      {:else}
        <Empty glyph="postcard" text={t('follow.none')} />
      {/if}

      <h3>{t('passport.someday')}</h3>
      {#if data.someday.length}
        <ul class="plain-list followed">
          {#each data.someday as place (place.id)}
            <li>
              <span>{#if place.plannedSlug}<a href={resolve('/[[space=space]]/trips/[slug]', { space: place.plannedSpace, slug: place.plannedSlug })}>{place.name}</a>{:else}{place.name}{/if}{#if place.country}<span class="country">, {place.country}</span>{/if}</span>
              <form method="POST" action="{me}?/unfollowSomeday" use:enhance={submit}>
                <input type="hidden" name="destinationId" value={place.id} />
                <button type="submit">{t('follow.stop')}</button>
              </form>
            </li>
          {/each}
        </ul>
      {:else}
        <Empty glyph="pin" text={t('passport.noSomeday')} />
      {/if}
    </Postcard>
  {/if}
</div>

<style lang="scss">
  @use 'styles/type';

  .reader :global(.booklet) {
    margin: 1.5rem 0 2.5rem;
  }

  :global(.postcards),
  :global(.tagged) {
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

    @include type.body;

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
    background: var(--gloss);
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

      @include type.control-small;
    }
  }

  .country {
    color: var(--sepia);
  }
</style>
