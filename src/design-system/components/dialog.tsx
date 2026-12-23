import { DialogContent as DialogContentBase, DialogDescription as DialogDescriptionBase, DialogTitle as DialogTitleBase } from '@ui-sdk/react/dialog'
import type { Placed } from '../placed'
import { cn } from '../cn'
import { raisedSurface } from '../styles'

export { Dialog, DialogClose, DialogTrigger } from '@ui-sdk/react/dialog'

const sizes = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  // A nav beside its pages (Tabs), edge to edge and one height whichever page shows, like the preferences dialog.
  // Its pages sit on bg-panel, so their raised cards stand out.
  split: 'flex h-full max-h-160 max-w-4xl flex-col overflow-hidden bg-panel p-0 sm:flex-row',
  // ImageDialog: no panel, a transparent layer over the whole screen holding the picture and its dock. Sideways swipes
  // are ImageDialog's; the page still scrolls up and down.
  image: 'h-full max-h-none max-w-none touch-pan-y rounded-none bg-transparent p-0 shadow-none ring-0',
}

export function DialogContent({ size = 'md', className, ...props }: Placed<typeof DialogContentBase> & { size?: keyof typeof sizes }) {
  return (
    <DialogContentBase
      {...props}
      className={cn(
        raisedSurface,
        // Taller than the window, it scrolls; content with buttons to keep in view scrolls its own fields instead.
        'fixed inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] w-full overflow-y-auto overscroll-contain rounded-2xl p-5 transition-[opacity,scale] duration-350 ease-out backdrop:bg-overlay backdrop:transition-opacity backdrop:duration-350 backdrop:ease-out data-ending-style:opacity-0 data-ending-style:duration-150 data-ending-style:backdrop:opacity-0 data-ending-style:backdrop:duration-150 data-starting-style:opacity-0 data-starting-style:backdrop:opacity-0 motion-safe:data-ending-style:scale-99 motion-safe:data-starting-style:scale-98',
        sizes[size],
        className,
      )}
    />
  )
}

export function DialogTitle({ className, ...props }: Placed<typeof DialogTitleBase>) {
  return <DialogTitleBase {...props} className={cn('text-lg font-semibold wrap-anywhere text-fg', className)} />
}

export function DialogDescription({ className, ...props }: Placed<typeof DialogDescriptionBase>) {
  return <DialogDescriptionBase {...props} className={cn('text-base text-pretty wrap-anywhere text-fg-muted', className)} />
}
