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
import { fieldTrigger, popup, popupItem } from '../styles'

export type ComboboxOption = { value: string; label: string; icon?: ReactNode }

export type ComboboxProps = {
  label: string
  items: ComboboxOption[]
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  placeholder?: string
  emptyText?: string
  disabled?: boolean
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
  className,
}: ComboboxProps) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  const [query, setQuery] = useState('')
  const labelOf = (v: unknown) => items.find((item) => item.value === v)?.label ?? String(v ?? '')
  const iconOf = (v: unknown) => items.find((item) => item.value === v)?.icon

  return (
    <ComboboxBase
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next) => onValueChange?.(next as string)}
      itemToLabel={labelOf}
      query={query}
      onQueryChange={setQuery}
      onOpenChange={(open) => open && setQuery('')}
      onOpenChangeComplete={(open) => !open && button?.focus()}
      disabled={disabled}
    >
      <ComboboxTrigger ref={setButton} aria-label={label} className={cn(fieldTrigger, className)}>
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
        <ChevronUpDownIcon aria-hidden="true" className="ml-auto" />
      </ComboboxTrigger>
      <ComboboxContent anchor={button} sideOffset={4} className={cn(popup, 'w-64')}>
        <div className="flex h-9 items-center gap-2 border-b border-edge px-3">
          <MagnifyingGlassIcon aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
          <ComboboxInput
            autoFocus
            aria-label={`Search ${label.toLowerCase()}`}
            placeholder={`${label}…`}
            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-fg-muted"
          />
        </div>
        <ComboboxEmpty className="px-3 py-2 text-fg-muted not-data-empty:hidden">{emptyText}</ComboboxEmpty>
        <ComboboxList className="max-h-64 overflow-y-auto p-1">
          {items.map((item) => (
            <ComboboxItem key={item.value} value={item.value} label={item.label} className={popupItem}>
              {item.icon}
              {item.label}
              <ComboboxItemIndicator className="ml-auto flex">
                <CheckIcon aria-hidden="true" />
              </ComboboxItemIndicator>
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </ComboboxBase>
  )
}
