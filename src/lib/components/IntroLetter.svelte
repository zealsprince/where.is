<script lang="ts">
  import type { LetterPromises } from '#lib/letter.ts'
  import { resolve } from '$app/paths'
  import { tick } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import { useI18n } from '#lib/i18n/context.ts'
  import { mapSentences } from '#lib/letter.ts'

  interface Props {
    // Opens by itself on the way in, until it's been read once
    unread: boolean
    signedIn: boolean
    // What the map shows this reader, so the letter promises nothing they won't find
    promises: LetterPromises
    // Set to open it again, from the line in the home page's sidebar
    open: boolean
  }

  let { unread, signedIn, promises, open = $bindable() }: Props = $props()
  const { t } = useI18n()

  let dialog = $state<HTMLDialogElement>()
  let sheet = $state<HTMLElement>()
  let read = $state(false)

  // Every time it opens, an envelope comes up, its flap lifts, the letter slides out folded in three and opens up.
  // The folds need the letter's height to cut it into thirds, so it's measured before anything moves
  const still = new MediaQuery('prefers-reduced-motion: reduce')
  let phase = $state<'measuring' | 'opening' | 'open'>('open')
  let height = $state(0)

  $effect(() => {
    if (!dialog)
      return

    if (open && !dialog.open) {
      phase = still.current
        ? 'open'
        : 'measuring'
      dialog.showModal()
      void unfold()
    }
    else if (!open && dialog.open) {
      dialog.close()
    }
  })

  async function unfold() {
    if (phase !== 'measuring')
      return

    await tick()
    height = sheet?.offsetHeight ?? 0
    phase = height
      ? 'opening'
      : 'open'
  }

  // The top fold is the last to open, so its end is the end of the whole thing
  function opened(event: AnimationEvent) {
    if (event.animationName.includes('unfold-top'))
      phase = 'open'
  }

  // However it's put away, the first time counts as read. Without scripts the button posts the form instead
  function putAway() {
    open = false
    phase = 'open'
    if (!unread || read)
      return

    read = true
    void fetch(resolve('/letter'), {
      method: 'POST',
      headers: { 'x-letter': 'fetch' },
    }).catch(() => {})
  }
</script>

