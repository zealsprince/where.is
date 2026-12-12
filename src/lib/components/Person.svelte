<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Tool } from '#lib/components/ToolGlyph.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'

  interface Props {
    /** What they go by. Without one the email is the name */
    name?: string | null
    email?: string | null
    /** A line of mine under the two, in place of the email when there's no name */
    children?: Snippet
    /** A mark in the frame in place of the initial, for a card that has no name to take one from */
    glyph?: Tool
    class?: string
  }

  const { name = null, email = null, children, glyph, class: className = '' }: Props = $props()

  const title = $derived(name ?? email ?? '')
  const initial = $derived(Array.from(title.replace(/^@/, ''))[0]?.toLocaleUpperCase() ?? '?')
</script>

<!-- Someone on an index card: their initial in a little photo frame, the name they go by and the address under it -->
<span class="person {className}">
  <span class="photo" aria-hidden="true">
    {#if glyph}
      <ToolGlyph tool={glyph} />
    {:else}
      {initial}
    {/if}
  </span>
  <span class="names">
    <strong class="name">{title}</strong>
    {#if name && email}
      <span class="email">{email}</span>
    {/if}
    {#if children}
      <span class="email">{@render children()}</span>
    {/if}
  </span>
</span>

<style lang="scss">
  .person {
    display: flex;
    gap: 0.65rem;
    align-items: center;
    min-width: 0;
  }

  // A passport photo with nobody in it yet, so the initial stands in
  .photo {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.3rem;
    height: 2.3rem;
    border: 1.5px solid var(--line);
    border-radius: 50%;
    outline: 1px dashed var(--line);
    outline-offset: 2px;
    background: color-mix(in srgb, var(--gold) 18%, var(--paper-light));
    color: var(--ink-soft);
    font-family: var(--font-type);
    font-size: 1.05rem;
    line-height: 1;
  }

  .names {
    display: grid;
    min-width: 0;
    line-height: 1.3;
  }

  // An address is one long word, so it breaks anywhere sooner than pushing the card wider
  .name,
  .email {
    overflow-wrap: anywhere;
  }

  .email {
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.82rem;
  }
</style>
