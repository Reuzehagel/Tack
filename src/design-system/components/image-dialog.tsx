import { ArrowTopRightOnSquareIcon } from '@heroicons/react/16/solid'
import { Dialog, DialogTitle, DialogTrigger } from '@ui-sdk/react/dialog'
import type { ReactNode } from 'react'
import Button from './button'
import { DialogContent } from './dialog'

export type ImageDialogProps = {
  src: string
  alt: string
  // The picture as it shows in the text. It becomes a button that opens the dialog; without it, `open` does.
  children?: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

// An uploaded image shown large, with a link to the file itself. Escape or a click outside closes it.
export default function ImageDialog({ src, alt, children, open, onOpenChange }: ImageDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {children ? (
        <DialogTrigger
          render={<button type="button" aria-label={alt ? `Open ${alt}` : 'Open image'} />}
          className="inline-block cursor-zoom-in rounded-lg align-bottom focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {children}
        </DialogTrigger>
      ) : null}
      {/* On the body: in a comment the picture sits inside a paragraph, which can hold neither a dialog nor its heading. */}
      <DialogContent size="image" container={globalThis.document?.body} className="flex flex-col gap-3">
        <img src={src} alt={alt} className="max-h-(--image-dialog-height) max-w-full min-w-0 self-center rounded-lg object-contain" />
        <div className="flex items-center justify-between gap-4">
          <DialogTitle className="min-w-0 truncate text-base text-fg-muted">{alt || 'Image'}</DialogTitle>
          <Button size="sm" variant="ghost" render={<a href={src} target="_blank" rel="noreferrer" />}>
            <ArrowTopRightOnSquareIcon aria-hidden="true" />
            <span>Open original</span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
