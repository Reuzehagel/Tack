import { CheckIcon } from '@heroicons/react/16/solid'
import {
  MenuCheckboxItem as MenuCheckboxItemBase,
  MenuContent as MenuContentBase,
  MenuItemIndicator,
  MenuGroupLabel as MenuGroupLabelBase,
  MenuItem as MenuItemBase,
  MenuSeparator as MenuSeparatorBase,
} from '@ui-sdk/react/menu'
import type { Placed } from '../placed'
import { cn } from '../cn'
import { popup, popupItem } from '../styles'

export { Menu, MenuContextTrigger, MenuGroup, MenuTrigger } from '@ui-sdk/react/menu'

export function MenuContent({ className, sideOffset = 4, ...props }: Placed<typeof MenuContentBase>) {
  return <MenuContentBase {...props} sideOffset={sideOffset} className={cn('min-w-48 p-1', popup, className)} />
}

export function MenuItem({ className, ...props }: Placed<typeof MenuItemBase>) {
  return (
    <MenuItemBase
      {...props}
      className={cn(
        popupItem,
        '[&_[data-slot=menu-shortcut]]:ml-auto [&_[data-slot=menu-shortcut]]:pl-4 [&_[data-slot=menu-shortcut]]:text-sm [&_[data-slot=menu-shortcut]]:text-fg-muted',
        className,
      )}
    />
  )
}

// A toggle in a menu, drawn as a small checkbox before its label.
export function MenuCheckboxItem({ className, children, ...props }: Placed<typeof MenuCheckboxItemBase>) {
  return (
    <MenuCheckboxItemBase {...props} className={cn(popupItem, className)}>
      {(state) => (
        <>
          <MenuItemIndicator
            keepMounted
            className="flex size-3.5 shrink-0 items-center justify-center rounded-sm bg-control shadow-xs ring-1 ring-edge-strong data-checked:bg-accent data-checked:ring-0 [&_svg]:invisible data-checked:[&_svg]:visible data-checked:[&_svg]:size-3 data-checked:[&_svg]:text-fg-on-accent"
          >
            <CheckIcon aria-hidden="true" />
          </MenuItemIndicator>
          {typeof children === 'function' ? children(state) : children}
        </>
      )}
    </MenuCheckboxItemBase>
  )
}

export function MenuGroupLabel({ className, ...props }: Placed<typeof MenuGroupLabelBase>) {
  return <MenuGroupLabelBase {...props} className={cn('px-2 pt-1.5 pb-1 text-sm text-fg-muted', className)} />
}

export function MenuSeparator({ className, ...props }: Placed<typeof MenuSeparatorBase>) {
  return <MenuSeparatorBase {...props} className={cn('-mx-1 my-1 h-px bg-edge', className)} />
}
