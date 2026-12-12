<script lang="ts" module>
  import type { Mode } from '#lib/look.ts'

  export interface ChoiceOption {
    value: string
    label: string
    /** Drawn before the words, for a choice of how I got there */
    mode?: Mode
  }
</script>

<script lang="ts">
  import ModeGlyph from '#lib/components/postal/ModeGlyph.svelte'

  interface Props {
    name: string
    legend: string
    options: ChoiceOption[]
    value?: string | null
    /** Read out but not shown, for a choice whose meaning is plain from where it sits */
    quietLegend?: boolean
  }

  const { name, legend, options, value = null, quietLegend = false }: Props = $props()
</script>

<!-- A choice among a few, as a row of chips with the picked one inked like a stamp. Plain radios underneath, so it
     posts without scripts and the arrow keys move through it -->
<fieldset class="choice">
  <legend class:visually-hidden={quietLegend}>{legend}</legend>
  <div class="chips">
    {#each options as option (option.value)}
      <label class="bare">
        <input type="radio" {name} value={option.value} checked={option.value === (value ?? '')} />
        <span class="face">
          {#if option.mode}
            <ModeGlyph mode={option.mode} />
          {/if}
          {option.label}
        </span>
      </label>
    {/each}
  </div>
</fieldset>

<style lang="scss">
  .choice {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .chips > label {
    position: relative;
    display: inline-flex;
    cursor: pointer;
  }

  // The radio stays in the page for the keyboard and the form, under the chip that shows it
  input {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }

  .face {
    display: inline-flex;
    gap: 0.35rem;
    align-items: center;
    min-height: calc(var(--control) - 0.25rem);
    padding: 0.2rem 0.75rem;
    border: 1.5px dashed var(--line);
    border-radius: var(--radius);
    color: var(--ink-soft);
    font-family: var(--font-type);
    font-size: 0.88rem;
    letter-spacing: 0.02em;
    line-height: 1.2;
    transition: rotate 140ms ease-out, background-color 120ms ease-out;

    :global(.mode-glyph) {
      flex: none;
      width: 1.05rem;
      height: 1.05rem;
    }
  }

  .chips > label:hover .face {
    border-color: var(--ink-soft);
    color: var(--ink);
  }

  // Picked: struck in ink and set down a touch crooked, the way a stamp lands
  input:checked + .face {
    border-style: solid;
    border-color: var(--ink);
    background: var(--ink);
    color: var(--paper-light);
    rotate: -1.5deg;
  }

  input:focus-visible + .face {
    outline: 3px solid var(--gold);
    outline-offset: 2px;
  }

  @media (prefers-reduced-motion: reduce) {
    .face {
      transition: none;
    }
  }
</style>