{#snippet words(copy: boolean)}
  <h2 id={copy
    ? undefined
    : 'letter-greeting'}>{t('letter.greeting')}</h2>
  <p>{t('letter.what')}</p>
  <p>{mapSentences(promises).map(key => t(key)).join(' ')}</p>
  {#if !signedIn}
    <p>{t('letter.guests')} <a href={resolve('/login')}>{t('letter.signIn')}</a></p>
  {/if}
  <p class="sign">{t('letter.sign')}</p>
  <form method="POST" action={resolve('/letter')} onsubmit={(event) => {
    event.preventDefault()
    dialog?.close()
  }}>
    <button type="submit">{t('letter.close')}</button>
  </form>
{/snippet}

<!-- A click on the table around the letter puts it away too -->
<dialog class="letter-sheet" bind:this={dialog} aria-labelledby="letter-greeting" onclose={putAway} onclick={event => event.target === dialog && dialog?.close()}>
  <div class="stage" class:measuring={phase === 'measuring'} class:opening={phase === 'opening'} onanimationend={opened}>
    {#if phase === 'opening'}
      <div class="envelope" aria-hidden="true">
        <span class="inside"></span>
        <span class="flap"></span>
        <span class="pocket"></span>
      </div>
    {/if}

    <div class="paper">
      <article class="letter" bind:this={sheet}>
        {@render words(false)}
      </article>

      <!-- The letter's top and bottom thirds while it's still folded: paper on the back, the same words on the front.
           Copies for the eye only, gone once the letter lies flat -->
      {#if phase === 'opening'}
        {#each ['bottom', 'top'] as side (side)}
          <div class="fold {side}" aria-hidden="true" inert>
            <div class="face front">
              <div class="letter copy" style:height="{height}px">
                {@render words(true)}
              </div>
            </div>
            <div class="face back"></div>
          </div>
        {/each}
      {/if}
    </div>
  </div>
</dialog>

<style lang="scss">
  .letter-sheet {
    width: min(34rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    padding: 0;
    border: 0;
    background: none;
    overflow: visible;

    &::backdrop {
      background: rgb(31 30 40 / 35%);
    }
  }

  // A sheet of writing paper, lines and all
  .letter {
    max-height: calc(100dvh - 2rem);
    overflow: auto;
    padding: 2rem 2.25rem 1.5rem;
    border: 1px solid var(--line);
    background-color: var(--paper-light);
    background-image: repeating-linear-gradient(transparent 0 calc(1.7rem - 1px), color-mix(in srgb, var(--ink) 9%, transparent) calc(1.7rem - 1px) 1.7rem), var(--grain-paper);
    background-size: auto, 512px;
    background-blend-mode: normal, var(--grain-blend);
    box-shadow: var(--shadow);
    color: var(--ink);
    line-height: 1.7rem;

    h2 {
      margin: 0 0 0.6rem;
      font-family: var(--font-type);
    }

    p {
      margin: 0 0 1.7rem;
    }
  }

  .sign {
    font-family: var(--font-type);
    text-align: end;
  }

  form {
    display: flex;
    justify-content: center;
  }

  // The whole letter leans a little, folds and all
  .paper {
    position: relative;
    rotate: -0.6deg;
    transform-style: preserve-3d;
  }

  // ── The way it opens ──

  // Hidden for the moment it takes to measure the letter, so nothing shows before it's ready to move
  .measuring {
    visibility: hidden;
  }

  // Timings, in order: the envelope comes up, its flap lifts, the letter rises out of it, the envelope drops away
  // and the letter settles where it was, then the bottom third and the top third unfold
  .opening {
    --lift: 450ms;
    --out: 900ms;
    --drop: 1400ms;
    --unfold-bottom: 2050ms;
    --unfold-top: 2350ms;

    position: relative;
    perspective: 1400px;
    transform-style: preserve-3d;
    animation: rise 450ms cubic-bezier(0.2, 0.8, 0.3, 1) both;

    // Out and back down in one animation. Two on the same property would fight, the later one's fill winning
    .paper {
      animation: emerge 1150ms var(--out) both;
    }

    // Folded, only the middle third of the real letter shows. The folds cover the rest until they lie flat over
    // it, which is when they go and the letter shows whole
    .letter:not(.copy) {
      clip-path: inset(33.333% 0);
    }
  }

  @keyframes rise {
    from {
      translate: 0 60vh;
      rotate: 4deg;
    }
  }

  // Up and clear of the envelope's top edge, which sits a little above the folded letter's. It waits there while the
  // envelope falls away, then comes back down
  @keyframes emerge {
    0% {
      translate: 0 0;
      animation-timing-function: cubic-bezier(0.3, 0, 0.3, 1);
    }

    43.5%,
    65% {
      translate: 0 calc(-33.333% - 1.6rem);
      animation-timing-function: cubic-bezier(0.3, 0, 0.2, 1);
    }

    100% {
      translate: 0 0;
    }
  }

  // ── The envelope ──

  // Sized around the folded letter: the middle third, with a margin of paper all round. Every part has its own
  // depth, so the letter passes between the inside and the pocket and the open flap ends up behind it
  .envelope {
    position: absolute;
    top: calc(33.333% - 0.9rem);
    right: -0.9rem;
    left: -0.9rem;
    height: calc(33.333% + 1.8rem);
    transform-style: preserve-3d;
    animation: drop 450ms cubic-bezier(0.5, 0, 0.8, 0.4) var(--drop) both;

    span {
      position: absolute;
      inset: 0;
      border-radius: 4px;
      background-color: var(--paper-deep);
      background-image: var(--grain-kraft);
      background-size: 512px;
      background-blend-mode: var(--grain-blend);
    }
  }

  .envelope .inside {
    filter: brightness(0.82);
    transform: translateZ(-4px);
  }

  // The front's side and bottom flaps, cut into a V at the top where the letter comes out
  .envelope .pocket {
    clip-path: polygon(0 0, 50% 58%, 100% 0, 100% 100%, 0 100%);
    transform: translateZ(6px);
  }

  // Closed over the pocket at first. It swings up over its top edge and back behind the letter
  .envelope .flap {
    bottom: auto;
    height: 62%;
    clip-path: polygon(0 0, 100% 0, 50% 100%);
    filter: brightness(0.94);
    transform-origin: 50% 0;
    transform: translateZ(8px) rotateX(0deg);
    animation: lift 450ms cubic-bezier(0.4, 0, 0.2, 1) var(--lift) both;
  }

  @keyframes lift {
    to {
      filter: brightness(0.78);
      transform: translateZ(-6px) rotateX(180deg);
    }
  }

  // Down and off the screen. Fading it would flatten it, and the letter would lose its place between its parts
  @keyframes drop {
    to {
      translate: 0 100vh;
      rotate: -6deg;
    }
  }

  // ── The folds ──

  // A third of the letter on a hinge along its fold line. The bottom one folded up first and the top one down over
  // it, so the bottom opens first and sits a hair further back
  .fold {
    position: absolute;
    right: 0;
    left: 0;
    height: 33.333%;
    transform-style: preserve-3d;
  }

  .fold.bottom {
    top: 66.667%;
    transform-origin: 50% 0;
    animation: unfold-bottom 450ms cubic-bezier(0.4, 0, 0.2, 1) var(--unfold-bottom) both;
  }

  .fold.top {
    top: 0;
    transform-origin: 50% 100%;
    animation: unfold-top 450ms cubic-bezier(0.4, 0, 0.2, 1) var(--unfold-top) both;
  }

  @keyframes unfold-bottom {
    from {
      transform: translateZ(1px) rotateX(180deg);
    }

    to {
      transform: translateZ(1px) rotateX(0deg);
    }
  }

  @keyframes unfold-top {
    from {
      transform: translateZ(2px) rotateX(-180deg);
    }

    to {
      transform: translateZ(2px) rotateX(0deg);
    }
  }

  .face {
    position: absolute;
    inset: 0;
    overflow: hidden;
    backface-visibility: hidden;
  }

  // The front shows its own third of the words: a full-height copy of the letter pushed up to line it up
  .copy {
    position: absolute;
    right: 0;
    left: 0;
    overflow: hidden;
    box-shadow: none;
  }

  .top .copy {
    top: 0;
  }

  .bottom .copy {
    top: -200%;
  }

  .back {
    border: 1px solid var(--line);
    background-color: var(--paper-light);
    background-image: var(--grain-paper);
    background-size: 512px;
    background-blend-mode: var(--grain-blend);
    filter: brightness(0.95);
    transform: rotateX(180deg);
  }
</style>
