import { CheckIcon, ChevronRightIcon } from '@heroicons/react/16/solid'
import {
  Menu as MenuBase,
  type MenuProps,
  MenuCheckboxItem as MenuCheckboxItemBase,
  MenuContent as MenuContentBase,
  MenuItemIndicator,
  MenuGroupLabel as MenuGroupLabelBase,
  MenuItem as MenuItemBase,
  MenuRadioItem as MenuRadioItemBase,
  MenuSeparator as MenuSeparatorBase,
  MenuSubContent as MenuSubContentBase,
  MenuSubTrigger as MenuSubTriggerBase,
} from '@ui-sdk/react/menu'
import type { Placed } from '../placed'
import { cn } from '../cn'
import { popup, popupItem } from '../styles'

export { MenuContextTrigger, MenuGroup, MenuRadioGroup, MenuSub, MenuTrigger } from '@ui-sdk/react/menu'

// A click outside closes the menu and also reaches what it hit, like every light popup here, so one click moves
// from this menu to another trigger. ui-sdk's default ("pointer") swallows that click.
export function Menu({ modal = false, ...props }: MenuProps) {
  return <MenuBase {...props} modal={modal} />
}

export function MenuContent({ className, sideOffset = 4, ...props }: Placed<typeof MenuContentBase>) {
  return <MenuContentBase {...props} sideOffset={sideOffset} className={cn('min-w-48 p-1', popup, className)} />
}

// Lines its first item up with the item that opened it.
export function MenuSubContent({ className, sideOffset = 4, alignOffset = -4, ...props }: Placed<typeof MenuSubContentBase>) {
  return (
    <MenuSubContentBase
      {...props}
      sideOffset={sideOffset}
      alignOffset={alignOffset}
      className={cn('max-h-(--available-height) min-w-44 overflow-y-auto overscroll-contain p-1', popup, className)}
    />
  )
}

export function MenuSubTrigger({ className, children, ...props }: Placed<typeof MenuSubTriggerBase>) {
  return (
    <MenuSubTriggerBase {...props} className={cn(popupItem, 'data-open:bg-hover', className)}>
      {(state) => (
        <>
          {typeof children === 'function' ? children(state) : children}
          <ChevronRightIcon aria-hidden="true" className="ml-auto" />
        </>
      )}
    </MenuSubTriggerBase>
  )
}

// One choice in a MenuRadioGroup, checked at the end of the row.
export function MenuRadioItem({ className, children, ...props }: Placed<typeof MenuRadioItemBase>) {
  return (
    <MenuRadioItemBase {...props} className={cn(popupItem, className)}>
      {(state) => (
        <>
          {typeof children === 'function' ? children(state) : children}
          <MenuItemIndicator className="ml-auto pl-4">
            <CheckIcon aria-hidden="true" className="text-fg" />
          </MenuItemIndicator>
        </>
      )}
    </MenuRadioItemBase>
  )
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
