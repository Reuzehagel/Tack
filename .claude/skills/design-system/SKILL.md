---
name: design-system
description: How Tack's design system is structured, its conventions and its rules. Use when building or changing any UI in Tack.
---

# Tack design system

React 19 components on ui-sdk (`@ui-sdk/react`, unstyled), styled with Tailwind v4. Light theme first, dark supported. Compact: 13px body text, 28px controls. Looks modeled on design.interfere.com: soft white surfaces, hairline shadows, blue accent.

## Structure

- Primitives: `src/design-system/components/<name>.tsx`, one file each, built on a ui-sdk part where one exists.
- Composites: `src/components/<surface>/`, such as `src/components/issues/issue-row.tsx`. Built from primitives for one part of Tack.
- Pages: `src/routes/`, TanStack Router file routes.
- Imports go down only: routes → composites → primitives. A composite moves to the primitives once a second surface needs it.
- Composites don't import another surface; the route composes them. The issue page puts `documents/linked-documents.tsx` beside `issues/issue-properties.tsx`, and the document page shows `issues/linked-issues.tsx`. A helper every surface needs, like `timeAgo`, lives in `src/design-system` (`time-ago.ts`).
- Import primitives by path alias: `import Button from '@/design-system/components/button'`.
- `src/design-system` is the only place that imports `@ui-sdk/*` (lint enforces it). The app reaches ui-sdk through a primitive, `color-scheme.tsx` or `shortcuts.ts`; a missing piece gets wrapped there first.

## Conventions

