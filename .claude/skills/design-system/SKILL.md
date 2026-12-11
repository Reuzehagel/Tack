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
- Import primitives by path alias: `import Button from '@/design-system/components/button'`.
- `src/design-system` is the only place that imports `@ui-sdk/*` (lint enforces it). The app reaches ui-sdk through a primitive or `color-scheme.tsx`; a missing piece gets wrapped there first.

## Conventions

- Single-part primitives are `export default function Button`. Composable ones export named parts from one file.
- Every look a primitive allows is a prop with a closed union: `variant`, `size` or `tone`, typed `keyof typeof variants` from the map in the file. A new look is a new key in that map.
- Props types use `Placed<T>` from `src/design-system/placed.ts`: native props, `className` as a plain string.
- `className` on a primitive only places it: margin, width, height, position, flex or grid placement, and `flex`/`gap` to arrange children. Primitives set no width; the caller does (`className="w-64"`).
- Classes join with `cn()` from `src/design-system/cn.ts`. It doesn't merge conflicting classes, so a primitive never sets a placement class its caller might also set.
- Style ui-sdk state with its data attributes: `data-highlighted:`, `data-disabled:`, `data-starting-style:`, `aria-pressed:`.
- Icons are Heroicons 16px solid (`@heroicons/react/16/solid`), passed as children with `aria-hidden="true"`. The parent primitive sizes them. Text beside an icon in a Button goes in a `<span>`. An icon Heroicons lacks, like an issue status, is a small inline SVG with `currentColor`.
- Triggers render as our Button: `<MenuTrigger render={<Button />}>Actions</MenuTrigger>`.
- Look: white surfaces on a light gray canvas, no CSS borders. Edges come from the shadow scale, a hairline ring plus a soft drop: `shadow-sm` on controls and cards, `shadow-md` on floating bars, `shadow-lg` on popups and dialogs, `shadow-xs` for a ring only.
- Raw tokens are Radix Colors (`--gray-*`, `--gray-a*`, `--blue-*`, `--red-*`, `--orange-*`, `--grass-*`), each holding a light and a dark value via `light-dark()`. Components never use them. They use the semantic Tailwind colors: surfaces `bg-canvas` (app shell), `bg-panel` (content, cards), `bg-raised` (popups), `bg-control` and `bg-control-hover` (buttons, inputs), `bg-sunken` (tracks, keys), `bg-hover`, `bg-selected`, `bg-inverted` (tooltips), `bg-accent`, `bg-danger`, `bg-*-subtle`, `bg-knob`; text `text-fg`, `text-fg-muted`, `text-fg-subtle` (icons only, too faint for text), `text-fg-accent`, `text-fg-danger`, `text-fg-on-accent`, `text-fg-inverted`; lines `border-edge`, `ring-edge-strong`, `outline-ring`.
- `bg-accent` is a deeper blue than the bright Radix blue so white text on it passes 4.5:1. The bright blue is only `outline-ring`.
- Radius is a closed scale: `rounded-sm` badges-keys-checkboxes, `rounded-md` popup items, `rounded-lg` buttons and fields, `rounded-xl` popups, `rounded-2xl` dialogs and the command palette, `rounded-3xl` cards, `rounded-full` avatars, switches.
- Popups, popup items and field triggers share the class strings in `src/design-system/styles.ts`. A new popup primitive uses them instead of copying them.
- Pickers (Select, Combobox, CommandPalette) take `items` or `groups` as data, not parts.
- Motion, by how often a thing is seen:
  - Menus, pickers and the command palette open instantly and fade out over 150ms (`popup` in `styles.ts`). Popovers and dialogs also animate in (`popupWithEnter`, Dialog's 350ms), and exit faster than they enter.
  - Hovers, rows and keystrokes change instantly or within 150ms, on color only.
  - Buttons scale to 0.96 on press (`not-data-disabled:active:scale-96`).
  - Switch thumbs and the segmented control indicator move with `ease-spring`.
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
```

`shortcut` on MenuItem and Tooltip only shows the keys. Bind them yourself with `registerShortcut` from `@ui-sdk/core/shortcuts`.

## Rules

- Not `text-gray-500` or any Tailwind palette class (they don't exist here), use a semantic color like `text-fg-muted`.
- Not `bg-[#5b5bd6]` or `oklch(...)` in a class, use a semantic color. A new color is a raw token plus a semantic variable in `tokens.css`.
- Not `w-[200px]` or `text-[13px]`, use the scale: 200px is `w-50`, 13px is `text-base`. The text scale is `text-xs` 11, `sm` 12, `base` 13, `lg` 15, `xl` 18, `2xl` 24.
- Not `className="text-fg-muted"` or `capitalize` on a primitive, use a prop or add a variant in its file.
- Not a raw `<button>`, `<input>`, `<textarea>` or `fixed inset-0` overlay outside `src/design-system`, use Button, Input, Textarea or Dialog.
- Not `role="menu"`, `"dialog"`, `"listbox"` or `"tooltip"` by hand, use the ui-sdk part. Missing one, read `node_modules/@ui-sdk/core/skills/ui-sdk/SKILL.md` and build it as a new primitive.
- Not `aria-label` on a Button with visible text, use it only on icon-only buttons.
- Not `dark:` variants, use semantic colors, which already flip.
- Not text in `text-fg-subtle`, it's below 4.5:1. Use `text-fg-muted`.
- Not a `gap-*` between nav links or menu items, use no gap so the pointer never falls into a dead zone between them. Space groups apart, not items.
- Exception: issue rows take `gap-0.5`, and `pt-1` under their group band, so two rounded shapes never touch. Rounded highlights that butt against each other look notched. Each row stretches its hit area over the gap with `before:-inset-y-px`, so there is still no dead zone.
- Exceptions: the preview page in `src/routes/design-system.tsx` may show any variant.

## Where things live

- Index of every primitive: the Design system section of `AGENTS.md`. Lint fails when a file in `src/design-system` has no line there.
- Tokens, semantic colors, type scale, radius, shadows: `src/design-system/tokens.css`
- Color scheme preference: `src/design-system/color-scheme.tsx` (its storage key is repeated in `index.html` to avoid a flash)
- Living preview of every component in both themes: `/design-system` (`src/routes/design-system.tsx`)
- Lint: outtrue's `all` design-system rules and `code-recommended` hygiene rules in `.oxlintrc.json`, with the required parts of Menu, Dialog and Tooltip. Run with `pnpm lint`; `.claude/hooks/lint-edit.mjs` also lints each file Claude edits and hands errors back.
- ui-sdk docs for the installed version: `node_modules/@ui-sdk/react/docs/llms.txt`, then `docs/components/<name>.md`

When a component, token or rule changes, update its line here, in `AGENTS.md`, on the preview page and in `complete-composition` parts in the same change.
