import { type Range, defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual'
import { type ReactNode, memo, useLayoutEffect, useRef, useState } from 'react'
import type { Issue } from '@/data/issues'
import { focusLeaving } from './keep-focus'

// Drawn beyond each edge of the screen, so scrolling and Tab always have a next one.
const BEYOND = 10
// Drawn before there's a layout to measure.
const FIRST = 30

// Items someone is using, which stay drawn wherever the list scrolls: focused, with a menu or picker open, or dragged.
const inUse = '[data-issue]:is(:focus-within, [data-open], [data-held], [data-dragging], :has([data-open]))'

const scrollerOf = (element: Element | null): Element | null =>
  !element || /auto|scroll/.test(getComputedStyle(element).overflowY) ? element : scrollerOf(element.parentElement)

type Item = { issue: Issue }

// Scrolling draws only the items it brings in: `draw` is a new function each time the list itself changes, and only then.
const Drawn = memo(function Drawn<T extends Item>({ item, draw }: { item: T; draw: (item: T) => ReactNode }) {
  return draw(item)
}) as <T extends Item>(props: { item: T; draw: (item: T) => ReactNode }) => ReactNode

type VirtualItemsProps<T extends Item> = {
  items: T[]
  // Draws one, whose element carries data-issue.
  draw: (item: T) => ReactNode
  // An item's height and the gap between two, in rem. measured: heights vary, so it's a guess until an item is drawn.
  height: number
  gap: number
  measured?: boolean
}

// A list group's rows or a board column's cards, drawing only those on or near the screen, so thousands open and refresh
// as fast as a few. The empty room where the others go keeps the scrollbar and what's below in place. Without a layout to
// measure, as in jsdom, it draws all.
export default function VirtualItems<T extends Item>({ items, draw, height, gap, measured = false }: VirtualItemsProps<T>) {
  const box = useRef<HTMLDivElement>(null)
  // Where the box starts in what scrolls it, once there's a layout; 'flat' when there's none.
  const [place, setPlace] = useState<{ scroller: Element; margin: number; rem: number } | 'flat'>()
  // An issue that just moved here with focus in it, which is drawn even off screen so focus can follow (keep-focus.ts).
  const [arrived, setArrived] = useState<number>()

  useLayoutEffect(() => {
    const element = box.current!
    const scroller = scrollerOf(element.parentElement)
    const measure = () => {
      if (!scroller || scroller.clientHeight === 0) return setPlace('flat')
      // Folded away: nothing to measure until it opens.
      if (element.getClientRects().length === 0) return
      const margin = Math.round(element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop)
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
      setPlace((current) => (typeof current === 'object' && current.margin === margin && current.rem === rem ? current : { scroller, margin, rem }))
    }
    measure()
    if (!scroller || scroller.clientHeight === 0) return
    // What's above growing or folding moves the box without a scroll.
    const resized = new ResizeObserver(measure)
    for (const child of scroller.children) resized.observe(child)
    return () => resized.disconnect()
  }, [])

  useLayoutEffect(() => {
    const moved = focusLeaving()
    if (typeof moved !== 'number' || !items.some((item) => item.issue.number === moved)) return
    // oxlint-disable-next-line react/set-state-in-effect -- it left its old group in this same commit, so no render could know
    setArrived(moved)
  }, [items])

  const layout = typeof place === 'object' ? place : undefined
  const rem = layout?.rem ?? 16
  const withKept = (range: Range) => {
    const kept = [...(box.current?.querySelectorAll<HTMLElement>(inUse) ?? [])].map((element) => Number(element.dataset.issue))
    if (arrived !== undefined) kept.push(arrived)
    const near = defaultRangeExtractor(range)
    if (kept.length === 0) return near
    const at = items.flatMap((item, index) => (kept.includes(item.issue.number) ? [index] : []))
    return [...new Set([...near, ...at])].sort((a, b) => a - b)
  }
  // oxlint-disable-next-line react/incompatible-library -- only the React Compiler trips over it, and Tack doesn't use that
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => layout?.scroller ?? null,
    estimateSize: () => height * rem,
    gap: gap * rem,
    scrollMargin: layout?.margin ?? 0,
    overscan: BEYOND,
    getItemKey: (index) => items[index]!.issue.number,
    rangeExtractor: withKept,
  })

  if (!layout) {
    return (
      <div ref={box} className="flex flex-col" style={{ gap: `${gap}rem` }}>
        {items.slice(0, place === 'flat' ? undefined : FIRST).map((item) => (
          <div key={item.issue.number}>
            <Drawn item={item} draw={draw} />
          </div>
        ))}
      </div>
    )
  }

  // Each sits below the one before it by the room of those between them, so they stay in the page's normal flow.
  let end = layout.margin
  return (
    <div ref={box} className="flow-root shrink-0" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map(({ key, index, start, end: below }) => {
        const marginTop = start - end
        end = below
        return (
          <div key={key} ref={measured ? virtualizer.measureElement : undefined} data-index={index} style={{ marginTop }}>
            <Drawn item={items[index]!} draw={draw} />
          </div>
        )
      })}
    </div>
  )
}
