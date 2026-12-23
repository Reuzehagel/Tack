import { useSyncExternalStore } from 'react'

let said = ''
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()
const say = (text: string) => {
  said = text
  listeners.forEach((listener) => listener())
}

// Tells a screen reader what an action did when nothing on screen says it, like "Comment posted". A toast is read out by
// itself, so what a toast says isn't announced too. Emptied first, or the same words twice in a row would be read once.
export function announce(text: string) {
  clearTimeout(timer)
  say('')
  timer = setTimeout(() => say(text), 100)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
export const useAnnouncement = () => useSyncExternalStore(subscribe, () => said)
