import { CheckIcon, ChevronUpDownIcon, MagnifyingGlassIcon, PlusIcon } from '@heroicons/react/16/solid'
import {
  Combobox as ComboboxBase,
  ComboboxContent,
  ComboboxCreate,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from '@ui-sdk/react/combobox'
import { type ComponentProps, type ReactNode, useEffect, useState } from 'react'
import { cn } from '../cn'
import { useShortcut, useShortcutHint } from '../shortcuts'
import { fieldTrigger, ghostTrigger, iconTrigger, popup, popupItem } from '../styles'

// `shortcut` is one key that picks the option while the search field is empty. `detail` is muted text after the
// label, like "Agent".
export type ComboboxOption = { value: string; label: string; icon?: ReactNode; detail?: string; shortcut?: string }

export type ComboboxProps = {
  label: string
  items: ComboboxOption[]
  value?: string
  onValueChange?: (value: string) => void
  placeholder?: string
  emptyText?: string
  disabled?: boolean
  // field is a boxed control for forms; ghost reads as plain text until hovered, for property lists;
  // icon shows only the chosen option's icon, for editing in place inside a list row.
  variant?: 'field' | 'ghost' | 'icon'
  className?: string
}

// The search field leaves with the list, so focus would drop to the page after a pick or Escape: send it back to the
// button then. A click outside that put focus somewhere else, like another popup, keeps it there. Run as the list's
// content unmounts, not on ui-sdk's onOpenChangeComplete: a pick that moves the button's row down the page takes the list
// away with no closing to complete (TCK-193).
function ReturnFocus({ to }: { to: HTMLButtonElement | null }) {
  useEffect(
    () => () => {
      if (!document.activeElement || document.activeElement === document.body) to?.focus()
    },
    [to],
  )
  return null
}

// What both pickers hold: the trigger, the search text (cleared as the list opens) and whether the list is open.
// `state` goes on the ui-sdk Combobox, where autoHighlight has Enter pick the first match of a search.
function usePicker(defaultOpen = false) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(defaultOpen)
  const state = {
    autoHighlight: true,
    query,
    onQueryChange: setQuery,
    open,
    onOpenChange: (next: boolean) => {
      setOpen(next)
      if (next) setQuery('')
    },
  }
  return { button, setButton, query, setOpen, state }
}

type SearchListProps = Omit<ComponentProps<typeof ComboboxContent>, 'children' | 'className'> & {
  label: string
  items: ComboboxOption[]
  button: HTMLButtonElement | null
  placeholder?: string
  // Without it, a search that finds nothing says nothing.
  emptyText?: string
  // Runs with the option whose `shortcut` was pressed while the search is empty. Only with it do rows show their keys.
  onShortcut?: (value: string) => void
  query: string
  // Rows after the options.
  children?: ReactNode
}

// Puts the option whose whole label was typed first, so Enter picks "Bug" and not a "Debug" listed above it.
function exactFirst(items: ComboboxOption[], query: string) {
  const typed = query.trim().toLowerCase()
  const exact = typed && items.find((item) => item.label.toLowerCase() === typed)
  return exact ? [exact, ...items.filter((item) => item !== exact)] : items
}

// The popup both pickers open: the search field over the options it filters.
function SearchList({ label, items, button, placeholder = `${label}…`, emptyText, onShortcut, query, children, ...placement }: SearchListProps) {
  return (
    <ComboboxContent
      {...placement}
      // Captured so a shortcut key runs before ui-sdk types it, and on the whole popup because a screen reader's click
      // on the trigger focuses an option instead of the search field.
      onKeyDownCapture={(event) => {
        if (!onShortcut || query || event.metaKey || event.ctrlKey || event.altKey) return
        const picked = items.find((item) => item.shortcut === event.key)
        if (!picked) return
        event.preventDefault()
        event.stopPropagation()
        onShortcut(picked.value)
      }}
      // Only the list scrolls, so the search stays in view.
      className={cn(popup, 'flex max-h-(--available-height) w-64 flex-col overflow-hidden')}
    >
      <ReturnFocus to={button} />
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-edge px-3">
        <MagnifyingGlassIcon aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
        <ComboboxInput
          autoFocus
          aria-label={`Search ${label.toLowerCase()}`}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent text-touch outline-none sm:text-base placeholder:text-fg-muted"
        />
      </div>
      {emptyText && <ComboboxEmpty className="px-3 py-2 text-fg-muted not-data-empty:hidden">{emptyText}</ComboboxEmpty>}
      <ComboboxList className="max-h-64 min-h-0 overflow-y-auto overscroll-contain p-1">
        {exactFirst(items, query).map((item) => {
          const check = (
            <ComboboxItemIndicator className="ml-auto flex">
              <CheckIcon aria-hidden="true" />
            </ComboboxItemIndicator>
          )
          return (
            <ComboboxItem key={item.value} value={item.value} label={item.label} className={popupItem}>
              {item.icon}
              <span className="min-w-0 truncate">{item.label}</span>
              {item.detail && <span className="shrink-0 text-sm text-fg-muted">{item.detail}</span>}
              {onShortcut ? (
                <span className="ml-auto flex items-center gap-3">
                  {check}
                  {item.shortcut && (
                    <span aria-hidden="true" className="w-3 text-center text-sm text-fg-muted tabular-nums">
                      {item.shortcut}
                    </span>
                  )}
                </span>
              ) : (
                check
              )}
            </ComboboxItem>
          )
        })}
        {children}
      </ComboboxList>
    </ComboboxContent>
  )
}

