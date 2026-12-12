/*
This oracle owns what a document's icon looks like: the drawing and the color
`DocumentIcon` renders for every icon name and color the Worker stores, and the
color swatches the icon picker offers. It owns
`src/components/documents/document-icon.tsx#DocumentIcon`, the list it reads,
`src/components/documents/document-icons.ts#documentIcons`, and the swatches,
`src/components/documents/document-icons.ts#documentColors`.

```tsx
<DocumentIcon document={{ icon: 'rocket-launch', color: 'blue' }} /> // → the rocket, in text-doc-blue
<DocumentIcon document={{ icon: 'not-a-known-icon', color: null }} /> // → the plain page, in gray (text-fg-muted)
<DocumentIcon document={{ icon: 'constructor', color: null }} /> // → the plain page, not a crash
documentColors // → Gray, Blue, Purple, Green, Orange, Red: one swatch per color, each in its class
```

Why would one icon name break every page that shows the document? Were the list a
plain object, it would answer to `constructor` like every object, so a lookup by
bracket would find the global `Object` function for it and React would throw.
The Worker accepts `constructor` as an icon name, so one PATCH would take down
the document list, the document's page and every issue that links it.

Two parts decide what is drawn. The list: the icon names the app offers, each
with its Heroicon, held in this file as it stood on 2026-12-11; a name stored in
`documents.icon` keeps its icon, so renaming or removing one must be a decision
that updates this copy. The color: a document's color draws its icon in that
color's class, and no color draws it gray.

For every icon name the Worker accepts, and for no icon, `DocumentIcon` renders
the list's icon for a name on the list and the plain page for any other, and
never throws. For every color the Worker accepts, and for none, it draws in
that color's class, gray for none. For every color a document can have, no
color first and then the Worker's colors in their order, the picker offers
exactly one swatch, labelled with the color's name capitalized ("Gray" for
none), the name a screen reader reads for its button, and drawn in that color's
class (decision by Nick (GitHub Reuzehagel), 2026-12-11). The sources are the comments on
`DocumentIcon` ("A document's own icon in its own color. An icon name this list
doesn't know shows as the plain page") and on `documentIcons` ("Renaming a key
orphans documents that use it"), `worker/document-input.ts` ("one it doesn't
know shows as the plain page. null is the plain page", "null is gray"),
`src/design-system/tokens.css` ("Document icons, in the color a person picks
for them. Gray is text-fg-muted"), `docs/app.md` ("an unknown name shows the
plain page"), and a decision by Nick (GitHub Reuzehagel), 2026-12-11: a document's
icon is drawn in its own color, gray when it has none; every icon name the app
offers keeps its icon, held as a copy here.

The model reads the history and the copy here, and renders the expected
Heroicon on its own. A history is an icon name (from the list, of the accepted
shape and maybe unknown, one every object answers to, or none) and a color. The
driver imports `DocumentIcon` itself, so a list that fails to build is an
observed failure, renders it to static markup, and records the drawing (the
svg's path elements) and its color classes, or the error. The check compares
both exactly.

Limits. Names outside the Worker's shape are not generated; the Worker refuses
them (`worker/document-input.oracle.test.ts`). Only the color classes of the
svg's class list are compared; the rest is layout.
*/
import {
  AcademicCapIcon,
  BeakerIcon,
  BoltIcon,
  BookOpenIcon,
  BookmarkIcon,
  BriefcaseIcon,
  BugAntIcon,
  CalendarIcon,
  CameraIcon,
  ChartBarIcon,
  ChatBubbleLeftRightIcon,
  CheckCircleIcon,
  ClipboardIcon,
  CloudIcon,
  CodeBracketIcon,
  Cog6ToothIcon,
  CommandLineIcon,
  CubeIcon,
  CurrencyDollarIcon,
  DocumentTextIcon,
  EnvelopeIcon,
  FilmIcon,
  FireIcon,
  FlagIcon,
  GiftIcon,
  GlobeAltIcon,
  HeartIcon,
  HomeIcon,
  InboxIcon,
  KeyIcon,
  LightBulbIcon,
  LinkIcon,
  LockClosedIcon,
  MapIcon,
  MapPinIcon,
  MegaphoneIcon,
  MoonIcon,
  MusicalNoteIcon,
  NewspaperIcon,
  PaintBrushIcon,
  PencilIcon,
  PhotoIcon,
  PuzzlePieceIcon,
  RocketLaunchIcon,
  ScaleIcon,
  ServerIcon,
  ShieldCheckIcon,
  ShoppingCartIcon,
  SparklesIcon,
  Squares2X2Icon,
  StarIcon,
  SunIcon,
  TagIcon,
  TrophyIcon,
  TruckIcon,
  UserGroupIcon,
  WrenchIcon,
} from '@heroicons/react/16/solid'
import { differs, oracleProperty, pass, type Observation, type Verdict } from '@tanstack/oracles'
import fc from 'fast-check'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// The list as of 2026-12-11 (Nick's decision: a name the app offers keeps its icon). Change it only on purpose.
const LIST = new Map<string, ComponentType>([
  ['document', DocumentTextIcon],
  ['book', BookOpenIcon],
  ['bookmark', BookmarkIcon],
  ['newspaper', NewspaperIcon],
  ['pencil', PencilIcon],
  ['clipboard', ClipboardIcon],
  ['inbox', InboxIcon],
  ['envelope', EnvelopeIcon],
  ['chat', ChatBubbleLeftRightIcon],
  ['megaphone', MegaphoneIcon],
  ['calendar', CalendarIcon],
  ['check-circle', CheckCircleIcon],
  ['flag', FlagIcon],
  ['star', StarIcon],
  ['sparkles', SparklesIcon],
  ['light-bulb', LightBulbIcon],
  ['rocket-launch', RocketLaunchIcon],
  ['bolt', BoltIcon],
  ['fire', FireIcon],
  ['trophy', TrophyIcon],
  ['heart', HeartIcon],
  ['gift', GiftIcon],
  ['chart-bar', ChartBarIcon],
  ['currency-dollar', CurrencyDollarIcon],
  ['scale', ScaleIcon],
  ['briefcase', BriefcaseIcon],
  ['shopping-cart', ShoppingCartIcon],
  ['truck', TruckIcon],
  ['user-group', UserGroupIcon],
  ['academic-cap', AcademicCapIcon],
  ['code-bracket', CodeBracketIcon],
  ['command-line', CommandLineIcon],
  ['server', ServerIcon],
  ['cloud', CloudIcon],
  ['bug', BugAntIcon],
  ['beaker', BeakerIcon],
  ['cog', Cog6ToothIcon],
  ['wrench', WrenchIcon],
  ['key', KeyIcon],
  ['lock', LockClosedIcon],
  ['shield', ShieldCheckIcon],
  ['link', LinkIcon],
  ['cube', CubeIcon],
  ['puzzle', PuzzlePieceIcon],
  ['squares', Squares2X2Icon],
  ['paint-brush', PaintBrushIcon],
  ['photo', PhotoIcon],
  ['camera', CameraIcon],
  ['film', FilmIcon],
  ['musical-note', MusicalNoteIcon],
  ['tag', TagIcon],
  ['home', HomeIcon],
  ['globe', GlobeAltIcon],
  ['map', MapIcon],
  ['map-pin', MapPinIcon],
  ['sun', SunIcon],
  ['moon', MoonIcon],
])
// From src/design-system/tokens.css: each color's class, gray (text-fg-muted) for none.
type Color = 'blue' | 'purple' | 'green' | 'orange' | 'red' | null
const COLOR_CLASS = new Map<Color, string>([
  [null, 'text-fg-muted'],
  ['blue', 'text-doc-blue'],
  ['purple', 'text-doc-purple'],
  ['green', 'text-doc-green'],
  ['orange', 'text-doc-orange'],
  ['red', 'text-doc-red'],
])

