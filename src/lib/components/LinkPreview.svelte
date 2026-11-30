<script lang="ts">
  import { asset } from '$app/paths'
  import { page } from '$app/state'

  interface Props {
    title: string
    description?: string | null
    /** A path on this site. Without one the card shows the mark on paper */
    image?: { path: string, width: number, height: number, alt?: string | null }
  }

  const { title, description, image = {
    path: asset('og.png'),
    width: 1200,
    height: 630,
  } }: Props = $props()

  // Chat apps and crawlers fetch these from outside, so every URL has to be absolute
  const absolute = (path: string) => new URL(path, page.url.origin).href
</script>

<svelte:head>
  {#if description}
    <meta name="description" content={description} />
    <meta property="og:description" content={description} />
  {/if}
  <meta property="og:site_name" content="where.is" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content={title} />
  <meta property="og:url" content={absolute(page.url.pathname)} />
  <meta property="og:image" content={absolute(image.path)} />
  <meta property="og:image:width" content={String(image.width)} />
  <meta property="og:image:height" content={String(image.height)} />
  {#if image.alt}
    <meta property="og:image:alt" content={image.alt} />
  {/if}
  <meta name="twitter:card" content="summary_large_image" />
</svelte:head>
