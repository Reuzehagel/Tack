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

// How far a finger moves sideways before it counts as a swipe, in pixels.
const SWIPE = 40

// An uploaded image shown large, with a link to the file itself, and the arrow keys, the edge buttons or a swipe for
// the text's other images. Escape or a click outside closes it.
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
  const touch = useRef<{ x: number; y: number }>(undefined)
  const image = images[shown] ?? images[0]
  const many = images.length > 1

  // The neighbors load ahead, so a step shows the next picture at once.
  useEffect(() => {
    if (!isOpen) return
    for (const near of [images[shown - 1], images[shown + 1]]) if (near) new Image().src = near.src
  }, [isOpen, images, shown])

  // The ends stop: no wrapping round.
  const step = (by: number) => setShown((current) => Math.min(Math.max(current + by, 0), images.length - 1))

  if (!image) return null
  const { src, alt } = image
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(next) => {
        setOwnOpen(next)
        onOpenChange?.(next)
      }}
    >
      {children ? (
        <DialogTrigger
          render={<button type="button" aria-label={images[index]?.alt ? `Open ${images[index].alt}` : 'Open image'} />}
          className="inline-block cursor-zoom-in rounded-lg align-bottom focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {children}
        </DialogTrigger>
      ) : null}
      {/* On the body: in a comment the picture sits inside a paragraph, which can hold neither a dialog nor its heading. */}
      <DialogContent
        size={many ? 'gallery' : 'image'}
        container={globalThis.document?.body}
        // Focus starts on the step that goes somewhere, not the first button, which is the disabled "Previous" at the start.
        initialFocus={many ? `[aria-label='${index === images.length - 1 ? 'Previous' : 'Next'} image']` : undefined}
        className="flex flex-col gap-3"
        onKeyDown={(event) => {
          if (!many || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
          if (event.key === 'ArrowLeft') step(-1)
          else if (event.key === 'ArrowRight') step(1)
          else return
          event.preventDefault()
        }}
      >
        {/* Stepping through several, the frame keeps one size, so the buttons below never move whatever the picture's size. */}
        <div className={cn('flex min-h-0 items-center justify-center', many && 'h-(--image-dialog-height)')}>
          <img
            src={src}
            alt={alt}
            // Sideways swipes are ours; the page still scrolls up and down.
            className="max-h-(--image-dialog-height) max-w-full min-w-0 touch-pan-y rounded-lg object-contain"
            onPointerDown={(event) => {
              touch.current = event.pointerType === 'mouse' ? undefined : { x: event.clientX, y: event.clientY }
            }}
            onPointerUp={(event) => {
              const start = touch.current
              touch.current = undefined
              if (!many || !start) return
              const dx = event.clientX - start.x
              if (Math.abs(dx) >= SWIPE && Math.abs(dx) > Math.abs(event.clientY - start.y)) step(dx < 0 ? 1 : -1)
            }}
            onPointerCancel={() => {
              touch.current = undefined
            }}
          />
        </div>
        {/* Three equal columns keep the steps in the middle whatever the name's length. */}
        <div className={cn('items-center gap-4', many ? 'grid grid-cols-3' : 'flex justify-between')}>
          <DialogTitle className="min-w-0 truncate text-base text-fg-muted">{alt || 'Image'}</DialogTitle>
          <span aria-live="polite" aria-atomic="true" className="sr-only">
            {many ? `${alt || 'Image'}, ${shown + 1} of ${images.length}` : null}
          </span>
          {many ? (
            // A fixed width, so "9 / 12" becoming "10 / 12" doesn't nudge the buttons.
            <div className="flex w-32 items-center justify-self-center">
              {/* Focusable while disabled, so focus stays on it at the first or last image instead of leaving the dialog. */}
              <Button variant="ghost" size="sm" aria-label="Previous image" disabled={shown === 0} focusableWhenDisabled onClick={() => step(-1)}>
                <ChevronLeftIcon aria-hidden="true" />
              </Button>
              <span aria-hidden="true" className="flex-1 text-center text-sm whitespace-nowrap text-fg-muted tabular-nums">
                {shown + 1} / {images.length}
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Next image"
                disabled={shown === images.length - 1}
                focusableWhenDisabled
                onClick={() => step(1)}
              >
                <ChevronRightIcon aria-hidden="true" />
              </Button>
            </div>
          ) : null}
          <Button size="sm" variant="ghost" render={<a href={src} target="_blank" rel="noreferrer" />} className="justify-self-end">
            <ArrowTopRightOnSquareIcon aria-hidden="true" />
            <span className={cn(many && 'max-sm:sr-only')}>Open original</span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
