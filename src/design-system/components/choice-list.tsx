import { CheckIcon } from '@heroicons/react/16/solid'
import type { ReactNode } from 'react'
import { cn } from '../cn'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip'

export type Choice = {
  value: string
  label: string
  // A line under the label, like an option's reason; in pills, a tooltip.
  description?: ReactNode
  // Shown in place of the letter, like a pencil for "Write your own"; such a choice takes no letter.
  marker?: ReactNode
}

const layouts = {
  // Lettered rows with the description under each label, as in a question's card.
  rows: 'flex flex-col gap-0.5',
  // Lettered pills in a wrapping line, as in an Inbox row.
  pills: 'flex flex-wrap items-center gap-1.5',
}

export type ChoiceListProps = {
  label: string
  items: Choice[]
  layout?: keyof typeof layouts
  // The choice made, marked with a check; the others fade.
  value?: string | null
  // The choice someone recommends: its letter takes the accent and `suggestedNote` follows its label.
  suggested?: string
  suggestedNote?: string
  // Replaces the chosen one's description, like who chose it and when.
  chosenNote?: ReactNode
  // Picks a choice in one click. Without it the choices read as text.
  onChoose?: (value: string) => void
  className?: string
}

// Picks one of a few lettered choices in one click, each with its reason, like the proposals of a plan. Use
// SegmentedControl to switch a view, Select for a setting.
export default function ChoiceList({
  label,
  items,
  layout = 'rows',
  value,
  suggested,
  suggestedNote,
  chosenNote,
  onChoose,
  className,
}: ChoiceListProps) {
  const lettered = items.filter((item) => !item.marker)
  return (
    <ul aria-label={label} className={cn(layouts[layout], className)}>
      {items.map((item) => {
        const letter = item.marker ? undefined : String.fromCharCode(65 + lettered.indexOf(item))
        const chosen = value === item.value
        const faded = value != null && !chosen && !item.marker
        const detail = (chosen && chosenNote) || item.description
        const marker = (
          <span
            className={cn(
              'flex size-5 shrink-0 items-center justify-center rounded-full bg-sunken text-sm font-medium text-fg-muted [&_svg]:size-4',
              item.value === suggested && 'bg-accent-subtle text-fg-accent',
              chosen && 'bg-accent text-fg-on-accent',
            )}
          >
            {chosen ? <CheckIcon aria-hidden="true" /> : (item.marker ?? letter)}
          </span>
        )
        // In a pill the note is for screen readers only: the accent letter shows it, and a pill row has no room.
        const note = item.value === suggested && suggestedNote && (
          <span className={cn('text-sm font-normal text-fg-accent', layout === 'pills' && 'sr-only')}> {suggestedNote}</span>
        )
        const text = (
          <span
            className={cn(
              'min-w-0 font-medium wrap-anywhere text-fg',
              !!item.marker && 'font-normal text-fg-muted',
              faded && 'text-fg-muted',
              // Centres the first line on the 20px letter.
              layout === 'pills' && 'py-0.5 text-pretty',
            )}
          >
            {chosen && <span className="sr-only">Chosen: </span>}
            {item.label}
            {note}
          </span>
        )
        const interactive = onChoose !== undefined
        const shared = cn(
          'outline-ring focus-visible:outline-2',
          interactive && 'cursor-default transition-colors duration-100 ease-out',
          chosen && 'bg-accent-subtle',
        )

        if (layout === 'pills') {
          const pill = (
            <button
              type="button"
              aria-pressed={chosen}
              onClick={() => onChoose?.(item.value)}
              className={cn(
                shared,
                // A long label wraps, start-aligned, and the pill grows with it; at half the one-line height the radius
                // still reads as a pill on one line. Never truncated: one click answers with this option.
                'inline-flex min-h-6 items-start gap-1.5 rounded-2xl bg-control py-0.5 ps-0.5 pe-2.5 text-start text-sm shadow-sm ring-1 ring-edge-control hover:bg-control-hover',
                chosen && 'bg-accent-subtle shadow-none ring-0 hover:bg-accent-subtle',
              )}
            >
              {marker}
              {text}
            </button>
          )
          return (
            <li key={item.value}>
              {item.description ? (
                <Tooltip>
                  <TooltipTrigger render={pill} />
                  <TooltipContent>{item.description}</TooltipContent>
                </Tooltip>
              ) : (
                pill
              )}
            </li>
          )
        }

        const row = (
          <>
            {marker}
            <span className="flex min-w-0 flex-col gap-0.5 text-start">
              {text}
              {detail && <span className="text-sm text-pretty wrap-anywhere text-fg-muted">{detail}</span>}
            </span>
          </>
        )
        const rowClass = cn(shared, 'relative -mx-2 grid w-full grid-cols-[auto_1fr] items-start gap-2.5 rounded-md px-2 py-1.5')
        return (
          <li key={item.value}>
            {interactive ? (
              <button type="button" aria-pressed={chosen} onClick={() => onChoose(item.value)} className={cn(rowClass, !chosen && 'hover:bg-hover')}>
                {row}
              </button>
            ) : (
              <div className={rowClass}>{row}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
