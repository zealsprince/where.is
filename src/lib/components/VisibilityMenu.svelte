<script lang="ts">
  import { tick } from 'svelte'
  import VisibilityGlyph from '#lib/components/VisibilityGlyph.svelte'
  import { useI18n } from '#lib/i18n/context.ts'

  interface Props {
    // Null is whoever can see the trip
    value: string | null
  }

  const { value }: Props = $props()
  const { t } = useI18n()

  const CHOICES = ['', 'guests', 'private'] as const

  // What I picked, shown at once while the save is out. The page's own value takes over once it's back
  let picked = $state<string | null>(null)
  const current = $derived(picked ?? value ?? '')
  $effect(() => {
    void value
    picked = null
  })

  let open = $state(false)
  // Hung off the disc to the left, unless that would run off the screen, as from a photo in the first column on a phone
  let rightward = $state(false)
  let trigger = $state<HTMLButtonElement>()
  let menu = $state<HTMLUListElement>()
  let field = $state<HTMLInputElement>()

  type Choice = typeof CHOICES[number]
  const labelOf = (choice: string) => t(`admin.trips.photoVisibility.${(choice || 'all') as 'all' | Exclude<Choice, ''>}`)
  const items = () => [
    ...menu?.querySelectorAll<HTMLButtonElement>('button') ?? [],
  ]

  async function show() {
    rightward = false
    open = true
    await tick()

    const box = menu?.getBoundingClientRect()
    rightward = box !== undefined && box.left < 8
    items().find(item => item.getAttribute('aria-checked') === 'true')?.focus()
  }

  function hide(refocus = true) {
    open = false
    if (refocus)
      trigger?.focus()
  }

  // Saves as soon as it's picked, through the form this sits in
  async function pick(choice: string) {
    hide()
    if (choice === current)
      return

    picked = choice
    await tick()
    field?.form?.requestSubmit()
  }

  function keys(event: KeyboardEvent) {
    const all = items()
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    switch (event.key) {
      case 'Escape':
        event.preventDefault()
        hide()
        break

      case 'Tab':
        hide(false)
        break

      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault()
        const step = event.key === 'ArrowDown'
          ? 1
          : -1
        all[(at + step + all.length) % all.length]?.focus()
        break
      }

      case 'Home':
      case 'End':
        event.preventDefault()
        all[event.key === 'Home'
          ? 0
          : all.length - 1]?.focus()
        break
    }
  }

  // A press anywhere else puts it away
  function away(event: PointerEvent) {
    if (open && !trigger?.parentElement?.contains(event.target as Node))
      hide(false)
  }
</script>

<svelte:window onpointerdown={away} />

<div class="visibility-menu">
  <input type="hidden" name="visibility" value={current} bind:this={field} />
  <button
    type="button"
    class="disc"
    aria-haspopup="menu"
    aria-expanded={open}
    aria-label="{t('admin.trips.fields.photoVisibility')}: {labelOf(current)}"
    title={labelOf(current)}
    bind:this={trigger}
    onclick={() => open
      ? hide()
      : show()}
  >
    <VisibilityGlyph choice={current} />
  </button>

  {#if open}
    <ul class="menu plain-list" role="menu" aria-label={t('admin.trips.fields.photoVisibility')} class:rightward bind:this={menu} onkeydown={keys}>
      {#each CHOICES as choice (choice)}
        <li role="none">
          <button type="button" role="menuitemradio" aria-checked={choice === current} tabindex="-1" onclick={() => pick(choice)}>
            <VisibilityGlyph {choice} />
            <span>{labelOf(choice)}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style lang="scss">
  @use 'styles/type';

  .visibility-menu {
    position: relative;
    width: 100%;
    height: 100%;
  }

  // A small paper disc
  .disc {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: color-mix(in srgb, var(--paper-light) 90%, transparent);
    color: var(--ink);
    box-shadow: var(--shadow);
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid var(--ink);
      outline-offset: 2px;
    }
  }

  // A slip of paper hanging off the disc
  .menu {
    position: absolute;
    top: calc(100% + 0.4rem);
    right: 0;
    z-index: 2;
    display: grid;
    width: max-content;
    padding: 0.3rem;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--paper-light);
    box-shadow: var(--shadow);
    rotate: 0.6deg;

    &.rightward {
      right: auto;
      left: 0;
    }

    button {
      display: flex;
      gap: 0.55rem;
      align-items: center;
      width: 100%;
      padding: 0.45rem 0.6rem;
      border: 0;
      border-radius: calc(var(--radius) * 0.6);
      background: none;
      color: var(--ink-soft);

      @include type.control-small;

      text-align: start;
      white-space: nowrap;
      cursor: pointer;

      &:hover,
      &:focus-visible {
        outline: none;
        background: var(--paper);
        color: var(--ink);
      }

      &[aria-checked='true'] {
        background: var(--ink);
        color: var(--paper-light);
      }
    }
  }
</style>
