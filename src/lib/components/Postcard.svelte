<script lang="ts">
  import type { Snippet } from 'svelte'

  interface Props {
    children: Snippet
    /** The right half of a postcard back, for dates and stamps */
    address?: Snippet
    tag?: 'article' | 'li' | 'header' | 'section' | 'div'
    /** Alternating tilt, for postcards in a stack */
    tilt?: boolean
    /** Lifts on hover, for postcards that link somewhere */
    lift?: boolean
    class?: string
  }

  const { children, address, tag = 'article', tilt = true, lift = false, class: className = '' }: Props = $props()
</script>

<svelte:element this={tag} class="postcard {className}" class:tilt class:lift class:split={Boolean(address)}>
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
  .postcard {
    --tilt: 0deg;
    --lift: 0;

    position: relative;
    display: grid;
    gap: 1rem;
    padding: 1.25rem 1.25rem 1rem;
    border: 1px solid var(--line);
    border-radius: 2px;
    background-color: var(--paper-light);
    box-shadow: var(--shadow);
    rotate: var(--tilt);
    translate: 0 var(--lift);
    transition: translate 160ms ease-out, box-shadow 160ms ease-out;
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

    box-shadow: 0 2px 4px rgb(31 58 95 / 14%), 0 14px 28px -8px rgb(31 58 95 / 26%);
  }

  // Faint ruled lines, like the writing side of a card
  .message {
    min-width: 0;
    background-image: repeating-linear-gradient(to bottom, transparent 0 calc(1.6em - 1px), rgb(205 191 163 / 22%) calc(1.6em - 1px) 1.6em);
    background-position: 0 0.35em;

    > :global(:first-child) {
      margin-top: 0;
    }

    > :global(:last-child) {
      margin-bottom: 0;
    }
  }

  .address {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    align-items: center;
    padding-top: 0.75rem;
    border-top: 1px dashed var(--line);
  }

  @media (min-width: 40rem) {
    .split {
      grid-template-columns: minmax(0, 1fr) minmax(11rem, 17rem);
      gap: 1.5rem;
    }

    .address {
      flex-direction: column;
      align-items: flex-end;
      align-content: flex-start;
      padding: 0 0 0 1.5rem;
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
