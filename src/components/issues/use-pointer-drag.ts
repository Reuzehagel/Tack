import { type MouseEvent, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react'
import { scrollNearEdges } from './edge-scroll'

// An item being dragged: where it started, where the pointer went down, what it's over, and whether a finger drags it.
export type PointerDrag<I, T> = { item: I; from: DOMRect; start: { x: number; y: number }; over: T | undefined; touch: boolean }

// Dragging with pointer events, shared by the board's cards, the list's rows and the calendar's issues. `find` names the drop target under the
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
// button's. Escape cancels, and nothing else hears it.
//
// A finger scrolls, and a long press opens the item's menu (ui-sdk's hold, which marks the item `data-held`). Moving the
// held finger 10px then drags, and the menu puts itself away (`IssueMenu`), as on iOS; lifting it leaves the menu open.
// Scrolling is held off with a non-passive touchmove listener, as ui-sdk's own resize handles do: `touch-action` is read
// when the finger lands, before anyone knows it will be held, so it can't change mid-gesture.
//
// While dragging, a pointer resting near a scroller's edge scrolls it, each frame (`scrollNearEdges`): the board
// sideways, the list and each column up and down.
export function usePointerDrag<I, T>(find: (under: Element | null, alt: boolean, y: number) => T | undefined) {
  const [drag, setDrag] = useState<PointerDrag<I, T> | null>(null)
  const justDragged = useRef(false)
  const followers = useRef(new Set<HTMLElement>())
  const offset = useRef('0px 0px')
  // Ends the drag under way, if any: on unmount too, so nothing keeps listening or scrolling.
  const active = useRef<() => void>(undefined)
  useEffect(() => () => active.current?.(), [])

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
      if (event.button !== 0) return
      if (event.target instanceof Element && event.target.closest('button')) return
      const element = event.currentTarget
      const touch = event.pointerType === 'touch'
      const start = { x: event.clientX, y: event.clientY }
      const from = event.currentTarget.getBoundingClientRect()
      let dragging = false
      let shown: string | undefined
      let frame = 0
      let last = 0
      // Whether the pointer moved, or Alt changed, since the last paint.
      let changed = false
      let latest = { x: start.x, y: start.y, alt: false }

      // Runs every frame from the drag's first move until it ends, for the edge scrolling; repaints only when the
      // pointer moved or what's under it scrolled.
      const paint = (now: number) => {
        frame = requestAnimationFrame(paint)
        const scrolled = scrollNearEdges(latest.x, latest.y, last ? Math.min(now - last, 50) : 16, element)
        last = now
        if (!changed && !scrolled) return
        changed = false
        offset.current = `${latest.x - start.x}px ${latest.y - start.y}px`
        followers.current.forEach((element) => (element.style.translate = offset.current))
        const over = find(document.elementFromPoint(latest.x, latest.y), latest.alt, latest.y)
        const key = JSON.stringify(over ?? null)
        if (key === shown) return
        shown = key
        setDrag({ item, from, start, over, touch })
      }
      const schedule = (x: number, y: number, alt: boolean) => {
        latest = { x, y, alt }
        changed = true
        frame ||= requestAnimationFrame(paint)
      }
      const held = () => dragging || element.hasAttribute('data-held')
      const move = (moved: PointerEvent) => {
        if (moved.pointerId !== event.pointerId || (touch && !held())) return
        if (!dragging && Math.hypot(moved.clientX - start.x, moved.clientY - start.y) < (touch ? 10 : 4)) return
        dragging = true
        schedule(moved.clientX, moved.clientY, moved.altKey)
      }
      const holdScroll = (touched: TouchEvent) => held() && touched.preventDefault()
      const stop = () => {
        active.current = undefined
        window.removeEventListener('touchmove', holdScroll, true)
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
        if (ended.pointerId !== event.pointerId) return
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
      active.current?.()
      active.current = stop
      if (touch) window.addEventListener('touchmove', holdScroll, { capture: true, passive: false })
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
