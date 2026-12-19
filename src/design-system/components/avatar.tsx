import { Avatar as AvatarBase, AvatarFallback, AvatarImage } from '@ui-sdk/react/avatar'
import { cn } from '../cn'

const sizes = {
  xs: 'size-4 text-xs',
  sm: 'size-5 text-xs',
  md: 'size-6 text-sm',
  lg: 'size-8 text-sm',
}

export type AvatarProps = {
  name: string
  // null or a picture that fails to load shows the initials.
  src?: string | null
  size?: keyof typeof sizes
  // An agent looks like anyone: its own picture or initials. Only screen readers hear "(agent)" after the name.
  agent?: boolean
  className?: string
}

// Two letters crowd the 16px xs circle, so it shows one.
const initials = (name: string, count: number) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, count)
    .map((word) => word[0]?.toUpperCase())
    .join('')

export default function Avatar({ name, src, size = 'md', agent, className }: AvatarProps) {
  return (
    <AvatarBase
      role="img"
      aria-label={agent ? `${name} (agent)` : name}
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent-subtle font-medium text-fg-accent select-none',
        sizes[size],
        className,
      )}
    >
      {src && <AvatarImage src={src} alt="" className="size-full object-cover" />}
      <AvatarFallback aria-hidden="true">{initials(name, size === 'xs' ? 1 : 2)}</AvatarFallback>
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
