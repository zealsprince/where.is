<script lang="ts">
  import type { Tool } from '#lib/components/ToolGlyph.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'

  interface Props {
    figure: string | number
    /** What the figure counts, in a word or two: trips, stops */
    caption: string
    glyph?: Tool
    /** stacked puts the caption under the figure, for a few of them side by side */
    stacked?: boolean
    class?: string
  }

  const { figure, caption, glyph, stacked = false, class: className = '' }: Props = $props()
</script>

<!-- A count with what it counts, kept together on one line so the number never ends up alone -->
<span class="tally {className}" class:stacked>
  {#if glyph}
    <span class="glyph"><ToolGlyph tool={glyph} /></span>
  {/if}
  <span class="figure">{figure}</span>
  <span class="caption">{caption}</span>
</span>

<style lang="scss">
  .tally {
    display: inline-flex;
    gap: 0.35rem;
    align-items: baseline;
    color: var(--ink);
    white-space: nowrap;
  }

  .glyph {
    align-self: center;
    color: var(--sepia);
  }

  .figure {
    font-family: var(--font-type);
    font-size: 1.15rem;
    line-height: 1.1;
  }

  .caption {
    color: var(--sepia);
    font-size: 0.85rem;
  }

  .stacked {
    display: inline-grid;
    grid-template-columns: auto 1fr;
    gap: 0 0.4rem;

    .glyph {
      grid-row: 1;
    }

    .figure {
      grid-row: 1;
      font-size: 1.5rem;
    }

    .caption {
      grid-column: 1 / -1;
      font-family: var(--font-type);
      font-size: 0.72rem;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
  }
</style>
