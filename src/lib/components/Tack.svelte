<!-- A small brass tack holding a photo up, plainer than a trip's pins so the two don't read as one. A zero-size box
     whose top left corner is the tack's middle, so placing it places the point -->
<span class="tack" aria-hidden="true"></span>

<style lang="scss">
  .tack {
    position: relative;
    display: block;
    width: 0;
    height: 0;

    // Cast below and right of the head, lit from the top left like the trip's pins
    &::before,
    &::after {
      content: '';
      position: absolute;
      border-radius: 50%;
    }

    &::before {
      top: -3px;
      left: -3px;
      width: 9px;
      height: 9px;
      background: radial-gradient(closest-side, rgb(31 30 40 / 30%), transparent);
      translate: 2px 2px;
    }

    &::after {
      top: -4px;
      left: -4px;
      width: 8px;
      height: 8px;
      border: 1px solid color-mix(in srgb, var(--gold) 45%, var(--sepia));
      background: radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--gold) 25%, var(--paper-light)), color-mix(in srgb, var(--gold) 70%, var(--sepia)) 75%);
      box-sizing: border-box;
    }
  }
</style>
