<script lang="ts">
  interface Props {
    /** Read out as an image when set, otherwise the mark is decoration */
    label?: string
    class?: string
  }

  const { label, class: className = '' }: Props = $props()
</script>

<!-- A map marker whose ring opens into the hook of a question mark, with the spot it asks about below the point -->
<svg
  class={className}
  viewBox="0 0 64 64"
  fill="currentColor"
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
>
  <path d="M24.3 18.41A8.5 8.5 0 1 1 25.42 27.38L17.3 34.03 32 52 46.7 34.03A19 19 0 1 0 14.78 13.97Z" />
  <circle cx="32" cy="59" r="3.5" style="fill: var(--stamp, #b5402f)" />
</svg>
