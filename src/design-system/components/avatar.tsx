import { Avatar as AvatarBase, AvatarImage } from '@ui-sdk/react/avatar'
import { cn } from '../cn'

const sizes = {
  xs: 'size-4',
  sm: 'size-5',
  md: 'size-6',
  lg: 'size-8',
}

export type AvatarProps = {
  name: string
  // null or a picture that fails to load shows the name's gradient.
  src?: string | null
  size?: keyof typeof sizes
  // An agent looks like anyone: its own picture or gradient. Only screen readers hear "(agent)" after the name.
  agent?: boolean
  className?: string
}

// A soft mesh: three blobs at random-looking spots over a base color, all within 45° of one hue and around one
// lightness, so each person has a color of their own, light or dark. The randomness is seeded by the name's FNV-1a
// hash, so the same name always gets the same picture. oklch keeps a lightness the same across hues.
function gradient(name: string) {
  let seed = 0x811c9dc5
  for (const char of name) seed = Math.imul(seed ^ char.codePointAt(0)!, 0x01000193) >>> 0
  // mulberry32: a few more numbers from the one seed.
  const random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
  const between = (low: number, high: number) => Math.round(low + random() * (high - low))
  const hue = between(0, 360)
  // Yellows turn olive when dark, so they stay light.
  const lightness = between(hue > 70 && hue < 125 ? 68 : 40, 82)
  // Blobs a little lighter than the base, so a dark one still glows from inside.
  const blobs = Array.from(
    { length: 3 },
    () =>
      `radial-gradient(circle at ${between(0, 100)}% ${between(0, 100)}%, oklch(${Math.min(95, lightness + between(-6, 18))}% 0.${between(12, 19)} ${hue + between(-45, 45)}), transparent 70%)`,
  )
  return [...blobs, `oklch(${lightness}% 0.17 ${hue})`].join(', ')
}

export default function Avatar({ name, src, size = 'md', agent, className }: AvatarProps) {
  return (
    <AvatarBase
      role="img"
      aria-label={agent ? `${name} (agent)` : name}
      style={{ background: gradient(name) }}
      className={cn('inline-flex shrink-0 overflow-hidden rounded-full select-none', sizes[size], className)}
    >
      {src && <AvatarImage src={src} alt="" className="size-full object-cover" />}
    </AvatarBase>
  )
}

// A picture you can change, like your own in Settings → Profile: it darkens on hover and carries a small + in its corner,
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
