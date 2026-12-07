<script lang="ts">
  import type { Theme } from '#lib/theme.ts'
  import type { LayoutProps } from './$types'
  import { goto, preloadData, refreshAll } from '$app/navigation'
  import { asset, resolve } from '$app/paths'
  import { page } from '$app/state'
  import favicon from '#lib/assets/favicon.svg?no-inline'
  import IntroLetter from '#lib/components/IntroLetter.svelte'
  import Mark from '#lib/components/postal/Mark.svelte'
  import ReaderPassport from '#lib/components/ReaderPassport.svelte'
  import Toasts from '#lib/components/Toasts.svelte'
  import { setI18n } from '#lib/i18n/context.ts'
  import { loginPath } from '#lib/next.ts'
  import { PAGE_COLORS, rememberTheme } from '#lib/theme.ts'
  import '../app.scss'

  const { children, data }: LayoutProps = $props()

  const { t } = setI18n(() => data.locale)

  let headerHeight = $state(0)

  // The letter that says what this is. It opens by itself on the home page until it's been read, and the button in
  // the header brings it back anywhere
  let aboutOpen = $state(false)
  let offered = false
  $effect(() => {
    if (data.unread && !offered && page.route.id === '/') {
      offered = true
      aboutOpen = true
    }
  })

  // The server writes data-theme into the page it sends, from the cookie. From then on the switch changes it here
  let picked = $state<Theme>()
  const theme = $derived(picked ?? data.theme)
  const other = $derived<Theme>(theme === 'dark'
    ? 'light'
    : 'dark')

  $effect(() => {
    document.documentElement.dataset.theme = theme
  })

  // Without scripts the form posts and the page comes back in the other theme. With them nothing is asked of the
  // server at all: no load runs again, so the page and the map stay exactly as they are and only change colour
  function switchTheme(event: SubmitEvent) {
    event.preventDefault()

    rememberTheme(other)
    picked = other
  }

  // ── The passport ──

  // Held up over whatever page is open. The address says /me while it is, so a reload or a shared link lands on
  // the page of the same name, and Back puts it away
  const ME = resolve('/me')
  let sheet = $state<HTMLDialogElement>()
  const passport = $derived(page.state.passport)

  async function holdUp(replace: boolean) {
    const result = await preloadData(ME)
    if (result.type !== 'loaded' || result.status !== 200)
      return false

    await goto(ME, {
      shallow: true,
      replace,
      state: { passport: result.data as NonNullable<App.PageState['passport']> },
    })
    return true
  }

  async function openPassport(event: MouseEvent) {
    // A new tab or window is still the link's to open, and on /me there's nothing to hold it over
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || page.route.id === '/me')
      return

    event.preventDefault()
    if (!await holdUp(false))
      await goto(ME)
  }

  function putAway() {
    if (page.state.passport)
      history.back()
  }

  // A change made in it reaches the page underneath too, where the same follows show
  async function reread() {
    await refreshAll()
    await holdUp(true)
  }

  $effect(() => {
    if (passport && !sheet?.open)
      sheet?.showModal()
    else if (!passport && sheet?.open)
      sheet.close()
  })
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
  <link rel="apple-touch-icon" href={asset('apple-touch-icon.png')} />
  <meta name="theme-color" content={PAGE_COLORS[theme]} />
</svelte:head>

<!-- Noise that pushes a sheet's outline around by a few pixels, so paper has the edge of something cut by hand.
     Two of them, so neighbouring sheets don't share a silhouette. Zero-sized and not hidden, because a filter
     inside a display: none svg stops working in some browsers -->
<svg class="filters" width="0" height="0" aria-hidden="true" focusable="false">
  <filter id="deckle" x="-10%" y="-10%" width="120%" height="120%">
    <feTurbulence type="fractalNoise" baseFrequency="0.03 0.045" numOctaves="2" seed="4" result="noise" />
    <feDisplacementMap in="SourceGraphic" in2="noise" scale="6" xChannelSelector="R" yChannelSelector="G" />
  </filter>
  <filter id="deckle-b" x="-10%" y="-10%" width="120%" height="120%">
    <feTurbulence type="fractalNoise" baseFrequency="0.045 0.03" numOctaves="2" seed="17" result="noise" />
    <feDisplacementMap in="SourceGraphic" in2="noise" scale="6" xChannelSelector="G" yChannelSelector="R" />
  </filter>
