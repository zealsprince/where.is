<script lang="ts">
  import type { SubmitFunction } from '$app/forms'
  import type { ResolvedPathname } from '$app/types'
  import type { Tool } from '#lib/components/ToolGlyph.svelte'
  import type { CountryVisit } from '#lib/passport.ts'
  import { enhance } from '$app/forms'
  import Empty from '#lib/components/Empty.svelte'
  import Flag from '#lib/components/Flag.svelte'
  import Mark from '#lib/components/postal/Mark.svelte'
  import Stamp from '#lib/components/Stamp.svelte'
  import ToolGlyph from '#lib/components/ToolGlyph.svelte'
  import { useI18n } from '#lib/i18n/context.ts'
  import { inkColor } from '#lib/look.ts'
  import { failureText, toast } from '#lib/toast.svelte.ts'

  interface Field {
    label: string
    value: string
    /** Takes the whole row, for a name or an address */
    wide?: boolean
    /** A bare number, short enough to share a line with the next one on any screen */
    count?: boolean
    /** Drawn before the label */
    glyph?: Tool
    /** A country to fly the flag of after the value */
    country?: string | null
    /** Marks the value as a date or time for machines */
    datetime?: string
  }

  interface Props {
    /** Whose passport it is: the initial in the photo frame and the first line of the machine strip */
    holder: string
    fields: Field[]
    /** What the second line of the machine strip spells out */
    code: string
    /** Struck across the corner of the photo */
    role?: string
    /** One stamp a country, in the order I first went there. Null for a booklet with no stamps page */
    countries: CountryVisit[] | null
    /** How many trips the stamps came from, for the tally */
    tripCount: number
    /** Where a country's stamp leads: the trips that went there */
    href: (country: string) => ResolvedPathname
    /** The passport is the page's subject on /me and a side piece elsewhere */
    level?: 1 | 2
    /** Keeps the scroll and the map where they are when a stamp is followed */
    stay?: boolean
    /** Smaller stamps on a page that scrolls, for a booklet that has to fit where it's put */
    compact?: boolean
    /** The holder's photo for the frame. Without one the frame holds their initial */
    photo?: string | null
    /** Turns the frame into a picker that uploads a new photo, for my own passport on the home page */
    editable?: boolean
    /** What went wrong with the last photo I sent */
    photoError?: string | null
    class?: string
  }

  const { holder, fields, code, role, countries, tripCount, href, level = 2, stay = false, compact = false, photo = null, editable = false, photoError = null, class: className = '' }: Props = $props()

  const { t } = useI18n()

  // Said in a toast either way. A thrown error, like a photo too big to send, would otherwise swap the page for the
  // error screen
  const keepPhoto: SubmitFunction = ({ action }) => async ({ result, update }) => {
    if (result.type === 'error') {
      toast(failureText(result, t), 'error')
      return
    }

    await update({ reset: false })
    if (result.type === 'success') {
      toast(action.search.includes('dropPortrait')
        ? t('passport.photo.removed')
        : t('passport.photo.saved'))
    }
    else {
      toast(failureText(result, t), 'error')
    }
  }

  // On the button and not the form: enhance sends the form whatever a submit listener says
  const confirmDrop = (event: MouseEvent) => {
    // eslint-disable-next-line no-alert -- a native prompt is enough to guard one delete
    if (!confirm(t('passport.photo.confirmRemove')))
      event.preventDefault()
  }

  const tilts = [-6, 4, -2, 7, -4, 3]

  // The two lines of chevrons at the foot of a passport's photo page. Decoration, so it only has to look the part
  const MRZ_WIDTH = 36
  const mrz = (text: string) => text
    .toUpperCase()
    .normalize('NFD')
    .replace(/[^A-Z0-9]+/g, '<')
    .padEnd(MRZ_WIDTH, '<')
    .slice(0, MRZ_WIDTH)

  const machineLines = $derived([
    mrz(`P<WIS<<${holder}`),
    mrz(code),
  ])
