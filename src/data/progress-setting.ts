import { useSyncExternalStore } from 'react'
import { createListeners, whileShown } from './store'

const KEY = 'tack-project-progress'

// Whether the project progress bars show: yours, saved in this browser like the theme. Only a saved "off" hides them.
const saved = () => localStorage.getItem(KEY) !== 'off'

const listeners = createListeners()

// A change in another tab arrives as a storage event, which the tab that made it doesn't get.
const subscribe = whileShown(listeners, () => {
  window.addEventListener('storage', listeners.notify)
  return () => window.removeEventListener('storage', listeners.notify)
})

export const useShowProgress = () => useSyncExternalStore(subscribe, saved)

export function setShowProgress(on: boolean) {
  localStorage.setItem(KEY, on ? 'on' : 'off')
  listeners.notify()
}
