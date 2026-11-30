<script lang="ts" module>
  // Every flag's address by its code. The build copies all of them out, and a page only fetches the ones it shows.
  // no-inline matters: left alone, Vite would write every small flag into the script as a data URI
  const files = import.meta.glob<string>('/node_modules/flag-icons/flags/4x3/*.svg', {
    query: '?url&no-inline',
    import: 'default',
    eager: true,
  })

  const FLAGS: Record<string, string> = Object.fromEntries(Object.entries(files)
    .map(([path, url]) => [
      path.slice(path.lastIndexOf('/') + 1, -'.svg'.length),
      url,
    ]))
</script>

<script lang="ts">
  import { countryCode } from '#lib/countries.ts'

  interface Props {
    /** The country's name as it's stored. A name no list knows shows nothing */
    country: string | null | undefined
    /** inline rides along in a line of text, stamp is the picture on a postage stamp */
    variant?: 'inline' | 'stamp'
    class?: string
  }

  const { country, variant = 'inline', class: className = '' }: Props = $props()

  const url = $derived(FLAGS[countryCode(country) ?? ''])
</script>

<!-- Decoration next to the country's name, so it says nothing to a screen reader -->
{#if url}
  <img class="flag {variant} {className}" src={url} alt="" width="4" height="3" loading="lazy" />
{/if}

<style lang="scss">
  // Printed on the same paper as everything else: a hairline around it and the white fields taking the paper's tone.
  // At night it's the other way round and the black fields take it
  .flag {
    aspect-ratio: 4 / 3;
    border-radius: 1.5px;
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--shade) 28%, transparent);
    filter: saturate(0.9);
    mix-blend-mode: var(--ink-blend);
  }

  .inline {
    display: inline-block;
    width: auto;
    height: 0.72em;
    margin-left: 0.45em;
    vertical-align: baseline;
  }

  .stamp {
    display: block;
    width: 3.6em;
    height: auto;
    margin: 0 auto 0.5em;
  }
</style>
