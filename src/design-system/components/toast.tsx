import { XMarkIcon } from '@heroicons/react/16/solid'
import { Toast, ToastAction, ToastClose, ToastDescription, ToastRegion, ToastTitle } from '@ui-sdk/react/toast'

export { toast } from '@ui-sdk/react/toast'

// Rendered once by DesignSystemProvider. The stacking rules live in toast.css next to this file.
export default function Toaster() {
  return (
    <ToastRegion>
      {() => (
        <Toast className="flex items-start gap-3 rounded-xl bg-raised p-3 text-base text-fg shadow-lg">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 wrap-anywhere">
            <ToastTitle className="font-medium" />
            <ToastDescription className="text-fg-muted" />
          </div>
          <ToastAction className="h-6 shrink-0 cursor-default rounded-md bg-control px-2 text-sm font-medium shadow-sm hover:bg-control-hover" />
          <ToastClose
            aria-label="Dismiss"
            className="flex size-6 shrink-0 cursor-default items-center justify-center rounded-md text-fg-muted hover:bg-hover hover:text-fg"
          >
            <XMarkIcon aria-hidden="true" className="size-4" />
          </ToastClose>
        </Toast>
      )}
    </ToastRegion>
  )
}
