import { ArrowTopRightOnSquareIcon, ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/16/solid'
import { Dialog, DialogTitle, DialogTrigger } from '@ui-sdk/react/dialog'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '../cn'
import Button from './button'
import { DialogContent } from './dialog'

export type ImageDialogProps = {
  // Every image of the text the opened one is in, in order: the viewer steps through them.
  images: { src: string; alt: string }[]
  // Which of `images` opens.
  index?: number
  // The picture as it shows in the text. It becomes a button that opens the dialog; without it, `open` does.
  children?: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

// How far a finger moves sideways before it counts as a swipe, and how far a press may move and still be a click, in pixels.
const SWIPE = 40
const CLICK = 8

// An uploaded image shown large on the dimmed page, with a dock fixed at the bottom: its name, a link to the file
// itself, and with several, ‹ 3 / 12 › to step through the text's other images (also the arrow keys or a swipe).
// Escape or a click outside the image closes it.
export default function ImageDialog({ images, index = 0, children, open, onOpenChange }: ImageDialogProps) {
  const [ownOpen, setOwnOpen] = useState(false)
  const isOpen = open ?? ownOpen
  const [shown, setShown] = useState(index)
  // Each opening starts at the image that opened it, whatever the last one stepped to.
  const [wasOpen, setWasOpen] = useState(isOpen)
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen)
    if (isOpen) setShown(index)
  }
  const press = useRef<{ x: number; y: number; pointerType: string }>(undefined)
  const area = useRef<HTMLDivElement>(null)
  const image = images[shown] ?? images[0]
  const many = images.length > 1

  // The neighbors load ahead, so a step shows the next picture at once.
  useEffect(() => {
    if (!isOpen) return
    for (const near of [images[shown - 1], images[shown + 1]]) if (near) new Image().src = near.src
  }, [isOpen, images, shown])

  // The ends stop: no wrapping round.
  const step = (by: number) => setShown((current) => Math.min(Math.max(current + by, 0), images.length - 1))
  const setOpen = (next: boolean) => {
    setOwnOpen(next)
    onOpenChange?.(next)
  }

  if (!image) return null
  const { src, alt } = image
  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      {children ? (
        <DialogTrigger
          render={<button type="button" aria-label={images[index]?.alt ? `Open ${images[index].alt}` : 'Open image'} />}
          className="inline-block cursor-zoom-in rounded-lg align-bottom focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {children}
        </DialogTrigger>
      ) : null}
      {/* On the body: in a comment the picture sits inside a paragraph, which can hold neither a dialog nor its heading.
          The content covers the screen, transparent, so the dock can sit fixed at its bottom; the dimmed page shows
          through, and a click on it (anywhere but the image and the dock) closes, as a click on the backdrop would. */}
      <DialogContent
        size="image"
        container={globalThis.document?.body}
        // Focus starts on the step that goes somewhere, not the first button, which is the disabled "Previous" at the start.
        initialFocus={many ? `[aria-label='${index === images.length - 1 ? 'Previous' : 'Next'} image']` : undefined}
        onKeyDown={(event) => {
          if (!many || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
          if (event.key === 'ArrowLeft') step(-1)
          else if (event.key === 'ArrowRight') step(1)
          else return
          event.preventDefault()
        }}
        onPointerDown={(event) => {
          press.current = { x: event.clientX, y: event.clientY, pointerType: event.pointerType }
        }}
        onPointerUp={(event) => {
          const start = press.current
          if (!many || !start || start.pointerType === 'mouse') return
          const dx = event.clientX - start.x
          if (Math.abs(dx) >= SWIPE && Math.abs(dx) > Math.abs(event.clientY - start.y)) step(dx < 0 ? 1 : -1)
        }}
        onClick={(event) => {
          const start = press.current
          press.current = undefined
          // A swipe that ends off the image isn't a click outside it.
          if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK) return
          if (event.target === event.currentTarget || event.target === area.current) setOpen(false)
        }}
      >
        {/* Room at the bottom for the dock, so the image never sits under it. */}
        <div ref={area} className="flex size-full items-center justify-center px-4 pt-4 pb-17">
          <img src={src} alt={alt} className="max-h-full max-w-full min-w-0 rounded-xl object-contain shadow-lg" />
        </div>
        <div className="pointer-events-none absolute inset-x-4 bottom-4 flex justify-center">
          {/* With several, one width whatever the name, so the steps never move. */}
          <div
            className={cn(
              'pointer-events-auto flex h-9 min-w-0 items-center gap-1 rounded-xl bg-raised p-1 shadow-lg ring-1 ring-edge-control',
              many ? 'w-full max-w-sm' : 'max-w-full',
            )}
          >
            {many ? (
              // A fixed width, so "9 / 12" becoming "10 / 12" doesn't nudge the buttons.
              <div className="flex w-28 shrink-0 items-center">
                {/* Focusable while disabled, so focus stays on it at the first or last image instead of leaving the dialog. */}
                <Button variant="ghost" aria-label="Previous image" disabled={shown === 0} focusableWhenDisabled onClick={() => step(-1)}>
                  <ChevronLeftIcon aria-hidden="true" />
                </Button>
                <span aria-hidden="true" className="flex-1 text-center text-sm whitespace-nowrap text-fg-muted tabular-nums">
                  {shown + 1} / {images.length}
                </span>
                <Button variant="ghost" aria-label="Next image" disabled={shown === images.length - 1} focusableWhenDisabled onClick={() => step(1)}>
                  <ChevronRightIcon aria-hidden="true" />
                </Button>
              </div>
            ) : null}
            <DialogTitle className="min-w-0 flex-1 truncate px-1.5 text-sm text-fg-muted">{alt || 'Image'}</DialogTitle>
            <span aria-live="polite" aria-atomic="true" className="sr-only">
              {many ? `${alt || 'Image'}, ${shown + 1} of ${images.length}` : null}
            </span>
            <Button variant="ghost" aria-label="Open original" render={<a href={src} target="_blank" rel="noreferrer" />}>
              <ArrowTopRightOnSquareIcon aria-hidden="true" />
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
