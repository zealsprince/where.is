<script lang="ts">
  import { resolve } from '$app/paths'
  import { useI18n } from '#lib/i18n/context.ts'

  interface Props {
    // Opens by itself on the way in, until it's been read once
    unread: boolean
    signedIn: boolean
    // Set to open it again, from the button in the header
    open: boolean
  }

  let { unread, signedIn, open = $bindable() }: Props = $props()
  const { t } = useI18n()

  let dialog = $state<HTMLDialogElement>()
  let read = $state(false)

  $effect(() => {
    if (!dialog)
      return

    if (open && !dialog.open)
      dialog.showModal()
    else if (!open && dialog.open)
      dialog.close()
  })

  // However it's put away, the first time counts as read. Without scripts the button posts the form instead
  function putAway() {
    open = false
    if (!unread || read)
      return

    read = true
    void fetch(resolve('/letter'), {
      method: 'POST',
      headers: { 'x-letter': 'fetch' },
    }).catch(() => {})
  }
</script>

<!-- A click on the table around the letter puts it away too -->
<dialog class="letter-sheet" bind:this={dialog} aria-labelledby="letter-greeting" onclose={putAway} onclick={event => event.target === dialog && dialog?.close()}>
  <article class="letter">
    <h2 id="letter-greeting">{t('letter.greeting')}</h2>
    <p>{t('letter.what')}</p>
    <p>{t('letter.map')}</p>
    {#if !signedIn}
      <p>{t('letter.guests')} <a href={resolve('/login')}>{t('letter.signIn')}</a></p>
    {/if}
    <p class="sign">{t('letter.sign')}</p>
    <form method="POST" action={resolve('/letter')} onsubmit={(event) => {
      event.preventDefault()
      dialog?.close()
    }}>
      <button type="submit">{t('letter.close')}</button>
    </form>
  </article>
</dialog>

<style lang="scss">
  .letter-sheet {
    width: min(34rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    padding: 0;
    border: 0;
    background: none;
    overflow: visible;

    &::backdrop {
      background: rgb(31 30 40 / 35%);
    }
  }

  // A sheet of writing paper, a little crooked, lines and all
  .letter {
    max-height: calc(100dvh - 2rem);
    overflow: auto;
    padding: 2rem 2.25rem 1.5rem;
    border: 1px solid var(--line);
    background-color: var(--paper-light);
    background-image: repeating-linear-gradient(transparent 0 calc(1.7rem - 1px), color-mix(in srgb, var(--ink) 9%, transparent) calc(1.7rem - 1px) 1.7rem), var(--grain-paper);
    background-size: auto, 512px;
    background-blend-mode: normal, var(--grain-blend);
    box-shadow: var(--shadow);
    color: var(--ink);
    line-height: 1.7rem;
    rotate: -0.6deg;

    h2 {
      margin: 0 0 0.6rem;
      font-family: var(--font-type);
    }

    p {
      margin: 0 0 1.7rem;
    }
  }

  .sign {
    font-family: var(--font-type);
    text-align: end;
  }

  form {
    display: flex;
    justify-content: center;
  }
</style>
