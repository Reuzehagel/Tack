// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Issue } from '@/data/issues'
import VirtualItems from './virtual-items'

// jsdom has no layout, so this makes one: boxes stacked in a scroller 800px tall, each as tall as its style says.
const SCREEN = 800
const ROW = 42
let intersect: ((boxes: Element[]) => void) | undefined
let margins: (string | undefined)[]

const heightOf = (element: Element) => parseFloat((element as HTMLElement).style.height) || 0
const topOf = (box: Element) =>
  [...box.parentElement!.children].slice(0, [...box.parentElement!.children].indexOf(box)).reduce((sum, one) => sum + heightOf(one), 0)

beforeEach(() => {
  margins = []
  const observers = new Map<Element, IntersectionObserverCallback>()
  intersect = (boxes) =>
    observers.forEach((callback, box) => callback([{ isIntersecting: boxes.includes(box) } as IntersectionObserverEntry], {} as IntersectionObserver))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      #callback: IntersectionObserverCallback
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        this.#callback = callback
        margins.push(options?.rootMargin as string)
      }
      observe(box: Element) {
        observers.set(box, this.#callback)
      }
      disconnect() {}
    },
  )
  const isScroller = (element: Element) => element.hasAttribute('data-scroller')
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
    return isScroller(this) ? SCREEN : 0
  })
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return isScroller(this) ? SCREEN : heightOf(this)
  })
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(() => [{}] as unknown as DOMRectList)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect(0, isScroller(this) ? 0 : topOf(this), 0, isScroller(this) ? SCREEN : heightOf(this))
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const drawn = vi.fn((number: number) => <a href={`/${number}`}>{number}</a>)
const items = (from: number, count: number) => Array.from({ length: count }, (_, index) => ({ issue: { number: from + index } as Issue }))

function show(groups: { issue: Issue }[][]) {
  drawn.mockClear()
  const { container } = render(
    <div data-scroller style={{ overflowY: 'auto' }}>
      {groups.map((group, index) => (
        <VirtualItems
          key={index}
          items={group}
          draw={({ issue }) => <div data-issue={issue.number}>{drawn(issue.number)}</div>}
          height={2.5}
          gap={0.125}
        />
      ))}
    </div>,
  )
  const boxes = [...container.firstElementChild!.children]
  return { boxes, rows: () => boxes.map((box) => [...box.querySelectorAll<HTMLElement>('[data-issue]')].map((row) => Number(row.dataset.issue))) }
}

test('the first draw is the rows on screen and one of each group further down, none drawn and thrown away', () => {
  const { rows } = show([items(1, 1000), items(2001, 1000), items(4001, 1000)])
  const [first, second, third] = rows()
  expect(first).toHaveLength(Math.ceil(SCREEN / ROW))
  // Where J from the last row above goes, however far down the group is.
  expect(second).toEqual([2001])
  expect(third).toEqual([4001])
  expect(new Set(drawn.mock.calls.map(([number]) => number)).size).toBe(rows().flat().length)
})

test('a group near the screen draws ten rows beyond it, and one that goes far away again only its nearest', () => {
  const { boxes, rows } = show([items(1, 1000), items(2001, 1000)])
  // Ten rows' worth, by the row's own height.
  expect(new Set(margins)).toEqual(new Set([`${ROW * 10}px 0px`]))
  act(() => intersect!([boxes[0]!]))
  expect(rows()[0]).toHaveLength(Math.ceil(SCREEN / ROW) + 10)
  expect(rows()[1]).toEqual([2001])
  act(() => intersect!(boxes))
  expect(rows()[1]).toHaveLength(11)
  act(() => intersect!([boxes[0]!]))
  expect(rows()[1]).toEqual([2001])
})
