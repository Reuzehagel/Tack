import { type RefObject, useLayoutEffect } from 'react'
import { focusPage } from '@/design-system/page-focus'

// The item that just left the screen with focus in it, while the change that took it away draws.
let left: number | string | undefined
export const focusLeaving = () => left

const linkIn = (element: Element | null | undefined) => element?.querySelector('a')

// Focus in a row or card follows its issue to another group, where React draws a new element: `ref` is the item, `id`
// what it shows, and `items` the selector of every item like it. Once the issue shows nowhere, focus goes to the item
// that was next to it, or the page's title. A menu open on the item counts as focus in it.
export function useFollowFocus(ref: RefObject<HTMLElement | null>, id: number, items: string) {
  useLayoutEffect(() => {
    const item = ref.current
    if (left === id) {
      left = undefined
      const link = linkIn(item)
      link?.focus({ preventScroll: true })
      // A mouse user's list stays where it was; a keyboard user sees where focus went.
      if (link?.matches(':focus-visible')) item?.scrollIntoView({ block: 'nearest' })
    }
    return () => {
      const focused = document.activeElement
      if (!item?.contains(focused) && !(item?.hasAttribute('data-open') && focused?.closest('[role=menu]'))) return
      const all = [...document.querySelectorAll(items)]
      const at = all.indexOf(item)
      const beside = all[at + 1] ?? all[at - 1]
      left = id
      queueMicrotask(() => {
        if (left !== id) return
        left = undefined
        if (document.activeElement !== document.body) return
        if (!beside) focusPage()
        else if (beside.isConnected) linkIn(beside)?.focus({ preventScroll: true })
      })
    }
  }, [ref, id, items])
}

export const filterButton = () => document.querySelector<HTMLElement>('[data-filter-button]')

// For focus that a filter took with it as it was removed.
export const focusFilterButton = () => filterButton()?.focus()
