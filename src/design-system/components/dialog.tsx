import { DialogContent as DialogContentBase, DialogDescription as DialogDescriptionBase, DialogTitle as DialogTitleBase } from '@ui-sdk/react/dialog'
import type { Placed } from '../placed'
import { cn } from '../cn'

export { Dialog, DialogClose, DialogTrigger } from '@ui-sdk/react/dialog'

const sizes = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  // A nav beside its pages (Tabs), edge to edge and one height whichever page shows, like the preferences dialog.
  // Its pages sit on bg-panel, so their raised cards stand out.
  split: 'flex h-full max-h-160 max-w-4xl flex-col overflow-hidden bg-panel p-0 sm:flex-row',
  // As large as the picture it shows (ImageDialog), up to 1rem from the viewport's edges.
  image: 'inset-4 w-fit p-3',
  // ImageDialog stepping through several: the whole viewport less 1rem, so stepping never resizes it.
  gallery: 'inset-4 w-auto p-3',
}

export function DialogContent({ size = 'md', className, ...props }: Placed<typeof DialogContentBase> & { size?: keyof typeof sizes }) {
  return (
    <DialogContentBase
      {...props}
      className={cn(
        'fixed inset-0 m-auto h-fit w-full rounded-2xl bg-raised p-5 text-fg shadow-lg ring-1 ring-edge-control transition-[opacity,scale] duration-350 ease-out backdrop:bg-overlay backdrop:transition-opacity backdrop:duration-350 backdrop:ease-out data-ending-style:opacity-0 data-ending-style:duration-150 data-ending-style:backdrop:opacity-0 data-ending-style:backdrop:duration-150 data-starting-style:opacity-0 data-starting-style:backdrop:opacity-0 motion-safe:data-ending-style:scale-99 motion-safe:data-starting-style:scale-98',
        sizes[size],
        className,
      )}
    />
  )
}

export function DialogTitle({ className, ...props }: Placed<typeof DialogTitleBase>) {
  return <DialogTitleBase {...props} className={cn('text-lg font-semibold text-fg', className)} />
}

export function DialogDescription({ className, ...props }: Placed<typeof DialogDescriptionBase>) {
  return <DialogDescriptionBase {...props} className={cn('text-base text-pretty text-fg-muted', className)} />
}
