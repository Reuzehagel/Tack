// How far in from a scroller's edge a dragged pointer starts scrolling it, and how fast it scrolls at the edge itself.
const BAND = 48
const TOP_SPEED = 1.2 // px per ms

// How far to scroll along one axis in `ms`: none outside the band, at least 1px inside it, growing with the square of
// how deep the pointer is (a pointer past the edge counts as at it). Negative toward `start`.
export function edgeStep(at: number, start: number, end: number, ms: number) {
  const band = Math.min(BAND, (end - start) / 4)
  const depth = Math.min(band, Math.max(0, at - (end - band))) - Math.min(band, Math.max(0, start + band - at))
  if (!depth || band <= 0) return 0
  return Math.sign(depth) * Math.max(1, Math.round(TOP_SPEED * ms * (depth / band) ** 2))
}

const scrollers = (from: Element | null) => {
  const found: HTMLElement[] = []
  for (let element = from; element; element = element.parentElement) if (element instanceof HTMLElement) found.push(element)
  return found
}

// One frame of scrolling while a drag rests near an edge: per axis, the innermost scroller around the point (or around
// `dragged`, for a pointer that left the scroller past its edge) that it's near the edge of and that can still move
// that way. Returns whether anything scrolled, so the caller asks again what's under the pointer.
export function scrollNearEdges(x: number, y: number, ms: number, dragged: Element) {
  let moved = false
  const done = { x: false, y: false }
  for (const element of new Set([...scrollers(document.elementFromPoint(x, y)), ...scrollers(dragged)])) {
    const style = getComputedStyle(element)
    const box = element.getBoundingClientRect()
    for (const axis of ['x', 'y'] as const) {
      if (done[axis] || !/auto|scroll/.test(axis === 'x' ? style.overflowX : style.overflowY)) continue
      // Only a pointer level with the scroller: dragging along the bottom of one column doesn't scroll its neighbor.
      const across = axis === 'x' ? y >= box.top && y <= box.bottom : x >= box.left && x <= box.right
      const step = across && (axis === 'x' ? edgeStep(x, box.left, box.right, ms) : edgeStep(y, box.top, box.bottom, ms))
      if (!step) continue
      const before = axis === 'x' ? element.scrollLeft : element.scrollTop
      element.scrollBy({ [axis === 'x' ? 'left' : 'top']: step, behavior: 'instant' })
      if ((axis === 'x' ? element.scrollLeft : element.scrollTop) !== before) moved = done[axis] = true
    }
  }
  return moved
}