type History = { icon: string | null; color: Color }
type Expected = { drawing: string; colors: string[]; offered: string[]; states: string[] }

const listed = [...LIST.keys()]
// Every name a plain object answers to that fits the Worker's icon shape.
const prototypeNames = Object.getOwnPropertyNames(Object.prototype).filter((name) => /^[a-z0-9-]{1,40}$/.test(name))
const arbitrary: fc.Arbitrary<History> = fc.record({
  icon: fc.oneof(
    { arbitrary: fc.constantFrom(...listed), weight: 6 },
    { arbitrary: fc.constantFrom(...prototypeNames, 'not-a-known-icon', '-', '0', 'x'.repeat(40)), weight: 2 },
    { arbitrary: fc.stringMatching(/^[a-z0-9-]{1,12}$/), weight: 2 },
    { arbitrary: fc.constant(null), weight: 1 },
  ),
  color: fc.constantFrom(...COLOR_CLASS.keys()),
})

// The svg's drawing: its path elements (React writes them as <path …></path>), without the svg's own attributes.
const drawing = (markup: string) => (markup.match(/<path\b[^>]*>/g) ?? []).join('')
// The color classes on the svg: its text-* utilities.
const colorClasses = (markup: string) => (/<svg[^>]*\bclass="([^"]*)"/.exec(markup)?.[1] ?? '').split(' ').filter((name) => name.startsWith('text-'))
const plainPage = drawing(renderToStaticMarkup(createElement(DocumentTextIcon)))

