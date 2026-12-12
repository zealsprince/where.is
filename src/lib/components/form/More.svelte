<script lang="ts">
  import type { Snippet } from 'svelte'

  interface Props {
    /** What's folded in here, so I know whether to open it */
    label: string
    /** Open from the start, when something in here holds a value or came back with an error */
    open?: boolean
    children: Snippet
  }

  const { label, open = false, children }: Props = $props()
</script>

<!-- Fields I only sometimes need. Shut, they still post whatever they hold -->
<details class="more" {open}>
  <summary>{label}</summary>
  <div class="more-body">
    {@render children()}
  </div>
</details>
