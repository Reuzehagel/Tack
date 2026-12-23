import { useEffect, useLayoutEffect, useState } from 'react'
import type { Issue, Status } from '@/data/issues'

// The status each row or board card on screen last showed. Grouped by status, or on the board, an issue set done leaves
// one group or column and mounts again in Done's: the new row renders while the old one is still here, and learns from it
// that the issue just moved.
const onScreen = new Map<number, Status>()

// How long the row holds the peak of its done moment, before issue-done.css eases it back.
const HOLD = 200

// Whether a row coming on screen shows an issue set done this moment: a row that was on screen showed it as not done.
// With no such row (page load, another page, a filter or group opened) there is no moment to play.
export const movedToDone = (before: Status | undefined, status: Status) => before !== undefined && before !== 'done' && status === 'done'

// True for a moment after an issue on screen is set done, whoever did it, and false as soon as it's undone.
export function useJustDone({ number, status }: Pick<Issue, 'number' | 'status'>) {
  const [justDone, setJustDone] = useState(() => movedToDone(onScreen.get(number), status))
  const [shown, setShown] = useState(status)
  if (shown !== status) {
    setShown(status)
    setJustDone(movedToDone(shown, status))
  }

  // A layout effect, so a moved issue's old row clears its entry before the new one writes.
  useLayoutEffect(() => {
    onScreen.set(number, status)
    return () => void onScreen.delete(number)
  }, [number, status])

  useEffect(() => {
    if (!justDone) return
    // Counted from the next frame: on a busy page a timer alone can run out before the row is painted once.
    let timer: ReturnType<typeof setTimeout> | undefined
    const frame = requestAnimationFrame(() => (timer = setTimeout(() => setJustDone(false), HOLD)))
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [justDone])

  return justDone
}
