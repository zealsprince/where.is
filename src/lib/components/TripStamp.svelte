<script lang="ts">
  import type { Mode, StampShape } from '#lib/look.ts'
  import ModeGlyph from '#lib/components/postal/ModeGlyph.svelte'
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
    /** How I got there, struck where a star would otherwise go. The traced entry stamp has its airplane already */
    mode?: Mode | null
    tilt?: number
    class?: string
  }

  const { title, startDate, endDate, shape, color, mode = null, tilt = 0, class: className = '' }: Props = $props()
  const glyph = $derived(shape === 'entry'
    ? null
    : mode)
  const { formatDate, formatDateRange } = useI18n()

  // The tall stamps carry the arrival over the name and the departure under it, the wide ones have room for the range on one line
  const split = $derived(shape === 'round' || shape === 'hex' || shape === 'arch' || shape === 'scallop')

  const STAR = '0,-7 1.65,-2.27 6.66,-2.16 2.67,0.87 4.11,5.66 0,2.8 -4.11,5.66 -2.67,0.87 -6.66,-2.16 -1.65,-2.27'

  // The sheet each drawn frame sits on. The entry stamp is a tracing and brings its own
  const SHEETS: Record<Exclude<StampShape, 'entry'>, string> = {
    round: '0 0 200 200',
    hex: '0 0 240 208',
    oval: '0 0 260 170',
    box: '0 0 260 150',
    octagon: '0 0 260 160',
    ticket: '0 0 270 150',
    arch: '0 0 220 200',
    scallop: '0 0 200 200',
  }

  // A ring of sixteen bumps around the middle of its sheet, each an arc from one point on the ring to the next
  const BUMPS = 16
  const SCALLOPS = `M100 12${Array.from({ length: BUMPS }, (_, index) => {
    const angle = (index + 1) / BUMPS * Math.PI * 2 - Math.PI / 2

    return `A20 20 0 0 1 ${(100 + 88 * Math.cos(angle)).toFixed(1)} ${(100 + 88 * Math.sin(angle)).toFixed(1)}`
  }).join('')}Z`
</script>

