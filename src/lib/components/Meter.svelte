<script lang="ts">
  interface Props {
    /** How full, from 0 to 1 */
    value: number
  }

  const { value }: Props = $props()
  const full = $derived(Math.max(0, Math.min(1, value)))
</script>

<!-- Ruled like a ledger line and inked in as it fills. The figure beside it says the same in words -->
<div class="meter" class:tight={full > 0.9} role="presentation">
  <span style:width="{full * 100}%"></span>
</div>

<style lang="scss">
  .meter {
    height: 0.6rem;
    max-width: 24rem;
    overflow: hidden;
    border: 1.5px dashed var(--line);
    border-radius: var(--radius);

    span {
      display: block;
      height: 100%;
      background: var(--ink);
    }

    // Nearly full, it's inked in the stamp's red
    &.tight span {
      background: var(--stamp);
    }
  }
</style>
