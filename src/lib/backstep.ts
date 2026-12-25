import { goto } from '$app/navigation'

// Back puts away whatever lies over the page before it leaves the page. While something's open it has a history entry
// of its own: Back drops that and closes it, and closing it any other way takes the entry out again.
//
// Told apart by the popstate event and not by page.state, which every invalidateAll empties
export function backStep(close: () => void) {
  let entered: Promise<boolean> | null = null
  let leaving: Promise<void> = Promise.resolve()

  const popped = () => {
    entered = null
    close()
  }

  async function push() {
    await leaving
    const before = history.state
    await goto(location.href, { shallow: true }).catch(() => {})

    // Nothing pushed means there's nothing of mine to go back over
    if (history.state === before)
      return false

    addEventListener('popstate', popped, { once: true })
    return true
  }

  async function pull(step: Promise<boolean>) {
    if (!await step)
      return

    removeEventListener('popstate', popped)
    const gone = new Promise<void>(done => addEventListener('popstate', () => done(), { once: true }))
    history.back()
    await gone
  }

  return {
    enter() {
      entered ??= push()
    },

    // Done once the entry is gone, so a navigation right after it starts from the page's own
    leave() {
      if (entered) {
        leaving = pull(entered)
        entered = null
      }
      return leaving
    },

    // The page itself is going, and its history with it
    drop() {
      entered = null
      removeEventListener('popstate', popped)
    },
  }
}
