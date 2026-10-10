import { Marked } from 'marked'

const marked = new Marked({ gfm: true })

// Only the owner writes journal entries, so the HTML goes out unsanitized
export function renderMarkdown(body: string) {
  return marked.parse(body, { async: false })
}
