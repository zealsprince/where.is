<script lang="ts">
  import { useI18n } from '#lib/i18n/context.ts'
  import { dismiss, toasts } from '#lib/toast.svelte.ts'

  const { t } = useI18n()
</script>

<!-- Read out as they come, an error at once -->
<ol class="toasts plain-list" aria-live="polite">
  {#each toasts as toast (toast.id)}
    <li class={toast.kind} role={toast.kind === 'error'
      ? 'alert'
      : 'status'}>
      <span>{toast.text}</span>
      <button type="button" aria-label={t('toast.dismiss')} title={t('toast.dismiss')} onclick={() => dismiss(toast.id)}>×</button>
    </li>
  {/each}
</ol>

<style lang="scss">
  .toasts {
    position: fixed;
    bottom: 1.25rem;
    left: 50%;
    z-index: 1000;
    display: grid;
    gap: 0.5rem;
    justify-items: center;
    width: min(28rem, calc(100vw - 2rem));
    margin: 0;
    translate: -50% 0;
    pointer-events: none;
  }

  // A slip of paper, typed on
  li {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    padding: 0.55rem 0.6rem 0.55rem 0.9rem;
    border: 1px solid var(--line);
    background: var(--paper-light);
    box-shadow: var(--shadow);
    color: var(--ink);
    font-family: var(--font-type);
    font-size: 0.9rem;
    pointer-events: auto;
    animation: arrive 180ms ease-out;
  }

  .error {
    border-color: var(--stamp);
    color: var(--stamp);
  }

  button {
    padding: 0 0.3rem;
    border: 0;
    background: none;
    color: inherit;
    font-size: 1.1rem;
    line-height: 1;
    cursor: pointer;
  }

  @keyframes arrive {
    from {
      opacity: 0;
      translate: 0 0.5rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    li {
      animation: none;
    }
  }
</style>