export type MultiComboboxProps = {
  label: string
  items: ComboboxOption[]
  value: string[]
  onValueChange: (value: string[]) => void
  // Offers to create what was typed when no option has that label, as "Create …" at the end of the list.
  // Return a Promise to keep the row pending until it settles.
  onCreate?: (query: string) => unknown
  emptyText?: string
  // ghost: the trigger reads as plain text until hovered, like "Add label". icon: a small square button for one
  // icon, like the "+" after a row of chosen items.
  variant?: 'ghost' | 'icon'
  // The icon variant's accessible name, like "Change or add labels"; defaults to `label`. A ghost trigger is named
  // by its visible text.
  triggerLabel?: string
  // A key that opens the list from anywhere on the page, like "l" for labels.
  shortcut?: string
  // Opens the list as the picker appears, for one that appears because something asked for it, like a menu item.
  defaultOpen?: boolean
  // An element the list opens beside (to its left, top edges aligned) instead of below the trigger, for a trigger
  // that moves as items toggle, like a "+" after wrapping labels: the list then stays put. Defaults to the trigger.
  anchor?: HTMLElement | null
  // What the trigger shows.
  children: ReactNode
  className?: string
}

// Picks any number of options from a searchable list that stays open while they toggle, like an issue's labels.
// Use Combobox to pick one.
export function MultiCombobox({
  label,
  items,
  value,
  onValueChange,
  onCreate,
  emptyText = 'No results',
  variant = 'ghost',
  triggerLabel,
  shortcut,
  defaultOpen = false,
  anchor,
  children,
  className,
}: MultiComboboxProps) {
  const { button, setButton, query, setOpen, state } = usePicker(defaultOpen)
  const typed = query.trim()
  const canCreate = onCreate && typed && !items.some((item) => item.label.toLowerCase() === typed.toLowerCase())
  const hint = useShortcutHint(shortcut ?? '')
  useShortcut(shortcut, () => setOpen(true))

  return (
    <ComboboxBase
      multiple
      value={value}
      onValueChange={(next) => onValueChange(next as string[])}
      itemToLabel={(v) => items.find((item) => item.value === v)?.label ?? String(v)}
      {...state}
    >
      <ComboboxTrigger
        ref={setButton}
        aria-label={variant === 'icon' ? (triggerLabel ?? label) : undefined}
        aria-keyshortcuts={shortcut ? hint.ariaKeyshortcuts : undefined}
        className={cn(variant === 'icon' ? cn(iconTrigger, 'text-fg-muted') : cn(ghostTrigger, 'h-auto min-h-7 flex-wrap py-1'), className)}
      >
        {children}
      </ComboboxTrigger>
      <SearchList
        label={label}
        items={items}
        button={button}
        query={query}
        emptyText={canCreate ? undefined : emptyText}
        anchor={anchor ?? button}
        side={anchor ? 'left' : 'bottom'}
        sideOffset={anchor ? 12 : 4}
      >
        {canCreate && (
          <ComboboxCreate onCreate={onCreate} className={cn(popupItem, 'data-pending:opacity-50')}>
            <PlusIcon aria-hidden="true" />
            <span className="truncate">Create “{typed}”</span>
          </ComboboxCreate>
        )}
      </SearchList>
    </ComboboxBase>
  )
}

// A button showing the value that opens a searchable list, with the search field inside the popup.
export default function Combobox({
  label,
  items,
  value,
  onValueChange,
  placeholder = 'Select…',
  emptyText = 'No results',
  disabled,
  variant = 'field',
  className,
}: ComboboxProps) {
  const { button, setButton, query, setOpen, state } = usePicker()
  const labelOf = (v: unknown) => items.find((item) => item.value === v)?.label ?? String(v ?? '')
  const iconOf = (v: unknown) => items.find((item) => item.value === v)?.icon
  // Said as well as shown: the name replaces the button's text for a screen reader.
  const chosenLabel = (value && labelOf(value)) || placeholder
  const trigger = { field: fieldTrigger, ghost: ghostTrigger, icon: iconTrigger }[variant]

  return (
    <ComboboxBase value={value} onValueChange={(next) => onValueChange?.(next as string)} itemToLabel={labelOf} {...state} disabled={disabled}>
      <ComboboxTrigger ref={setButton} aria-label={`${label}: ${chosenLabel}`} className={cn(trigger, className)}>
        {variant === 'icon' ? (
          iconOf(value)
        ) : (
          <>
            <span className="flex min-w-0 items-center gap-2">
              <ComboboxValue>
                {(chosen) => (
                  <>
                    {iconOf(chosen.value)}
                    <span title={chosen.label || undefined} className={cn('truncate', !chosen.label && 'text-fg-muted')}>
                      {chosen.label || placeholder}
                    </span>
                  </>
                )}
              </ComboboxValue>
            </span>
            {variant === 'field' && <ChevronUpDownIcon aria-hidden="true" className="ml-auto" />}
          </>
        )}
      </ComboboxTrigger>
      <SearchList
        label={label}
        items={items}
        button={button}
        query={query}
        placeholder={variant === 'icon' ? `Change ${label.toLowerCase()} to…` : undefined}
        emptyText={emptyText}
        onShortcut={(picked) => {
          onValueChange?.(picked)
          setOpen(false)
        }}
        anchor={button}
        sideOffset={4}
      />
    </ComboboxBase>
  )
}
