// What a store of server data is made of besides its data: who to tell when it changes, and loading it while it's on
// screen. Each store keeps its own load, and its own rule for an answer that comes back stale.

export type Listeners = ReturnType<typeof createListeners>

export function createListeners() {
  const listeners = new Set<() => void>()
  return {
    notify: () => listeners.forEach((listener) => listener()),
    // Whether anything shows the store.
    any: () => listeners.size > 0,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

// A subscribe that runs each start when something first shows the store, and what they return once nothing does.
export function whileShown({ any, subscribe }: Listeners, ...starts: (() => () => void)[]) {
  let stops: (() => void)[]
  return (listener: () => void) => {
    const first = !any()
    const unsubscribe = subscribe(listener)
    if (first) stops = starts.map((start) => start())
    return () => {
      unsubscribe()
      if (!any()) stops.forEach((stop) => stop())
    }
  }
}

// A start for whileShown: loads now, then every `everyMs` and whenever the window comes back into focus. onlyVisible
// skips the timer's loads while the tab is hidden.
export function polling(load: () => unknown, { everyMs, onlyVisible }: { everyMs: number; onlyVisible: boolean }) {
  const loadNow = () => void load()
  return () => {
    loadNow()
    window.addEventListener('focus', loadNow)
    const timer = window.setInterval(() => (!onlyVisible || document.visibilityState === 'visible') && loadNow(), everyMs)
    return () => {
      window.removeEventListener('focus', loadNow)
      window.clearInterval(timer)
    }
  }
}
