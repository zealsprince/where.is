<script lang="ts">
  interface Props {
    // Who sees a photo: '' or null for whoever sees the trip, guests, or private
    choice: string | null
    size?: number
  }

  const { choice, size = 15 }: Props = $props()
</script>

<!-- An eye for everyone who sees the trip, two people for guests, a lock for only me -->
<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  {#if choice === 'private'}
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  {:else if choice === 'guests'}
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
    <path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.4c2 .8 3.5 2.8 3.5 5.6" />
  {:else}
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  {/if}
</svg>