</svg>

<header class="site-header" bind:offsetHeight={headerHeight}>
  <div class="inner">
    <a class="brand" href={resolve('/')} title="where.is">
      <Mark label="where.is" class="mark" />
    </a>
    <nav>
      <button type="button" class="about" title={t('nav.about')} aria-label={t('nav.about')} onclick={() => aboutOpen = true}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="6.5" />
          <path d="M8 7.2v4.3" />
          <circle cx="8" cy="4.8" r="0.6" />
        </svg>
      </button>
      <form class="locales" method="POST" action={resolve('/locale')} aria-label={t('nav.language')}>
        <button type="submit" name="locale" value="en" lang="en" disabled={data.locale === 'en'}>EN</button>
        <button type="submit" name="locale" value="de" lang="de" disabled={data.locale === 'de'}>DE</button>
      </form>
      <form class="themes" method="POST" action={resolve('/theme')} aria-label={t('nav.theme')} onsubmit={switchTheme}>
        <button type="submit" name="theme" value={other} title={t(other === 'dark'
          ? 'nav.toDark'
          : 'nav.toLight')} aria-label={t(other === 'dark'
            ? 'nav.toDark'
            : 'nav.toLight')}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            {#if other === 'dark'}
              <path d="M13.6 9.8A6 6 0 0 1 6.2 2.4 6 6 0 1 0 13.6 9.8Z" />
            {:else}
              <circle cx="8" cy="8" r="3" />
              <path d="M8 .8v2.4M8 12.8v2.4M.8 8h2.4M12.8 8h2.4M2.9 2.9l1.7 1.7M11.4 11.4l1.7 1.7M2.9 13.1l1.7-1.7M11.4 4.6l1.7-1.7" />
            {/if}
          </svg>
        </button>
      </form>
      {#if data.user}
        <!-- Words on a wide screen. On a phone they'd wrap the header onto two rows, so each turns into its glyph
             and the word stays for screen readers -->
        {#if data.user.role === 'owner'}
          <a class="glyphed" href={resolve('/admin')} title={t('nav.admin')}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2 4h12M2 8h12M2 12h12" />
              <circle cx="5" cy="4" r="1.7" />
              <circle cx="11" cy="8" r="1.7" />
              <circle cx="7" cy="12" r="1.7" />
            </svg>
            <span class="word">{t('nav.admin')}</span>
          </a>
        {/if}
        <a class="glyphed" href={ME} title={data.user.email} onclick={openPassport}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <rect x="3.5" y="1.5" width="9" height="13" rx="1" />
            <circle cx="8" cy="7" r="2.4" />
            <path d="M6 11.5h4" />
          </svg>
          <span class="word">{t('nav.passport')}</span>
        </a>
        <form method="POST" action={resolve('/logout')}>
          <button class="out glyphed" type="submit" title={t('nav.signOut')}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M9 2.5H3.5v11H9M7 8h7M11.5 5.5 14 8l-2.5 2.5" />
            </svg>
            <span class="word">{t('nav.signOut')}</span>
          </button>
        </form>
      {:else}
        <a href={resolve(loginPath(page.url.pathname + page.url.search))}>{t('nav.signIn')}</a>
      {/if}
    </nav>
  </div>
  {#if data.viewingAs}
    <!-- Inside the header, so it stays in view and counts towards the height the map leaves free -->
    <form class="preview" method="POST" action={resolve('/view-as')}>
      <p>{t(`preview.${data.viewingAs}`)}</p>
      <button type="submit">{t('preview.back')}</button>
    </form>
  {/if}
</header>

<div style:--header-height={headerHeight
  ? `${headerHeight}px`
  : undefined}>
  {@render children()}
</div>

<Toasts />

<IntroLetter unread={data.unread} signedIn={Boolean(data.user)} bind:open={aboutOpen} />

<!-- A click that lands on the dialog and not on something inside it is a click on the table around the passport -->
<dialog class="sheet" bind:this={sheet} aria-label={t('passport.title')} onclose={putAway} onclick={event => event.target === sheet && putAway()}>
  {#if passport}
    <div class="held">
      <button type="button" class="shut" onclick={putAway}>{t('viewer.close')}</button>
      <ReaderPassport data={passport} saved={reread} />
    </div>
  {/if}
</dialog>

<style lang="scss">
  .filters {
    position: absolute;
  }

  // A strip of airmail red, so there's no mistaking a borrowed pair of eyes for my own
  .preview {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1rem;
    align-items: center;
    justify-content: center;
    padding: 0.4rem 1rem;
    background: var(--stamp);
    color: var(--paper-light);
    font-family: var(--font-type);
    font-size: 0.9rem;

    p {
      margin: 0;
    }

    button {
      padding: 0.2rem 0.7rem;
      border-color: var(--paper-light);
      color: var(--paper-light);
      font-size: 0.85rem;

      &:hover:not(:disabled) {
        background: var(--paper-light);
        color: var(--stamp);
      }
    }
  }

  .site-header {
    position: sticky;
    top: 0;
    z-index: 10;
    border-bottom: 1.5px dashed var(--line);
    background: color-mix(in srgb, var(--paper) 92%, transparent);
    backdrop-filter: blur(4px);
  }

  // The mark holds the left edge and everything else the right. Short of room, the nav wraps under itself and
  // stays on its side
  .inner {
    display: flex;
    gap: 0.5rem 1rem;
    align-items: center;
    justify-content: space-between;
    padding: 0.6rem 1.25rem;
  }

  // The mark leans like a stamp and straightens up under the pointer
  .brand {
    display: inline-block;
    color: var(--ink);
    rotate: -6deg;
    transition: rotate 160ms ease-out;

    :global(.mark) {
      display: block;
      width: 2.1rem;
      height: 2.1rem;
    }

    &:hover {
      rotate: 0deg;
    }
  }

  nav {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1rem;
    align-items: center;
    justify-content: flex-end;
    font-size: 0.95rem;

    form {
      margin: 0;
    }
  }

  .locales {
    display: flex;
    gap: 0.3rem;

    button {
      padding: 0.1rem 0.4rem;
      border-width: 1px;
      border-style: dashed;
      font-size: 0.75rem;
      rotate: 2deg;

      &:first-child {
        rotate: -2deg;
      }

      // The current language reads as inked rather than greyed out
      &:disabled {
        border-style: solid;
        background: var(--ink);
        color: var(--paper-light);
        opacity: 1;
      }
    }
  }

  .themes button,
  .about {
    display: inline-grid;
    place-items: center;
    width: 1.45rem;
    height: 1.45rem;
    padding: 0;
    border-width: 1px;
    border-style: dashed;
    border-radius: 50%;
    rotate: -4deg;

    svg {
      width: 0.85rem;
      height: 0.85rem;
      fill: currentColor;
      stroke: currentColor;
      stroke-width: 1.4;
      stroke-linecap: round;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .brand {
      transition: none;
    }
  }

  .out {
    padding: 0.25rem 0.7rem;
    font-size: 0.8rem;
  }

  .glyphed svg {
    display: none;
  }

  // On a phone the nav is one row of paper discs like the theme switch: only the language there isn't, then the
  // glyphs, their words kept for screen readers
  @media (max-width: 47.99rem) {
    nav {
      flex-wrap: nowrap;
      gap: 0.5rem;
    }

    .locales button:disabled {
      display: none;
    }

    .themes button,
    .about,
    .glyphed {
      width: 2.1rem;
      height: 2.1rem;
    }

    .glyphed {
      display: inline-grid;
      place-items: center;
      padding: 0;
      border: 1px dashed currentColor;
      border-radius: 50%;
      color: var(--ink);
      text-decoration: none;
      rotate: 3deg;

      &:nth-of-type(2n) {
        rotate: -3deg;
      }

      svg {
        display: block;
        width: 1rem;
        height: 1rem;
        fill: none;
        stroke: currentColor;
        stroke-width: 1.4;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
    }

    .word {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  }

  // ── The passport ──

  .sheet {
    width: 100vw;
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 1rem;
    overflow-y: auto;
    border: 0;
    background: transparent;
    color: inherit;

    &::backdrop {
      background: var(--scrim);
    }
  }

  .held {
    display: grid;
    max-width: 62rem;
    margin: 0 auto;
  }

  .shut {
    justify-self: end;
    padding: 0.25rem 0.7rem;
    background: var(--paper-light);
    font-size: 0.8rem;
  }
</style>
