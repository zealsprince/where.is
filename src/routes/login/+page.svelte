<script lang="ts">
  import type { PageProps } from './$types'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import Seal from '#lib/components/postal/Seal.svelte'
  import Postcard from '#lib/components/Postcard.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { loginPath, safeNext } from '#lib/next.ts'

  const { data, form }: PageProps = $props()
  const { t } = useI18n()

  // One page, two errands. Signing in takes an email. Asking to be let in has room for a note to me as well.
  // The form posts back to the address it's on, so a failed try stays in the same mode
  const requesting = $derived(page.url.searchParams.has('request'))
  const next = $derived(safeNext(page.url.searchParams.get('next')))

  let ownButton: HTMLButtonElement
  let ownNote: HTMLDialogElement

  // The note fills the whole dialog, so a click that lands on the dialog itself is the backdrop
  function closeOnBackdrop(event: MouseEvent) {
    if (event.target === ownNote) {
      ownNote.close()
    }
  }
</script>

<svelte:head>
  <title>{requesting
    ? t('login.requestTitle')
    : t('login.title')}</title>
</svelte:head>

<main class="page solo">
  <Postcard tilt={false} airmail class="solo-card">
    <h1>{requesting
      ? t('login.requestTitle')
      : t('login.title')}</h1>
    <button
      bind:this={ownButton}
      type="button"
      class="own"
      aria-label={t('login.ownLabel')}
      title={t('login.ownLabel')}
      aria-haspopup="dialog"
      onclick={() => ownNote.showModal()}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
        <path d="M19 8v6M16 11h6" />
      </svg>
    </button>

    {#if form?.sent}
      <p>{form.asked
        ? t('login.asked')
        : data.signUps
          ? requesting
            ? t('login.sentOpenRequest')
            : t('login.sentOpen')
          : t('login.sent')}</p>
    {:else}
      <p>{requesting
        ? data.askingAs
          ? t('login.requestSignedIn')
          : t('login.requestIntro')
        : data.signUps
          ? t('login.introOpen')
          : t('login.intro')}</p>
      {#if next && !requesting}
        <p class="returning">{t('login.returning')}</p>
      {/if}
      <form class="form" method="POST">
        <label>
          {t('login.email')}
          <input type="email" name="email" required autocomplete="email" value={data.askingAs ?? form?.email ?? ''} readonly={Boolean(data.askingAs)} />
        </label>
        {#if requesting}
          <label>
            {t('login.message')}
            <textarea name="message" rows="3" maxlength="1000">{form?.message ?? ''}</textarea>
          </label>
        {/if}
        {#if form?.error}
          <p role="alert">{form.error}</p>
        {/if}
        <div class="send">
          <button type="submit" class="seal">
            <Seal class="wax" />
            {requesting
              ? t('login.requestSubmit')
              : t('login.submit')}
          </button>
          {#if !data.askingAs}
            <a class="other" href={resolve(loginPath(next, !requesting))}>{requesting
              ? t('login.toSignIn')
              : t('login.toRequest')}</a>
          {/if}
        </div>
      </form>
    {/if}
  <dialog bind:this={ownNote} class="own-note" aria-labelledby="own-title" onclick={closeOnBackdrop} onclose={() => ownButton.focus()}>
    <div class="note">
      <h2 id="own-title">{t('login.ownTitle')}</h2>
      <p>{t('login.ownBody')}</p>
      <p>
        <a href="https://instagram.com/zealsprince" target="_blank" rel="noopener">{t('login.ownLink')}</a>
      </p>
      <form method="dialog">
        <button>{t('login.ownClose')}</button>
      </form>
    </div>
  </dialog>
  </Postcard>

</main>

<style lang="scss">
  h1 {
    padding-right: 3rem;
  }

  .returning {
    margin-top: -0.5rem;
    color: var(--sepia);
    font-size: 0.9em;
  }

  // Sits on the card like a stamp in the corner, below the airmail band
  .own {
    position: absolute;
    top: calc(1rem + 10px);
    right: 1rem;
    display: grid;
    place-items: center;
    width: 2.5rem;
    height: 2.5rem;
    padding: 0;
    border-radius: 50%;
    background: var(--paper-light);
    color: var(--ink);
    box-shadow: inset 0 0 0 3px var(--paper-light), inset 0 0 0 4px var(--line);
    rotate: -4deg;
    transition: rotate 160ms ease-out;

    &:hover:not(:disabled) {
      box-shadow: none;
      rotate: 0deg;
    }

    // Keeps the ink ring from the global focus style alongside the stamp ring
    &:focus-visible {
      box-shadow: inset 0 0 0 3px var(--paper-light), inset 0 0 0 4px var(--line), 0 0 0 2px var(--ink);
    }
  }

  // The seal and its words on the left, the way to the other errand on the right
  .send {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.5rem;
    align-items: center;
    justify-content: space-between;
  }

  // The wax is the button. No box around it, the words just turn red with it under the pointer
  .seal {
    display: inline-flex;
    gap: 0.6rem;
    align-items: center;
    padding: 0.3rem 0.4rem 0.3rem 0;
    border: 0;

    :global(.wax) {
      flex: none;
      width: 2.4rem;
      color: var(--ink);
    }

    &:hover:not(:disabled) {
      background: transparent;
      color: var(--stamp);
    }
  }

  .other {
    font-family: var(--font-type);
    font-size: 0.9rem;
    text-align: right;
  }

  .own-note {
    width: min(22rem, calc(100vw - 2rem));
    padding: 0;
    border: 1.5px dashed var(--line);
    border-radius: var(--radius);
    background: var(--paper-light);
    color: var(--ink);
    box-shadow: var(--shadow);
    rotate: 0.8deg;

    &[open] {
      animation: settle 180ms ease-out;
    }

    &::backdrop {
      background: color-mix(in srgb, var(--shade) 28%, transparent);
    }

    h2 {
      margin-top: 0;
      font-size: 1.3rem;
    }

    form {
      display: flex;
      justify-content: flex-end;
    }
  }

  .note {
    padding: 1.25rem 1.25rem 1rem;
  }

  @keyframes settle {
    from {
      opacity: 0;
      translate: 0 6px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .own {
      transition: none;
    }

    .own-note[open] {
      animation: none;
    }
  }
</style>
