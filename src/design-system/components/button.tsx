import { Button as ButtonBase } from '@ui-sdk/react/button'
import type { Placed } from '../placed'
import { cn } from '../cn'

const variants = {
  primary: 'bg-accent text-fg-on-accent shadow-sm hover:bg-accent-hover',
  // Text fields' edge: bg-control matches a white card, and shadow-sm alone measured 1.14:1.
  secondary:
    'bg-control text-fg shadow-sm ring-1 ring-edge-control hover:bg-control-hover aria-pressed:bg-accent-subtle aria-pressed:text-fg-accent aria-pressed:shadow-none aria-pressed:ring-0',
  ghost: 'text-fg-muted hover:bg-hover hover:text-fg aria-pressed:bg-selected aria-pressed:text-fg',
  danger: 'bg-danger text-fg-on-accent shadow-sm hover:bg-danger-hover',
  // A label that opens a menu, or a toggle like a reaction (accent while aria-pressed); it reads like Badge until hovered.
  tag: 'bg-sunken text-fg hover:bg-selected aria-expanded:bg-selected aria-pressed:bg-accent-subtle aria-pressed:text-fg-accent',
  // A count that previews what it counts on hover, like a parent's sub-issues: an outlined pill, quieter than a label.
  outline: 'rounded-full text-fg-muted ring-1 ring-edge-control hover:bg-hover hover:text-fg',
}

// An aria-label means the button holds only an icon, so it turns square.
const sizes = {
  // Badge's height, corners and icon, for a tag that sits among labels in a row.
  xs: 'h-5 gap-1 rounded-md px-1.5 text-sm [&_svg]:size-4 [&[aria-label]]:w-5 [&[aria-label]]:px-0',
  sm: 'h-6 gap-1 px-2 text-sm [&_svg]:size-4 [&[aria-label]]:w-6 [&[aria-label]]:px-0',
  md: 'h-7 gap-1.5 px-2.5 text-base [&_svg]:size-4 [&[aria-label]]:w-7 [&[aria-label]]:px-0',
  // A row of a property list, like the issue sidebar: a ghost Select or Combobox trigger's height, corners, padding, gap and
  // weight, so its icon and text line up with theirs.
  row: 'h-7 gap-2 rounded-md px-2 text-base font-normal [&_svg]:size-4 [&[aria-label]]:w-7 [&[aria-label]]:px-0',
  // For a page's own icon, like a document's above its title.
  lg: 'h-9 gap-2 px-3 text-base [&_svg]:size-5 [&[aria-label]]:w-9 [&[aria-label]]:px-0',
}

export type ButtonProps = Placed<typeof ButtonBase> & {
  variant?: keyof typeof variants
  size?: keyof typeof sizes
}

export default function Button({ variant = 'secondary', size = 'md', className, ...props }: ButtonProps) {
  return (
    <ButtonBase
      {...props}
      className={cn(
        'inline-flex shrink-0 cursor-default items-center justify-center rounded-lg font-medium whitespace-nowrap transition-[color,background-color,scale] duration-150 ease-out select-none motion-safe:not-data-disabled:active:scale-96 data-disabled:opacity-50 data-pending:cursor-wait [&_svg]:shrink-0',
        sizes[size],
        // After the size, so a variant's corners (outline's pill) win over the size's.
        variants[variant],
        className,
      )}
    />
  )
}
