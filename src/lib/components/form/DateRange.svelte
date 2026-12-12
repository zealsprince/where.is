<script lang="ts">
  interface End {
    name: string
    label: string
    value?: string | null
    required?: boolean
  }

  interface Props {
    legend: string
    from: End
    to: End
  }

  const { legend, from, to }: Props = $props()
  const id = $props.id()
</script>

<!-- Two days as one span of time: one slip with the start and the end either side of an arrow. The browser's own date
     fields do the picking. Each half says what it is, so the legend is only read out -->
<fieldset class="range">
  <legend class="visually-hidden">{legend}</legend>
  <div class="span">
    <span class="end">
      <label class="bare" for="{id}-from">{from.label}</label>
      <input id="{id}-from" name={from.name} type="date" required={from.required} value={from.value ?? ''} />
    </span>
    <span class="arrow" aria-hidden="true"></span>
    <span class="end">
      <label class="bare" for="{id}-to">{to.label}</label>
      <input id="{id}-to" name={to.name} type="date" required={to.required} value={to.value ?? ''} />
    </span>
  </div>
</fieldset>

<style lang="scss">
  .range {
    container: range / inline-size;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .span {
    display: flex;
    align-items: end;
  }

  .end {
    display: grid;
    flex: 1 1 9.5rem;
    gap: 0.15rem;
    min-width: 0;
  }

  // The word over each half, small enough to read as part of the legend
  label {
    color: var(--ink-soft);
    font-family: var(--font-type);
    font-size: 0.75rem;
    letter-spacing: 0.03em;
  }

  // Butted together into one slip, with the arrow sitting on the shared rule
  .end:first-child input {
    border-right: 0;
    border-radius: 2px 0 0;
  }

  .end:last-child input {
    border-left: 0;
    border-radius: 0 2px 0 0;
  }

  .arrow {
    position: relative;
    flex: none;
    align-self: end;
    width: 1.6rem;
    height: var(--control);
    border-top: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
    border-bottom: 1.5px solid var(--ink-soft);
    background: color-mix(in srgb, var(--paper-light) 65%, transparent);

    &::before {
      content: '';
      position: absolute;
      top: 50%;
      left: 0.3rem;
      width: 0.9rem;
      border-top: 1.5px solid var(--sepia);
    }

    &::after {
      content: '';
      position: absolute;
      top: calc(50% - 0.2rem);
      right: 0.35rem;
      width: 0.4rem;
      height: 0.4rem;
      border: solid var(--sepia);
      border-width: 1.5px 1.5px 0 0;
      rotate: 45deg;
      translate: 0 0.04rem;
    }
  }

  // Too narrow for both on one line, they stack as two plain fields and the arrow goes
  @container range (width < 21rem) {
    .span {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.5rem;
    }

    .arrow {
      display: none;
    }

    .end:first-child input,
    .end:last-child input {
      border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
      border-bottom: 1.5px solid var(--ink-soft);
      border-radius: 2px 2px 0 0;
    }
  }
</style>
