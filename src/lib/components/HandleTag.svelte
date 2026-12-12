<script lang="ts">
  import type { ResolvedPathname } from '$app/types'

  interface Props {
    /** As it's written in an address, @sam or / */
    handle: string
    href?: ResolvedPathname
    /** For a space that's shut: the tag goes grey and the handle is struck through */
    struck?: boolean
    class?: string
  }

  const { handle, href, struck = false, class: className = '' }: Props = $props()
</script>

<!-- A space's address on a luggage tag: kraft card, a punched hole at the pointed end, the handle typed on it. The cut
     is on the inner card, so a focus ring round the link isn't clipped with it -->
{#if href}
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the caller hands it over resolved -->
  <a class="tag {className}" class:struck {href}><span class="card">{handle}</span></a>
{:else}
  <span class="tag {className}" class:struck><span class="card">{handle}</span></span>
{/if}

<style lang="scss">
  .tag {
    display: inline-flex;
    max-width: 100%;
    color: var(--ink);
    font-family: var(--font-type);
    font-size: 1em;
    letter-spacing: 0.02em;
    line-height: 1.2;
    text-decoration: none;
    rotate: -1.2deg;
    filter: drop-shadow(0 1px 0 color-mix(in srgb, var(--edge) 28%, transparent));
  }

  .card {
    position: relative;
    min-width: 0;
    padding: 0.3rem 0.8rem 0.3rem 1.6rem;
    overflow-wrap: anywhere;
    background-color: color-mix(in srgb, var(--gold) 24%, var(--paper-light));
    background-image: linear-gradient(color-mix(in srgb, var(--paper-light) 35%, transparent), color-mix(in srgb, var(--paper-light) 35%, transparent)), var(--grain-kraft);
    background-size: auto, 384px;
    background-blend-mode: normal, var(--grain-blend);
    // The corners at the hole end are cut off, the way a tag is
    clip-path: polygon(0.7rem 0, 100% 0, 100% 100%, 0.7rem 100%, 0 calc(50% + 0.45rem), 0 calc(50% - 0.45rem));

    // At night the kraft scan multiplies down to near black, so the card goes without it, a shade lighter than the sheet
    :global(:root[data-theme='dark']) & {
      background-color: color-mix(in srgb, var(--gold) 26%, var(--paper-light));
      background-image: none;
    }

    // The punched hole, showing the card underneath
    &::before {
      content: '';
      position: absolute;
      top: 50%;
      left: 0.55rem;
      width: 0.5rem;
      height: 0.5rem;
      border: 1.5px solid color-mix(in srgb, var(--edge) 45%, transparent);
      border-radius: 50%;
      background: var(--paper-light);
      translate: 0 -50%;
    }
  }

  a.tag:hover {
    color: var(--stamp);

    .card {
      text-decoration: underline;
      text-decoration-color: var(--stamp);
      text-underline-offset: 0.2em;
    }
  }

  .struck {
    color: var(--sepia);

    .card {
      background-color: color-mix(in srgb, var(--line) 45%, var(--paper-light));
      background-image: none;
      text-decoration: line-through;
      text-decoration-color: var(--stamp);
    }
  }
</style>
