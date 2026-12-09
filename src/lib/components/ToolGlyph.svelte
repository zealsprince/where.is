<script lang="ts" module>
  export type Tool = 'edit' | 'up' | 'down' | 'route' | 'add' | 'straight' | 'remove' | 'plan'
</script>

<script lang="ts">
  interface Props {
    tool: Tool
  }

  const { tool }: Props = $props()
</script>

<!-- The marks on the small editing buttons, line art on a 16 unit square in the button's ink. The button carries the
     words, so these are decoration -->
<svg class="tool-glyph" viewBox="0 0 16 16" aria-hidden="true">
  {#if tool === 'edit'}
    <path d="M10.5 2.5 13.5 5.5 6 13H3v-3zM9 4l3 3" />
  {:else if tool === 'up'}
    <path d="M8 13V3M4 7l4-4 4 4" />
  {:else if tool === 'down'}
    <path d="M8 3v10M4 9l4 4 4-4" />
  {:else if tool === 'route'}
    <circle cx="4" cy="3.5" r="1.6" />
    <circle cx="12" cy="12.5" r="1.6" />
    <path d="M4 5.1v1.4c0 1.4 1 2 2.5 2h3c1.5 0 2.5.6 2.5 2v.4" stroke-dasharray="1.6 1.6" />
  {:else if tool === 'add'}
    <path d="M8 3v10M3 8h10" />
  {:else if tool === 'straight'}
    <circle cx="3" cy="13" r="1.4" />
    <circle cx="13" cy="3" r="1.4" />
    <path d="M4.2 11.8 11.8 4.2" />
  {:else if tool === 'remove'}
    <path d="M4 4l8 8M12 4l-8 8" />
  {:else if tool === 'plan'}
    <rect x="2.5" y="3.5" width="11" height="10" rx="1" />
    <path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" />
  {/if}
</svg>

<style>
  .tool-glyph {
    display: block;
    width: 0.85rem;
    height: 0.85rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
