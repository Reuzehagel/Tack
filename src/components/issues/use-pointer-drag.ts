import { type MouseEvent, type PointerEvent as ReactPointerEvent, useRef, useState } from 'react'

// An item being dragged: where it started, how far the pointer has moved, where the pointer is and what it's over.
export type PointerDrag<I, T> = { item: I; from: DOMRect; dx: number; dy: number; x: number; y: number; over: T | undefined }

// Dragging with pointer events, shared by the board's cards and the list's rows. `find` names the drop target under the
// pointer (alt: whether Alt is held), and is asked again when Alt is pressed or let go mid-drag. Spread
// `handlers(item, onDrop)` on the item: `onDrop` gets what the release was over.
//
// The listeners sit on window, so a fast move or a release outside the item still counts. A press that moves under 4px
// stays a click, and the click that follows a drop is swallowed. A press on a button inside the item stays the
// button's. Escape cancels, and nothing else hears it. Touch never drags: it scrolls, and a long press opens the item's
// menu, which holds the same changes.
export function usePointerDrag<I, T>(find: (under: Element | null, alt: boolean) => T | undefined, onMove?: (x: number, y: number) => void) {
  const [drag, setDrag] = useState<PointerDrag<I, T> | null>(null)
  const justDragged = useRef(false)

  const handlers = (item: I, onDrop: (over: T) => void) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      justDragged.current = false
      if (event.pointerType === 'touch' || event.button !== 0) return
      if (event.target instanceof Element && event.target.closest('button')) return
      const { clientX: startX, clientY: startY } = event
      const from = event.currentTarget.getBoundingClientRect()
      let current: PointerDrag<I, T> | null = null
      const update = (x: number, y: number, alt: boolean) => {
        current = { item, from, dx: x - startX, dy: y - startY, x, y, over: find(document.elementFromPoint(x, y), alt) }
        setDrag(current)
      }
      const move = (moved: PointerEvent) => {
        if (!current && Math.hypot(moved.clientX - startX, moved.clientY - startY) < 4) return
        onMove?.(moved.clientX, moved.clientY)
        update(moved.clientX, moved.clientY, moved.altKey)
      }
      const stop = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
        window.removeEventListener('keydown', key, true)
        window.removeEventListener('keyup', key, true)
        if (!current) return
        justDragged.current = true
        setDrag(null)
      }
      const end = (ended: PointerEvent) => {
        const dropped = current && ended.type === 'pointerup'
        stop()
        const over = dropped ? find(document.elementFromPoint(ended.clientX, ended.clientY), ended.altKey) : undefined
        if (over !== undefined) onDrop(over)
      }
      const key = (pressed: KeyboardEvent) => {
        if (!current) return
        if (pressed.key === 'Escape') {
          pressed.stopPropagation()
          stop()
        } else if (pressed.key === 'Alt') {
          // Alone, Alt would move focus to the browser's menu.
          pressed.preventDefault()
          update(current.x, current.y, pressed.type === 'keydown')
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

  return { drag, handlers }
}
