import { CalendarIcon, XMarkIcon } from '@heroicons/react/16/solid'
import { useState } from 'react'
import { cn } from '@/design-system/cn'
import Button, { type ButtonProps } from '@/design-system/components/button'
import Input from '@/design-system/components/input'
import { MenuItem, MenuSeparator } from '@/design-system/components/menu'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/design-system/components/popover'
import { dayLabel, fromToday, typedDay } from '@/design-system/day'
import { type Issue, updateIssue } from '@/data/issues'
import { dueState } from './list-view'

const dueText = { today: 'text-fg-warning', overdue: 'text-fg-danger' }

// The due date in a row or on a card, in warning orange when it's today and red once it's past. A row in a
// list as narrow as a phone's keeps its width for the title: it shows the date only when it's due, as a row hides its labels.
export function DueDate({ issue, row = false }: { issue: Issue; row?: boolean }) {
  if (issue.dueDate === null) return null
  const state = dueState(issue)
  return (
    <span
      data-signal={row || undefined}
      className={cn(
        'flex shrink-0 items-center gap-1 text-sm tabular-nums',
        state ? dueText[state] : 'text-fg-muted',
        row && !state && '@max-md:hidden',
      )}
    >
      <CalendarIcon aria-hidden="true" className={cn('size-3.5', row && '@max-md:hidden')} />
      <time dateTime={issue.dueDate}>{dayLabel(issue.dueDate)}</time>
      {state && <span className="sr-only">{state === 'today' ? ', due today' : ', overdue'}</span>}
    </span>
  )
}

const weekday = new Intl.DateTimeFormat('en', { weekday: 'short' })

// "Sun, Dec 13": a day near enough that its weekday helps, like one a preset picks or one due this week.
export function DueDay({ day }: { day: string }) {
  const [year, month, date] = day.split('-').map(Number)
  return (
    <time dateTime={day} className="ml-auto shrink-0 text-sm text-fg-muted tabular-nums">
      {weekday.format(new Date(year!, month! - 1, date))}, {dayLabel(day)}
    </time>
  )
}

const presets = [
  { label: 'Today', days: 0 },
  { label: 'Tomorrow', days: 1 },
  { label: 'In a week', days: 7 },
]

// Picks a due date from a calendar field or a few presets, or clears it. The issue page and the new-issue dialog use it.
export function DueDatePicker({
  value,
  onChange,
  variant,
  state = null,
}: {
  value: string | null
  onChange: (day: string | null) => void
  variant: ButtonProps['variant']
  // Colors the date as rows do, on the issue page.
  state?: ReturnType<typeof dueState>
}) {
  const [open, setOpen] = useState(false)
  // The field's day, saved as the popover closes: typing a year passes through 0002, 0020 and 0202 on the way.
  const [draft, setDraft] = useState('')
  const pick = (day: string | null) => {
    onChange(day)
    setOpen(false)
  }
  const openChange = (next: boolean) => {
    if (next) setDraft(value ?? '')
    else {
      const day = draft && typedDay(draft)
      if (day && day !== value) onChange(day)
    }
    setOpen(next)
  }
  return (
    <Popover open={open} onOpenChange={openChange}>
      {/* Ghost, it's a row of the issue sidebar's properties, lined up with the pickers above it. */}
      <PopoverTrigger render={<Button variant={variant} size={variant === 'ghost' ? 'row' : 'md'} />}>
        <CalendarIcon aria-hidden="true" className={state ? dueText[state] : undefined} />
        <span className={cn(value && 'text-fg', state && dueText[state])}>{value ? `Due ${dayLabel(value)}` : 'Due date'}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-56 flex-col gap-2">
        <PopoverTitle className="sr-only">Due date</PopoverTitle>
        <Input
          type="date"
          aria-label="Due date"
          // Empty while the field is cleared or half typed: only a whole day is saved.
          value={draft}
          onValueChange={setDraft}
          onKeyDown={(event) => {
            // Not the new-issue form's submit.
            if (event.key !== 'Enter') return
            event.preventDefault()
            openChange(false)
          }}
          className="w-full"
        />
        {/* One preset per row, with the day it picks, so the labels never wrap unevenly. */}
        <div className="flex flex-col">
          {presets.map(({ label, days }) => (
            <Button key={label} variant="ghost" size="sm" onClick={() => pick(fromToday(days))} className="w-full justify-between">
              <span className="text-fg">{label}</span>
              <DueDay day={fromToday(days)} />
            </Button>
          ))}
          {value && (
            <Button variant="ghost" size="sm" onClick={() => pick(null)} className="w-full justify-start">
              <XMarkIcon aria-hidden="true" />
              <span>Remove due date</span>
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

// The right-click menu's due date items, for one issue or a selection.
export function DueDateItems({ issues }: { issues: Issue[] }) {
  const set = (dueDate: string | null) => issues.forEach((issue) => updateIssue(issue.number, { dueDate }))
  return (
    <>
      {presets.map(({ label, days }) => (
        <MenuItem key={label} onSelect={() => set(fromToday(days))}>
          {label}
        </MenuItem>
      ))}
      {issues.some((issue) => issue.dueDate !== null) && (
        <>
          <MenuSeparator />
          <MenuItem onSelect={() => set(null)}>
            <XMarkIcon aria-hidden="true" />
            Remove due date
          </MenuItem>
        </>
      )}
    </>
  )
}