// The model: the copy's icon for a listed name, the plain page otherwise; the color's class.
function model(history: History): Expected {
  const icon = history.icon === null ? undefined : LIST.get(history.icon)
  const states = [history.icon === null ? 'no-icon' : icon ? 'listed' : 'unlisted', history.color === null ? 'gray' : 'colored']
  if (history.icon !== null && prototypeNames.includes(history.icon)) states.push('prototype-name')
  return {
    drawing: icon ? drawing(renderToStaticMarkup(createElement(icon))) : plainPage,
    colors: [COLOR_CLASS.get(history.color)!],
    offered: [...LIST.keys()].sort(),
    states,
  }
}

async function driver(history: History, observe: (checkpoint: string, value: unknown) => void) {
  try {
    const { default: DocumentIcon } = await import('./document-icon')
    const { documentIcons } = await import('./document-icons')
    observe('offered', Object.keys(documentIcons).sort())
    const markup = renderToStaticMarkup(createElement(DocumentIcon, { document: { icon: history.icon, color: history.color } }))
    observe('drawing', drawing(markup))
    observe('colors', colorClasses(markup))
  } catch (error) {
    observe('drawing', { threw: String(error) })
  }
}

const LAW = 'icon by name'
const COLOR_LAW = 'icon in its color'
const observed = (observations: ReadonlyArray<Observation>, checkpoint: string) =>
  observations.find((observation) => observation.checkpoint === checkpoint)?.value
const withValue = (trace: ReadonlyArray<Observation>, checkpoint: string, value: unknown) =>
  trace.map((observation) => (observation.checkpoint === checkpoint ? { ...observation, value } : observation))

const histories = {
  arbitrary,
  runs: 300,
  fixedSeeds: [20261211],
  states: ['listed', 'unlisted', 'prototype-name', 'no-icon', 'gray', 'colored'],
  // Every listed name once, so removing or renaming any of them is seen; then the edges.
  constructed: [
    ...listed.map((icon, i) => ({
      name: `listed: ${icon}`,
      enters: ['listed', i % 6 === 0 ? 'gray' : 'colored'],
      build: (): History => ({ icon, color: [...COLOR_CLASS.keys()][i % 6]! }),
    })),
    { name: 'an unknown name', enters: ['unlisted', 'gray'], build: (): History => ({ icon: 'not-a-known-icon', color: null }) },
    { name: 'constructor', enters: ['unlisted', 'prototype-name', 'gray'], build: (): History => ({ icon: 'constructor', color: null }) },
    { name: 'no icon, red', enters: ['no-icon', 'colored'], build: (): History => ({ icon: null, color: 'red' }) },
  ],
}

oracleProperty({
  id: 'document-icon/by-name',
  owns: ['src/components/documents/document-icon.tsx#DocumentIcon', 'src/components/documents/document-icons.ts#documentIcons'],
  law: {
    statement:
      'For every icon name the Worker accepts, and for no icon, DocumentIcon renders the icon the app’s list gives that name and the plain page for any other name, and never throws; the list offers exactly the names held here as of 2026-12-11.',
    authority:
      "src/components/documents/document-icon.tsx comment ('An icon name this list doesn't know shows as the plain page'); src/components/documents/document-icons.ts ('Renaming a key orphans documents that use it'); worker/document-input.ts ('one it doesn't know shows as the plain page. null is the plain page'); docs/app.md ('an unknown name shows the plain page'); Decision by Nick (GitHub Reuzehagel), 2026-12-11: every icon name the app offers keeps its icon, held as a copy in this oracle",
    limits: 'Only names of the Worker’s shape are generated. Adding an icon to the app needs the copy here updated too.',
  },
  histories,
  model,
  reached: (_history, _trace, expected) => expected.states,
  driver,
  check: (_history, observations, expected): Verdict =>
    differs('drawing', LAW, observed(observations, 'drawing'), expected.drawing) ??
    differs('offered', LAW, observed(observations, 'offered'), expected.offered) ??
    pass,
  calibrations: [
    {
      name: 'unknown name crashes',
      law: LAW,
      history: { constructed: 'constructor' },
      corrupt: (trace) => withValue(trace, 'drawing', { threw: 'Error: Objects are not valid as a React child' }),
    },
    {
      name: 'listed icon shown as the plain page',
      law: LAW,
      history: { constructed: 'listed: book' },
      corrupt: (trace) => withValue(trace, 'drawing', plainPage),
    },
    {
      name: 'the plain page dropped from the list',
      law: LAW,
      history: { constructed: 'listed: book' },
      corrupt: (trace) => withValue(trace, 'offered', listed.filter((name) => name !== 'document').sort()),
    },
  ],
})

