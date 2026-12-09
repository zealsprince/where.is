import type { Tokens } from 'marked'
import { Marked } from 'marked'

const marked = new Marked({ gfm: true })

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\'': '&#39;',
}

const escape = (text: string) => text.replace(/[&<>"']/g, char => ESCAPES[char])

// A link or image goes to the web, to mail, or somewhere on this site. A javascript: one would run on my page
function safeUrl(href: string) {
  // A browser drops control characters and spaces before it reads the scheme, so they go here too
  const scheme = href.replace(/[\p{Cc}\s]/gu, '').match(/^([a-z][a-z\d+.-]*):/i)?.[1]?.toLowerCase()
  return scheme === undefined || scheme === 'http' || scheme === 'https' || scheme === 'mailto'
}

// For an entry someone else wrote on my trip. It's shown on my page, signed in as me, so their HTML comes out as text
// and their links only go somewhere harmless
const guarded = new Marked({
  gfm: true,
  renderer: {
    html({ text }: Tokens.HTML | Tokens.Tag) {
      return escape(text)
    },
    link(token: Tokens.Link) {
      return safeUrl(token.href)
        ? false
        : this.parser.parseInline(token.tokens)
    },
    image(token: Tokens.Image) {
      return safeUrl(token.href)
        ? false
        : escape(token.text)
    },
  },
})

// The trip's owner writes their own HTML when they want to, so theirs goes out as it is. Anyone else's is guarded
export function renderMarkdown(body: string, { trusted = true }: { trusted?: boolean } = {}) {
  return (trusted
    ? marked
    : guarded).parse(body, { async: false })
}
