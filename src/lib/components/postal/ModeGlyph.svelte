<script lang="ts">
  import type { Mode } from '#lib/look.ts'

  interface Props {
    mode: Mode
    /** Read out as an image when set, otherwise the mark is decoration */
    label?: string
    class?: string
  }

  const { mode, label, class: className = '' }: Props = $props()
</script>

<!-- How I got there, as line art on a 24 unit square in whatever ink it sits in -->
<svg
  class="mode-glyph {mode} {className}"
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
>
  {#if mode === 'flight'}
    <path
      d="M22 12C22 11 21 10.5 20 10.5H14.5L10 3H8L10.5 10.5H5.5L3.8 8H2.5L3.5 12L2.5 16H3.8L5.5 13.5H10.5L8 21H10L14.5 13.5H20C21 13.5 22 13 22 12Z"
      fill="currentColor"
      stroke="none"
    />
  {:else if mode === 'train'}
    <rect x="5" y="2" width="14" height="15" rx="3" />
    <rect x="7.5" y="5" width="9" height="5" rx="1" />
    <circle cx="8.5" cy="13.5" r="0.9" fill="currentColor" />
    <circle cx="15.5" cy="13.5" r="0.9" fill="currentColor" />
    <path d="M8 17L5 22M16 17L19 22M6.6 20H17.4" />
  {:else if mode === 'road'}
    <path d="M3 15V12.5L5.5 11L8 7.5H15L18 11L21 12V15Z" />
    <path d="M8.5 11H17.5" />
    <circle cx="7.5" cy="15.5" r="2" fill="var(--paper, #f3ead8)" />
    <circle cx="16.5" cy="15.5" r="2" fill="var(--paper, #f3ead8)" />
    <path d="M2 20.5H5M9.5 20.5H14.5M19 20.5H22" />
  {:else if mode === 'hike'}
    <circle cx="13" cy="3.8" r="2" />
    <path d="M12.2 7.5L10.6 13.5L8.2 17.5L7.2 22M10.6 13.5L13.6 17L14.2 22" />
    <path d="M9.8 7.6L7 8.4L6.4 13L9.6 13.4" />
    <path d="M11.8 9L15 11.2M16.2 9L18.4 22" />
  {:else}
    <path d="M3 13H21L18.5 18H5.5Z" />
    <rect x="7" y="9" width="9" height="4" />
    <rect x="9.5" y="5" width="2.5" height="4" />
    <path d="M2 21.5Q4.5 19.5 7 21.5T12 21.5T17 21.5T22 21.5" />
  {/if}
</svg>

<style>
  .mode-glyph {
    display: inline-block;
    width: 1em;
    height: 1em;
    vertical-align: -0.125em;
  }
</style>
