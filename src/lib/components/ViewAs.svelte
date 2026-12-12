<script lang="ts">
  import { resolve } from '$app/paths'
  import { useI18n } from '#lib/i18n/context.ts'

  const { t } = useI18n()
</script>

<!-- Looks through someone else's eyes until I switch back from the strip that appears under the header -->
<form class="view-as" method="POST" action={resolve('/view-as')}>
  <span>{t('preview.seeAs')}</span>
  <button type="submit" name="as" value="guest">{t('preview.asGuest')}</button>
  <button type="submit" name="as" value="public">{t('preview.asPublic')}</button>
</form>

<style lang="scss">
  @use 'styles/type';

  .view-as {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 0.6rem;
    align-items: center;
    margin: 0 0 1.5rem;

    @include type.label;

    button {
      padding: 0.3rem 0.75rem;

      @include type.control-small;
    }
  }
</style>