</script>

<div class="passport {className}" class:compact class:alone={!countries}>
  <div class="cover">
  <section class="leaf identity">
    <header>
      <Mark class="crest" />
      <svelte:element this={`h${level}`} class="title">{t('passport.title')}</svelte:element>
      <p class="issuer">where.is</p>
    </header>

    <div class="holder">
      {#snippet face()}
        {#if photo}
          <img src={photo} alt="" />
        {:else}
          <span aria-hidden="true">{holder.slice(0, 1)}</span>
        {/if}
      {/snippet}

      {#if editable}
        <!-- The page's own actions take these, so this only works on the home page -->
        <div class="portrait-forms">
          <!-- Picking a file sends it straight away -->
          <form method="POST" action="?/portrait" enctype="multipart/form-data" use:enhance={keepPhoto}>
            <label class="portrait editable" title={t('passport.photo.change')}>
              {@render face()}
              <input class="visually-hidden" type="file" name="portrait" accept="image/jpeg,image/png,image/webp" onchange={event => event.currentTarget.form?.requestSubmit()} />
              <span class="visually-hidden">{t('passport.photo.change')}</span>
            </label>
          </form>
          {#if photo}
            <!-- On its own, so taking the photo out doesn't send the picked file up again -->
            <form method="POST" action="?/dropPortrait" use:enhance={keepPhoto}>
              <button class="drop" type="submit" onclick={confirmDrop} title={t('passport.photo.remove')} aria-label={t('passport.photo.remove')}>×</button>
            </form>
          {/if}
          {#if photoError}
            <p class="photo-error" role="alert">{photoError}</p>
          {/if}
        </div>
      {:else}
        <div class="portrait">
          {@render face()}
        </div>
      {/if}
      <dl class:counts={fields.some(field => field.count)}>
        {#each fields as field (field.label)}
          <div class:span={field.wide}>
            <dt>
              {#if field.glyph}
                <ToolGlyph tool={field.glyph} />
              {/if}
              {field.label}
            </dt>
            <dd>
              {#if field.datetime}
                <time datetime={field.datetime}>{field.value}</time>
              {:else}
                {field.value}
              {/if}
              <Flag country={field.country} />
            </dd>
          </div>
        {/each}
      </dl>
      {#if role}
        <Stamp tone="stamp" tilt={-9} class="role">{role}</Stamp>
      {/if}
    </div>

    <p class="machine" aria-hidden="true">
      {#each machineLines as line, index (index)}
        <span>{line}</span>
      {/each}
    </p>
  </section>

  {#if countries}
  <section class="leaf visas">
    <svelte:element this={`h${level + 1}`} class="stamps">{t('passport.stamps')}</svelte:element>
    {#if countries.length}
      <p class="tally">
        <span><strong>{countries.length}</strong>{t('passport.countries')}</span>
        <span><strong>{tripCount}</strong>{t('passport.trips')}</span>
      </p>
      <ul class="plain-list">
        {#each countries as visit, index (visit.country)}
          <li>
            <a href={href(visit.country)} data-sveltekit-reset={stay
              ? 'false'
              : undefined}>
              <Stamp variant="postage" color={inkColor(visit.ink)} tilt={tilts[index % tilts.length]}><Flag country={visit.country} variant="stamp" />{visit.country}</Stamp>
              <!-- The route mark stands for trips here as on the admin's cards. The words are there for whoever can't see it -->
              <span class="visit">
                <span class="visually-hidden">{t('passport.visits', { count: visit.trips })}</span>
                <span class="count" aria-hidden="true"><ToolGlyph tool="route" />{visit.trips}</span>
                <span>{t('passport.since', {
                  year: visit.first.slice(0, 4),
                })}</span>
              </span>
            </a>
          </li>
        {/each}
      </ul>
    {:else}
      <Empty size="page" glyph="compass" text={t('passport.noStamps')} />
    {/if}
  </section>
  {/if}
  </div>
</div>

<style lang="scss">
  // The pages sit side by side wherever the booklet itself has the room, whatever the window is doing. A
  // container can't size itself by its own query, hence the wrapper around the cover
  .passport {
    container-type: inline-size;
  }

  // One leaf has no fold to sit beside, so the booklet is as wide as a single page
  .passport.alone {
    max-width: 32rem;
  }

  // The navy cover shows as a rim around the two open pages
  .cover {
    display: grid;
    padding: 0.7rem;
    border-radius: 12px;
    background: var(--navy);
    box-shadow: var(--shadow), inset 0 0 0 1px rgb(255 255 255 / 12%);
  }

  .leaf {
    position: relative;
    min-width: 0;
    padding: 1.6rem 1.6rem 1.4rem;
  }

  // Fine rings from both top corners cross into a guilloche, the pattern banknotes and passports are printed on
  .identity {
    display: grid;
    gap: 1.4rem;
    align-content: space-between;
    border-radius: 6px 6px 0 0;
    background-color: var(--paper-deep);
    background-image:
      repeating-radial-gradient(circle at 0 0, transparent 0 11px, color-mix(in srgb, var(--sepia) 7%, transparent) 11px 12px),
      repeating-radial-gradient(circle at 100% 0, transparent 0 11px, color-mix(in srgb, var(--ink) 6%, transparent) 11px 12px);
  }

  .visas {
    border-radius: 0 0 6px 6px;
    background-color: var(--paper-light);
    background-image: radial-gradient(color-mix(in srgb, var(--line) 45%, transparent) 1px, transparent 1px);
    background-size: 14px 14px;

    ul {
      display: flex;
      flex-wrap: wrap;
      gap: 1.4rem 1.1rem;
      align-items: center;
      justify-content: space-around;
      margin: 0;
      padding: 0.5rem 0;
    }

    a {
      display: grid;
      gap: 0.35rem;
      justify-items: center;
      color: inherit;
      text-decoration: none;
      transition: scale 160ms ease-out;

      &:hover {
        scale: 1.04;
      }
    }
  }

  @container (min-width: 34rem) {
    .cover {
      grid-template-columns: 1fr 1fr;
    }

    .identity {
      border-radius: 6px 0 0 6px;
      // The shadow the page throws into the fold
      box-shadow: inset -18px 0 18px -18px color-mix(in srgb, var(--shade) 35%, transparent);
    }

    .visas {
      border-radius: 0 6px 6px 0;
      box-shadow: inset 18px 0 18px -18px color-mix(in srgb, var(--shade) 28%, transparent);
    }
  }

  header {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0 0.8rem;
    align-items: center;

    :global(.crest) {
      grid-row: span 2;
      width: 2.6rem;
      height: 2.6rem;
    }
  }

  .title {
    margin: 0;
    font-size: 1.9rem;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .issuer {
    margin: 0;
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.8rem;
    letter-spacing: 0.3em;
    text-transform: uppercase;
  }

  .holder {
    --photo: 6.5rem;

    position: relative;
    display: grid;
    grid-template-columns: var(--photo) minmax(0, 1fr);
    gap: 1.2rem;
    align-items: start;

    // Struck across the corner of the photo, the way a border officer would
    // Its right edge is held at the photo's, so a long role never runs into the fields beside it
    :global(.role) {
      position: absolute;
      top: calc(var(--photo) + 0.1rem);
      right: calc(100% - var(--photo) - 0.4rem);
    }
  }

  // No photo to show, so the frame holds the holder's initial over a hatched ground
  .portrait {
    display: grid;
    place-items: center;
    overflow: hidden;
    aspect-ratio: 4 / 5;
    border: 1.5px solid var(--ink-soft);
    border-radius: 3px;
    background:
      repeating-linear-gradient(135deg, color-mix(in srgb, var(--ink) 7%, transparent) 0 2px, transparent 2px 7px),
      var(--paper-light);
    box-shadow: 0 0 0 4px var(--paper-light), 0 0 0 5px var(--line);

    span {
      color: var(--ink-soft);
      font-family: var(--font-type);
      font-size: 3.4rem;
      line-height: 1;
      text-transform: uppercase;
    }

    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    &.editable {
      cursor: pointer;

      &:hover,
      &:focus-within {
        outline: 2px dashed var(--stamp);
        outline-offset: 6px;
      }
    }
  }

  .portrait-forms {
    position: relative;

    form {
      margin: 0;
    }
  }

  // A small paper disc on the frame's corner
  .drop {
    position: absolute;
    top: -0.6rem;
    right: -0.6rem;
    display: grid;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 50%;
    background: var(--paper-light);
    color: var(--ink-soft);
    font-size: 1rem;
    line-height: 1;
    cursor: pointer;
  }

  .photo-error {
    margin: 0.5rem 0 0;
    color: var(--error, var(--stamp));
    font-size: 0.8rem;
  }

  dl {
    display: grid;
    // Two short facts sit side by side while each has room for a date on one line. On a narrow phone they stack
    grid-template-columns: repeat(auto-fit, minmax(7.5rem, 1fr));
    gap: 0.8rem 1rem;
    margin: 0;

    // Two numbers fit a line where two dates wouldn't
    &.counts {
      grid-template-columns: auto minmax(0, 1fr);
      column-gap: 1.4rem;
    }
  }

  .span {
    grid-column: 1 / -1;
  }

  dt {
    display: flex;
    gap: 0.3rem;
    align-items: center;
    color: var(--sepia);
    font-family: var(--font-type);
    font-size: 0.7rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  dd {
    margin: 0.05rem 0 0;
    overflow-wrap: anywhere;
    font-family: var(--font-type);
    font-size: 1.05rem;
    line-height: 1.3;
  }

  .machine {
    display: grid;
    margin: 0;
    padding-top: 0.9rem;
    border-top: 1.5px dashed var(--line);
    overflow: hidden;
    color: var(--ink-soft);
    font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
    font-size: clamp(0.62rem, 2.6vw, 0.82rem);
    line-height: 1.5;
    letter-spacing: 0.14em;
    white-space: nowrap;
  }

  // The narrowest phones give up some of the photo and the margins, so the facts keep to their lines
  @container (max-width: 22rem) {
    .leaf {
      padding-inline: 1.1rem;
    }

    .holder {
      --photo: 5rem;

      gap: 1rem;
    }

    dl.counts {
      column-gap: 0.8rem;
    }
  }

  .stamps {
    margin: 0 0 1rem;
    font-size: 1.5rem;
  }

  // The count at the top of the stamp pages, like a border officer's tally in the margin
  .tally {
    display: flex;
    gap: 1.5rem;
    margin: -0.5rem 0 1rem;
    font-family: var(--font-type);
    font-size: 0.75rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;

    span {
      display: grid;
      justify-items: start;
    }

    strong {
      font-size: 1.9rem;
      font-weight: normal;
      line-height: 1;
      color: var(--stamp);
    }
  }

  .visit {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    justify-content: center;
    font-family: var(--font-type);
    font-size: 0.68rem;
    line-height: 1.3;
    color: var(--ink-soft);
    white-space: nowrap;

    .count {
      display: inline-flex;
      gap: 0.2rem;
      align-items: center;
      color: var(--ink);
      font-size: 0.85rem;
    }
  }

  // However many trips there are, the booklet keeps its height and the stamp page scrolls
  .compact {
    .visas {
      max-height: 19rem;
      overflow-y: auto;
      overscroll-behavior: contain;
    }

    ul {
      zoom: 0.78;
    }
  }

  // Side by side, the identity page sets the height. contain keeps the stamps from having a say in it
  @container (min-width: 34rem) {
    .compact .visas {
      max-height: none;
      contain: size;
    }
  }
</style>
