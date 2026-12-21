<script lang="ts">
  import type { Snippet } from 'svelte'
  import Airmail from '#lib/components/postal/Airmail.svelte'

  interface Props {
    children: Snippet
    /** The right half of a postcard back, for dates and stamps */
    address?: Snippet
    tag?: 'article' | 'li' | 'header' | 'section' | 'div'
    /** Alternating tilt, for postcards in a stack */
    tilt?: boolean
    /** Lifts on hover, for postcards that link somewhere */
    lift?: boolean
    /** Red and blue stripes along the top edge */
    airmail?: boolean
    class?: string
    // Anything else, like an attachment, goes onto the card's own element
    [key: string | symbol]: unknown
  }

  const { children, address, tag = 'article', tilt = true, lift = false, airmail = false, class: className = '', ...rest }: Props = $props()
</script>

<svelte:element this={tag} {...rest} class="postcard {className}" class:tilt class:lift class:split={Boolean(address)} class:airmail class:torn={!airmail}>
  {#if airmail}
    <Airmail class="edge" />
  {/if}
  <div class="message">
    {@render children()}
  </div>
  {#if address}
    <div class="address">
      {@render address()}
    </div>
  {/if}
</svelte:element>

<style lang="scss">
  // The paper comes from the torn sheet behind the card. An airmail card is the exception below
  .postcard {
    --tilt: 0deg;
    --lift: 0;
    --top: 1.25rem;
    --edge: 0 1px 0 color-mix(in srgb, var(--edge) 16%, transparent);

    position: relative;
    display: grid;
    gap: 1rem;
    padding: var(--top) 1.25rem 1rem;
    rotate: var(--tilt);
    translate: 0 var(--lift);
    transition: translate 160ms ease-out, box-shadow 160ms ease-out;
  }

  // The printed band runs dead straight along the top, and a wandering edge under it would show. So this card
  // keeps a cut edge and its own paper. The band is 10px tall, which --top makes room for
  .airmail {
    --top: calc(1.25rem + 10px);

    border: 1px solid var(--line);
    border-radius: 2px;
    background-color: var(--paper-light);
    background-image: linear-gradient(color-mix(in srgb, var(--paper-light) 60%, transparent), color-mix(in srgb, var(--paper-light) 60%, transparent)), var(--grain-paper);
    background-size: auto, 512px;
    background-blend-mode: normal, var(--grain-blend);
    box-shadow: var(--edge), var(--shadow);

    :global(.edge) {
      position: absolute;
      top: 0;
      left: 0;
    }
  }

  .tilt:nth-child(odd) {
    --tilt: -0.6deg;
  }

  .tilt:nth-child(even) {
    --tilt: 0.6deg;
  }

  .lift:hover,
  .lift:focus-within {
    --lift: -3px;
    --torn-lift: 0 12px 16px color-mix(in srgb, var(--shade) 22%, transparent);
  }

  .airmail.lift:hover,
  .airmail.lift:focus-within {
    box-shadow: var(--edge), 0 2px 4px color-mix(in srgb, var(--shade) 14%, transparent), 0 14px 28px -8px color-mix(in srgb, var(--shade) 26%, transparent);
  }

  // Faint ruled lines, like the writing side of a card
  .message {
    min-width: 0;
    background-image: repeating-linear-gradient(to bottom, transparent 0 calc(1.6em - 1px), color-mix(in srgb, var(--line) 22%, transparent) calc(1.6em - 1px) 1.6em);
    background-position: 0 0.35em;

    > :global(:first-child) {
      margin-top: 0;
    }

    > :global(:last-child) {
      margin-bottom: 0;
    }
  }

  // Kraft out to the card's edges, like the plainer side of a postcard. On a torn card the kraft is cut by the
  // same hand, so it gets its own wandering edge and never shows a straight one past the paper's
  .address {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    align-items: center;
    margin: 0 -1.25rem -1rem;
    padding: 0.75rem 1.25rem 1rem;
    border-top: 1px dashed var(--line);
    isolation: isolate;

    &::before {
      content: '';
      position: absolute;
      inset: 0;
      z-index: -1;
      background-color: var(--paper-light);
      background-image: linear-gradient(color-mix(in srgb, var(--paper-light) 80%, transparent), color-mix(in srgb, var(--paper-light) 80%, transparent)), var(--grain-kraft);
      background-size: auto, 512px;
      background-blend-mode: normal, var(--grain-blend);
    }
  }

  .torn .address::before {
    // A hair inside the card, whichever of its sides the kraft reaches
    inset: 2px;
    filter: url('#deckle-b');
  }

  @media (min-width: 40rem) {
    .split {
      grid-template-columns: minmax(0, 1fr) minmax(11rem, 17rem);
      gap: 1.5rem;
    }

    .address {
      flex-direction: column;
      align-items: flex-end;
      // One line the column's full width. Wrapped, the line only grew as wide as its widest item and sat at the left,
      // which pulled the photo piles and stamps off to that side
      flex-wrap: nowrap;
      margin: calc(var(--top) * -1) -1.25rem -1rem 0;
      padding: var(--top) 1.25rem 1rem 1.5rem;
      border-top: 0;
      border-left: 1.5px dashed var(--line);
      text-align: right;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .postcard {
      transition: none;
    }

    .lift:hover,
    .lift:focus-within {
      --lift: 0;
    }
  }
</style>
