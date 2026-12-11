import { CheckIcon, ChevronUpDownIcon } from '@heroicons/react/16/solid'
import {
  Select as SelectBase,
  SelectContent,
  SelectItem,
  SelectItemIcon,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
  SelectValueIcon,
} from '@ui-sdk/react/select'
import type { ReactNode } from 'react'
import { cn } from '../cn'
import { fieldTrigger, ghostTrigger, popup, popupItem } from '../styles'

export type SelectOption = { value: string; label: string; icon?: ReactNode }

export type SelectProps = {
  label: string
  items: SelectOption[]
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  placeholder?: string
  disabled?: boolean
  // field is a boxed control for forms; ghost reads as plain text until hovered, for property lists.
  variant?: 'field' | 'ghost'
  className?: string
}

export default function Select({
  label,
  items,
  value,
  defaultValue,
  onValueChange,
  placeholder,
  disabled,
  variant = 'field',
  className,
}: SelectProps) {
  return (
    <SelectBase
      // A click outside closes the list and also reaches what it hit, like the other light popups.
      modal={false}
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next) => onValueChange?.(next as string)}
      placeholder={placeholder}
      disabled={disabled}
    >
      <SelectTrigger
        aria-label={label}
        className={cn(variant === 'ghost' ? ghostTrigger : fieldTrigger, 'data-placeholder:text-fg-muted', className)}
      >
        <SelectValueIcon className="flex" />
        <SelectValue className="truncate" />
        {variant === 'field' && <ChevronUpDownIcon aria-hidden="true" className="ml-auto" />}
      </SelectTrigger>
      <SelectContent sideOffset={4} className={cn(popup, 'min-w-(--anchor-width) p-1')}>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value} className={popupItem}>
            {item.icon && <SelectItemIcon className="flex">{item.icon}</SelectItemIcon>}
            {item.label}
            <SelectItemIndicator className="ml-auto flex">
              <CheckIcon aria-hidden="true" />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </SelectBase>
  )
}
