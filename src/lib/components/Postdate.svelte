<script lang="ts">
  interface Props {
    /** The whole line, date and all, as the strings word it: Joined Dec 1, 2026 */
    text: string
    /** For machines, when there's a date in it */
    datetime?: string
    tone?: 'sepia' | 'ink' | 'stamp'
  }

  const { text, datetime, tone = 'sepia' }: Props = $props()
</script>

<!-- A date struck from a roller: the typewriter face between two rules -->
{#if datetime}
  <time class="postdate {tone}" {datetime}>{text}</time>
{:else}
  <span class="postdate {tone}">{text}</span>
{/if}

<style lang="scss">
  .postdate {
    display: inline-block;
    max-width: 100%;
    padding: 0.05rem 0.1rem;
    border-block: 1px solid color-mix(in srgb, currentcolor 55%, transparent);
    font-family: var(--font-type);
    font-size: 0.74rem;
    letter-spacing: 0.07em;
    line-height: 1.5;
    text-transform: uppercase;
    // Short enough for one line on any card. Should a long one meet a narrow card, it splits in even halves
    text-wrap: balance;
  }

  .sepia {
    color: var(--sepia);
  }

  .ink {
    color: var(--ink-soft);
  }

  .stamp {
    color: var(--stamp);
  }
</style>
