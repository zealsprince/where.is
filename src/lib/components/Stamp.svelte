<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { DateEdge, PostmarkKind } from '#lib/look.ts'
  import Postmark from '#lib/components/postal/Postmark.svelte'
  import StampFrame from '#lib/components/postal/StampFrame.svelte'
  import { inked } from '#lib/ink.ts'

  interface Props {
    children: Snippet
    /** rubber is an inked impression, postage a perforated paper stamp */
    variant?: 'rubber' | 'postage'
    tone?: 'stamp' | 'ink' | 'sepia'
    /** Any CSS colour, for a stamp struck in a trip's own ink. Wins over tone */
    color?: string
    size?: 'small' | 'medium' | 'large'
    tilt?: number
    /** Cancels the stamp with a postmark struck across its left edge. A kind picks which one */
    postmark?: boolean | PostmarkKind
    /** The border a rubber stamp is struck with */
    edge?: DateEdge
    class?: string
  }

  const { children, variant = 'rubber', tone = 'stamp', color, size = 'medium', tilt = -3, postmark = false, edge = 'dashed', class: className = '' }: Props = $props()
</script>

<!-- The postage frame is drawn in --stamp, so a custom ink has to set that too -->
<span class="stamp {variant} {tone} {size} edge-{edge} {className}" class:cancelled={postmark} style:--tilt="{tilt}deg" style:--tone={color} style:--stamp={color} {@attach inked()}>
  <span class="impression" class:inked={variant === 'rubber'}>
    {#if variant === 'postage'}
      <StampFrame class="frame" />
    {/if}
    <span class="face">{@render children()}</span>
  </span>
  {#if postmark}
    <Postmark kind={postmark === true
      ? 'wave'
      : postmark} class="postmark inked" />
  {/if}
</span>

<style lang="scss">
  .stamp {
    --tone: var(--stamp);

    position: relative;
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
    .impression {
      display: block;
      padding: 2px;
      border: 2px solid var(--tone);
      border-radius: 6px;
      color: var(--tone);
    }

    .face {
      padding: 0.2em 0.55em;
      border: 1px dashed var(--tone);
      border-radius: 4px;
    }
  }

  // The other borders a date can be struck in. Dashed is the one above
  .rubber.edge-pill {
    .impression,
    .face {
      border-radius: 999px;
    }

    .face {
      padding-inline: 0.9em;
      border-style: solid;
    }
  }

  .rubber.edge-double {
    .impression {
      border-width: 1px;
      border-radius: 0;
    }

    .face {
      border: 2px solid var(--tone);
      border-radius: 0;
    }
  }

  // Open at both ends, like a line struck from a roller
  .rubber.edge-rule {
    .impression {
      padding-inline: 0;
      border-width: 2px 0;
      border-radius: 0;
    }

    .face {
      border-width: 1px 0;
      border-style: solid;
      border-radius: 0;
    }
  }

  // The frame stretches behind the face, and the padding keeps the name inside its inner border
  .postage {
    filter: drop-shadow(0 1px 1px color-mix(in srgb, var(--shade) 20%, transparent));

    .impression {
      position: relative;
      display: grid;
      place-items: center;
      min-width: 7em;
      min-height: 5em;
      padding: 0.8em 0.9em;
      color: var(--tone);
    }

    :global(.frame) {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }

    .face {
      position: relative;
      max-width: 8em;
      overflow-wrap: break-word;
      font-size: 0.85em;
      letter-spacing: 0.05em;
    }
  }

  // The ring hangs off the left edge, so the margin keeps it inside whatever holds the stamp
  .cancelled {
    margin-left: 2.2em;

    :global(.postmark) {
      position: absolute;
      top: 50%;
      left: -2.6em;
      z-index: 1;
      width: 4.4em;
      height: 3.2em;
      color: var(--ink);
      opacity: var(--cancel);
      mix-blend-mode: var(--ink-blend);
      pointer-events: none;
      translate: 0 -50%;
      rotate: -12deg;
      // Swapped, so the postmark takes a different patch of grunge than the stamp under it
      mask-position: var(--grain-y, 50%) var(--grain-x, 50%);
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
      .impression {
        padding: 4px;
        border-width: 4px;
        border-radius: 12px;
      }

      .face {
        padding: 0.1em 0.4em 0.15em;
        border-width: 2px;
        border-radius: 8px;
      }
    }
  }
</style>
