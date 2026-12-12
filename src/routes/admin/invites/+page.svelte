<script lang="ts">
  import type { PageProps } from './$types'
  import { onMount } from 'svelte'
  import Empty from '#lib/components/Empty.svelte'
  import Choice from '#lib/components/form/Choice.svelte'
  import More from '#lib/components/form/More.svelte'
  import Person from '#lib/components/Person.svelte'
  import Postdate from '#lib/components/Postdate.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { LOCALES } from '#lib/i18n/index.ts'

  const { data, form }: PageProps = $props()
  const i18n = useI18n()
  const { t, formatDate } = i18n

  type Invite = PageProps['data']['invites'][number]

  const spent = (invite: Invite) => Boolean(invite.usedAt) || Boolean(invite.expiresAt && invite.expiresAt <= data.now)

  const open = $derived(data.invites.filter(invite => !spent(invite)))
  const past = $derived(data.invites.filter(spent))

  // My note first, then the address it went to. One of the two is usually all there is
  const who = (invite: Invite) => invite.note ?? invite.email ?? t('admin.invites.noNote')

  function confirmed(event: SubmitEvent, question: string) {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard it
    if (!confirm(question))
      event.preventDefault()
  }

  function status(invite: Invite) {
    if (invite.usedAt) {
      return t('admin.invites.usedBy', {
        who: invite.usedBy ?? t('admin.invites.someone'),
        date: formatDate(invite.usedAt),
      })
    }
    if (invite.expiresAt && invite.expiresAt <= data.now) {
      return t('admin.invites.expired', {
        date: formatDate(invite.expiresAt),
      })
    }
    return invite.expiresAt
      ? t('admin.invites.openUntil', {
          date: formatDate(invite.expiresAt),
        })
      : t('admin.invites.openForever')
  }

  // Copying takes scripts. Without them the field still selects itself when it's clicked
  let hydrated = $state(false)
  let copied = $state(false)

  onMount(() => {
    hydrated = true
  })

  async function copy(link: string) {
    await navigator.clipboard.writeText(link)
    copied = true
  }
</script>

<svelte:head>
  <title>{t('admin.invites.title')}</title>
</svelte:head>

<main class="page split">
  <h1>{t('admin.invites.title')}</h1>

  {#if form?.sentTo}
    <p class="fresh torn" role="status">{t('admin.invites.sent', { email: form.sentTo })}</p>
  {:else if form?.inviteUrl}
    {@const link = form.inviteUrl}
    <div class="fresh torn">
      {#if form.sendFailed}
        <p role="alert">{t('admin.invites.sendFailed', form.sendFailed)}</p>
      {:else}
        <p>{t('admin.invites.linkReady')}</p>
      {/if}
      <p class="link joined">
        <input readonly value={link} aria-label={t('admin.invites.byLink')} onfocus={event => event.currentTarget.select()} />
        {#if hydrated}
          <button type="button" onclick={() => copy(link)}>{copied
            ? t('admin.invites.copied')
            : t('admin.invites.copy')}</button>
        {/if}
      </p>
    </div>
  {/if}

  <section>
    <h2>{t('admin.invites.new')}</h2>
    <form method="POST" action="?/create" class="form">
      <div class="form-row">
        <label class="grow">
          {t('admin.invites.note')}
          <input name="note" value={form?.note ?? ''} />
        </label>
        <label class="grow">
          {t('admin.invites.email')}
          <input name="email" type="email" autocomplete="off" value={form?.email ?? ''} />
        </label>
      </div>
      <p class="hint">{t('admin.invites.emailHint')}</p>
      <!-- The email's language starts on mine and most invites never run out, so both usually stay shut -->
      <More label={t('admin.invites.more')} open={Boolean(form?.days) || Boolean(form?.locale && form.locale !== i18n.locale)}>
        <Choice name="locale" legend={t('admin.invites.language')} options={LOCALES.map(locale => ({
          value: locale,
          label: t(`passport.languages.${locale}`),
        }))} value={form?.locale ?? i18n.locale} />
        <label class="days">
          {t('admin.invites.days')}
          <input name="days" type="number" min="1" step="1" inputmode="numeric" value={form?.days ?? ''} />
        </label>
      </More>
      {#if form?.error}
        <p role="alert">{form.error}</p>
      {/if}
      <button type="submit">{t('admin.invites.create')}</button>
    </form>
  </section>

  <section>
    <h2>{t('admin.invites.open')}</h2>
    {#if open.length}
      <ul class="ledger">
        {#each open as invite (invite.id)}
          <li>
            <div class="card-body">
              <div class="card-head">
                <Person name={who(invite)} email={invite.note && invite.email} glyph={invite.note
                  ? undefined
                  : 'envelope'} />
                <Stamp size="small" tone={invite.email
                  ? 'stamp'
                  : 'ink'} tilt={-2}>{invite.email
                    ? t('admin.invites.byEmail')
                    : t('admin.invites.byLink')}</Stamp>
              </div>
              <p class="dates">
                <Postdate tone="ink" text={status(invite)} datetime={invite.expiresAt ?? undefined} />
                <Postdate text={t('admin.invites.created', {
                  date: formatDate(invite.createdAt),
                })} datetime={invite.createdAt} />
              </p>
            </div>
            <form method="POST" action="?/revoke" class="card-tool" onsubmit={event => confirmed(event, t('admin.invites.confirmRevoke', {
              who: who(invite),
            }))}>
              <input type="hidden" name="id" value={invite.id} />
              <button type="submit" class="glyph-button danger" title={t('admin.invites.revokeInvite', {
                who: who(invite),
              })} aria-label={t('admin.invites.revokeInvite', {
                who: who(invite),
              })}>
                <ToolGlyph tool="remove" />
              </button>
            </form>
          </li>
        {/each}
      </ul>
    {:else}
      <!-- The form is right beside it, so the way to make one is a phrase and not a second button -->
      <Empty glyph="envelope" text={data.invites.length
        ? t('admin.invites.noneOpen')
        : t('admin.invites.empty')}>{t('admin.invites.emptyAdd')}</Empty>
    {/if}

    {#if past.length}
      <details>
        <summary>{t('admin.invites.past')} <span class="count-chip">{past.length}</span></summary>
        <ul class="past plain-list">
          {#each past as invite (invite.id)}
            <li>
              <strong>{who(invite)}</strong>
              <span class="muted">{status(invite)}</span>
            </li>
          {/each}
        </ul>
      </details>
    {/if}
  </section>
</main>

<style lang="scss">
  @use 'styles/type';

  // What the form just made, laid on top of the page until the next one
  .fresh {
    margin: 0 0 1.5rem;
    padding: 0.9rem 1rem;

    p {
      margin: 0;
    }
  }

  .days {
    max-width: 18rem;
  }

  .link {
    margin-top: 0.6rem;

    input {
      @include type.control-small;
    }
  }

  .ledger {
    p {
      margin: 0;
    }
  }

  .dates {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 0.75rem;
  }

  // The ones that are done with, a line each
  .past {
    display: grid;
    gap: 0.5rem;
    margin: 0.75rem 0 0;

    li {
      display: flex;
      flex-wrap: wrap;
      gap: 0.15rem 0.75rem;
      justify-content: space-between;
      padding-bottom: 0.5rem;
      border-bottom: 1.5px dashed var(--line);

      @include type.body-small;
    }

    strong {
      overflow-wrap: anywhere;
    }
  }
</style>
