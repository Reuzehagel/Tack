import { Avatar as AvatarBase, AvatarFallback, AvatarImage } from '@ui-sdk/react/avatar'
import { cn } from '../cn'

const sizes = {
  sm: 'size-5 text-xs',
  md: 'size-6 text-sm',
  lg: 'size-12 text-lg',
}

export type AvatarProps = {
  name: string
  // null or a picture that fails to load shows the initials.
  src?: string | null
  size?: keyof typeof sizes
  className?: string
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('')

export default function Avatar({ name, src, size = 'md', className }: AvatarProps) {
  return (
    <AvatarBase
      role="img"
      aria-label={name}
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent-subtle font-medium text-fg-accent select-none',
        sizes[size],
        className,
      )}
    >
      {src && <AvatarImage src={src} alt="" className="size-full object-cover" />}
      <AvatarFallback aria-hidden="true">{initials(name)}</AvatarFallback>
    </AvatarBase>
  )
}
