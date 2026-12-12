<script lang="ts">
  import type { ResolvedPathname } from '$app/types'
  import Stamp from '#lib/components/Stamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  interface Hole {
    /** Without one the hole is a plate that only says what's set */
    href?: ResolvedPathname
    label: string
    figure: string | number
    line: string
    /** A second, smaller count that leads the line, so the number and its words stay on one line */
    count?: number
    /** A state struck on the hole as a rubber stamp, open or closed say */
    mark?: { text: string, tone: 'ink' | 'sepia' | 'stamp' }
    urgent?: boolean
  }

  interface Props {
    holes: readonly Hole[]
  }

  const { holes }: Props = $props()
  const { t } = useI18n()
</script>

{#snippet inside(hole: Hole)}
  <span class="label">{hole.label}</span>
  <span class="figure">{hole.figure}</span>
  <span class="line">
    <!-- Held to the first word by a no-break space, so the count never sits on a line by itself -->
    {#if hole.count !== undefined}<span class="count-chip" class:urgent={hole.urgent}>{hole.count}</span>&nbsp;{/if}{hole.line}
  </span>
  {#if hole.urgent}
    <Stamp size="small" tilt={6} class="flag">{t('admin.home.needsYou')}</Stamp>
  {:else if hole.mark}
    <Stamp size="small" tone={hole.mark.tone} tilt={5} class="flag">{hole.mark.text}</Stamp>
  {/if}
{/snippet}

<!-- One pigeonhole per corner of the admin: how much is in it, and one line about what's on top -->
<ul class="holes plain-list">
  {#each holes as hole (hole.href ?? hole.label)}
    <li>
      {#if hole.href}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- every hole comes resolved from the page -->
        <a class="hole torn" href={hole.href}>{@render inside(hole)}</a>
      {:else}
        <div class="hole torn">{@render inside(hole)}</div>
      {/if}
    </li>
  {/each}
</ul>

<style lang="scss">
  .holes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(13.5rem, 1fr));
    gap: 1rem;
    margin: 0;
  }

  // A pigeonhole in a sorting frame: a label on the rail, then what's inside
  .hole {
    position: relative;
    display: grid;
    grid-template-rows: auto auto 1fr;
    gap: 0.15rem;
    height: 100%;
    padding: 0 1rem 0.9rem;
    container-type: inline-size;
    color: inherit;
    text-decoration: none;
    transition: translate 160ms ease-out;

    :global(.flag) {
      position: absolute;
      top: 2.6rem;
      right: 0.9rem;
    }
  }

  a.hole:hover,
  a.hole:focus-visible {
    --torn-lift: 0 12px 16px color-mix(in srgb, var(--shade) 22%, transparent);

    color: inherit;
    translate: 0 -2px;
  }

  .label {
    margin: 0 -1rem 0.5rem;
    padding: 0.45rem 1rem 0.35rem;
    border-bottom: 1.5px dashed var(--line);
    background-color: var(--paper-light);
    background-image: linear-gradient(color-mix(in srgb, var(--paper-light) 70%, transparent), color-mix(in srgb, var(--paper-light) 70%, transparent)), var(--grain-kraft);
    background-size: auto, 512px;
    background-blend-mode: normal, var(--grain-blend);
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.82rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  // Scaled to the hole, so a word like Closed fits the narrowest one the grid makes
  .figure {
    font-family: var(--font-type);
    font-size: clamp(1.8rem, 20cqi, 2.6rem);
    line-height: 1.1;
    overflow-wrap: anywhere;
  }

  // Worded to fit one line at the narrowest hole. A trip's title can still run long, and then it splits evenly rather
  // than leaving a word on its own
  .line {
    align-self: end;
    color: var(--ink-soft);
    font-size: 0.92rem;
    line-height: 1.35;
    text-wrap: balance;
  }

  .count-chip {
    margin-right: 0.1rem;
  }

  @media (prefers-reduced-motion: reduce) {
    .hole {
      transition: none;
    }

    a.hole:hover,
    a.hole:focus-visible {
      translate: none;
    }
  }
</style>
