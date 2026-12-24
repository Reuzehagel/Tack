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

## Topics

Read [`components.md`](components.md) before building or choosing a component, then every file below that your change touches; the conventions and rules on this page hold for all UI.

- [`components.md`](components.md): the index of every primitive and helper, what each is for and when to pick its neighbour.
- [`examples.md`](examples.md): composing Menu (right-click and submenus too), Dialog, Tooltip, Popover, SegmentedControl, Collapsible or Tabs with all their parts.
- [`popups.md`](popups.md): a menu, picker, popover, dialog, tooltip or hover card: which one, outside clicks, focus on close, a search in a menu.
- [`fields-and-settings.md`](fields-and-settings.md): a text field, text edited in place, a comment box, a settings page or preference.
- [`rows-and-navigation.md`](rows-and-navigation.md): a list row, group band, page header or sidebar row, narrow widths, selection, dragging.
- [`color.md`](color.md): a color, shadow, radius or surface, issue colors, dark mode, a new token.
- [`motion.md`](motion.md): a transition or animation.
- [`primitives.md`](primitives.md): writing or changing a primitive in `src/design-system`.

## Conventions

- `className` on a primitive only places it: margin, width, height, position, flex or grid placement, and `flex`/`gap` to arrange children. Primitives set no width; the caller does (`className="w-64"`).
- Classes join with `cn()` from `src/design-system/cn.ts`. It runs tailwind-merge, so a caller's class wins over the primitive's for the same property. A new custom scale in `tokens.css` (like `--ease-spring`) gets registered there too.
- Icons are Heroicons 16px solid (`@heroicons/react/16/solid`), passed as children with `aria-hidden="true"`. The parent primitive sizes them. Text beside an icon in a Button goes in a `<span>`. An icon Heroicons lacks, like an issue status, is a small inline SVG with `currentColor`; a mark cut out of a colored fill (the check in Done, the "!" in Urgent) strokes with `var(--color-knob)`, white in both themes.
- A person's picture is `Avatar` with `name` and `src` (`avatarUrl` from `usePeople()`); it falls back to its name's gradient. A feed that holds only a user id uses `PersonAvatar` in `src/components/issues`. Sizes: `xs` on an activity line, where the other events show 16px icons; `sm` everywhere else in rows, feeds, cards and pickers; `md` for your own picture in Settings → Profile; `lg` in the Inbox, whose rows are two lines tall.

`shortcut` on MenuItem and Tooltip only shows the keys. Bind them yourself with `useShortcut('c', fn)` or `useKeySequences({ 'g i': fn })` from `@/design-system/shortcuts`. Neither runs while a menu, picker, popover or dialog is open; a tooltip, hover card or toast leaves them on.

## Rules

Lint (`.oxlintrc.json`) already rejects palette classes, raw colors, arbitrary lengths, restyling a primitive through `className`, raw `<button>` and `<input>` outside the design system, and `dark:`, and each message names the fix. These rules are the ones it can't see:

- A layout or polish fix keeps every element and changes how they sit; taking one out (a bar, a badge, a control) is a question for Nick first, with your pick, even when he called the screen bad. TCK-118 dropped the checks bar he wanted kept.
- Not `aria-label` on a Button with visible text, use it only on icon-only buttons.
- Not a Button beside a picture to change it, use `AvatarButton`, the picture itself as the button.
- Not a hint that restates its label or says what the UI already shows ("Your gradient shows when there's no picture"), write no hint.
- Not scrolling or padding on a primitive through `className` (DialogContent, TabsPanel), put an inner `div` that scrolls; lint rejects `overflow-*` and padding there.
- Not a hand-styled `<p>` for an empty, no-match or load-error message, use `EmptyState`.
- Not an array inside `cn()`, it joins it with commas; pass each class string as its own argument. Not `to-transparent` next to a stop like `to-60%`, tailwind-merge drops one of them; a gradient already ends transparent.
- Not a hard-coded `⌘` or `Ctrl` in a key hint, use `useShortcutHint('mod+k')` and render its `text` in `Kbd`, so Windows shows Ctrl. MenuItem's and Tooltip's `shortcut` props already do this.
- Not a shortcut bound while it does nothing, pass `undefined` as `useShortcut`'s keys until it applies: Escape clears a selection only while rows are selected, so it never steals Escape from anything else.
- Exceptions: the preview page in `src/routes/_app/settings.design-system.tsx` may show any variant.

## Where things live

- Index of every primitive: `components.md` (`index-in-sync` in `.oxlintrc.json` reads it).
- `src/design-system/tokens.css` holds the tokens, semantic colors, type scale, radius and shadows.
- Color scheme preference: `src/design-system/color-scheme.tsx` (its storage key is repeated in `index.html` to avoid a flash)
- Living preview of every component in both themes: `/settings/design-system` (`src/routes/_app/settings.design-system.tsx`)
- Lint: outtrue's `all` preset (design-system and hygiene rules, IDs `outtrue/<rule>`, settings under `settings.outtrue`) in `.oxlintrc.json`, with the required parts of Menu, Dialog, Tooltip, Popover and HoverCard. Run with `pnpm lint`; `.claude/hooks/lint-edit.mjs` also lints each file Claude changes and hands errors and warnings back.

When a component, token or rule changes, update its line in this skill (this page or its topic file), on the preview page and in `complete-composition` parts in the same change.
