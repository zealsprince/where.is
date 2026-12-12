<script lang="ts">
  import { useI18n } from '#lib/i18n/context.ts'

  type Value = string | number | null | undefined

  interface Props {
    names?: [string, string]
    values: [Value, Value]
    required?: boolean
    legend?: string
    /** Read out but not shown, beside the name field it belongs to */
    quietLegend?: boolean
  }

  const { names = ['lat', 'lng'], values, required = false, legend, quietLegend = false }: Props = $props()
  const { t } = useI18n()
  const id = $props.id()
</script>

<!-- A spot on the map as one field: latitude and longitude side by side in a single slip, each with its short name in
     front of it -->
<fieldset class="where">
  <legend class:visually-hidden={quietLegend}>{legend ?? t('form.where')}</legend>
  <div class="slip">
    <label class="bare" for="{id}-lat" title={t('admin.trips.fields.lat')}>
      <span aria-hidden="true">{t('form.lat')}</span>
      <span class="visually-hidden">{t('admin.trips.fields.lat')}</span>
    </label>
    <input id="{id}-lat" name={names[0]} type="number" step="any" min="-90" max="90" inputmode="decimal" {required} value={values[0] ?? ''} />
    <label class="bare" for="{id}-lng" title={t('admin.trips.fields.lng')}>
      <span aria-hidden="true">{t('form.lng')}</span>
      <span class="visually-hidden">{t('admin.trips.fields.lng')}</span>
    </label>
    <input id="{id}-lng" name={names[1]} type="number" step="any" min="-180" max="180" inputmode="decimal" {required} value={values[1] ?? ''} />
  </div>
</fieldset>

<style lang="scss">
  .where {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .slip {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto minmax(0, 1fr);
    max-width: 22rem;
  }

  // The short names sit in the slip like the printed words on a form, ahead of the space to write in
  .slip > label {
    display: grid;
    place-items: center;
    padding: 0 0.5rem;
    border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
    border-right: 0;
    border-bottom: 1.5px solid var(--ink-soft);
    background: color-mix(in srgb, var(--paper-deep) 55%, transparent);
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.75rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .slip > label:first-child {
    border-radius: 2px 0 0;
  }

  .slip > input {
    border-radius: 0;
    appearance: textfield;

    &::-webkit-inner-spin-button,
    &::-webkit-outer-spin-button {
      margin: 0;
      appearance: none;
    }
  }

  .slip > input:last-child {
    border-radius: 0 2px 0 0;
  }

  .slip > input:not(:last-child) {
    border-right: 0;
  }
</style>
