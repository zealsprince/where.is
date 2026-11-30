<script lang="ts">
  import type { StampShape } from '#lib/look.ts'
  import PassportStamp from '#lib/components/postal/PassportStamp.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { inked } from '#lib/ink.ts'

  interface Props {
    title: string
    startDate: string
    endDate: string | null
    shape: StampShape
    /** The trip's ink as a CSS colour */
    color: string
    tilt?: number
    class?: string
  }

  const { title, startDate, endDate, shape, color, tilt = 0, class: className = '' }: Props = $props()
  const { formatDate, formatDateRange } = useI18n()

  // The round and six-sided stamps carry the arrival over the name and the departure under it, the rest have room for the range on one line
  const split = $derived(shape === 'round' || shape === 'hex')

  const STAR = '0,-7 1.65,-2.27 6.66,-2.16 2.67,0.87 4.11,5.66 0,2.8 -4.11,5.66 -2.67,0.87 -6.66,-2.16 -1.65,-2.27'
</script>

{#snippet star(x: number, y: number, scale = 1)}
  <polygon points={STAR} transform="translate({x} {y}) scale({scale})" fill="currentColor" stroke="none" />
{/snippet}

<!-- A border stamp struck in the trip's ink. The frame is line art, and the grunge mask wears it down like the rest of the rubber stamps -->
<span class="trip-stamp {shape} inked {className}" style:--tone={color} style:--tilt="{tilt}deg" {@attach inked(title)}>
  {#if shape === 'entry'}
    <PassportStamp />
  {:else}
    <svg viewBox={shape === 'round'
      ? '0 0 200 200'
      : shape === 'hex'
        ? '0 0 240 208'
        : shape === 'oval'
          ? '0 0 260 170'
          : '0 0 260 150'} fill="none" stroke="currentColor" aria-hidden="true">
      {#if shape === 'round'}
        <circle cx="100" cy="100" r="95" stroke-width="7" />
        <circle cx="100" cy="100" r="84" stroke-width="2" />
        <path d="M23 68H177M23 132H177" stroke-width="2" />
        {@render star(100, 30, 0.9)}
        {@render star(100, 172, 0.9)}
      {:else if shape === 'hex'}
        <polygon points="60,4 180,4 236,104 180,204 60,204 4,104" stroke-width="7" stroke-linejoin="round" />
        <polygon points="65,14 175,14 225,104 175,194 65,194 15,104" stroke-width="2" />
        <path d="M32 74H208M32 134H208" stroke-width="2" />
      {:else if shape === 'oval'}
        <ellipse cx="130" cy="85" rx="126" ry="81" stroke-width="7" />
        <ellipse cx="130" cy="85" rx="115" ry="70" stroke-width="2" />
        <path d="M44 93H216" stroke-width="2" stroke-dasharray="7 5" />
        {@render star(130, 30, 0.8)}
        {@render star(130, 143, 0.8)}
      {:else}
        <rect x="3" y="3" width="254" height="144" stroke-width="7" />
        <rect x="13" y="13" width="234" height="124" stroke-width="2" />
        <path d="M30 88H230" stroke-width="2" />
        {@render star(27, 27)}
        {@render star(233, 27)}
        {@render star(27, 123)}
        {@render star(233, 123)}
      {/if}
    </svg>
  {/if}

  {#if split}
    <span class="date start">{formatDate(startDate)}</span>
  {/if}
  <span class="title">{title}</span>
  <span class="date end">{split
    ? formatDate(endDate ?? startDate)
    : formatDateRange(startDate, endDate)}</span>
</span>

<style lang="scss">
  .trip-stamp {
    position: relative;
    display: block;
    width: var(--width);
    max-width: 100%;
    color: var(--tone);
    font-family: var(--font-type);
    line-height: 1.15;
    rotate: var(--tilt);

    :global(svg) {
      display: block;
      width: 100%;
      height: auto;
      overflow: visible;
    }
  }

  // Placed in percentages of the frame, so the text keeps its seat at any size
  .title,
  .date {
    position: absolute;
    left: 50%;
    overflow: hidden;
    text-align: center;
    translate: -50% -50%;
  }

  .title {
    display: -webkit-box;
    font-size: 0.8rem;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .date {
    font-size: 0.66rem;
    letter-spacing: 0.02em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  // The traced stamp: its lines lean about 4 degrees, the name sits beside the airplane and the dates between the two rules
  .entry {
    --width: 16rem;

    .title,
    .date {
      rotate: -4.2deg;
    }

    .title {
      top: 27%;
      left: 62%;
      width: 53%;
    }

    .date {
      top: 58%;
      left: 50.4%;
      width: 80%;
      font-size: 0.72rem;
    }
  }

  .round {
    --width: 9.5rem;

    .title {
      top: 50%;
      width: 72%;
    }

    .start {
      top: 26.5%;
      width: 60%;
    }

    .end {
      top: 74%;
      width: 60%;
    }
  }

  .hex {
    --width: 10.5rem;

    .title {
      top: 50%;
      width: 70%;
    }

    .start {
      top: 23.5%;
      width: 58%;
    }

    .end {
      top: 77%;
      width: 58%;
    }
  }

  .oval {
    --width: 14rem;

    .title {
      top: 38%;
      width: 66%;
    }

    .date {
      top: 66%;
      width: 74%;
    }
  }

  .box {
    --width: 13.5rem;

    .title {
      top: 36%;
      width: 68%;
    }

    .date {
      top: 74%;
      width: 80%;
    }
  }
</style>