oracleProperty({
  id: 'document-icon/color',
  owns: ['src/components/documents/document-icon.tsx#DocumentIcon'],
  law: {
    statement:
      'For every color the Worker accepts, and for none, DocumentIcon draws the icon in that color’s class, and in gray (text-fg-muted) for none.',
    authority:
      "src/components/documents/document-icon.tsx comment ('A document's own icon in its own color'); src/design-system/tokens.css ('Document icons, in the color a person picks for them. Gray is text-fg-muted'); worker/document-input.ts ('null is gray'); Decision by Nick (GitHub Reuzehagel), 2026-12-11: a document's icon is drawn in its own color, gray when it has none",
    limits: 'Only the text-* classes on the svg are compared.',
  },
  histories,
  model,
  reached: (_history, _trace, expected) => expected.states,
  driver,
  check: (_history, observations, expected): Verdict => differs('colors', COLOR_LAW, observed(observations, 'colors'), expected.colors) ?? pass,
  calibrations: [
    {
      name: 'blue drawn gray',
      law: COLOR_LAW,
      history: { constructed: 'listed: book' },
      corrupt: (trace) => withValue(trace, 'colors', ['text-fg-muted']),
    },
    { name: 'no color class', law: COLOR_LAW, history: { constructed: 'no icon, red' }, corrupt: (trace) => withValue(trace, 'colors', []) },
  ],
})

// The picker's swatches: no color first, then the copy's colors in the Worker's order, each named with a capital
// letter (Gray for none) and drawn in its class. The labels are the swatch buttons' names for screen readers.
const PICKER_LAW = 'a swatch per color'
const capitalized = (color: Color) => (color === null ? 'Gray' : color[0]!.toUpperCase() + color.slice(1))
const swatches = [...COLOR_CLASS].map(([value, className]) => ({ value, label: capitalized(value), className }))

oracleProperty({
  id: 'document-icon/color-picker',
  owns: ['src/components/documents/document-icons.ts#documentColors'],
  law: {
    statement:
      'For every color a document can have, no color first and then the Worker’s colors in their order, the picker offers exactly one swatch, labelled with the color’s name capitalized (Gray for none) and drawn in that color’s class.',
    authority:
      'Decision by Nick (GitHub Reuzehagel), 2026-12-11: one swatch per color, no color first then the Worker’s order, each labelled with its color’s name capitalized and Gray for none',
    limits: 'The list is the same for every history; the histories only vary what else the file renders.',
  },
  histories,
  model: (history) => ({ swatches, states: model(history).states }),
  reached: (_history, _trace, expected) => expected.states,
  driver: async (_history: History, observe: (checkpoint: string, value: unknown) => void) => {
    try {
      const { documentColors } = await import('./document-icons')
      observe(
        'swatches',
        documentColors.map(({ value, label, className }) => ({ value, label, className })),
      )
    } catch (error) {
      observe('swatches', { threw: String(error) })
    }
  },
  check: (_history, observations, expected): Verdict =>
    differs('swatches', PICKER_LAW, observed(observations, 'swatches'), expected.swatches) ?? pass,
  calibrations: [
    {
      name: 'grey spelled grey',
      law: PICKER_LAW,
      history: { constructed: 'an unknown name' },
      corrupt: (trace) =>
        withValue(
          trace,
          'swatches',
          swatches.map((s) => (s.value === null ? { ...s, label: 'Grey' } : s)),
        ),
    },
    {
      name: 'gray last',
      law: PICKER_LAW,
      history: { constructed: 'an unknown name' },
      corrupt: (trace) => withValue(trace, 'swatches', [...swatches.slice(1), swatches[0]]),
    },
  ],
})
