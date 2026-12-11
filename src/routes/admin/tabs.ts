import type { Tool } from '#lib/components/ToolGlyph.svelte'
import type { MessageKey } from '#lib/i18n/index.ts'

type Path = '/admin' | '/admin/space' | '/admin/trips' | '/admin/someday' | '/admin/homes' | '/admin/guests' | '/admin/invites' | '/admin/requests' | '/admin/keys' | '/admin/site' | '/admin/site/travellers' | '/admin/site/outbox' | '/admin/site/settings'

export interface Tab {
  path: Path
  label: MessageKey
  icon: Tool
}

// What the layout's load says about the reader, as far as the tabs need it
interface Desk {
  part: 'space' | 'site'
  settings: boolean
  site: { outbox: boolean, travellers: boolean }
}

// The tabs down the side of the admin, in groups with a seam between them: the space itself, what's kept in it, who's
// let in, and the tools. Two halves once there are spaces, my own space and the site's. With spaces off it's the one
// admin it always was, the outbox among my own tools
export function adminTabs(desk: Desk): Tab[][] {
  return desk.part === 'site'
    ? [
        [
          { path: '/admin/site', label: 'admin.site.overview', icon: 'overview' },
        ],
        [
          { path: '/admin/site/travellers', label: 'admin.travellers.title', icon: 'compass' },
        ],
        [
          { path: '/admin/site/outbox', label: 'admin.notifications.title', icon: 'postcard' },
          { path: '/admin/site/settings', label: 'admin.site.settings.title', icon: 'cog' },
        ],
      ]
    : [
        [
          { path: '/admin', label: 'admin.overview', icon: 'overview' },
          ...desk.settings
            ? [
                { path: '/admin/space', label: 'admin.space.title', icon: 'sliders' } as const,
              ]
            : [],
        ],
        [
          { path: '/admin/trips', label: 'admin.trips.title', icon: 'route' },
          { path: '/admin/someday', label: 'admin.someday.title', icon: 'pin' },
          { path: '/admin/homes', label: 'admin.homes.title', icon: 'house' },
        ],
        [
          { path: '/admin/guests', label: 'admin.guests.title', icon: 'people' },
          { path: '/admin/invites', label: 'admin.invites.title', icon: 'envelope' },
          { path: '/admin/requests', label: 'admin.requests.title', icon: 'bell' },
        ],
        [
          { path: '/admin/keys', label: 'admin.keys.title', icon: 'key' },
          ...desk.site.outbox && !desk.site.travellers
            ? [
                { path: '/admin/site/outbox', label: 'admin.notifications.title', icon: 'postcard' } as const,
              ]
            : [],
        ],
      ]
}
