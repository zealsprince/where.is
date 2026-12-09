<script lang="ts">
  import type { ResolvedPathname } from '$app/types'
  import Stamp from '#lib/components/Stamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  interface Hole {
    href: ResolvedPathname
    label: string
    figure: string | number
    line: string
    urgent?: boolean
  }

  interface Props {
    holes: readonly Hole[]
  }

  const { holes }: Props = $props()
  const { t } = useI18n()
</script>

<!-- One pigeonhole per corner of the admin: how much is in it, and one line about what's on top -->
<ul class="holes plain-list">
  {#each holes as hole (hole.href)}
    <li>
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- every hole comes resolved from the page -->
      <a class="hole torn" href={hole.href}>
        <span class="label">{hole.label}</span>
        <span class="figure">{hole.figure}</span>
        <span class="line">{hole.line}</span>
        {#if hole.urgent}
          <Stamp size="small" tilt={6} class="flag">{t('admin.home.needsYou')}</Stamp>
        {/if}
      </a>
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
    gap: 0.15rem;
    height: 100%;
    padding: 0 1rem 0.9rem;
    color: inherit;
    text-decoration: none;
    transition: translate 160ms ease-out;

    &:hover,
    &:focus-visible {
      --torn-lift: 0 12px 16px color-mix(in srgb, var(--shade) 22%, transparent);

      color: inherit;
      translate: 0 -2px;
    }

    :global(.flag) {
      position: absolute;
      top: 2.6rem;
      right: 0.9rem;
    }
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

  .figure {
    font-family: var(--font-type);
    font-size: 2.6rem;
    line-height: 1.1;
    overflow-wrap: anywhere;
  }

  .line {
    color: var(--ink-soft);
    font-size: 0.95rem;
    line-height: 1.35;
  }

  @media (prefers-reduced-motion: reduce) {
    .hole {
      transition: none;

      &:hover,
      &:focus-visible {
        translate: none;
      }
    }
  }
</style>
