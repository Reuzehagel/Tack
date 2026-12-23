import { cn } from './cn'

// Classes shared by primitives that render the same surface, so menus, selects and pickers can't drift apart.
// Padding stays with each primitive, since a menu and a search picker pad differently.

// What stands above the page: popups, dialogs, the command palette and ImageDialog's dock. In dark a popup over a raised
// card is the card's own color, and the shadow is black on black, so each takes ring-edge-control. text-start: a popup
// inherits text-align from where it sits in the DOM, even in the top layer (a row menu in a text-right cell), and
// whitespace-normal: white-space too (that row's delete dialog in a table that doesn't wrap).
export const raisedSurface = 'bg-raised text-start whitespace-normal text-fg shadow-lg ring-1 ring-edge-control'

// Menus and pickers open many times a day, so they appear instantly and animate only as they close.
export const popup = cn(
  raisedSurface,
  'origin-(--transform-origin) rounded-xl text-base outline-none transition-[opacity,scale] duration-150 ease-out data-ending-style:opacity-0 motion-safe:data-ending-style:scale-96',
)

// For a popup that can be taller than the room beside its trigger: it scrolls instead of running off the window.
export const popupScroll = 'max-h-(--available-height) overflow-y-auto overscroll-contain'

// Popups opened now and then also grow in from their trigger.
export const popupWithEnter = cn(
  popup,
  'duration-250 data-ending-style:duration-150 data-starting-style:opacity-0 motion-safe:data-starting-style:scale-96',
)

// Icons default to muted through :where(), which adds no specificity, so an icon's own color class wins.
export const popupItem =
  'flex h-7 cursor-default items-center gap-2 rounded-md px-2 outline-none select-none data-disabled:opacity-50 data-highlighted:bg-hover [&_svg]:size-4 [&_svg]:shrink-0 [:where(&)_svg]:text-fg-muted'

// The same edge as Input, so a Select and a text field side by side read as one kind of field.
export const fieldTrigger =
  'inline-flex h-7 min-w-0 cursor-default items-center gap-2 rounded-lg bg-control px-2.5 text-base text-fg shadow-sm ring-1 ring-edge-control select-none transition-colors duration-100 ease-out hover:bg-control-hover data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [:where(&)_svg]:text-fg-muted'

// A square button showing only an icon, for editing a value in place inside a list row.
export const iconTrigger =
  'inline-flex size-6 shrink-0 cursor-default items-center justify-center rounded-md data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:transition-[filter] [&_svg]:duration-100 [&_svg]:ease-out hover:[&_svg]:brightness-(--icon-hover-brightness)'

// A field that reads as plain text until hovered, for property lists like an issue's sidebar.
export const ghostTrigger =
  'inline-flex h-7 max-w-full min-w-0 cursor-default items-center gap-2 rounded-md px-2 text-base text-fg select-none transition-colors duration-100 ease-out hover:bg-hover data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [:where(&)_svg]:text-fg-muted'

// A row in a side nav, link or tab: NavItem and TabsTab read alike, and each adds its own selected state.
// The hit area stretches over the 2px gap between rows, so the pointer never falls between two.
export const navRow =
  'relative flex h-7 shrink-0 items-center gap-2 rounded-md px-2 text-base text-fg-muted select-none transition-colors duration-100 ease-out outline-ring before:absolute before:inset-x-0 before:-inset-y-px hover:bg-hover hover:text-fg focus-visible:outline-2 [&_svg]:size-4 [&_svg]:shrink-0'
