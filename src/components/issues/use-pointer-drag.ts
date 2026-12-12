import { type MouseEvent, type PointerEvent as ReactPointerEvent, useRef, useState } from 'react'

// An item being dragged: where it started, where the pointer went down, and what it's over.
export type PointerDrag<I, T> = { item: I; from: DOMRect; start: { x: number; y: number }; over: T | undefined }

// Dragging with pointer events, shared by the board's cards and the list's rows. `find` names the drop target under the
// pointer (alt: whether Alt is held; y: the pointer's height, to tell which half of an item it's over), and is asked
// again when Alt is pressed or let go mid-drag. Spread `handlers(item, onDrop)` on the item: `onDrop` gets what the
// release was over. Give `follow` as the ref of anything that moves with the pointer, placed where the drag started:
// it's moved by its `translate`.
//
// React state changes only when what `find` returns does, so it names a slot (an item and a half), never a position. The pointer's position goes straight to the followers once a
// frame, since a render per pointer move redraws every row and makes the drag lag.
//
// The listeners sit on window, so a fast move or a release outside the item still counts. A press that moves under 4px
// stays a click, and the click that follows a drop is swallowed. A press on a button inside the item stays the
// button's. Escape cancels, and nothing else hears it. Touch never drags: it scrolls, and a long press opens the item's
// menu, which holds the same changes.
export function usePointerDrag<I, T>(
  find: (under: Element | null, alt: boolean, y: number) => T | undefined,
  onMove?: (x: number, y: number) => void,
) {
  const [drag, setDrag] = useState<PointerDrag<I, T> | null>(null)
  const justDragged = useRef(false)
  const followers = useRef(new Set<HTMLElement>())
  const offset = useRef('0px 0px')

  const follow = (element: HTMLElement | null) => {
    if (!element) return
    element.style.translate = offset.current
    followers.current.add(element)
    return () => {
      followers.current.delete(element)
    }
  }

  const handlers = (item: I, onDrop: (over: T) => void) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      justDragged.current = false
      if (event.pointerType === 'touch' || event.button !== 0) return
      if (event.target instanceof Element && event.target.closest('button')) return
      const start = { x: event.clientX, y: event.clientY }
      const from = event.currentTarget.getBoundingClientRect()
      let dragging = false
      let shown: string | undefined
      let frame = 0
      let latest = { x: start.x, y: start.y, alt: false }

      const paint = () => {
        frame = 0
        offset.current = `${latest.x - start.x}px ${latest.y - start.y}px`
        followers.current.forEach((element) => (element.style.translate = offset.current))
        const over = find(document.elementFromPoint(latest.x, latest.y), latest.alt, latest.y)
        const key = JSON.stringify(over ?? null)
        if (key === shown) return
        shown = key
        setDrag({ item, from, start, over })
      }
      const schedule = (x: number, y: number, alt: boolean) => {
        latest = { x, y, alt }
        frame ||= requestAnimationFrame(paint)
      }
      const move = (moved: PointerEvent) => {
        if (!dragging && Math.hypot(moved.clientX - start.x, moved.clientY - start.y) < 4) return
        dragging = true
        onMove?.(moved.clientX, moved.clientY)
        schedule(moved.clientX, moved.clientY, moved.altKey)
      }
      const stop = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
        window.removeEventListener('keydown', key, true)
        window.removeEventListener('keyup', key, true)
        cancelAnimationFrame(frame)
        offset.current = '0px 0px'
        if (!dragging) return
        justDragged.current = true
        setDrag(null)
      }
      const end = (ended: PointerEvent) => {
        const dropped = dragging && ended.type === 'pointerup'
        stop()
        const over = dropped ? find(document.elementFromPoint(ended.clientX, ended.clientY), ended.altKey, ended.clientY) : undefined
        if (over !== undefined) onDrop(over)
      }
      const key = (pressed: KeyboardEvent) => {
        if (!dragging) return
        if (pressed.key === 'Escape') {
          pressed.stopPropagation()
          stop()
        } else if (pressed.key === 'Alt') {
          // Alone, Alt would move focus to the browser's menu.
          pressed.preventDefault()
          schedule(latest.x, latest.y, pressed.type === 'keydown')
        }
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
      window.addEventListener('keydown', key, true)
      window.addEventListener('keyup', key, true)
    },
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      if (!justDragged.current) return
      event.preventDefault()
      event.stopPropagation()
    },
  })

  return { drag, handlers, follow }
}
