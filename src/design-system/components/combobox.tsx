import { CheckIcon, ChevronUpDownIcon, MagnifyingGlassIcon } from '@heroicons/react/16/solid'
import {
  Combobox as ComboboxBase,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from '@ui-sdk/react/combobox'
import { type ReactNode, useState } from 'react'
import { cn } from '../cn'
import { fieldTrigger, ghostTrigger, iconTrigger, popup, popupItem } from '../styles'

// shortcut: one key that picks the option while the search field is empty.
export type ComboboxOption = { value: string; label: string; icon?: ReactNode; shortcut?: string }

export type ComboboxProps = {
  label: string
  items: ComboboxOption[]
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  placeholder?: string
  emptyText?: string
  disabled?: boolean
  // field is a boxed control for forms; ghost reads as plain text until hovered, for property lists;
  // icon shows only the chosen option's icon, for editing in place inside a list row.
  variant?: 'field' | 'ghost' | 'icon'
  className?: string
}

// A button showing the value that opens a searchable list, with the search field inside the popup.
export default function Combobox({
  label,
  items,
  value,
  defaultValue,
  onValueChange,
  placeholder = 'Select…',
  emptyText = 'No results',
  disabled,
  variant = 'field',
  className,
}: ComboboxProps) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const labelOf = (v: unknown) => items.find((item) => item.value === v)?.label ?? String(v ?? '')
  const iconOf = (v: unknown) => items.find((item) => item.value === v)?.icon
  const trigger = { field: fieldTrigger, ghost: ghostTrigger, icon: iconTrigger }[variant]

  return (
    <ComboboxBase
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next) => onValueChange?.(next as string)}
      itemToLabel={labelOf}
      query={query}
      onQueryChange={setQuery}
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setQuery('')
      }}
      onOpenChangeComplete={(isOpen) => !isOpen && button?.focus()}
      disabled={disabled}
    >
      <ComboboxTrigger
        ref={setButton}
        aria-label={variant === 'icon' ? `${label}: ${labelOf(value ?? defaultValue)}` : label}
        className={cn(trigger, className)}
      >
        {variant === 'icon' ? (
          iconOf(value ?? defaultValue)
        ) : (
          <>
            <span className="flex min-w-0 items-center gap-2">
              <ComboboxValue>
                {(state) => (
                  <>
                    {iconOf(state.value)}
                    <span className={cn('truncate', !state.label && 'text-fg-muted')}>{state.label || placeholder}</span>
                  </>
                )}
              </ComboboxValue>
            </span>
            {variant === 'field' && <ChevronUpDownIcon aria-hidden="true" className="ml-auto" />}
          </>
        )}
      </ComboboxTrigger>
      <ComboboxContent anchor={button} sideOffset={4} className={cn(popup, 'w-64')}>
        {/* Captured here so a shortcut key runs before ComboboxInput's own key handling types it. */}
        <div
          onKeyDownCapture={(event) => {
            if (query || event.metaKey || event.ctrlKey || event.altKey) return
            const picked = items.find((item) => item.shortcut === event.key)
            if (!picked) return
            event.preventDefault()
            event.stopPropagation()
            onValueChange?.(picked.value)
            setOpen(false)
          }}
          className="flex h-9 items-center gap-2 border-b border-edge px-3"
        >
          <MagnifyingGlassIcon aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
          <ComboboxInput
            autoFocus
            aria-label={`Search ${label.toLowerCase()}`}
            placeholder={variant === 'icon' ? `Change ${label.toLowerCase()} to…` : `${label}…`}
            className="min-w-0 flex-1 bg-transparent text-touch outline-none sm:text-base placeholder:text-fg-muted"
          />
        </div>
        <ComboboxEmpty className="px-3 py-2 text-fg-muted not-data-empty:hidden">{emptyText}</ComboboxEmpty>
        <ComboboxList className="max-h-64 overflow-y-auto overscroll-contain p-1">
          {items.map((item) => (
            <ComboboxItem key={item.value} value={item.value} label={item.label} className={popupItem}>
              {item.icon}
              {item.label}
              <span className="ml-auto flex items-center gap-3">
                <ComboboxItemIndicator className="flex">
                  <CheckIcon aria-hidden="true" />
                </ComboboxItemIndicator>
                {item.shortcut && (
                  <span aria-hidden="true" className="w-3 text-center text-sm text-fg-muted tabular-nums">
                    {item.shortcut}
                  </span>
                )}
              </span>
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </ComboboxBase>
  )
}
