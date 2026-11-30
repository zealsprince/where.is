<script lang="ts">
  import type { PinKind } from '#lib/map/pins.ts'
  import { headLean, PIN_SHAPES } from '#lib/map/pins.ts'

  interface Props {
    kind?: PinKind
    text: string
    tilt?: number
    /** The trip's ink, the site's red when left out */
    color?: string
  }

  const { kind = 'main', text, tilt = 0, color }: Props = $props()
  const shape = $derived(PIN_SHAPES[kind])
  const lean = $derived(headLean(kind))
</script>

<!-- A zero-size box whose top left corner is the needle tip, so placing it places the point -->
<span
  class="push-pin {kind}"
  style:--head="{shape.head}px"
  style:--reach="{shape.reach}px"
  style:--lean="{shape.lean}deg"
  style:--head-x="{lean.x}px"
  style:--head-y="{lean.y}px"
  style:--tilt="{tilt}deg"
  style:--pin={color}
>
  <span class="body">
    <span class="shadow"></span>
    <span class="needle"></span>
    <span class="head">{text}</span>
  </span>
</span>

<style lang="scss">
  .push-pin {
    --pin: var(--stamp);
    --rim: color-mix(in srgb, var(--pin) 62%, #000);

    position: relative;
    display: block;
    width: 0;
    height: 0;
  }

  .minor {
    --rim: color-mix(in srgb, var(--pin) 72%, #fff);
  }

  .now {
    --pin: var(--gold);
    --rim: color-mix(in srgb, var(--gold) 60%, #000);
  }

  .someday {
    --pin: var(--sepia);
    --rim: var(--sepia);
  }

  .body {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: 0 0;
    rotate: var(--tilt);
  }

  .body > span {
    position: absolute;
  }

  // Cast on the paper below and right of the head, as if lit from the top left
  .shadow {
    top: calc(var(--head-y) + var(--head) * 0.3);
    left: calc(var(--head-x) - var(--head) * 0.1);
    width: calc(var(--head) * 1.05);
    height: calc(var(--head) * 0.6);
    border-radius: 50%;
    background: radial-gradient(closest-side, rgb(31 30 40 / 42%), rgb(31 30 40 / 18%) 60%, transparent);
    filter: blur(1.5px);
  }

  // Up and to the left from the tip, tucked under the head
  .needle {
    bottom: 0;
    left: -1px;
    width: 2px;
    height: var(--reach);
    border-radius: 1px 1px 0 0;
    background: linear-gradient(90deg, var(--ink) 0 35%, #8fa0b8 50%, var(--ink) 70%);
    clip-path: polygon(0 0, 100% 0, 65% 100%, 35% 100%);
    transform-origin: 50% 100%;
    rotate: calc(var(--lean) * -1);
  }

  .head {
    top: calc(var(--head-y) - var(--head) / 2);
    left: calc(var(--head-x) - var(--head) / 2);
    display: grid;
    place-items: center;
    width: var(--head);
    height: var(--head);
    border-radius: 50%;
    background:
      radial-gradient(circle at 32% 28%, rgb(255 255 255 / 80%), rgb(255 255 255 / 0%) 24%),
      radial-gradient(circle at 40% 36%, color-mix(in srgb, var(--pin) 78%, #fff), var(--pin) 45%, color-mix(in srgb, var(--pin) 72%, #000));
    box-shadow:
      inset 0 0 0 1.5px var(--rim),
      inset -2px -3px 4px rgb(0 0 0 / 18%);
    color: var(--paper-light);
    font-family: var(--font-type);
    font-size: 0.8rem;
    line-height: 1;
    text-shadow: 0 1px 0 rgb(0 0 0 / 35%);
    white-space: nowrap;
  }

  .minor .head {
    box-shadow:
      inset 0 0 0 1px var(--rim),
      inset -1px -2px 3px rgb(0 0 0 / 15%);
    font-size: 0.58rem;
    letter-spacing: -0.02em;
  }

  .now .head {
    color: var(--navy);
    text-shadow: 0 1px 0 rgb(255 255 255 / 40%);
  }

  // Not pushed in yet, so an empty dashed ring on a faded needle
  .someday {
    .head {
      border: 1.5px dashed var(--rim);
      background: color-mix(in srgb, var(--paper-light) 70%, transparent);
      box-shadow: none;
    }

    .needle {
      background: var(--sepia);
      opacity: 0.55;
    }

    .shadow {
      opacity: 0.4;
    }
  }
</style>
