import { CheckIcon, MinusIcon } from '@heroicons/react/16/solid'
import { Checkbox as CheckboxBase, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import type { Placed } from '../placed'
import { cn } from '../cn'

export type CheckboxProps = Placed<typeof CheckboxBase>

// The box is 16px, but it answers clicks 8px around it (32px in all), so it is easy to hit in a row.
export default function Checkbox({ className, ...props }: CheckboxProps) {
  return (
    <CheckboxBase
      {...props}
      className={cn(
        'relative inline-flex size-4 shrink-0 cursor-default items-center justify-center rounded-sm bg-control text-fg-on-accent shadow-sm ring-1 ring-edge-strong data-checked:ring-0 data-indeterminate:ring-0 transition-colors duration-100 data-checked:bg-accent data-disabled:opacity-50 data-indeterminate:bg-accent before:absolute before:-inset-2',
        className,
      )}
    >
      <CheckboxIndicator className="flex">
        {(state) => (state.indeterminate ? <MinusIcon aria-hidden="true" className="size-3" /> : <CheckIcon aria-hidden="true" className="size-3" />)}
      </CheckboxIndicator>
    </CheckboxBase>
  )
}
