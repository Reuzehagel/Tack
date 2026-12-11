import { Switch as SwitchBase, SwitchThumb } from '@ui-sdk/react/switch'
import type { Placed } from '../placed'
import { cn } from '../cn'

export type SwitchProps = Placed<typeof SwitchBase>

export default function Switch({ className, ...props }: SwitchProps) {
  return (
    <SwitchBase
      {...props}
      className={cn(
        'inline-flex h-4.5 w-8 shrink-0 cursor-default items-center rounded-full bg-edge-strong p-0.5 transition-colors duration-150 ease-out data-checked:bg-accent data-disabled:opacity-50',
        className,
      )}
    >
      <SwitchThumb className="size-3.5 rounded-full bg-knob shadow-sm duration-300 ease-spring data-checked:translate-x-3.5 motion-safe:transition-[translate]" />
    </SwitchBase>
  )
}