{#snippet star(x: number, y: number, scale = 1)}
  <polygon points={STAR} transform="translate({x} {y}) scale({scale})" fill="currentColor" stroke="none" />
{/snippet}

<!-- A border stamp struck in the trip's ink. The frame is line art, and the grunge mask wears it down like the rest of the rubber stamps -->
<span class="trip-stamp {shape} inked {className}" style:--tone={color} style:--tilt="{tilt}deg" {@attach inked(title)}>
  {#if shape === 'entry'}
    <PassportStamp />
  {:else}
    <svg viewBox={SHEETS[shape]} fill="none" stroke="currentColor" aria-hidden="true">
      {#if shape === 'round'}
        <circle cx="100" cy="100" r="95" stroke-width="7" />
        <circle cx="100" cy="100" r="84" stroke-width="2" />
        <path d="M23 68H177M23 132H177" stroke-width="2" />
        {#if !glyph}
          {@render star(100, 30, 0.9)}
        {/if}
        {@render star(100, 172, 0.9)}
      {:else if shape === 'hex'}
        <polygon points="60,4 180,4 236,104 180,204 60,204 4,104" stroke-width="7" stroke-linejoin="round" />
        <polygon points="65,14 175,14 225,104 175,194 65,194 15,104" stroke-width="2" />
        <path d="M32 74H208M32 134H208" stroke-width="2" />
      {:else if shape === 'oval'}
        <ellipse cx="130" cy="85" rx="126" ry="81" stroke-width="7" />
        <ellipse cx="130" cy="85" rx="115" ry="70" stroke-width="2" />
        <path d="M44 93H216" stroke-width="2" stroke-dasharray="7 5" />
        {#if !glyph}
          {@render star(130, 30, 0.8)}
        {/if}
        {@render star(130, 143, 0.8)}
      {:else if shape === 'octagon'}
        <polygon points="37,4 223,4 256,37 256,123 223,156 37,156 4,123 4,37" stroke-width="7" stroke-linejoin="round" />
        <polygon points="41,14 219,14 246,41 246,119 219,146 41,146 14,119 14,41" stroke-width="2" />
        <path d="M34 95H114M146 95H226" stroke-width="2" />
        {@render star(130, 95, 0.8)}
      {:else if shape === 'ticket'}
        <!-- A bite out of each corner, and a stub that could be torn off along the dashes -->
        <path d="M20 4H250A16 16 0 0 0 266 20V130A16 16 0 0 0 250 146H20A16 16 0 0 0 4 130V20A16 16 0 0 0 20 4Z" stroke-width="6" stroke-linejoin="round" />
        <path d="M52 16V134" stroke-width="2" stroke-dasharray="6 5" />
        <path d="M70 89H250" stroke-width="2" />
        {@render star(29, 42, 0.6)}
        {#if !glyph}
          {@render star(29, 75)}
        {/if}
        {@render star(29, 108, 0.6)}
      {:else if shape === 'arch'}
        <path d="M4 196V104A106 100 0 0 1 216 104V196Z" stroke-width="7" stroke-linejoin="round" />
        <path d="M14 186V104A96 90 0 0 1 206 104V186Z" stroke-width="2" />
        <path d="M26 80H194M26 144H194" stroke-width="2" />
        {#if !glyph}
          {@render star(110, 36, 0.9)}
        {/if}
      {:else if shape === 'scallop'}
        <path d={SCALLOPS} stroke-width="5" stroke-linejoin="round" />
        <circle cx="100" cy="100" r="74" stroke-width="2" />
        <path d="M34 70H166M34 130H166" stroke-width="2" />
        {#if !glyph}
          {@render star(100, 38, 0.7)}
        {/if}
        {@render star(100, 162, 0.7)}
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

  {#if glyph}
    <ModeGlyph mode={glyph} class="mode" />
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

  // Seated by each shape below, in the same percentages as the text
  .trip-stamp :global(.mode) {
    position: absolute;
    top: var(--glyph-y, 18%);
    left: var(--glyph-x, 50%);
    width: var(--glyph-size, 9%);
    height: auto;
    translate: -50% -50%;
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
    --glyph-y: 15%;
    --glyph-size: 13%;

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
    --glyph-x: 10%;
    --glyph-y: 50%;
    --glyph-size: 10%;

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
    --glyph-y: 17.5%;
    --glyph-size: 9%;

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
    --glyph-y: 17%;
    --glyph-size: 10%;

    .title {
      top: 36%;
      width: 68%;
    }

    .date {
      top: 74%;
      width: 80%;
    }
  }

  .octagon {
    --width: 13.5rem;
    --glyph-y: 19%;
    --glyph-size: 10%;

    .title {
      top: 36%;
      width: 70%;
    }

    .date {
      top: 76%;
      width: 76%;
    }
  }

  // The name and the dates share what's left of the ticket beside its stub
  .ticket {
    --width: 14.5rem;
    --glyph-x: 10.7%;
    --glyph-y: 50%;
    --glyph-size: 9%;

    .title,
    .date {
      left: 59%;
    }

    .title {
      top: 35%;
      width: 64%;
    }

    .date {
      top: 76%;
      width: 72%;
    }
  }

  .arch {
    --width: 10.5rem;
    --glyph-y: 18%;
    --glyph-size: 12%;

    .title {
      top: 56%;
      width: 76%;
    }

    .start {
      top: 31%;
      width: 62%;
    }

    .end {
      top: 82.5%;
      width: 74%;
    }
  }

  .scallop {
    --width: 10rem;
    --glyph-y: 19%;
    --glyph-size: 11%;

    .title {
      top: 50%;
      width: 64%;
    }

    .start {
      top: 28%;
      width: 54%;
    }

    .end {
      top: 72%;
      width: 54%;
    }
  }
</style>
