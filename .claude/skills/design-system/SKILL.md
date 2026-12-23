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

## Components

Check this index before building or choosing a component. Lint fails when a file in `src/design-system` has no line here.

### Actions

- Button: runs an action; `render={<Link />}` to navigate. `variant` primary, secondary, ghost, danger, tag (a label that opens a menu, reading like Badge, or a toggle like a reaction, accent while `aria-pressed`), outline (an outlined pill for a count that previews what it counts on hover, like a parent row's sub-issues); `size` xs (Badge's height, for a tag among labels in a row, like the blocking chips), sm, md, row (a property list's row, lined up with ghost Select and Combobox triggers, like Due date in the issue sidebar), lg (a page's own icon, like a document's). An `aria-label` with only an icon inside makes it a square icon button. `@/design-system/components/button`
- Menu: a list of actions from a trigger or a right-click. Parts: `Menu`, `MenuTrigger` or `MenuContextTrigger`, `MenuContent`, `MenuItem`, `MenuCheckboxItem` (a toggle that keeps the menu open with `closeOnSelect={false}`), `MenuRadioGroup` and `MenuRadioItem` (pick one value, checked at the end), `MenuSub`, `MenuSubTrigger`, `MenuSubContent` (a submenu), `MenuGroup`, `MenuGroupLabel`, `MenuSeparator`. Use Dialog for anything that needs typing or confirming, CommandPalette for app-wide search. `@/design-system/components/menu`
- CommandPalette: the ⌘K search over every action, in groups with icons and key hints. It draws its own Search button, which `className` places. Props: `groups` (each item's `onSelect` runs as the palette closes; its `value` is unique across the palette), `search` (the search text to groups the caller filters and ranks, listed after the actions in the order given and not filtered again, like issues by key, title, description or comment) and `onQueryChange` (the text as it changes, for results the caller fetches); an item's `prefix` (muted, like a key, at least an issue row's key width so titles start in one column) and `keywords` are searched too, and its `detail` is muted text after the label (on its own line below `sm`), like the words a result matched. Use Menu for actions on one thing. `@/design-system/components/command-palette`

### Overlays

- Dialog: a modal for focused work or a confirmation. Parts: `Dialog`, `DialogTrigger`, `DialogContent` (`size` sm, md, lg, or split for a nav beside its pages, edge to edge and outlined, like the preferences dialog), `DialogTitle`, `DialogDescription`, `DialogClose`. Taller than the window, it scrolls whole; to keep a long form's buttons in view, cap the form (`max-h-[calc(100dvh-6rem)]`) and scroll its fields, as New issue does. Use Menu for a quick choice of actions. `@/design-system/components/dialog`
- Popover: a small non-modal panel anchored to a trigger, for details or a short form. Parts: `Popover`, `PopoverTrigger`, `PopoverContent` (`withdrawn` while something is dragged out of it: invisible and see-through to the pointer, but still mounted), `PopoverTitle`, `PopoverDescription`, `PopoverClose`. Use Tooltip for plain text, Menu for a list of actions. `@/design-system/components/popover`
- Tooltip: a short plain-text hint on hover or focus, with an optional shortcut. Parts: `Tooltip`, `TooltipTrigger`, `TooltipContent`, `TooltipShortcut`. Nothing interactive inside: use a Popover for that. `@/design-system/components/tooltip`
- HoverCard: a card that opens while the pointer rests on its trigger or keyboard focus stays on it, for a preview of what the trigger points to, like the issue blocking another. Parts: `HoverCard`, `HoverCardTrigger` (a link: `render={<Link />}`), `HoverCardContent`. Links inside are fine (the blocking chips' card links its issue); for a form or buttons use a Popover, for one line of text a Tooltip. `@/design-system/components/hover-card`
- ImageDialog: an uploaded image shown large on the dimmed page, no panel around it (`DialogContent size="image"`, a transparent layer over the screen), with a small dock fixed at the bottom centre: its name and an "Open original" icon button. Escape or a click outside the image closes it. `images` is every image of the text the opened one is in, in order, and `index` the one that opens; with more than one, the dock starts with ‹ 3 / 12 › and keeps one width, so those buttons never move, and the arrow keys or a sideways swipe step too, stopping at the ends. With `children` (the picture as it shows in the text) it wraps them in a button that opens it, as Markdown's images do; without, `open` and `onOpenChange` drive it, as RichTextEditor does on a click or on Enter with the image selected. `@/design-system/components/image-dialog`
- Toast: a brief message after an action, with an optional undo. Call `toast(title, { description, action })`; the provider renders them. `@/design-system/components/toast`

### Forms

- Input: one line of text. Use Textarea for more than one line. `@/design-system/components/input`
- Textarea: multi-line text that grows with its content. `variant` field (boxed, forms), plain (no box, inside a Card that frames it, like the comment box) or heading (a page title that reads as plain text, with no hover background or focus ring; the issues surface wraps it in `EditableText`, which saves on blur). `mentions` (people as `{ value, label, avatarUrl?, agent? }`) makes typing @ list them, and choosing one inserts "@" and the name. `uploadImage` (stores a file, resolves to its URL) makes a pasted or dropped image insert `![name](url)`, reading "Uploading name…" until it's stored; a failed upload is taken out with a toast; hold the text's button while `uploading(text)`. Pasting text that comes with a picture of it, as from Excel, pastes the text. Use Input for one line in a form, RichTextEditor for formatted text. `@/design-system/components/textarea`
- Select: picks one option from a short fixed list. Props: `label`, `items` of `{ value, label, icon? }`, `value` or `defaultValue`, `onValueChange`; `variant` field (boxed, for forms) or ghost (plain text until hovered, for property lists). Use Combobox once the list needs search. `@/design-system/components/select`
- Combobox: picks one option from a long list, with search inside the popup, like an assignee picker. Same props as Select but for `defaultValue`, plus `placeholder`, `emptyText`, an option's muted `detail` after its label (an assignee's "Agent"), a third `variant` icon (only the chosen icon, for editing inside a list row), and a `shortcut` key per option that picks it while the search is empty. Typing highlights the first match (an exact label first), so Enter picks it, in `MultiCombobox` too. `MultiCombobox` from the same file picks any number, like labels: `value` is a list, `children` is what the trigger shows, `variant` ghost or icon (a "+" named by `triggerLabel`), `shortcut` opens it with a key, `defaultOpen` opens it as it appears (after a menu item asked for it), `anchor` opens the list beside a steady element when the trigger moves, and `onCreate` adds a "Create …" row for text no option matches. Use Select for a short fixed list. `@/design-system/components/combobox`
- RichTextEditor: formatted text stored as Markdown, edited in place. Select text for a formatting toolbar (text style, lists, bold, italic, strikethrough, code, link), type `/` for blocks (inside a table, for its rows and columns), or type Markdown shortcuts like `#` and `-`. Props: `label`, `value` (Markdown), `onCommit` (runs 3 seconds after typing stops, on blur or as the page closes, only when the person changed something; resolve `true` to show "Saved", `false` to keep the text and offer "Try again", or `{ current }`, the stored text, when it's no longer the `base` this one grew from: it merges and saves again, or asks), `draftKey` (a name like `document-4`, so a text that couldn't be stored comes back after a reload), `placeholder`, `uploadImage` (as Textarea's: the image shows at once, faded until stored, and the text around it saves meanwhile). A `value` changed by someone else merges into what's being typed; when both changed the same lines, a note asks which to keep. A click opens a link. Use Textarea for plain text. Code blocks color as you type (`code-highlight`, lowlight) and take the field's full width. `@/design-system/components/rich-text-editor`
- ChoiceList: picks one of a few lettered choices (A, B, C) in one click, each with its reason under it, like a plan's proposals; a question's answers. `items` of `{ value, label, description?, marker? }` (a marker, like a pencil for "Write your own", stands in for the letter and takes none), `value` (the choice made: a check, and the rest fade), `suggested` and `suggestedNote` (the recommended one's letter in the accent, the note after its label), `onChoose` (without it the choices read as text), `layout` rows or pills (an Inbox row; the description becomes a tooltip). Use SegmentedControl to switch a view, Select for a setting. `@/design-system/components/choice-list`
- SegmentedControl: picks one of two to five views or modes, all visible at once. Parts: `SegmentedControl`, `SegmentedControlItem`. Use Select for more options. `@/design-system/components/segmented-control`
- Switch: turns a setting on or off right away. Use Checkbox for picking items or a choice saved with a form. `@/design-system/components/switch`
- Checkbox: picks items in a list, or a yes or no in a form; `checked="indeterminate"` for a partial selection. The box is 16px but takes clicks 8px around it, so keep 8px clear on each side. Use Switch for a setting that applies at once. `@/design-system/components/checkbox`

### Navigation

- NavItem: a side nav's link to a page, selected while its page shows: `icon`, `label`, an optional muted `detail` (a project's key) and `count`, `children` for a second line under the label (a project's progress), plus the router's link props (`to`, `params`). The app sidebar and the settings sidebar are built from it. Use Tabs for pages with no URL of their own. `@/design-system/components/nav-item`
- Tabs: pages of one surface with a nav beside them, the tabs reading like NavItem rows, as in the preferences dialog. Parts: `Tabs` (`orientation="vertical"` for a side nav), `TabsList`, `TabsTab` (an icon, then the label), `TabsPanel`. Use SegmentedControl to switch a view in place, NavItem for pages with their own URL. `@/design-system/components/tabs`

### Display

- EmptyState: the message where a page's or list's content would be: nothing yet, nothing matches, or it couldn't load. A filtered table's "No one matches" sits in a table cell instead. `@/design-system/components/empty-state`

- Card: a white surface on the canvas. `variant` card (16px corners, content blocks), panel (8px, the app surface beside the sidebar) or raised (8px with a deeper shadow and a hairline outline, a block on the panel itself like a comment or a settings card); `padding` none, md, lg. `@/design-system/components/card`
- Collapsible: a section that shows and hides its content, like a group in a list. Parts: `Collapsible`, `CollapsibleTrigger` (draws its own chevron, marked `data-slot="collapsible-chevron"`, before the label), `CollapsiblePanel` (animates its height and clips overflow, so focus rings inside it draw inset with `focus-visible:-outline-offset-2`). `@/design-system/components/collapsible`
- Separator: a hairline between groups; `orientation="vertical"` in a row. `@/design-system/components/separator`
- Badge: a short label for status, priority or a tag. `tone` neutral, accent, danger, warning, success. Not clickable: use Button for that. `@/design-system/components/badge`
- Meter: a thin bar with its percentage after it, for a share of a known whole, like a project's issues done. `label` names it for screen readers, `value` is a whole percentage, `detail` says what it counts ("3 of 12 done"), read by screen readers and shown after the percentage with `showDetail`. `@/design-system/components/meter`
- Avatar: a person's picture (`src`, a URL or null), or a gradient made from their name when there's none or it fails to load (the same name always gets the same one). `agent` (a user with an MCP token) looks the same and adds "(agent)" to its name for screen readers. `size` xs (16px, an activity line, matching its status icons), sm, md (the preferences dialog), lg (32px, the Inbox rows, two lines tall). `AvatarButton` from the same file is a picture you change by clicking it (`label` names the action): it darkens on hover and carries a small +. `@/design-system/components/avatar`
- Markdown: Markdown shown read-only, styled like RichTextEditor's content, built as React elements so nothing runs as HTML; a newline is a line break. `highlight` sets texts off in the accent color, like the people a comment mentions. Images show only when uploaded to Tack (`trustedImage`); another site's image is a link to it, as in RichTextEditor. Use RichTextEditor to edit formatted text. A fenced code block is colored in its language, or a guess (`highlightedCode`), the same as in the editor. `@/design-system/components/markdown`
- PullRequestIcon: GitHub's pull request mark, colored by `state` (open green, merged indigo, closed red) or, without one, in the color around it like a Heroicon (the sidebar's Reviews), 16px; decorative, so the text beside it names the state. The Reviews sidebar entry, pull request rows and their activity use it. `@/design-system/components/pull-request-icon`
- Kbd: one key of a keyboard shortcut, hidden on touch screens (`pointer-coarse`). Take the keys from `useShortcutHint`, never a hard-coded ⌘, so Windows shows Ctrl. `@/design-system/components/kbd`

### Foundations

- provider: `DesignSystemProvider` wraps the app once. It applies the color scheme and renders toasts. `@/design-system/provider`
- color-scheme: the light, dark or system choice. `useColorScheme()` reads it, `colorScheme.set()` changes it. `@/design-system/color-scheme`
- shortcuts: `useShortcut("c", fn)` for one key, `useKeySequences({ "g i": fn })` for two-key sequences, `useShortcutHint` for the platform's key label, `altKeyName()` for Alt or Option in a sentence. `@/design-system/shortcuts`
- page-focus: where keyboard focus goes when what held it leaves the screen. `focusBeside(row, rows)`, called just before a row leaves its list, moves it to the next row's link, or the page's title once there's none; `focusPage()` moves it to the title (the `h1` in `main`, which takes `tabIndex={-1}`); `focusTitleNext()` before a navigation selects the next page's editable title instead. The shell calls `focusNewPage()` after every page change. `@/design-system/page-focus`
- announce: `announce(text)` has a screen reader say what an action did when nothing on screen does, like "Comment posted"; a toast is read out by itself, so never both. `@/design-system/announce`
- styles: class strings that raised surfaces (`raisedSurface`: popups, dialogs, the command palette, ImageDialog's dock), popups, popup items, field triggers and nav rows (`navRow`: NavItem and TabsTab) share. Use them only inside primitives. `@/design-system/styles`
- day: days written YYYY-MM-DD with no time zone, like a due date. `today()` on this device's calendar, `fromToday(n)`, `dayLabel(day)` ("Dec 31", with the year when it isn't this one), `typedDay(day)` (a date field's value, its two-digit year read as 20xx, or null while the year is half typed). `@/design-system/day`
- search-text: what search reads in a text. `searchableText(markdown)` is its words, read once and kept; `holds(text, query)` finds the query in any case; `excerpt(text, query)` is the words from just before the first match, for a result's detail. `@/design-system/search-text`
- time-ago: `timeAgo(iso)` says how long ago a time was: "just now", "2m ago", "yesterday". `@/design-system/time-ago`
- markdown: `parseMarkdown(text)` reads Markdown into Tiptap JSON with no editor, the way RichTextEditor and Markdown do, and shows what they have no block for (HTML tags, footnotes) as text; `markdownText(text)` is its words on one line, for previews. `trustedImage(src)` says whether an image shows as a picture, `safeHref(href)` whether a link is one, `linkAddress(typed)` where typed words lead, `pastedImages(clipboard)` a paste's pictures unless it has words too. `@/design-system/markdown`
- write-markdown: `writeMarkdown(doc, source)` writes a Tiptap document as Markdown, each passage still as in `source` in its own words. RichTextEditor saves with it. `@/design-system/write-markdown`
- rich-text-nodes: `richTextNodes`, every block and mark formatted text can hold, as Tiptap extensions; a new one also needs reading in markdown, writing in write-markdown and showing in Markdown. `@/design-system/rich-text-nodes`
- merge-text: `mergeText(base, mine, theirs)` puts two people's edits of one text together line by line, or answers undefined when both changed the same lines; `changes(from, to)` is what turns one list into another. `@/design-system/merge-text`
- text-sync: `createTextSync(value, editing, key)` decides when an edited text is saved, retried, merged (also when the save is refused because the stored text had changed) or kept as a draft. Only RichTextEditor uses it. `@/design-system/text-sync`
- kept-drafts: text typed and not stored yet, in this tab's sessionStorage: `writeDraft(key, draft)`, `readDraft(key)` and `clearDraft(key)`. They survive a reload and signing in again; signing out, or someone else signing in on the tab, drops them all (`src/data/session.ts`). `@/design-system/kept-drafts`
- fit-text: holds a field to a limit the Worker counts in code points, unlike `maxLength`: `fitField(field, before, max)` in an `onChange` cuts what was typed to the room left, in the field too; `fitText` is the same on plain text. `@/design-system/fit-text`
- uploading: images on their way into plain text. `uploading(text)` says whether one in it is still uploading, so the text can't be stored yet; the rest is Textarea's. `@/design-system/uploading`
- code-highlight: `lowlight` (highlight.js's common languages) and `highlightedCode(code, language)`, a code block's text as colored React spans, guessing the language when none is given. RichTextEditor's code blocks and Markdown's share it, colored by the `--color-code-*` tokens (Pierre's light and dark themes). `@/design-system/code-highlight`
- cn: joins class names with tailwind-merge, so the last class for a property wins. `@/design-system/cn`
- tiptap-adapter: `tiptapAdapter(editor)` connects a Tiptap editor to ui-sdk's TriggerMenu. Only RichTextEditor uses it. `@/design-system/tiptap-adapter`
- placed: the `Placed<T>` props type every primitive uses, with `className` as a plain string. `@/design-system/placed`

## Conventions

- Single-part primitives are `export default function Button`. Composable ones export named parts from one file.
- Every look a primitive allows is a prop with a closed union: `variant`, `size` or `tone`, typed `keyof typeof variants` from the map in the file. A new look is a new key in that map.
- Props types use `Placed<T>` from `src/design-system/placed.ts`: native props, `className` as a plain string.
- `className` on a primitive only places it: margin, width, height, position, flex or grid placement, and `flex`/`gap` to arrange children. Primitives set no width; the caller does (`className="w-64"`).
- Classes join with `cn()` from `src/design-system/cn.ts`. It runs tailwind-merge, so a caller's class wins over the primitive's for the same property. A new custom scale in `tokens.css` (like `--ease-spring`) gets registered there too.
- Style ui-sdk state with its data attributes: `data-highlighted:`, `data-disabled:`, `data-starting-style:`, `aria-pressed:`.
- Icons are Heroicons 16px solid (`@heroicons/react/16/solid`), passed as children with `aria-hidden="true"`. The parent primitive sizes them. Text beside an icon in a Button goes in a `<span>`. An icon Heroicons lacks, like an issue status, is a small inline SVG with `currentColor`; a mark cut out of a colored fill (the check in Done, the "!" in Urgent) strokes with `var(--color-knob)`, white in both themes.
- Triggers render as our Button: `<MenuTrigger render={<Button />}>Actions</MenuTrigger>`.
- Look: white surfaces on a light gray canvas, no CSS borders. Edges come from the shadow scale, a hairline ring plus a soft drop: `shadow-sm` on controls and cards, `shadow-md` on floating bars (the selection bar) and on `Card variant="raised"` (comments: `bg-raised` too, since `shadow-sm` vanishes on the white panel and any shadow vanishes in dark), `shadow-lg` on popups and dialogs, `shadow-xs` for a ring only. Popups, dialogs and the command palette also take `ring-1 ring-edge-control` (in `raisedSurface`, which `popup` and `popupWithEnter` build on): in dark a popup over a raised card is the card's own color and its shadow is black on black.
- Raw tokens are Radix Colors (`--gray-*`, `--gray-a*`, `--blue-*`, `--red-*`, `--orange-*`, `--grass-*`, plus step-9 solids `--amber-9`, `--indigo-9`, `--purple-9`), each holding a light and a dark value via `light-dark()`; some light text steps (`--gray-11`, `--blue-11`, `--orange-11`) are darker than Radix's, to pass 4.5:1 on a badge in a selected row, and some `--syntax-*` steps are shifted from Pierre's themes to pass it on a code block. Components never use them. They use the semantic Tailwind colors: surfaces `bg-canvas` (app shell), `bg-panel` (content, cards), `bg-raised` (popups), `bg-control` and `bg-control-hover` (buttons, inputs), `bg-sunken` (tracks, keys, badges), `bg-hover`, `bg-selected`, `bg-inverted` (tooltips), `bg-overlay` (behind dialogs), `bg-accent` and `bg-danger` with their `-hover`, `bg-{accent,danger,warning,success}-subtle` (alpha steps, so they tint whatever surface they sit on), `bg-knob`, `bg-thumb` (the segmented control's selected thumb, lighter than its sunken track in both themes); text `text-fg`, `text-fg-muted`, `text-fg-subtle` (icons only, too faint for text), `text-fg-{accent,danger,warning,success}`, `text-fg-on-accent`, `text-fg-inverted` and `text-fg-inverted-muted`; lines `border-edge`, `ring-edge-control` (the outline of a control or popup, a step softer than `edge-strong`), `edge-strong` (lines like the activity timeline, the switch track, the checkbox ring), `outline-ring`.
- Issue colors are cues beside text, never text: `text-status-started` (amber, in progress), `text-status-review` (green, in review) and `text-status-done` (indigo) on status icons, with backlog, todo and canceled in grays. The same three wash the start of their group band in `issue-list.tsx` (`from-status-*/8` fading out by 60%); `bg-label-{red,orange,green,blue,purple,gray}` for label dots, `text-doc-{blue,purple,green,orange,red}` for a document's icon (gray is `text-fg-muted`). A label's color is picked by `useLabelColor()` in `src/components/issues/options.tsx` and rendered by `IssueLabel`.
- `bg-accent` is a deeper blue than the bright Radix blue so white text on it passes 4.5:1. The bright blue is only `outline-ring`.
- Text fields take `text-touch sm:text-base`, not `text-base` alone: under 16px iOS zooms the page into the field. `text-touch` is registered in `cn.ts` so tailwind-merge reads it as a size. Input, Textarea's field variant and Combobox's search already do this.
- Text fields (Input, Textarea's field variant), Select and Combobox's field trigger (`fieldTrigger`) and Button's secondary variant take `ring-1 ring-edge-control` over `shadow-sm`: `bg-control` is the white card's own color in light, and a hairline alone measured 1.14:1, so they disappeared. In dark `bg-control` sits a step above `bg-raised`. A settings form lays them out with `Row` and `Section` from `src/routes/_app/-settings-parts.tsx`, as the preferences dialog does: rows on a raised Card, the name and hint on the left (with an `icon`, like an agent's avatar, beside both, so the hint starts under the name), the field on the right, stacking below `sm`. A settings list (Members, Labels) is `SettingsTable` from the same file. A lone `Section` under a page's own title takes no `title`, so the heading isn't said twice.
- Popups and dialogs take `whitespace-normal` for the same reason as `text-start` below: a delete dialog in a `whitespace-nowrap` table row ran a long name past its edge. A popup that can be taller than the room beside its trigger takes `popupScroll`, which caps it at `--available-height`; Combobox caps itself and scrolls only its list.
- Radius is a closed scale: `rounded-sm` keys and checkboxes, `rounded-md` badges, `xs` tag buttons, popup items, list rows and ghost or icon triggers, `rounded-lg` buttons and fields, `rounded-xl` popups, `rounded-2xl` dialogs and the command palette, `rounded-3xl` cards, `rounded-full` avatars, switches.
- Popups, popup items and field triggers share the class strings in `src/design-system/styles.ts`. A new popup primitive uses them instead of copying them. They set icons to `text-fg-muted` through `[:where(&)_svg]:`, which adds no specificity, so an icon's own color class still wins. Popups, dialogs and tooltips also take `text-start`: they inherit `text-align` from where they sit in the DOM, even in the top layer, so a row menu's dialog in a `text-right` table cell would read right-aligned.
- Pickers (Select, Combobox, CommandPalette) take `items` or `groups` as data, not parts. Select and Combobox come in three `variant`s by where they sit: `field` (boxed, forms), `ghost` (plain text until hovered, the issue properties sidebar) and, Combobox only, `icon` (only the chosen icon, editing in place inside a list row). An option's `shortcut` key picks it while the search is empty: status 1–6, priority 0–4 in `options.tsx`. CommandPalette's `search(query)` returns extra groups listed after the actions, filtered and ranked by the caller, which the palette shows as they are: `_app.tsx` builds issue results with `searchIssues` (`src/components/issues/search-issues.ts`) and document results with `searchDocuments` (`src/components/documents/search-documents.ts`), and hands them to `AppPalette`, which holds no issue or document parts.
- A person's picture is `Avatar` with `name` and `src` (`avatarUrl` from `usePeople()`); it falls back to its name's gradient. A feed that holds only a user id uses `PersonAvatar` in `src/components/issues`. Sizes: `xs` on an activity line, where the other events show 16px icons; `sm` everywhere else in rows, feeds, cards and pickers; `md` for your own picture in the preferences dialog; `lg` in the Inbox, whose rows are two lines tall.
- Settings come in two kinds, as in Linear. A workspace setting is a full page, `src/routes/_app/settings.<name>.tsx`, with an entry in `src/components/shell/destinations.tsx`, which the settings sidebar (`settings-nav.tsx`, in the app sidebar's place on those pages), ⌘K and the `G` shortcuts read. A setting that is only yours is a page of the preferences dialog (`src/routes/_app/-preferences-dialog.tsx`): an entry in its `groups`, shown in `Tabs`, saved at once or with its Section's button.
- A sidebar row (`NavItem`) is a muted 16px icon, the label in `text-fg`, then an optional `detail` (a project's key) in `text-sm text-fg-muted` and a count at the end, so every label starts in one column; a second line (a project's `Meter`) starts under the label.
- A row or header sizes by its own width, not the window's, since the sidebar and the Inbox split change it: `PageHeader` and the issue and pull request lists are `@container`s, and what's inside uses `@max-2xl:` and the like (Tailwind's order; `max-@2xl:` makes no class).
- In a narrow header a button's text goes `@max-2xl:sr-only` and the icon stays: the List/Board switch and "New issue" in `view-controls.tsx`.
- Text edited in place reads as plain text, with no hover background or focus ring (the caret shows focus): a title is `EditableText` (Textarea's `heading` variant), formatted text is `RichTextEditor` (Markdown). Both save on blur and on Ctrl/Cmd+S, and Escape reverts the title; RichTextEditor also saves 3 seconds after typing stops and says "Saved". A comment box is Textarea's `plain` variant inside a raised Card, posted with Ctrl/Cmd+Enter, with `mentions` for its @ list, and its posted text renders with `Markdown`, which looks like RichTextEditor's content; Escape handlers on it skip while the list is open (`data-open` on the textarea). A thread is one raised Card: the comment, each reply after a `Separator`, then the reply box. Every field where people write Markdown (description, document, comment, reply, the new-issue description) takes `uploadImage` from `src/data/uploads.ts`, so pasting or dropping an image works the same everywhere. A toggle that reads as a label, like a reaction, is Button's `tag` variant with `aria-pressed`, accent when on.
- Motion, by how often a thing is seen:
  - Menus, pickers and the command palette open instantly and fade out over 150ms (`popup` in `styles.ts`). Popovers and dialogs also animate in (`popupWithEnter`, Dialog's 350ms), and exit faster than they enter.
  - Hovers, rows and keystrokes change instantly or within 150ms, on color only.
  - Buttons scale to 0.96 on press (`motion-safe:not-data-disabled:active:scale-96`), so not with reduced motion on, where the hover color is the feedback. A button that opens a menu, like Filter, doesn't: the menu opens on press and takes focus, which ends `:active`, and that's kept, because ui-sdk re-measures the trigger every frame, so a scaling trigger drags its menu with it. The menu appearing is the press feedback.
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

// A nav beside its pages, as in the preferences dialog (Dialog size="split").
<Tabs defaultValue="profile" orientation="vertical" className="flex min-h-0 flex-1 flex-col sm:flex-row">
  <TabsList aria-label="Preferences" className="sm:w-56">
    <TabsTab value="profile">
      <UserIcon aria-hidden="true" />
      <span>Profile</span>
    </TabsTab>
    <TabsTab value="appearance">
      <SwatchIcon aria-hidden="true" />
      <span>Appearance</span>
    </TabsTab>
  </TabsList>
  <TabsPanel value="profile" className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto p-8">{/* the page */}</div>
  </TabsPanel>
  <TabsPanel value="appearance" className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto p-8">{/* the page */}</div>
  </TabsPanel>
</Tabs>
```

`shortcut` on MenuItem and Tooltip only shows the keys. Bind them yourself with `useShortcut('c', fn)` or `useKeySequences({ 'g i': fn })` from `@/design-system/shortcuts`. Neither runs while a menu, picker, popover or dialog is open; a tooltip, hover card or toast leaves them on.

A selected row takes `data-selected:bg-selected`. A control that appears on hover (the row checkbox) sits in a wrapper `span` with `opacity-0 group-hover/row:opacity-100 focus-within:opacity-100`, the row carrying `group/row`: opacity on the primitive itself would restyle it.

A page that a copied link points into (`#comment-<id>`) scrolls the target to the middle and flashes it: the target's wrapper has `outline-2 outline-offset-2 outline-transparent transition-[outline-color] duration-1000 data-highlighted:outline-accent data-highlighted:duration-150`, and the page sets `data-highlighted` for 1.2s. See `issue-activity.tsx`.

A list row with controls inside is not a link: the row is `IssueMenu`'s `MenuContextTrigger` (a `div` that opens the right-click menu), the title is the `Link`, stretched over the row with `after:absolute after:inset-x-0 after:-inset-y-px`, and each control sits above it with `className="relative z-10"`. See `src/components/issues/issue-row.tsx` and `issue-menu.tsx`.

Dragging is native pointer events, no library: `pointerdown` on the item, then `pointermove`, `pointerup` and a capturing Escape listener on `window`, so a fast move or a release outside still counts. A press that moves under 4px stays a click, and the click that follows a drop is swallowed. A finger scrolls, and a long press opens the item's menu, which holds the same changes; moving the held finger drags and closes the menu (`IssueMenu`), with scrolling held off by a non-passive `touchmove` listener, since `touch-action` can't change mid-gesture. A drop target names itself with a data attribute (`data-column`, `data-group`, or a row's `data-issue`), found with `elementFromPoint(...).closest()`. A pointer resting near a scroller's edge scrolls it every frame, faster toward the edge (`edge-scroll.ts`): the board sideways, the list and each column down. While dragging, a hint by the pointer says what the drop will do, and Alt pressed or let go mid-drag changes the target. `usePointerDrag` in `src/components/issues/use-pointer-drag.ts` does all of this; see the board (`issue-board.tsx`) and the list (`list-drag.tsx`).

An issue group band folds on one click of its chevron, or a double-click anywhere else on the band, so a stray click on the label does nothing. Keyboard Enter and Space on the trigger always fold. See `onOpenChange` in `src/components/issues/issue-list.tsx`.

A menu with a search at its top (the Filter menu in `src/components/issues/view-controls.tsx`) catches keys on its content in the capture phase (`keepTypingInSearch`): keys typed in the field stay there, except the arrows, Tab and Escape, and a letter typed on an item goes to the field instead of ui-sdk's typeahead. The field takes focus a frame after the menu opens, except by touch. Below `sm` there's no room beside the menu, so its submenus open below their item (`side="bottom"`). ui-sdk says a menu shouldn't hold a text field, so a ui-sdk update that changes menu key handling can break typing or the arrow keys there: check it after upgrading.

## Rules

Lint (`.oxlintrc.json`) already rejects palette classes, raw colors, arbitrary lengths, restyling a primitive through `className`, raw `<button>` and `<input>` outside the design system, and `dark:`, and each message names the fix. These rules are the ones it can't see:

- A layout or polish fix keeps every element and changes how they sit; taking one out (a bar, a badge, a control) is a question for Nick first, with your pick, even when he called the screen bad. TCK-118 dropped the checks bar he wanted kept.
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
- Not a Button beside a picture to change it, use `AvatarButton`, the picture itself as the button.
- Not a hint that restates its label or says what the UI already shows ("Your gradient shows when there's no picture"), write no hint.
- Not scrolling or padding on a primitive through `className` (DialogContent, TabsPanel), put an inner `div` that scrolls; lint rejects `overflow-*` and padding there.
- Not a hand-styled link or tab in a side nav, use `NavItem` (a page) or `TabsTab` (a panel); a new primitive with that look uses `navRow` from `styles.ts`.
- Not a hand-styled `<p>` for an empty, no-match or load-error message, use `EmptyState`.
- Not a drag-only action, give it a menu or keyboard route too, and let Escape cancel the drag.
- Not an array inside `cn()`, it joins it with commas; pass each class string as its own argument. Not `to-transparent` next to a stop like `to-60%`, tailwind-merge drops one of them; a gradient already ends transparent.
- Not a hard-coded `⌘` or `Ctrl` in a key hint, use `useShortcutHint('mod+k')` and render its `text` in `Kbd`, so Windows shows Ctrl. MenuItem's and Tooltip's `shortcut` props already do this.
- Not a `title` attribute for hover details (a full date, "Edited …"), use Tooltip with the element as its trigger and `type="label"`: `<Tooltip type="label"><TooltipTrigger render={<time dateTime={iso} />}>`. It stays out of the Tab order, and the tooltip names it: a `<time>` or `<span>` takes no name from its text, so a describing tooltip leaves it unnamed and ui-sdk warns.
- Not `disabled` on a Tooltip's trigger, add `focusableWhenDisabled` to the Button: a natively disabled button leaves the Tab order, so keyboard users never see its tooltip (the issue stepper at the first or last issue).
- Not a Tooltip for a preview with structure (a title, then status, project and priority), use HoverCard with the thing it previews as its link trigger: Tooltip is one line of plain text on an inverted background. See `blocking-chips.tsx`, which also shows the other half: several issues list in a Menu on click, with a Tooltip giving the count.
- Not a `DialogTrigger` inside a menu item, keep a `confirming` state that the item's `onSelect` sets, and render `<Dialog open={confirming} onOpenChange={setConfirming}>` beside the Menu. The menu closes first, and the dialog outlives it.
- Not a shortcut bound while it does nothing, pass `undefined` as `useShortcut`'s keys until it applies: Escape clears a selection only while rows are selected, so it never steals Escape from anything else.
- Exceptions: the preview page in `src/routes/_app/settings.design-system.tsx` may show any variant.

## Where things live

- Index of every primitive: Components above (`index-in-sync` in `.oxlintrc.json` reads it).
- `src/design-system/tokens.css` holds the tokens, semantic colors, type scale, radius and shadows.
- Color scheme preference: `src/design-system/color-scheme.tsx` (its storage key is repeated in `index.html` to avoid a flash)
- Living preview of every component in both themes: `/settings/design-system` (`src/routes/_app/settings.design-system.tsx`)
- Lint: outtrue's `all` preset (design-system and hygiene rules, IDs `outtrue/<rule>`, settings under `settings.outtrue`) in `.oxlintrc.json`, with the required parts of Menu, Dialog, Tooltip and Popover. Run with `pnpm lint`; `.claude/hooks/lint-edit.mjs` also lints each file Claude changes and hands errors and warnings back.

When a component, token or rule changes, update its line here, on the preview page and in `complete-composition` parts in the same change.