- Single-part primitives are `export default function Button`. Composable ones export named parts from one file.
- Every look a primitive allows is a prop with a closed union: `variant`, `size` or `tone`, typed `keyof typeof variants` from the map in the file. A new look is a new key in that map.
- Props types use `Placed<T>` from `src/design-system/placed.ts`: native props, `className` as a plain string.
- `className` on a primitive only places it: margin, width, height, position, flex or grid placement, and `flex`/`gap` to arrange children. Primitives set no width; the caller does (`className="w-64"`).
- Classes join with `cn()` from `src/design-system/cn.ts`. It runs tailwind-merge, so a caller's class wins over the primitive's for the same property. A new custom scale in `tokens.css` (like `--ease-spring`) gets registered there too.
- Style ui-sdk state with its data attributes: `data-highlighted:`, `data-disabled:`, `data-starting-style:`, `aria-pressed:`.
- Icons are Heroicons 16px solid (`@heroicons/react/16/solid`), passed as children with `aria-hidden="true"`. The parent primitive sizes them. Text beside an icon in a Button goes in a `<span>`. An icon Heroicons lacks, like an issue status, is a small inline SVG with `currentColor`; a mark cut out of a colored fill (the check in Done, the "!" in Urgent) strokes with `var(--color-knob)`, white in both themes.
- Triggers render as our Button: `<MenuTrigger render={<Button />}>Actions</MenuTrigger>`.
- Look: white surfaces on a light gray canvas, no CSS borders. Edges come from the shadow scale, a hairline ring plus a soft drop: `shadow-sm` on controls and cards, `shadow-md` on floating bars (the selection bar) and on `Card variant="raised"` (comments: `bg-raised` too, since `shadow-sm` vanishes on the white panel and any shadow vanishes in dark), `shadow-lg` on popups and dialogs, `shadow-xs` for a ring only.
- Raw tokens are Radix Colors (`--gray-*`, `--gray-a*`, `--blue-*`, `--red-*`, `--orange-*`, `--grass-*`, plus step-9 solids `--amber-9`, `--indigo-9`, `--purple-9`), each holding a light and a dark value via `light-dark()`. Components never use them. They use the semantic Tailwind colors: surfaces `bg-canvas` (app shell), `bg-panel` (content, cards), `bg-raised` (popups), `bg-control` and `bg-control-hover` (buttons, inputs), `bg-sunken` (tracks, keys, badges), `bg-hover`, `bg-selected`, `bg-inverted` (tooltips), `bg-overlay` (behind dialogs), `bg-accent` and `bg-danger` with their `-hover`, `bg-{accent,danger,warning,success}-subtle`, `bg-knob`; text `text-fg`, `text-fg-muted`, `text-fg-subtle` (icons only, too faint for text), `text-fg-{accent,danger,warning,success}`, `text-fg-on-accent`, `text-fg-inverted` and `text-fg-inverted-muted`; lines `border-edge`, `ring-edge-strong`, `outline-ring`.
- Issue colors are cues beside text, never text: `text-status-started` (amber, in progress), `text-status-review` (green, in review) and `text-status-done` (indigo) on status icons, with backlog, todo and canceled in grays. The same three wash the start of their group band in `issue-list.tsx` (`from-status-*/8` fading out by 60%); `bg-label-{red,orange,green,blue,purple,gray}` for label dots, `text-doc-{blue,purple,green,orange,red}` for a document's icon (gray is `text-fg-muted`). A label's color is picked by `useLabelColor()` in `src/components/issues/options.tsx` and rendered by `IssueLabel`.
- `bg-accent` is a deeper blue than the bright Radix blue so white text on it passes 4.5:1. The bright blue is only `outline-ring`.
- Text fields take `text-touch sm:text-base`, not `text-base` alone: under 16px iOS zooms the page into the field. `text-touch` is registered in `cn.ts` so tailwind-merge reads it as a size. Input, Textarea's field variant and Combobox's search already do this.
- Text fields (Input, Textarea's field variant) also take `ring-1 ring-edge-strong` over `shadow-sm`: a hairline alone measured 1.14:1 on the white panel and the fields disappeared. A settings page lays them out like `/account`: rows on a raised Card, the name and hint on the left, the field on the right, stacking below `sm`.
- Radius is a closed scale: `rounded-sm` keys and checkboxes, `rounded-md` badges, `xs` tag buttons, popup items, list rows and ghost or icon triggers, `rounded-lg` buttons and fields, `rounded-xl` popups, `rounded-2xl` dialogs and the command palette, `rounded-3xl` cards, `rounded-full` avatars, switches.
- Popups, popup items and field triggers share the class strings in `src/design-system/styles.ts`. A new popup primitive uses them instead of copying them. They set icons to `text-fg-muted` through `[:where(&)_svg]:`, which adds no specificity, so an icon's own color class still wins.
- Pickers (Select, Combobox, CommandPalette) take `items` or `groups` as data, not parts. Select and Combobox come in three `variant`s by where they sit: `field` (boxed, forms), `ghost` (plain text until hovered, the issue properties sidebar) and, Combobox only, `icon` (only the chosen icon, editing in place inside a list row). An option's `shortcut` key picks it while the search is empty: status 1–6, priority 0–4 in `options.tsx`. CommandPalette's `search(query)` returns extra groups listed after the actions, filtered and ranked by the caller: `_app.tsx` builds issue results with `searchIssues` (`src/components/issues/search-issues.ts`) and hands them to the sidebar, which holds no issue parts.
- A person's picture is `Avatar` with `name` and `src` (`avatarUrl` from `usePeople()`); it falls back to initials. A feed that holds only a user id uses `PersonAvatar` in `src/components/issues`. Sizes: `sm` everywhere in rows, feeds, cards and pickers; `lg` only on the account page.
- A sidebar row (`NavItem` in `app-sidebar.tsx`) is a 16px icon, the label, then an optional `detail` (a project's key) in `text-sm text-fg-muted` and a count at the end, so every label starts in one column.
- Below `sm`, a header button's text goes `max-sm:sr-only` and the icon stays: the List/Board switch and "New issue" in `view-controls.tsx`.
- Text edited in place reads as plain text, with no hover background or focus ring (the caret shows focus): a title is `EditableText` (Textarea's `heading` variant), formatted text is `RichTextEditor` (Markdown). Both save on blur and on Ctrl/Cmd+S, and Escape reverts the title; RichTextEditor also saves 3 seconds after typing stops and says "Saved". A comment box is Textarea's `plain` variant inside a raised Card, posted with Ctrl/Cmd+Enter, with `mentions` for its @ list, and its posted text renders with `Markdown`, which looks like RichTextEditor's content; Escape handlers on it skip while the list is open (`data-open` on the textarea). A thread is one raised Card: the comment, each reply after a `Separator`, then the reply box. Every field where people write Markdown (description, document, comment, reply, the new-issue description) takes `uploadImage` from `src/data/uploads.ts`, so pasting or dropping an image works the same everywhere. A toggle that reads as a label, like a reaction, is Button's `tag` variant with `aria-pressed`, accent when on.
- Motion, by how often a thing is seen:
  - Menus, pickers and the command palette open instantly and fade out over 150ms (`popup` in `styles.ts`). Popovers and dialogs also animate in (`popupWithEnter`, Dialog's 350ms), and exit faster than they enter.
  - Hovers, rows and keystrokes change instantly or within 150ms, on color only.
  - Buttons scale to 0.96 on press (`not-data-disabled:active:scale-96`).
  - Switch thumbs and the segmented control indicator move with `ease-spring`. The indicator slides only after someone picks (`picked` in `segmented-control.tsx`): it is measured a few frames after mounting, so a slide from the start would replay on every page that renders one.
  - Name the properties (`transition-[opacity,scale]`), never `transition-all`. Animate `translate`, not `left`.
  - Scale and movement go behind `motion-safe:`, and opacity runs for everyone. Not `motion-reduce:transition-none`.
  - The theme switch turns transitions off for one frame (`color-scheme.tsx`), so new color transitions are safe.
- Dark mode needs no `dark:` classes: the tokens flip when `<html data-color-scheme>` changes. Read it with `useColorScheme()` and switch it with `colorScheme.set('dark' | 'light' | 'system')` from `src/design-system/color-scheme.tsx`.
- Composable components are used with all their parts:

```tsx
<Menu>
  <MenuTrigger render={<Button />}>Actions</MenuTrigger>
  <MenuContent>
    <MenuGroup>
      <MenuGroupLabel>Issue</MenuGroupLabel>
      <MenuItem value="copy-link" shortcut="mod+shift+c">
        <LinkIcon aria-hidden="true" />
        Copy link
      </MenuItem>
    </MenuGroup>
    <MenuSeparator />
    <MenuItem value="delete">Delete</MenuItem>
  </MenuContent>
</Menu>

// Right-click menu over an area, with a submenu that picks one value.
<Menu>
  <MenuContextTrigger className="flex items-center gap-2 data-open:bg-hover">…</MenuContextTrigger>
  <MenuContent>
    <MenuSub>
      <MenuSubTrigger>
        <StatusIcon status={issue.status} />
        Status
      </MenuSubTrigger>
      <MenuSubContent>
        <MenuRadioGroup value={issue.status} onValueChange={setStatus}>
          <MenuRadioItem value="todo" label="Todo" closeOnSelect>
            <StatusIcon status="todo" />
            Todo
          </MenuRadioItem>
        </MenuRadioGroup>
      </MenuSubContent>
    </MenuSub>
  </MenuContent>
</Menu>

<Dialog>
  <DialogTrigger render={<Button variant="danger" />}>Delete issue</DialogTrigger>
  <DialogContent size="sm" className="flex flex-col gap-4">
    <DialogTitle>Delete TCK-12?</DialogTitle>
    <DialogDescription>The issue and its comments are deleted for everyone.</DialogDescription>
    <div className="flex justify-end gap-2">
      <DialogClose render={<Button />}>Cancel</DialogClose>
      <DialogClose render={<Button variant="danger" />}>Delete</DialogClose>
    </div>
  </DialogContent>
</Dialog>

<Tooltip shortcut="c">
  <TooltipTrigger render={<Button variant="ghost" aria-label="Create issue" />}>
    <PlusIcon aria-hidden="true" />
  </TooltipTrigger>
  <TooltipContent>
    Create issue
    <TooltipShortcut />
  </TooltipContent>
</Tooltip>

<Popover>
  <PopoverTrigger render={<Button size="sm" />}>
    <AdjustmentsHorizontalIcon aria-hidden="true" />
    <span>Display</span>
  </PopoverTrigger>
  <PopoverContent align="end" className="flex flex-col gap-3">
    <PopoverTitle className="sr-only">Display options</PopoverTitle>
    {/* short form */}
  </PopoverContent>
</Popover>

<SegmentedControl
  aria-label="Layout"
  value={view.layout}
  onValueChange={(layout) => setView((current) => ({ ...current, layout: layout as Layout }))}
>
  <SegmentedControlItem value="list">
    <ListBulletIcon aria-hidden="true" />
    <span className="max-sm:sr-only">List</span>
  </SegmentedControlItem>
  <SegmentedControlItem value="board">
    <ViewColumnsIcon aria-hidden="true" />
    <span className="max-sm:sr-only">Board</span>
  </SegmentedControlItem>
</SegmentedControl>

<Collapsible open={open} onOpenChange={setOpen}>
  <CollapsibleTrigger className="flex-1">
    <StatusIcon status="todo" />
    Todo
  </CollapsibleTrigger>
  <CollapsiblePanel>
    <div className="flex flex-col gap-0.5 pt-1">{rows}</div>
  </CollapsiblePanel>
</Collapsible>
```

`shortcut` on MenuItem and Tooltip only shows the keys. Bind them yourself with `useShortcut('c', fn)` or `useKeySequences({ 'g i': fn })` from `@/design-system/shortcuts`.

A selected row takes `data-selected:bg-selected`. A control that appears on hover (the row checkbox) sits in a wrapper `span` with `opacity-0 group-hover/row:opacity-100 focus-within:opacity-100`, the row carrying `group/row`: opacity on the primitive itself would restyle it.

A page that a copied link points into (`#comment-<id>`) scrolls the target to the middle and flashes it: the target's wrapper has `outline-2 outline-offset-2 outline-transparent transition-[outline-color] duration-1000 data-highlighted:outline-accent data-highlighted:duration-150`, and the page sets `data-highlighted` for 1.2s. See `issue-activity.tsx`.

A list row with controls inside is not a link: the row is `IssueMenu`'s `MenuContextTrigger` (a `div` that opens the right-click menu), the title is the `Link`, stretched over the row with `after:absolute after:inset-x-0 after:-inset-y-px`, and each control sits above it with `className="relative z-10"`. See `src/components/issues/issue-row.tsx` and `issue-menu.tsx`.

Dragging is native pointer events, no library: `pointerdown` on the item, then `pointermove`, `pointerup` and a capturing Escape listener on `window`, so a fast move or a release outside still counts. A press that moves under 4px stays a click, and the click that follows a drop is swallowed. Touch never drags: it scrolls, and a long press opens the item's menu, which holds the same change (the board's cards move through `IssueMenu`'s Status items). A drop target names itself with a data attribute (`data-column`, `data-group`, or a row's `data-issue`), found with `elementFromPoint(...).closest()`. While dragging, a hint by the pointer says what the drop will do, and Alt pressed or let go mid-drag changes the target. `usePointerDrag` in `src/components/issues/use-pointer-drag.ts` does all of this; see the board (`issue-board.tsx`) and the list (`list-drag.tsx`).

An issue group band folds on one click of its chevron, or a double-click anywhere else on the band, so a stray click on the label does nothing. Keyboard Enter and Space on the trigger always fold. See `onOpenChange` in `src/components/issues/issue-list.tsx`.

A menu with a search at its top (the Filter menu in `src/components/issues/view-controls.tsx`) catches keys on its content in the capture phase (`keepTypingInSearch`): keys typed in the field stay there, except the arrows, Tab and Escape, and a letter typed on an item goes to the field instead of ui-sdk's typeahead. The field takes focus a frame after the menu opens, except by touch. Below `sm` there's no room beside the menu, so its submenus open below their item (`side="bottom"`).

## Rules

Lint (`.oxlintrc.json`) already rejects palette classes, raw colors, arbitrary lengths, restyling a primitive through `className`, raw `<button>` and `<input>` outside the design system, and `dark:`. These rules are the ones it can't see:

- Not `role="menu"`, `"dialog"`, `"listbox"` or `"tooltip"` by hand, use the ui-sdk part. Missing one, follow the `ui-sdk` skill and build it as a new primitive.
- Not `aria-label` on a Button with visible text, use it only on icon-only buttons.
- A new color is a raw token plus a semantic variable in `tokens.css`, never a one-off value.
- Not text in `text-fg-subtle`, it's below 4.5:1. Use `text-fg-muted`.
- Not touching rows in a list of links (sidebar nav, issue rows), use `gap-0.5` so two rounded highlights never butt together and look notched; issue rows also take `pt-1` under their group band. Each row stretches its hit area over the gap with `relative before:absolute before:inset-x-0 before:-inset-y-px`, so the pointer never falls into a dead zone. Space groups apart further than items.
- Menu items take no gap: the popup's own items already sit flush.
- Not `modal="pointer"` or `true` on a light popup (Menu, Select, Combobox, Popover, Tooltip), use `modal={false}`: a click outside closes it and also does what it hit, so one click moves from Filter to Display. `Menu` and `Select` default to it in their wrappers. Only Dialog and CommandPalette block outside clicks.
- Not `button.focus()` whenever a popup closes, use `returnFocus` in `combobox.tsx`: it refocuses the trigger only when focus fell to the page, so a click into another popup keeps that one open.
- Not a hover box behind a bare icon inside a row or group band (the box never lines up with the band's padding), shift the icon's color instead: the Collapsible chevron goes to `text-fg`, and `iconTrigger` (status and priority pickers) applies `brightness-(--icon-hover-brightness)` from `tokens.css`, darker in light mode and lighter in dark, so colored icons keep their hue.
- Not `duration-*` or `ease-*` on an element that shouldn't animate yet, put them in the same conditional class as its `transition-[...]`: alone they animate every property, since `transition-property` starts as `all`.
- Not a Badge or other filled chip in a sidebar row's icon slot (it turns to gray on gray when the row is hovered or selected and pushes the label out of line), use a 16px icon and put the text in `NavItem`'s `detail`.
- Not a dialog rendered beside a trigger that can be hidden, pass `container={document.body}` to its `DialogContent` and bind its key with `useShortcut`: a trigger's own `shortcut` sleeps while it's hidden, and content inside a `display: none` parent never shows. CommandPalette does both, since the sidebar holding it is hidden below md.
- Not a drag-only action, give it a menu or keyboard route too, and let Escape cancel the drag.
- Not an array inside `cn()`, it joins it with commas; pass each class string as its own argument. Not `to-transparent` next to a stop like `to-60%`, tailwind-merge drops one of them; a gradient already ends transparent.
- Not a hard-coded `⌘` or `Ctrl` in a key hint, use `useShortcutHint('mod+k')` and render its `text` in `Kbd`, so Windows shows Ctrl. MenuItem's and Tooltip's `shortcut` props already do this.
- Not a `title` attribute for hover details (a full date, "Edited …"), use Tooltip with the element as its trigger: `<TooltipTrigger render={<time dateTime={iso} />}>`. It stays out of the Tab order and reaches screen readers through `aria-describedby`.
- Not a Tooltip for a preview with structure (a title, then status, project and priority), use HoverCard with the thing it previews as its link trigger: Tooltip is one line of plain text on an inverted background. See `blocking-chips.tsx`, which also shows the other half: several issues list in a Menu on click, with a Tooltip giving the count.
- Not a `DialogTrigger` inside a menu item, keep a `confirming` state that the item's `onSelect` sets, and render `<Dialog open={confirming} onOpenChange={setConfirming}>` beside the Menu. The menu closes first, and the dialog outlives it.
- Not a shortcut bound while it does nothing, pass `undefined` as `useShortcut`'s keys until it applies: Escape clears a selection only while rows are selected, so it never steals Escape from anything else.
- Exceptions: the preview page in `src/routes/design-system.tsx` may show any variant.

## Where things live

- Index of every primitive: the Design system section of `AGENTS.md`. Lint fails when a file in `src/design-system` has no line there.
- Tokens, semantic colors, type scale, radius, shadows: `src/design-system/tokens.css`
- Color scheme preference: `src/design-system/color-scheme.tsx` (its storage key is repeated in `index.html` to avoid a flash)
- Living preview of every component in both themes: `/design-system` (`src/routes/design-system.tsx`)
- Lint: outtrue's `all` design-system rules and `code-recommended` hygiene rules in `.oxlintrc.json`, with the required parts of Menu, Dialog, Tooltip and Popover. Run with `pnpm lint`; `.claude/hooks/lint-edit.mjs` also lints each file Claude edits and hands errors back.

When a component, token or rule changes, update its line here, in `AGENTS.md`, on the preview page and in `complete-composition` parts in the same change.
