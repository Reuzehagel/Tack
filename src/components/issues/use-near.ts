import { type RefObject, useLayoutEffect, useState } from 'react'

const scrollerOf = (element: Element | null): Element | null =>
  !element || /auto|scroll/.test(getComputedStyle(element).overflowY) ? element : scrollerOf(element.parentElement)

// Whether an element has been within a screen of what's shown, for drawing then what only someone there can use. Once
// true it stays, so nothing someone opened or is typing in goes away as they scroll. Without a layout to measure, as in
// jsdom, everything is near.
export function useNear(element: RefObject<Element | null>, already = false) {
  const [near, setNear] = useState(already)
  useLayoutEffect(() => {
    if (near) return
    const { top, bottom } = element.current!.getBoundingClientRect()
    // What starts out near is drawn before the first paint.
    // oxlint-disable-next-line react/set-state-in-effect -- only the layout says what's near
    if (bottom >= -window.innerHeight && top <= 2 * window.innerHeight) return setNear(true)
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setNear(true), {
      root: scrollerOf(element.current),
      rootMargin: '100% 0px',
    })
    observer.observe(element.current!)
    return () => observer.disconnect()
  }, [element, near])
  return near
}
