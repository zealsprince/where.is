<script lang="ts">
  import type { Snippet } from 'svelte'

  interface Props {
    children: Snippet
    /** rubber is an inked impression, postage a perforated paper stamp */
    variant?: 'rubber' | 'postage'
    tone?: 'stamp' | 'ink' | 'sepia'
    size?: 'small' | 'medium' | 'large'
    tilt?: number
    class?: string
  }

  const { children, variant = 'rubber', tone = 'stamp', size = 'medium', tilt = -3, class: className = '' }: Props = $props()
</script>

<span class="stamp {variant} {tone} {size} {className}" style:--tilt="{tilt}deg">
  <span class="face">{@render children()}</span>
</span>

<style lang="scss">
  .stamp {
    --tone: var(--stamp);

    display: inline-block;
    max-width: 100%;
    font-family: var(--font-type);
    line-height: 1.1;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    vertical-align: middle;
    rotate: var(--tilt);
  }

  .ink {
    --tone: var(--ink);
  }

  .sepia {
    --tone: var(--sepia);
  }

  .face {
    display: block;
    overflow-wrap: anywhere;
    text-align: center;
    text-wrap: balance;
  }

  .rubber {
    padding: 2px;
    border: 2px solid var(--tone);
    border-radius: 6px;
    color: var(--tone);

    .face {
      padding: 0.2em 0.55em;
      border: 1px dashed var(--tone);
      border-radius: 4px;
    }
  }

  // The hole pattern repeats across the whole stamp, the face covers all of it but the edge
  .postage {
    padding: 5px;
    background: radial-gradient(circle, transparent 2.4px, var(--paper-light) 2.9px) -4px -4px / 8px 8px;
    filter: drop-shadow(0 1px 1px rgb(31 58 95 / 20%));

    .face {
      padding: 0.35em 0.6em;
      border: 1px solid var(--tone);
      background: var(--paper-light);
      color: var(--tone);
    }
  }

  .small {
    font-size: 0.72rem;
  }

  .medium {
    font-size: 0.9rem;
  }

  .large {
    font-size: clamp(2.2rem, 1.6rem + 3vw, 3.6rem);
    letter-spacing: 0.04em;
    text-transform: none;

    &.rubber {
      padding: 4px;
      border-width: 4px;
      border-radius: 12px;

      .face {
        padding: 0.1em 0.4em 0.15em;
        border-width: 2px;
        border-radius: 8px;
      }
    }
  }
</style>
