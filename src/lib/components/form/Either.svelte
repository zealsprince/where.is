<script lang="ts">
  import type { Snippet } from 'svelte'

  interface Props {
    /** Unique on the page. The switch isn't in any form, so it never posts */
    name: string
    legend: string
    labels: [string, string]
    /** Which way shows first, 0 or 1 */
    chosen?: 0 | 1
    first: Snippet
    second: Snippet
  }

  const { name, legend, labels, chosen = 0, first, second }: Props = $props()
</script>

<!-- Two ways to do one thing, with a switch on top showing one at a time. Each way is its own form below it. The
     switch is plain radios and the hiding is CSS, so it works the same without scripts -->
<div class="either">
  <fieldset class="switch">
    <legend class="visually-hidden">{legend}</legend>
    {#each labels as label, index (index)}
      <label class="bare">
        <input type="radio" {name} value={index} checked={index === chosen} />
        <span>{label}</span>
      </label>
    {/each}
  </fieldset>
  <div class="way first">
    {@render first()}
  </div>
  <div class="way second">
    {@render second()}
  </div>
</div>

<style lang="scss">
  .either {
    display: grid;
    gap: 0.9rem;
    min-width: 0;
  }

  .either:has(> .switch > label:first-of-type input:checked) > .second,
  .either:has(> .switch > label:last-of-type input:checked) > .first {
    display: none;
  }

  // Two tabs cut from one strip, like the halves of a ticket. The one showing is inked in
  .switch {
    display: flex;
    width: fit-content;
    max-width: 100%;
    margin: 0;
    padding: 0;
    border: 0;
  }

  label {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
    cursor: pointer;
  }

  input {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }

  span {
    display: grid;
    flex: 1;
    place-items: center;
    min-height: calc(var(--control) - 0.25rem);
    padding: 0.2rem 0.85rem;
    border: 1.5px solid var(--ink);
    color: var(--ink);
    font-family: var(--font-type);
    font-size: 0.88rem;
    letter-spacing: 0.02em;
    line-height: 1.2;
    text-align: center;
  }

  label:first-of-type span {
    border-radius: var(--radius) 0 0 var(--radius);
  }

  // The perforation between the halves
  label:last-of-type span {
    border-left: 1.5px dashed var(--ink);
    border-radius: 0 var(--radius) var(--radius) 0;
  }

  label:first-of-type span {
    border-right: 0;
  }

  label:hover input:not(:checked) + span {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
  }

  input:checked + span {
    background: var(--ink);
    color: var(--paper-light);
  }

  input:focus-visible + span {
    outline: 3px solid var(--gold);
    outline-offset: 2px;
  }
</style>
