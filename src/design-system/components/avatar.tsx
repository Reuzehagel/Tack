import { CpuChipIcon } from '@heroicons/react/16/solid'
import { Avatar as AvatarBase, AvatarFallback, AvatarImage } from '@ui-sdk/react/avatar'
import { cn } from '../cn'

const sizes = {
  sm: 'size-5 text-xs',
  md: 'size-6 text-sm',
  lg: 'size-8 text-sm',
}

export type AvatarProps = {
  name: string
  // null or a picture that fails to load shows the initials.
  src?: string | null
  size?: keyof typeof sizes
  // An agent's picture is a rounded square, with a chip in place of initials, so it never reads as a person.
  agent?: boolean
  className?: string
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('')

export default function Avatar({ name, src, size = 'md', agent, className }: AvatarProps) {
  return (
    <AvatarBase
      role="img"
      aria-label={agent ? `${name} (agent)` : name}
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden bg-accent-subtle font-medium text-fg-accent select-none',
        agent ? 'rounded-md' : 'rounded-full',
        sizes[size],
        className,
      )}
    >
      {src && <AvatarImage src={src} alt="" className="size-full object-cover" />}
      <AvatarFallback aria-hidden="true">{agent ? <CpuChipIcon className="size-4" /> : initials(name)}</AvatarFallback>
    </AvatarBase>
  )
}

// A picture you can change, like your own in Preferences: it darkens on hover and carries a small + in its corner,
// and takes clicks a little beyond its edge. `label` names the action, like "Change profile picture".
export function AvatarButton({
  label,
  onClick,
  disabled,
  className,
  ...avatar
}: AvatarProps & { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'group/avatar relative inline-flex shrink-0 cursor-default rounded-full outline-offset-2 outline-ring before:absolute before:-inset-1 focus-visible:outline-2 disabled:opacity-50',
        className,
      )}
    >
      <Avatar {...avatar} />
      <span
        aria-hidden="true"
        className="absolute inset-0 rounded-full bg-overlay opacity-0 transition-opacity duration-100 group-hover/avatar:opacity-100 group-focus-visible/avatar:opacity-100"
      />
      <span
        aria-hidden="true"
        className="absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full bg-accent text-fg-on-accent ring-2 ring-raised"
      >
        {/* Its own 10px grid: a 16px-grid icon scaled to 10px would blur. */}
        <svg viewBox="0 0 10 10" className="size-2.5" fill="currentColor">
          <rect x="4" y="1" width="2" height="8" />
          <rect x="1" y="4" width="8" height="2" />
        </svg>
      </span>
    </button>
  )
}
