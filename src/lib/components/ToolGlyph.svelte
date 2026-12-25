<script lang="ts" module>
  export type Tool = 'edit' | 'up' | 'down' | 'left' | 'right' | 'cover' | 'route' | 'add' | 'straight' | 'remove' | 'plan' | 'overview' | 'sliders' | 'pin' | 'house' | 'people' | 'envelope' | 'bell' | 'key' | 'postcard' | 'compass' | 'globe' | 'cog' | 'camera' | 'open' | 'trash'
</script>

<script lang="ts">
  interface Props {
    tool: Tool
  }

  const { tool }: Props = $props()
</script>

<!-- The marks on the small editing buttons and the admin's tabs, line art on a 16 unit square in the button's ink. The
     button or tab carries the words, so these are decoration -->
<svg class="tool-glyph" viewBox="0 0 16 16" aria-hidden="true">
  {#if tool === 'edit'}
    <path d="M10.5 2.5 13.5 5.5 6 13H3v-3zM9 4l3 3" />
  {:else if tool === 'up'}
    <path d="M8 13V3M4 7l4-4 4 4" />
  {:else if tool === 'down'}
    <path d="M8 3v10M4 9l4 4 4-4" />
  {:else if tool === 'left'}
    <path d="M13 8H3M7 4 3 8l4 4" />
  {:else if tool === 'right'}
    <path d="M3 8h10M9 4l4 4-4 4" />
  {:else if tool === 'cover'}
    <path d="M8 2.5 9.6 6l3.8.4-2.8 2.6.8 3.8L8 10.9l-3.4 1.9.8-3.8L2.6 6.4 6.4 6z" />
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
  {:else if tool === 'overview'}
    <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="0.75" />
    <rect x="9" y="2.5" width="4.5" height="4.5" rx="0.75" />
    <rect x="2.5" y="9" width="4.5" height="4.5" rx="0.75" />
    <rect x="9" y="9" width="4.5" height="4.5" rx="0.75" />
  {:else if tool === 'sliders'}
    <circle cx="10.5" cy="4.5" r="1.6" />
    <circle cx="5.5" cy="11.5" r="1.6" />
    <path d="M2.5 4.5h6.4M12.1 4.5h1.4M2.5 11.5h1.4M7.1 11.5h6.4" />
  {:else if tool === 'pin'}
    <path d="M8 14.5s4.5-4.2 4.5-7.8a4.5 4.5 0 0 0-9 0c0 3.6 4.5 7.8 4.5 7.8z" />
    <circle cx="8" cy="6.7" r="1.6" />
  {:else if tool === 'house'}
    <path d="M2.5 7.5 8 3l5.5 4.5M4 6.5V13h8V6.5M6.75 13V9.5h2.5V13" />
  {:else if tool === 'people'}
    <circle cx="6" cy="5.5" r="2.2" />
    <path d="M2 13.5c0-2.4 1.8-4 4-4s4 1.6 4 4M10.8 3.4a2.2 2.2 0 0 1 0 4.2M12 9.8c1.2.5 2 1.7 2 3.7" />
  {:else if tool === 'envelope'}
    <rect x="1.5" y="3.5" width="13" height="9" rx="1" />
    <path d="m2 4 6 4.8L14 4" />
  {:else if tool === 'bell'}
    <path d="M4 11.5v-4a4 4 0 0 1 8 0v4l1.2 1.5H2.8zM6.5 14.5h3" />
  {:else if tool === 'key'}
    <circle cx="5" cy="11" r="2.7" />
    <path d="M7 9 13 3M11 5l1.8 1.8M9.4 6.6l1.3 1.3" />
  {:else if tool === 'postcard'}
    <rect x="1.5" y="3.5" width="13" height="9" rx="1" />
    <rect x="10" y="5.5" width="2.5" height="3" />
    <path d="M4 7h3.5M4 9.5h3.5" />
  {:else if tool === 'compass'}
    <circle cx="8" cy="8" r="6" />
    <path d="M10.5 5.5 9 9l-3.5 1.5L7 7z" />
  {:else if tool === 'globe'}
    <circle cx="8" cy="8" r="6" />
    <path d="M2 8h12M8 2c2 1.8 2.8 3.8 2.8 6s-.8 4.2-2.8 6c-2-1.8-2.8-3.8-2.8-6S6 3.8 8 2z" />
  {:else if tool === 'trash'}
    <path d="M2.5 4.5h11M6 4.5V2.5h4v2M4 4.5l.8 9h6.4l.8-9M6.8 7v4.5M9.2 7v4.5" />
  {:else if tool === 'open'}
    <path d="M9 3h4v4M13 3 7.5 8.5M11.5 9.5V13H3V4.5h3.5" />
  {:else if tool === 'cog'}
    <circle cx="8" cy="8" r="1.8" />
    <circle cx="8" cy="8" r="4.2" />
    <path d="M8 3.8v-2M8 12.2v2M3.8 8h-2M12.2 8h2M5 5 3.6 3.6M11 11l1.4 1.4M5 11l-1.4 1.4M11 5l1.4-1.4" />
  {:else if tool === 'camera'}
    <path d="M1.5 5.5h3l1.5-2h4l1.5 2h3v7.5h-13z" />
    <circle cx="8" cy="9" r="2.4" />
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
