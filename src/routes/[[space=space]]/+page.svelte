<script lang="ts">
  import type { PageProps } from './$types'
  import Landing from './Landing.svelte'
  import SpaceHome from './SpaceHome.svelte'

  const { data, form }: PageProps = $props()
</script>

<!-- The root is the site's own landing once my space has moved to /@handle. Anywhere else this is someone's space -->
{#if data.landing}
  <Landing landing={data.landing} signedIn={Boolean(data.user)} />
{:else}
  <SpaceHome {data} {form} />
{/if}
