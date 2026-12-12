<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Tool } from '#lib/components/ToolGlyph.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'

  interface Props {
    /** What would be here, in one plain sentence */
    text: string
    /** The mark of what's missing, drawn faintly in an empty frame */
    glyph?: Tool
    /** A mark of the page's own in place of the glyph, like the site's stamp on the landing */
    mark?: Snippet
    /** Compact in a card column or a sidebar, page when the list is all the page has */
    size?: 'compact' | 'page'
    /** What the reader can do about it: a phrase, or a link or button the page already offers */
    children?: Snippet
    class?: string
  }

  const { text, glyph, mark, size = 'compact', children, class: className = '' }: Props = $props()
</script>

<!-- A list with nothing in it yet: a dashed slip where the cards would lie, with an empty frame for what's missing -->
<div class="empty {size} {className}">
  {#if mark}
    <span class="mark" aria-hidden="true">{@render mark()}</span>
  {:else if glyph}
    <span class="frame" aria-hidden="true"><ToolGlyph tool={glyph} /></span>
  {/if}
  <div class="words">
    <p>{text}</p>
    {#if children}
      <p class="pointer">{@render children()}</p>
    {/if}
  </div>
</div>

<style lang="scss">
  @use 'styles/type';

  .empty {
    display: flex;
    gap: 0.85rem;
    align-items: center;
    min-width: 0;
    margin: 0 0 1.5rem;
    padding: 0.8rem 1rem;
    border: 1.5px dashed var(--line);
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--paper-light) 45%, transparent);
  }

  .words {
    display: grid;
    gap: 0.3rem;
    min-width: 0;

    p {
      margin: 0;
      text-wrap: pretty;
    }

    > :first-child {
      @include type.body-small;
    }
  }

  // Points at what the page already offers. A link or a button in here stays the size of the words around it
  .pointer {
    @include type.label;

    color: var(--ink-soft);

    :global(button) {
      padding: 0.3rem 0.75rem;

      @include type.control-small;
    }
  }

  .mark {
    flex: none;
  }

  // A passport photo with nobody in it, the same frame a card without a name gets
  .frame {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.3rem;
    height: 2.3rem;
    border: 1.5px dashed var(--line);
    border-radius: 50%;
    color: var(--sepia);

    :global(.tool-glyph) {
      width: 1rem;
      height: 1rem;
    }
  }

  // ── The whole page ──

  // Centred, with the frame a blank postage stamp: perforated round the edge and nothing printed on it yet
  .page {
    flex-direction: column;
    gap: 1rem;
    padding: 2rem 1.5rem 2.25rem;
    text-align: center;

    .words {
      gap: 0.6rem;
      justify-items: center;
      max-width: 30rem;

      > :first-child {
        @include type.body;
      }
    }

    .frame {
      position: relative;
      width: 4.25rem;
      height: 5rem;
      padding: 0.35rem;
      border: 2px dotted var(--line);
      border-radius: 2px;
      rotate: -3deg;
      background: color-mix(in srgb, var(--paper-light) 70%, transparent);

      // The printed border inside the perforation
      &::before {
        content: '';
        position: absolute;
        inset: 0.4rem;
        border: 1px solid var(--line);
      }

      :global(.tool-glyph) {
        width: 1.6rem;
        height: 1.6rem;
      }
    }
  }
</style>
