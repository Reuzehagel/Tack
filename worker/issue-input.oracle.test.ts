/*
This oracle owns the Worker's promise about issue, label and project request
bodies: every body that `POST /api/issues`, `PATCH /api/issues/:number`,
`POST /api/labels`, `PATCH /api/labels/:name`, `POST /api/projects` or
`PATCH /api/projects/:id` receives is either turned into what the database
stores, or refused with a message naming the field. It owns `parseNewIssue`,
`parseIssuePatch`, `parseNewLabel`, `parseLabelPatch`, `parseNewProject` and
`parseProjectPatch` in `worker/issue-input.ts`.

```ts
parseNewIssue({ title: '  Fix it  ', status: 'todo', priority: 'high' })
// → ok, { title: 'Fix it', description: '', status: 'todo', priority: 'high', assigneeId: null, parentNumber: null, dueDate: null }
parseNewIssue({ title: 'Fix it', status: 'todo', priority: 'high', labels: [' Bug', 'Bug'], documents: [2, 2] })
// → ok, { ...the same, labels: ['Bug'], documents: [2] }: kept, as a patch keeps them
parseNewIssue({ title: 'Fix it', status: 'todo' }) // → refused: title, status and priority are required
parseIssuePatch({ assigneeId: null, number: 99 }) // → ok, { assigneeId: null }: unknown fields are ignored
parseIssuePatch({ parentNumber: 0 }) // → refused: an issue number is a whole number from 1
parseIssuePatch({ number: 99 }) // → refused: Nothing to update
parseIssuePatch({ title: ' ' + 'x'.repeat(200) }) // → ok: the limit is on the stored, trimmed title
parseIssuePatch({ title: '😀'.repeat(200) }) // → ok: an emoji is one character
parseIssuePatch({ title: '\u200B' }) // → refused: nothing to see
parseNewLabel({ name: ' Docs ' }) // → ok, { name: 'Docs', color: undefined }: the Worker picks the color
parseNewLabel({ name: 'Docs', color: null }) // → refused: color must be one of red, orange, green, blue, purple, gray
parseLabelPatch({ color: 'blue' }) // → ok, { color: 'blue' }: the name stays; a patch holds only what it changes
parseIssuePatch({ projectId: 2 }) // → ok, { projectId: 2 }: move it to project 2
parseNewProject({ name: ' Website ', key: ' web ' }) // → ok, { name: 'Website', key: 'WEB' }
parseNewProject({ name: 'Website', key: 'W' }) // → refused: a key is 2 to 5 letters or digits
parseProjectPatch({ key: ' web ', archived: true }) // → ok, { key: 'WEB', archived: true }: only what was sent
parseProjectPatch({ archived: null }) // → refused: archived must be true or false
parseIssuePatch({ dueDate: '2028-02-29' }) // → ok, { dueDate: '2028-02-29' }: a day, kept as sent
parseIssuePatch({ dueDate: '2026-02-30' }) // → refused: no such day
parseIssuePatch({ sortOrder: -2.5 }) // → ok, { sortOrder: -2.5 }: a place in Manual ordering, kept as sent
parseIssuePatch({ sortOrder: '2' }) // → refused: sortOrder must be a number
parseIssuePatch({ edit: { old: ' a ', new: 'b' }, addLabels: [' Bug '] }) // → ok, { edit: { old: ' a ', new: 'b' }, addLabels: ['Bug'] }
parseIssuePatch({ description: 'a', edit: { new: 'b' } }) // → refused: Give description or edit, not both
```

Nick (GitHub Reuzehagel) decided five questions on 2026-12-11: the 200 limit is
on the title as stored (trimmed); title and description limits count code
points, as people and SQLite's length() do; a title with nothing to see (spaces,
control, format and default-ignorable characters only) is refused like a blank
one; a new issue keeps the labels and documents its body names, as a patch
does, rather than checking them and dropping them; and an issue's parent,
`parentNumber`, is null or a whole number from 1.

Three parts decide each answer. The body gate: anything that is not a plain JSON
object is refused. The field rules: a field that is present must be valid, and an
absent one says nothing. The fill: a new issue needs title, status and priority,
gets an empty description, no assignee, no parent and no due date, and keeps
any labels and documents; a patch needs one known field.

For every JSON body, `parseNewIssue` returns one of the outcomes the field rules,
the body gate and the fill allow, and never throws. For every JSON body,
`parseIssuePatch` returns one of the outcomes the field rules and the body gate
allow, holding exactly the known fields that were present, and never throws. The
rules come from `worker/issue-input.ts` ("Unknown fields are ignored; a field that
is present must be valid"), its error messages, the CHECKs in
`migrations/0003_in_review_status.sql`, and `docs/data.md` ("`worker/issue-input.ts`
validates every issue, label, project, comment and reaction body"). A refused body owes the message of one of its invalid
fields; which one is not stated, so any of them is allowed.

For every JSON body, `parseNewLabel` accepts exactly a plain object whose name
has something to see and at most 40 characters once trimmed, and whose color
is absent or one of the six in the `labels.color` CHECK; it returns the trimmed
name and the color as sent. Every name it accepts, a patch's `labels` keeps
unchanged, because the issue properties create a label and then set it on the
issue. Nick decided two more questions on 2026-12-11: a label name is trimmed
with JavaScript's trim, so an invisible character at an end stays, and a null
color is refused, not read as absent.

For every JSON body, `parseLabelPatch` accepts exactly a plain object holding a
name, a color or both, each following the new label's rule; it returns only the
fields present, the name trimmed and the color as sent. Decision by Nick (GitHub
Reuzehagel), 2026-12-12: a null name or color is refused, not read as absent, and
a body with only unknown fields is refused with Nothing to update. A patch that
filled in an absent color would recolor every renamed label.

The model reads the history's fields, never the parsed object, and predicts the
set of allowed outcomes. The driver builds the request text the way a client
would, parses it with `JSON.parse` as `request.json()` does (text that is not
JSON becomes `undefined`, as in `readJson`), calls production, and records the
result or the thrown error. The check passes when the result is in the set.

An issue's project, `projectId`, is a whole number from 1 when present, on a
new issue and on a patch; a new issue without one keeps it absent, and the Worker
puts it in the first open project. For every JSON body, `parseNewProject` accepts
exactly a plain object whose name follows the label name rule and whose key,
trimmed and uppercased, is a letter followed by 1 to 4 letters or digits (A to Z,
0 to 9); it returns the trimmed name and that key. Both are Nick's decisions of
2026-12-12.

A project patch renames, rekeys, archives or unarchives a project. For every
JSON body, `parseProjectPatch` accepts exactly a plain object holding at least
one of `name`, `key` and `archived`, each one present valid: name and key by the
new-project rules, archived true or false. It returns exactly the present ones
as stored, so a rename never sends `archived: false` along and unarchives
nothing. A null `archived` is refused rather than read as absent, and a body
with none of the three is "Nothing to update", as an issue patch is. Decision
by Nick (GitHub Reuzehagel), 2026-12-12.

An issue's due date, `dueDate`, is null or a day written YYYY-MM-DD that exists in
the Gregorian calendar, any year from 0001: Feb 29 only in leap years, so
2000-02-29 is a day and 1900-02-29 is not. It is kept exactly as sent, with no
trimming, time or time zone, so `2026-12-31T00:00` and a padded day are refused; a
past day is fine. A new issue without one has none. Decision by Nick (GitHub
Reuzehagel), 2026-12-12. The model counts the days in a month itself, never
through `Date`, which rolls 2026-02-30 over to March 2.

An issue's place in Manual ordering, `sortOrder`, is a finite JSON number when
present, on a new issue and on a patch: any sign, fractions and exponents
included, kept exactly as sent. Null, text, true and lists are refused with
"sortOrder must be a number", never read as absent. A new issue without one
keeps it absent, and the database puts it above every other issue. Decision by
Nick (GitHub Reuzehagel), 2026-12-12. JSON has no NaN or Infinity, so a
finite number is every number a body can carry.

A patch also changes one passage of the description, or labels one at a time,
without sending the whole value (TCK-24): `edit` is an object whose `new` is
text of at most 10,000 code points and whose `old`, when sent, is text with
something in it, `{ new }` alone adding a paragraph; `addLabels` and
`removeLabels` follow the `labels` rule with their own messages. Each is a known
field, so `{ addLabels: [] }` alone is accepted. `old` and `new` are kept
exactly as sent, untrimmed, and `old` comes back only when it was sent. A body
that sets a value both ways, `description` with `edit` or `labels` with either
list, is refused, and that refusal counts as one more invalid field. On a new
issue all three are unknown fields, ignored. Decision by Nick (GitHub
Reuzehagel), 2026-12-19.

Limits. The 64-unit limit on `assigneeId`, and an empty
`assigneeId` being refused, come only from the code. Whether `assigneeId` names a
user, and whether `parentNumber` names an issue other than the issue itself and
its own sub-issues, are checked by the Worker after parsing, not here. Duplicate
keys are not generated.
*/
import fc from 'fast-check'
import { differs, oracleProperty, pass, violation, type Observation, type Verdict } from '@tanstack/oracles'
import { parseIssuePatch, parseLabelPatch, parseNewIssue, parseNewLabel, parseNewProject, parseProjectPatch } from './issue-input'

type Json = string | number | boolean | null | Array<string | number>
// undefined: the key is absent from the body
type Slot = Json | undefined
// An edit as a client writes it; undefined leaves the key out. note is a key inside it that means nothing.
type EditBody = { old: Slot; new: Slot; note: number | undefined }
type ObjectBody = {
  kind: 'object'
  title: Slot
  description: Slot
  status: Slot
  priority: Slot
  assigneeId: Slot
  labels: Slot
  documents: Slot
  parentNumber: Slot
  projectId: Slot
  dueDate: Slot
  sortOrder: Slot
  edit: EditBody | Slot
  addLabels: Slot
  removeLabels: Slot
  extra: string | undefined
}
// value undefined: the request text is not JSON at all
type OtherBody = { kind: 'other'; value: Json | undefined }
type History = ObjectBody | OtherBody

const FIELDS = [
  'title',
  'description',
  'status',
  'priority',
  'assigneeId',
  'labels',
  'documents',
  'parentNumber',
  'projectId',
  'dueDate',
  'sortOrder',
] as const
// Fields only a patch knows: on a new issue they are unknown, so ignored.
const ISSUE_PATCH_FIELDS = ['edit', 'addLabels', 'removeLabels'] as const
type Field = (typeof FIELDS)[number] | (typeof ISSUE_PATCH_FIELDS)[number]

// From migrations/0003_in_review_status.sql, not from production.
const STATUSES = ['backlog', 'todo', 'in-progress', 'in-review', 'done', 'canceled']
const PRIORITIES = ['none', 'urgent', 'high', 'medium', 'low']

const ERR = {
  body: 'Body must be a JSON object',
  title: 'title must be a non-empty string',
  titleLength: 'title must be at most 200 characters',
  description: 'description must be a string',
  descriptionLength: 'description must be at most 10000 characters',
  status: `status must be one of ${STATUSES.join(', ')}`,
  priority: `priority must be one of ${PRIORITIES.join(', ')}`,
  assigneeId: 'assigneeId must be a string or null',
  labels: 'labels must be a list of up to 20 label names',
  documents: 'documents must be a list of up to 20 document ids',
  parentNumber: 'parentNumber must be an issue number or null',
  projectId: 'projectId must be a project id',
  dueDate: 'dueDate must be a date like 2026-12-31, or null',
  sortOrder: 'sortOrder must be a number',
  edit: 'edit must be { old, new }: new a string, old left out or a non-empty string',
  editLength: 'edit.new must be at most 10000 characters',
  addLabels: 'addLabels must be a list of up to 20 label names',
  removeLabels: 'removeLabels must be a list of up to 20 label names',
  descriptionAndEdit: 'Give description or edit, not both',
  labelsAndChanges: 'Give labels, or addLabels and removeLabels, not both',
  required: 'title, status and priority are required',
  nothing: 'Nothing to update',
}

// Boundary strings: each limit at, under and over, padded, astral, blank and invisible.
const edgeStrings = [
  '',
  ' ',
  '\t',
  '\n',
  ' ',
  '​',
  'ㅤ',
  '\u0085',
  '\ud800',
  'a',
  '  Fix it  ',
  'Todo',
  'archived',
  'ada',
  '  ada',
  'x'.repeat(199),
  'x'.repeat(200),
  'x'.repeat(201),
  ' ' + 'x'.repeat(200),
  'x'.repeat(200) + '\n',
  ' ' + 'x'.repeat(199),
  '😀'.repeat(100),
  '😀'.repeat(101),
  '😀'.repeat(200),
  '😀'.repeat(201),
  '\u00AD',
  '\uFE0F',
  ' \u200B ',
  'x'.repeat(64),
  'x'.repeat(65),
  '😀'.repeat(33),
  'x'.repeat(10_000),
  'x'.repeat(10_001),
  '😀'.repeat(5_000),
  '😀'.repeat(5_001),
]
const jsonValue: fc.Arbitrary<Json> = fc.oneof(
  { arbitrary: fc.constantFrom(...STATUSES, ...PRIORITIES), weight: 3 },
  { arbitrary: fc.constantFrom(...edgeStrings), weight: 3 },
  { arbitrary: fc.string({ unit: 'binary', maxLength: 6 }), weight: 2 },
  { arbitrary: fc.constantFrom<Json>(null, true, false, 0, 42, -1.5), weight: 1 },
  { arbitrary: fc.array(fc.constantFrom('todo', 'x'), { maxLength: 2 }), weight: 1 },
)
const slot = fc.option(jsonValue, { nil: undefined, freq: 4 })
// Label names at, under and over the 40 limit, padded, repeated, blank, invisible and not text.
const labelList = fc.array(
  fc.oneof(
    fc.constantFrom<string | number>(
      'Bug',
      ' Bug ',
      'Design',
      '',
      ' ',
      '\u200B',
      ' \u200B ',
      'x'.repeat(40),
      'x'.repeat(41),
      '😀'.repeat(40),
      '😀'.repeat(41),
      42,
    ),
    fc.string({ maxLength: 3 }),
  ),
  { maxLength: 21 },
)
// Document ids: positive integers, and the near misses around them.
const documentList = fc.array(fc.oneof(fc.constantFrom<string | number>(0, -1, 1.5, '1'), fc.integer({ min: 1, max: 30 })), { maxLength: 21 })
const documentSlot = fc.option(fc.oneof(documentList, jsonValue), { nil: undefined, freq: 4 })
// Parent numbers: none, whole numbers from 1, and the near misses around them.
const parentSlot = fc.option(fc.oneof(fc.constantFrom<Json>(null, 0, -1, 1.5, '1'), fc.integer({ min: 1, max: 30 }), jsonValue), {
  nil: undefined,
  freq: 4,
})
// Project ids: whole numbers from 1, and the near misses around them, null included: an issue always has a project.
const projectSlot = fc.option(fc.oneof(fc.constantFrom<Json>(null, 0, -1, 1.5, '1'), fc.integer({ min: 1, max: 30 }), jsonValue), {
  nil: undefined,
  freq: 4,
})
const labelSlot = fc.option(fc.oneof(labelList, jsonValue), { nil: undefined, freq: 4 })
// The patch-only fields are left out three times in four, so the fields every body shares still get bodies of their own.
const rare = <T>(arbitrary: fc.Arbitrary<T>) => fc.oneof({ arbitrary: fc.constant(undefined), weight: 3 }, { arbitrary, weight: 1 })
// Edits: old left out, empty, padded, astral, a lone surrogate or not text; new at and over the limit in code points
// (5,001 emoji are 10,002 UTF-16 units but 5,001 characters), empty, or not text; or an edit that is not an object.
const editText = (extra: Json[]) =>
  fc.oneof(fc.constant(undefined), fc.constantFrom<Json>(...extra, '', ' ', 'a', '  Fix it  ', '😀', '\ud800'), jsonValue)
const editSlot = rare(
  fc.oneof(
    {
      arbitrary: fc.record({
        old: editText(['x'.repeat(10_001)]),
        new: editText(['x'.repeat(10_000), 'x'.repeat(10_001), '😀'.repeat(5_001), '😀'.repeat(10_000), '😀'.repeat(10_001)]),
        note: fc.option(fc.constant(1), { nil: undefined }),
      }),
      weight: 4,
    },
    { arbitrary: jsonValue, weight: 1 },
  ),
)
// Due dates: days at the calendar's edges (leap days in 2000, 1900 and 2026, month ends, year 0000 and 9999), and the
// shapes around a day: a time, padding, other separators, digits outside ASCII, no dashes.
const edgeDays = [
  '2026-12-31',
  '2028-02-29',
  '2000-02-29',
  '2024-02-29',
  '1900-02-29',
  '2026-02-29',
  '2100-02-29',
  '2026-02-28',
  '2026-04-30',
  '2026-04-31',
  '2026-01-31',
  '2026-06-31',
  '0001-01-01',
  '0000-12-31',
  '9999-12-31',
  '2026-13-01',
  '2026-00-10',
  '2026-01-00',
  '2026-1-01',
  '2026-01-1',
  '2026-12-31T00:00',
  ' 2026-12-31',
  '2026-12-31 ',
  '2026-12-31\n',
  '20261231',
  '2026/12/31',
  '+02026-12-31',
  '٢٠٢٦-١٢-٣١',
  '2026-12-3１',
  '',
]
// Any year, month and day number, written the way a day is: four digits (five past 9999), two, two.
const pad = (n: number, width: number) => String(n).padStart(width, '0')
const writtenDay = fc.tuple(fc.integer({ min: 0, max: 10_000 }), fc.integer({ min: 0, max: 13 }), fc.integer({ min: 0, max: 32 })).map(
  ([year, month, day]) => `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`,
  (value) => {
    const match = typeof value === 'string' ? /^(\d{4,5})-(\d{2})-(\d{2})$/.exec(value) : null
    if (!match || `${pad(Number(match[1]), 4)}-${match[2]}-${match[3]}` !== value) throw new Error('not a written day')
    return [Number(match[1]), Number(match[2]), Number(match[3])] as [number, number, number]
  },
)
const dueSlot = fc.option(fc.oneof(fc.constantFrom<Json>(...edgeDays, null, 20261231), writtenDay, jsonValue), { nil: undefined, freq: 4 })

// Places: any finite number JSON can carry (fractions, exponents, the largest and the tiniest), and the near misses
// around one: null, text that reads as a number, true, a list.
const sortSlot = fc.option(
  fc.oneof(
    fc.double({ noNaN: true, noDefaultInfinity: true }),
    fc.constantFrom<Json>(0, -1, 0.5, 1e-300, -1.7976931348623157e308, 5e-324, null, '1', '1.5', true, ''),
    jsonValue,
  ),
  { nil: undefined, freq: 4 },
)

const arbitrary = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constant('object' as const),
      title: slot,
      description: slot,
      status: slot,
      priority: slot,
      assigneeId: slot,
      labels: labelSlot,
      documents: documentSlot,
      parentNumber: parentSlot,
      projectId: projectSlot,
      dueDate: dueSlot,
      sortOrder: sortSlot,
      edit: editSlot,
      addLabels: rare(fc.oneof(labelList, jsonValue)),
      removeLabels: rare(fc.oneof(labelList, jsonValue)),
      // '__proto__' and 'toString' are keys a body can carry that shadow prototype names.
      extra: fc.option(fc.constantFrom('number', '__proto__', 'toString', 'id'), { nil: undefined }),
    }),
    weight: 6,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant('other' as const),
      value: fc.option(fc.oneof(fc.constantFrom<Json>(null, true, 0, 'x'), fc.array(fc.constantFrom('todo', 'x'), { maxLength: 2 })), {
        nil: undefined,
      }),
    }),
    weight: 1,
  },
) as fc.Arbitrary<History>

// The request text a client sends. Built by hand so '__proto__' stays an own key, as JSON.parse keeps it.
function requestText(history: History): string | undefined {
  if (history.kind === 'other') return history.value === undefined ? undefined : JSON.stringify(history.value)
  const entries = [...FIELDS, ...ISSUE_PATCH_FIELDS]
    .filter((field) => history[field] !== undefined)
    .map((field) => `${JSON.stringify(field)}:${JSON.stringify(history[field])}`)
  if (history.extra !== undefined) entries.push(`${JSON.stringify(history.extra)}:99`)
  return `{${entries.join(',')}}`
}

type Outcome = { ok: true; value: Record<string, unknown> } | { ok: false; error: string }
type Option = { value: unknown } | { error: string }
type Expected = { allowed: Outcome[] }

const codePoints = (text: string) => [...text].length
const within = (length: number, limit: number, errorText: string, value: unknown): Option[] => [length <= limit ? { value } : { error: errorText }]
// Text with nothing to see, by Unicode property: spaces, control, format and default-ignorable characters.
const blank = (text: string) => /^[\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]*$/u.test(text)

// A day that exists, counted by hand: Feb 29 only in years divisible by 4, except centuries not divisible by 400.
const leap = (year: number) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
const daysIn = (year: number, month: number) => [31, leap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!
const isWrittenDay = (raw: Json) => {
  const match = typeof raw === 'string' ? /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(raw) : null
  if (!match) return false
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number]
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= daysIn(year, month)
}

// Up to 20 names, each with something visible and at most 40 code points once trimmed; stored trimmed, each name once.
function labelListOptions(raw: Json, error: string): Option[] {
  const isName = (name: unknown) => typeof name === 'string' && !blank(name.trim()) && codePoints(name.trim()) <= 40
  if (!Array.isArray(raw) || raw.length > 20 || !raw.every(isName)) return [{ error }]
  return [{ value: [...new Set(raw.map((name) => String(name).trim()))] }]
}

// An object whose new is text within the description's limit and whose old, when sent, is text with something in it;
// both kept exactly as sent, and old only when sent.
function editOptions(raw: Json | EditBody): Option[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return [{ error: ERR.edit }]
  const { old, new: text } = raw
  if (typeof text !== 'string' || !(old === undefined || (typeof old === 'string' && old !== ''))) return [{ error: ERR.edit }]
  return within(codePoints(text), 10_000, ERR.editLength, old === undefined ? { new: text } : { old, new: text })
}

// The field rules: what each present field may become.
function fieldOptions(field: Field, raw: Json | EditBody): Option[] {
  if (field === 'edit') return editOptions(raw)
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) throw new Error(`${field} holds an edit`)
  switch (field) {
    case 'title': {
      if (typeof raw !== 'string' || blank(raw.trim())) return [{ error: ERR.title }]
      // The stored title is trimmed ('  Fix it  ' → 'Fix it'), and the limit is on what is stored: Nick's decision.
      return within(codePoints(raw.trim()), 200, ERR.titleLength, raw.trim())
    }
    case 'description':
      return typeof raw === 'string' ? within(codePoints(raw), 10_000, ERR.descriptionLength, raw) : [{ error: ERR.description }]
    case 'status':
      return typeof raw === 'string' && STATUSES.includes(raw) ? [{ value: raw }] : [{ error: ERR.status }]
    case 'priority':
      return typeof raw === 'string' && PRIORITIES.includes(raw) ? [{ value: raw }] : [{ error: ERR.priority }]
    case 'assigneeId':
      if (raw === null) return [{ value: null }]
      return typeof raw === 'string' && raw !== '' ? within(raw.length, 64, ERR.assigneeId, raw) : [{ error: ERR.assigneeId }]
    case 'documents': {
      // Up to 20 ids, each a whole number from 1; stored once each.
      const isId = (id: unknown) => typeof id === 'number' && Number.isInteger(id) && id > 0
      if (!Array.isArray(raw) || raw.length > 20 || !raw.every(isId)) return [{ error: ERR.documents }]
      return [{ value: [...new Set(raw)] }]
    }
    case 'parentNumber':
      // Decision by Nick, 2026-12-11: no parent, or an issue number, a whole number from 1.
      return raw === null || (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) ? [{ value: raw }] : [{ error: ERR.parentNumber }]
    case 'projectId':
      // Decision by Nick, 2026-12-12: a project id is a whole number from 1, never null, since an issue always has a project.
      return typeof raw === 'number' && Number.isInteger(raw) && raw > 0 ? [{ value: raw }] : [{ error: ERR.projectId }]
    case 'dueDate':
      // Decision by Nick, 2026-12-12: no due date, or a day written YYYY-MM-DD that exists, kept as sent.
      return raw === null || isWrittenDay(raw) ? [{ value: raw }] : [{ error: ERR.dueDate }]
    case 'sortOrder':
      // Decision by Nick, 2026-12-12: a finite number, kept as sent; anything else is refused, null included.
      return typeof raw === 'number' && Number.isFinite(raw) ? [{ value: raw }] : [{ error: ERR.sortOrder }]
    case 'labels':
    case 'addLabels':
    case 'removeLabels':
      // addLabels and removeLabels take the labels rule, each with its own message.
      return labelListOptions(raw, ERR[field])
  }
}

// Every combination of the present fields' options.
function combinations(lists: Array<[Field, Option[]]>): Array<Array<[Field, Option]>> {
  return lists.reduce<Array<Array<[Field, Option]>>>(
    (acc, [field, options]) => acc.flatMap((prefix) => options.map((option) => [...prefix, [field, option] as [Field, Option]])),
    [[]],
  )
}

function model(call: 'new' | 'patch', history: History): Expected {
  if (history.kind === 'other') return { allowed: [{ ok: false, error: ERR.body }] }
  const known: readonly Field[] = call === 'new' ? FIELDS : [...FIELDS, ...ISSUE_PATCH_FIELDS]
  const present = known
    .filter((field) => history[field] !== undefined)
    .map((field): [Field, Option[]] => [field, fieldOptions(field, history[field] as Json | EditBody)])
  // A patch can't set a field both ways: the whole description and an edit of it, or the label set and changes to it.
  // Either refusal counts as one more invalid field.
  const sent = (field: Field) => history[field] !== undefined
  const conflicts =
    call === 'new'
      ? []
      : [
          ...(sent('description') && sent('edit') ? [ERR.descriptionAndEdit] : []),
          ...(sent('labels') && (sent('addLabels') || sent('removeLabels')) ? [ERR.labelsAndChanges] : []),
        ]
  const allowed: Outcome[] = []
  const add = (outcome: Outcome) => {
    if (!allowed.some((known) => differs('result', 'model', known, outcome) === undefined)) allowed.push(outcome)
  }
  for (const choice of combinations(present)) {
    const errors = [...conflicts, ...choice.flatMap(([, option]) => ('error' in option ? [option.error] : []))]
    const values = Object.fromEntries(choice.flatMap(([field, option]) => ('value' in option ? [[field, option.value]] : [])))
    const missing = call === 'new' && !('title' in values && 'status' in values && 'priority' in values)
    // Which invalid field a refusal names is not stated, so each is allowed; a missing required field may be named instead.
    if (errors.length > 0) {
      errors.forEach((error) => add({ ok: false, error }))
      if (call === 'new' && !(['title', 'status', 'priority'] as const).every((field) => history[field] !== undefined))
        add({ ok: false, error: ERR.required })
    } else if (call === 'new') {
      add(
        missing
          ? { ok: false, error: ERR.required }
          : { ok: true, value: { description: '', assigneeId: null, parentNumber: null, dueDate: null, ...values } },
      )
    } else {
      add(choice.length === 0 ? { ok: false, error: ERR.nothing } : { ok: true, value: values })
    }
  }
  return { allowed }
}

function reached(call: 'new' | 'patch', history: History, expected: Expected): string[] {
  const states: string[] = []
  if (history.kind === 'other') states.push('not-an-object')
  if (expected.allowed.some((outcome) => outcome.ok)) states.push('accepted')
  const errors = expected.allowed.flatMap((outcome) => ('error' in outcome ? [outcome.error] : []))
  if (history.kind === 'object' && errors.some((error) => error !== ERR.required && error !== ERR.nothing)) states.push('field-invalid')
  if (errors.includes(ERR.required)) states.push('missing-required')
  if (errors.includes(ERR.nothing)) states.push('nothing-to-update')
  return call === 'new' ? states.filter((state) => state !== 'nothing-to-update') : states.filter((state) => state !== 'missing-required')
}

// The driver: the real parser, on the body a Worker would read.
function driver(call: 'new' | 'patch') {
  return (history: History, observe: (checkpoint: string, value: unknown) => void) => {
    const text = requestText(history)
    const body: unknown = text === undefined ? undefined : JSON.parse(text)
    try {
      observe('result', call === 'new' ? parseNewIssue(body) : parseIssuePatch(body))
    } catch (error) {
      observe('result', { threw: String(error) })
    }
  }
}

// The check: the observed result is one of the allowed outcomes.
function check(law: string) {
  return (_history: unknown, observations: ReadonlyArray<Observation>, expected: Expected): Verdict => {
    const result = observations.find((observation) => observation.checkpoint === 'result')?.value
    if (expected.allowed.length === 1) return differs('result', law, result, expected.allowed[0]) ?? pass
    return expected.allowed.some((outcome) => differs('result', law, result, outcome) === undefined)
      ? pass
      : violation('result', 'the result is none of the allowed outcomes', law, { actual: result, expected: expected.allowed })
  }
}

const only = (fields: Partial<ObjectBody>): History => ({
  kind: 'object',
  title: undefined,
  description: undefined,
  status: undefined,
  priority: undefined,
  assigneeId: undefined,
  labels: undefined,
  documents: undefined,
  parentNumber: undefined,
  projectId: undefined,
  dueDate: undefined,
  sortOrder: undefined,
  edit: undefined,
  addLabels: undefined,
  removeLabels: undefined,
  extra: undefined,
  ...fields,
})
const twenty = [' Bug ', 'Bug', 'x'.repeat(40), '😀'.repeat(40), ...Array.from({ length: 16 }, (_, i) => `L${i}`)]

const withResult = (trace: ReadonlyArray<Observation>, change: (value: Outcome) => Outcome) =>
  trace.map((observation) => (observation.checkpoint === 'result' ? { ...observation, value: change(observation.value as Outcome) } : observation))

const NEW_LAW = 'new issue body'
oracleProperty({
  id: 'issue-input/new-issue',
  owns: ['worker/issue-input.ts#parseNewIssue'],
  law: {
    statement:
      'For every JSON body, parseNewIssue returns one of the outcomes allowed by the body gate, the field rules and the fill (title trimmed; description defaults to empty; assigneeId and parentNumber to null; labels and documents kept, without repeats; projectId a whole number from 1, kept when present and absent otherwise; dueDate null or a day written YYYY-MM-DD that exists, kept as sent, and null when absent; sortOrder a finite number, kept as sent when present and absent otherwise; title, status and priority required), and never throws.',
    authority:
      "worker/issue-input.ts comment 'a field that is present must be valid' and its error messages; Decision by Nick (GitHub Reuzehagel), 2026-12-11: the title limit is on the trimmed title, in code points; invisible titles are refused; a new issue keeps the labels and documents its body names; an issue's parentNumber is null or a whole number from 1. Decision by Nick (GitHub Reuzehagel), 2026-12-12: projectId, when present, is a whole number from 1; a new issue without one goes to the first open project. Decision by Nick (GitHub Reuzehagel), 2026-12-12: dueDate is null or a day written YYYY-MM-DD that exists in the Gregorian calendar, any year from 0001, kept as sent with no trimming, time or time zone; a new issue without one has none. Decision by Nick (GitHub Reuzehagel), 2026-12-12: sortOrder, when present, is a finite JSON number kept exactly as sent, anything else refused with 'sortOrder must be a number'; a new issue without one goes above every other issue. CHECKs in migrations/0003_in_review_status.sql; docs/data.md 'validates every issue, label, comment and reaction body'",
    limits:
      'Which invalid field a refusal names is open. assigneeId limits come from the code only. Whether parentNumber names an issue, other than the issue itself and its sub-issues, is checked by the Worker.',
  },
  histories: {
    arbitrary,
    runs: 300,
    fixedSeeds: [20261211],
    states: ['accepted', 'field-invalid', 'missing-required', 'not-an-object'],
    constructed: [
      {
        name: 'padded title with an unknown field',
        enters: ['accepted'],
        build: (): History => ({
          kind: 'object',
          title: '  Fix it  ',
          description: undefined,
          status: 'todo',
          priority: 'high',
          assigneeId: undefined,
          labels: undefined,
          documents: undefined,
          parentNumber: undefined,
          projectId: undefined,
          dueDate: undefined,
          sortOrder: undefined,
          edit: undefined,
          addLabels: undefined,
          removeLabels: undefined,
          extra: 'number',
        }),
      },
      {
        name: 'title padded to one over the limit',
        enters: ['accepted'],
        build: (): History => ({
          kind: 'object',
          title: 'x'.repeat(200) + '\n',
          description: undefined,
          status: 'todo',
          priority: 'high',
          assigneeId: undefined,
          labels: undefined,
          documents: undefined,
          parentNumber: undefined,
          projectId: undefined,
          dueDate: undefined,
          sortOrder: undefined,
          edit: undefined,
          addLabels: undefined,
          removeLabels: undefined,
          extra: undefined,
        }),
      },
      {
        name: 'invisible title',
        enters: ['field-invalid'],
        build: (): History => ({
          kind: 'object',
          title: '\u200B',
          description: undefined,
          status: 'todo',
          priority: 'high',
          assigneeId: undefined,
          labels: undefined,
          documents: undefined,
          parentNumber: undefined,
          projectId: undefined,
          dueDate: undefined,
          sortOrder: undefined,
          edit: undefined,
          addLabels: undefined,
          removeLabels: undefined,
          extra: undefined,
        }),
      },
      {
        name: 'priority missing',
        enters: ['missing-required'],
        build: (): History => ({
          kind: 'object',
          title: 'a',
          description: undefined,
          status: 'todo',
          priority: undefined,
          assigneeId: undefined,
          labels: undefined,
          documents: undefined,
          parentNumber: undefined,
          projectId: undefined,
          dueDate: undefined,
          sortOrder: undefined,
          edit: undefined,
          addLabels: undefined,
          removeLabels: undefined,
          extra: undefined,
        }),
      },
      {
        name: 'title missing',
        enters: ['missing-required'],
        build: () => only({ status: 'todo', priority: 'high' }),
      },
      {
        name: 'status the database refuses',
        enters: ['field-invalid'],
        build: (): History => ({
          kind: 'object',
          title: 'a',
          description: undefined,
          status: 'archived',
          priority: 'high',
          assigneeId: undefined,
          labels: undefined,
          documents: undefined,
          parentNumber: undefined,
          projectId: undefined,
          dueDate: undefined,
          sortOrder: undefined,
          edit: undefined,
          addLabels: undefined,
          removeLabels: undefined,
          extra: undefined,
        }),
      },
      // A new issue keeps labels and documents as a patch does: deduplicated, the labels trimmed. An empty list is kept too.
      {
        name: 'labels and documents on a new issue',
        enters: ['accepted'],
        build: () =>
          only({ title: 'a', status: 'todo', priority: 'high', labels: twenty, documents: [...Array.from({ length: 19 }, (_, i) => i + 1), 3] }),
      },
      { name: 'a sub-issue', enters: ['accepted'], build: () => only({ title: 'a', status: 'todo', priority: 'none', parentNumber: 3 }) },
      {
        name: 'a parent number as text',
        enters: ['field-invalid'],
        build: () => only({ title: 'a', status: 'todo', priority: 'none', parentNumber: '3' }),
      },
      { name: 'a new issue in a project', enters: ['accepted'], build: () => only({ title: 'a', status: 'todo', priority: 'none', projectId: 2 }) },
      {
        name: 'a new issue with a null project',
        enters: ['field-invalid'],
        build: () => only({ title: 'a', status: 'todo', priority: 'none', projectId: null }),
      },
      {
        name: 'empty labels on a new issue',
        enters: ['accepted'],
        build: () => only({ title: '!', status: 'backlog', priority: 'none', labels: [] }),
      },
      {
        name: 'a new issue due on a leap day',
        enters: ['accepted'],
        build: () => only({ title: 'a', status: 'todo', priority: 'none', dueDate: '2028-02-29' }),
      },
      {
        name: 'a new issue due on a day that does not exist',
        enters: ['field-invalid'],
        build: () => only({ title: 'a', status: 'todo', priority: 'none', dueDate: '2026-02-30' }),
      },
      {
        name: 'a new issue at a chosen place',
        enters: ['accepted'],
        build: () => only({ title: 'a', status: 'todo', priority: 'none', sortOrder: 0.25 }),
      },
      {
        name: 'a new issue with a null place',
        enters: ['field-invalid'],
        build: () => only({ title: 'a', status: 'todo', priority: 'none', sortOrder: null }),
      },
      {
        name: 'array body',
        enters: ['not-an-object'],
        build: (): History => ({ kind: 'other', value: ['todo'] }),
      },
      // The patch-only fields, even ones a patch would refuse, are unknown on a new issue.
      {
        name: 'a new issue with an edit and label changes',
        enters: ['accepted'],
        build: () =>
          only({
            title: 'a',
            status: 'todo',
            priority: 'none',
            description: 'a',
            labels: ['Bug'],
            edit: { old: '', new: 'a', note: undefined },
            addLabels: ['Design'],
            removeLabels: 'Bug',
          }),
      },
    ],
  },
  model: (history) => model('new', history),
  reached: (history, _trace, expected) => reached('new', history, expected),
  driver: driver('new'),
  check: check(NEW_LAW),
  calibrations: [
    {
      name: 'title stored untrimmed',
      law: NEW_LAW,
      history: { constructed: 'padded title with an unknown field' },
      corrupt: (trace) => withResult(trace, (value) => (value.ok ? { ok: true, value: { ...value.value, title: '  Fix it  ' } } : value)),
    },
    {
      name: 'invisible title accepted',
      law: NEW_LAW,
      history: { constructed: 'invisible title' },
      corrupt: (trace) =>
        withResult(trace, () => ({ ok: true, value: { title: '\u200B', description: '', status: 'todo', priority: 'high', assigneeId: null } })),
    },
    {
      name: 'labels dropped from a new issue',
      law: NEW_LAW,
      history: { constructed: 'labels and documents on a new issue' },
      corrupt: (trace) =>
        withResult(trace, (value) => {
          if (!value.ok) return value
          const { labels: _, ...rest } = value.value as Record<string, unknown>
          return { ok: true, value: rest }
        }),
    },
    {
      name: 'parent dropped from a sub-issue',
      law: NEW_LAW,
      history: { constructed: 'a sub-issue' },
      corrupt: (trace) => withResult(trace, (value) => (value.ok ? { ok: true, value: { ...value.value, parentNumber: null } } : value)),
    },
    {
      name: 'project dropped from a new issue',
      law: NEW_LAW,
      history: { constructed: 'a new issue in a project' },
      corrupt: (trace) =>
        withResult(trace, (value) => {
          if (!value.ok) return value
          const { projectId: _, ...rest } = value.value as Record<string, unknown>
          return { ok: true, value: rest }
        }),
    },
    {
      name: 'due date dropped from a new issue',
      law: NEW_LAW,
      history: { constructed: 'a new issue due on a leap day' },
      corrupt: (trace) => withResult(trace, (value) => (value.ok ? { ok: true, value: { ...value.value, dueDate: null } } : value)),
    },
    {
      name: 'a day that does not exist rolled over',
      law: NEW_LAW,
      history: { constructed: 'a new issue due on a day that does not exist' },
      corrupt: (trace) =>
        withResult(trace, () => ({
          ok: true,
          value: { title: 'a', description: '', status: 'todo', priority: 'none', assigneeId: null, parentNumber: null, dueDate: '2026-03-02' },
        })),
    },
    {
      name: 'place dropped from a new issue',
      law: NEW_LAW,
      history: { constructed: 'a new issue at a chosen place' },
      corrupt: (trace) =>
        withResult(trace, (value) => {
          if (!value.ok) return value
          const { sortOrder: _, ...rest } = value.value as Record<string, unknown>
          return { ok: true, value: rest }
        }),
    },
    {
      name: 'missing priority accepted',
      law: NEW_LAW,
      history: { constructed: 'priority missing' },
      corrupt: (trace) =>
        withResult(trace, () => ({ ok: true, value: { title: 'a', description: '', status: 'todo', priority: 'none', assigneeId: null } })),
    },
    {
      name: 'label changes kept on a new issue',
      law: NEW_LAW,
      history: { constructed: 'a new issue with an edit and label changes' },
      corrupt: (trace) => withResult(trace, (value) => (value.ok ? { ok: true, value: { ...value.value, addLabels: ['Design'] } } : value)),
    },
  ],
})

const PATCH_LAW = 'issue patch body'
oracleProperty({
  id: 'issue-input/patch',
  owns: ['worker/issue-input.ts#parseIssuePatch'],
  law: {
    statement:
      'For every JSON body, parseIssuePatch returns one of the outcomes allowed by the body gate and the field rules, holding exactly the known fields that were present (title trimmed; projectId a whole number from 1; dueDate null or a day written YYYY-MM-DD that exists, kept as sent; sortOrder a finite number, kept as sent; edit an object whose new is text of at most 10,000 code points and whose old, when sent, is non-empty text, both kept as sent; addLabels and removeLabels by the labels rule), refuses a body with description and edit, or labels and addLabels or removeLabels, as one more invalid field, refuses a body with no known field, and never throws.',
    authority:
      "worker/issue-input.ts comment 'Unknown fields are ignored; a field that is present must be valid' and its error messages ('Nothing to update'); Decision by Nick (GitHub Reuzehagel), 2026-12-11: an issue's parentNumber is null or a whole number from 1. Decision by Nick (GitHub Reuzehagel), 2026-12-12: projectId, when present, is a whole number from 1, never null. Decision by Nick (GitHub Reuzehagel), 2026-12-12: dueDate is null or a day written YYYY-MM-DD that exists in the Gregorian calendar, any year from 0001, kept as sent with no trimming, time or time zone. Decision by Nick (GitHub Reuzehagel), 2026-12-12: sortOrder, when present, is a finite JSON number kept exactly as sent, anything else refused with 'sortOrder must be a number'; a new issue without one goes above every other issue. Decision by Nick (GitHub Reuzehagel), 2026-12-19: a patch takes edit ({ old, new }: new text within the description's limit, old left out or non-empty text, both kept as sent), addLabels and removeLabels (each by the labels rule), each a known field; description with edit, or labels with addLabels or removeLabels, is refused. CHECKs in migrations/0003_in_review_status.sql",
    limits:
      'Which invalid field a refusal names is open. assigneeId limits come from the code only. Whether parentNumber names an issue, other than the issue itself and its sub-issues, is checked by the Worker. Whether edit.old occurs once in the description, and whether the edited description fits, is checked by the Worker in SQL.',
  },
  histories: {
    arbitrary,
    runs: 300,
    fixedSeeds: [20261211],
    states: ['accepted', 'field-invalid', 'nothing-to-update', 'not-an-object'],
    constructed: [
      {
        name: 'unassign with an unknown field',
        enters: ['accepted'],
        build: (): History => ({
          kind: 'object',
          title: undefined,
          description: undefined,
          status: undefined,
          priority: undefined,
          assigneeId: null,
          labels: undefined,
          documents: undefined,
          parentNumber: undefined,
          projectId: undefined,
          dueDate: undefined,
          sortOrder: undefined,
          edit: undefined,
          addLabels: undefined,
          removeLabels: undefined,
          extra: 'number',
        }),
      },
      {
        name: 'only an unknown field',
        enters: ['nothing-to-update'],
        build: (): History => ({
          kind: 'object',
          title: undefined,
          description: undefined,
          status: undefined,
          priority: undefined,
          assigneeId: undefined,
          labels: undefined,
          documents: undefined,
          parentNumber: undefined,
          projectId: undefined,
          dueDate: undefined,
          sortOrder: undefined,
          edit: undefined,
          addLabels: undefined,
          removeLabels: undefined,
          extra: '__proto__',
        }),
      },
      {
        name: 'title one over the limit',
        enters: ['field-invalid'],
        build: (): History => ({
          kind: 'object',
          title: 'x'.repeat(201),
          description: undefined,
          status: undefined,
          priority: undefined,
          assigneeId: undefined,
          labels: undefined,
          documents: undefined,
          parentNumber: undefined,
          projectId: undefined,
          dueDate: undefined,
          sortOrder: undefined,
          edit: undefined,
          addLabels: undefined,
          removeLabels: undefined,
          extra: undefined,
        }),
      },
      // Alone, so no other invalid field's message can stand in for this one.
      {
        name: 'description one over the limit',
        enters: ['field-invalid'],
        build: (): History => ({
          kind: 'object',
          title: undefined,
          description: 'x'.repeat(10_001),
          status: undefined,
          priority: undefined,
          assigneeId: undefined,
          labels: undefined,
          documents: undefined,
          parentNumber: undefined,
          projectId: undefined,
          dueDate: undefined,
          sortOrder: undefined,
          edit: undefined,
          addLabels: undefined,
          removeLabels: undefined,
          extra: undefined,
        }),
      },
      {
        name: 'assignee id at the limit',
        enters: ['accepted'],
        build: (): History => ({
          kind: 'object',
          title: undefined,
          description: undefined,
          status: undefined,
          priority: undefined,
          assigneeId: 'x'.repeat(64),
          labels: undefined,
          documents: undefined,
          parentNumber: undefined,
          projectId: undefined,
          dueDate: undefined,
          sortOrder: undefined,
          edit: undefined,
          addLabels: undefined,
          removeLabels: undefined,
          extra: undefined,
        }),
      },
      {
        name: 'null body',
        enters: ['not-an-object'],
        build: (): History => ({ kind: 'other', value: null }),
      },
      // Each label case alone, so no other field's message can stand in for it.
      { name: 'twenty labels, padded and repeated', enters: ['accepted'], build: () => only({ labels: twenty }) },
      { name: 'twenty-one labels', enters: ['field-invalid'], build: () => only({ labels: [...twenty, 'L20'] }) },
      { name: 'a label one over the limit', enters: ['field-invalid'], build: () => only({ labels: ['x'.repeat(41)] }) },
      { name: 'an invisible label', enters: ['field-invalid'], build: () => only({ labels: [' \u200B '] }) },
      { name: 'a label that is a number', enters: ['field-invalid'], build: () => only({ labels: [42] }) },
      { name: 'labels that are not a list', enters: ['field-invalid'], build: () => only({ labels: 'Bug' }) },
      {
        name: 'twenty documents, repeated',
        enters: ['accepted'],
        build: () => only({ documents: [...Array.from({ length: 19 }, (_, i) => i + 1), 3] }),
      },
      { name: 'twenty-one documents', enters: ['field-invalid'], build: () => only({ documents: Array.from({ length: 21 }, (_, i) => i + 1) }) },
      { name: 'document id zero', enters: ['field-invalid'], build: () => only({ documents: [0] }) },
      { name: 'document id with a fraction', enters: ['field-invalid'], build: () => only({ documents: [1.5] }) },
      { name: 'document id as text', enters: ['field-invalid'], build: () => only({ documents: ['1'] }) },
      { name: 'documents that are not a list', enters: ['field-invalid'], build: () => only({ documents: 42 }) },
      { name: 'move under a parent', enters: ['accepted'], build: () => only({ parentNumber: 7 }) },
      { name: 'take the parent off', enters: ['accepted'], build: () => only({ parentNumber: null }) },
      { name: 'parent number zero', enters: ['field-invalid'], build: () => only({ parentNumber: 0 }) },
      { name: 'parent number with a fraction', enters: ['field-invalid'], build: () => only({ parentNumber: 1.5 }) },
      { name: 'parent number below zero', enters: ['field-invalid'], build: () => only({ parentNumber: -1 }) },
      { name: 'move to another project', enters: ['accepted'], build: () => only({ projectId: 2 }) },
      { name: 'take the project off', enters: ['field-invalid'], build: () => only({ projectId: null }) },
      { name: 'project id zero', enters: ['field-invalid'], build: () => only({ projectId: 0 }) },
      { name: 'project id with a fraction', enters: ['field-invalid'], build: () => only({ projectId: 1.5 }) },
      { name: 'project id as text', enters: ['field-invalid'], build: () => only({ projectId: '2' }) },
      { name: 'assignee id one over the limit', enters: ['field-invalid'], build: () => only({ assigneeId: 'x'.repeat(65) }) },
      { name: 'empty assignee id', enters: ['field-invalid'], build: () => only({ assigneeId: '' }) },
      // Each due date case alone, so no other field's message can stand in for it.
      { name: 'set the due date', enters: ['accepted'], build: () => only({ dueDate: '2026-12-31' }) },
      { name: 'take the due date off', enters: ['accepted'], build: () => only({ dueDate: null }) },
      { name: 'due on a leap day in a century divisible by 400', enters: ['accepted'], build: () => only({ dueDate: '2000-02-29' }) },
      { name: 'due in year 0001', enters: ['accepted'], build: () => only({ dueDate: '0001-01-01' }) },
      { name: 'due on Feb 29 of a century not divisible by 400', enters: ['field-invalid'], build: () => only({ dueDate: '1900-02-29' }) },
      { name: 'due on Feb 29 of a common year', enters: ['field-invalid'], build: () => only({ dueDate: '2026-02-29' }) },
      { name: 'due on April 31', enters: ['field-invalid'], build: () => only({ dueDate: '2026-04-31' }) },
      { name: 'due in year 0000', enters: ['field-invalid'], build: () => only({ dueDate: '0000-12-31' }) },
      { name: 'due in month 13', enters: ['field-invalid'], build: () => only({ dueDate: '2026-13-01' }) },
      { name: 'due on day 00', enters: ['field-invalid'], build: () => only({ dueDate: '2026-01-00' }) },
      { name: 'a due date with a time', enters: ['field-invalid'], build: () => only({ dueDate: '2026-12-31T00:00' }) },
      { name: 'a padded due date', enters: ['field-invalid'], build: () => only({ dueDate: ' 2026-12-31' }) },
      { name: 'a due date ending in a newline', enters: ['field-invalid'], build: () => only({ dueDate: '2026-12-31\n' }) },
      { name: 'a due date with one-digit month', enters: ['field-invalid'], build: () => only({ dueDate: '2026-1-01' }) },
      { name: 'a due date in Arabic digits', enters: ['field-invalid'], build: () => only({ dueDate: '٢٠٢٦-١٢-٣١' }) },
      { name: 'a due date as a number', enters: ['field-invalid'], build: () => only({ dueDate: 20261231 }) },
      // Each place case alone, so no other field's message can stand in for it.
      { name: 'move between two places', enters: ['accepted'], build: () => only({ sortOrder: 1.5 }) },
      { name: 'move above every place', enters: ['accepted'], build: () => only({ sortOrder: -1.7976931348623157e308 }) },
      { name: 'a place too small to write without an exponent', enters: ['accepted'], build: () => only({ sortOrder: 5e-324 }) },
      { name: 'move with the group value', enters: ['accepted'], build: () => only({ status: 'done', sortOrder: 3 }) },
      { name: 'a null place', enters: ['field-invalid'], build: () => only({ sortOrder: null }) },
      { name: 'a place as text', enters: ['field-invalid'], build: () => only({ sortOrder: '2' }) },
      { name: 'a place as true', enters: ['field-invalid'], build: () => only({ sortOrder: true }) },
      // Each edit case alone, so no other field's message can stand in for it.
      { name: 'replace a passage', enters: ['accepted'], build: () => only({ edit: { old: '  Fix it  ', new: '', note: 1 } }) },
      { name: 'add a paragraph', enters: ['accepted'], build: () => only({ edit: { old: undefined, new: 'a', note: undefined } }) },
      {
        name: 'an edit of 5,001 emoji',
        enters: ['accepted'],
        build: () => only({ edit: { old: 'a', new: '😀'.repeat(5_001), note: undefined } }),
      },
      {
        name: 'an edit at the limit',
        enters: ['accepted'],
        build: () => only({ edit: { old: undefined, new: 'x'.repeat(10_000), note: undefined } }),
      },
      {
        name: 'an edit one over the limit',
        enters: ['field-invalid'],
        build: () => only({ edit: { old: 'a', new: 'x'.repeat(10_001), note: undefined } }),
      },
      { name: 'an edit with an empty old', enters: ['field-invalid'], build: () => only({ edit: { old: '', new: 'a', note: undefined } }) },
      { name: 'an edit with a null old', enters: ['field-invalid'], build: () => only({ edit: { old: null, new: 'a', note: undefined } }) },
      { name: 'an edit with no new', enters: ['field-invalid'], build: () => only({ edit: { old: 'a', new: undefined, note: undefined } }) },
      { name: 'an edit that is text', enters: ['field-invalid'], build: () => only({ edit: 'a' }) },
      { name: 'an edit that is null', enters: ['field-invalid'], build: () => only({ edit: null }) },
      {
        name: 'a description and an edit',
        enters: ['field-invalid'],
        build: () => only({ description: 'a', edit: { old: undefined, new: 'a', note: undefined } }),
      },
      { name: 'add twenty labels', enters: ['accepted'], build: () => only({ addLabels: twenty }) },
      { name: 'add and remove labels', enters: ['accepted'], build: () => only({ addLabels: ['Bug'], removeLabels: [' Bug ', 'Design'] }) },
      { name: 'remove no labels', enters: ['accepted'], build: () => only({ removeLabels: [] }) },
      { name: 'add twenty-one labels', enters: ['field-invalid'], build: () => only({ addLabels: [...twenty, 'L20'] }) },
      { name: 'remove an invisible label', enters: ['field-invalid'], build: () => only({ removeLabels: [' \u200B '] }) },
      { name: 'labels to add that are not a list', enters: ['field-invalid'], build: () => only({ addLabels: 'Bug' }) },
      { name: 'labels and labels to add', enters: ['field-invalid'], build: () => only({ labels: ['Bug'], addLabels: ['Design'] }) },
      { name: 'labels and labels to remove', enters: ['field-invalid'], build: () => only({ labels: [], removeLabels: ['Bug'] }) },
    ],
  },
  model: (history) => model('patch', history),
  reached: (history, _trace, expected) => reached('patch', history, expected),
  driver: driver('patch'),
  check: check(PATCH_LAW),
  calibrations: [
    {
      name: 'unknown field kept',
      law: PATCH_LAW,
      history: { constructed: 'unassign with an unknown field' },
      corrupt: (trace) => withResult(trace, (value) => (value.ok ? { ok: true, value: { ...value.value, number: 99 } } : value)),
    },
    {
      name: 'labels kept twice',
      law: PATCH_LAW,
      history: { constructed: 'twenty labels, padded and repeated' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { labels: twenty } })),
    },
    {
      name: 'parent number zero accepted',
      law: PATCH_LAW,
      history: { constructed: 'parent number zero' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { parentNumber: 0 } })),
    },
    {
      name: 'null project accepted',
      law: PATCH_LAW,
      history: { constructed: 'take the project off' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { projectId: null } })),
    },
    {
      name: 'Feb 29 of 1900 accepted',
      law: PATCH_LAW,
      history: { constructed: 'due on Feb 29 of a century not divisible by 400' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { dueDate: '1900-02-29' } })),
    },
    {
      name: 'a due date with a time cut to its day',
      law: PATCH_LAW,
      history: { constructed: 'a due date with a time' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { dueDate: '2026-12-31' } })),
    },
    {
      name: 'a place as text read as a number',
      law: PATCH_LAW,
      history: { constructed: 'a place as text' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { sortOrder: 2 } })),
    },
    {
      name: 'a place rounded',
      law: PATCH_LAW,
      history: { constructed: 'move between two places' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { sortOrder: 2 } })),
    },
    {
      name: 'empty patch accepted',
      law: PATCH_LAW,
      history: { constructed: 'only an unknown field' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: {} })),
    },
    {
      name: 'edit old trimmed',
      law: PATCH_LAW,
      history: { constructed: 'replace a passage' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { edit: { old: 'Fix it', new: '' } } })),
    },
    {
      name: 'edit limit counted in UTF-16 units',
      law: PATCH_LAW,
      history: { constructed: 'an edit of 5,001 emoji' },
      corrupt: (trace) => withResult(trace, () => ({ ok: false, error: ERR.editLength })),
    },
    {
      name: 'description and edit both kept',
      law: PATCH_LAW,
      history: { constructed: 'a description and an edit' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { description: 'a', edit: { new: 'a' } } })),
    },
    {
      name: 'labels to remove kept untrimmed',
      law: PATCH_LAW,
      history: { constructed: 'add and remove labels' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { addLabels: ['Bug'], removeLabels: [' Bug ', 'Design'] } })),
    },
  ],
})

// New labels. A body with a name and a color, or anything else; the names are `labelNames` below.
type LabelHistory = { kind: 'object'; name: Slot; color: Slot; extra: string | undefined } | OtherBody
// From migrations/0001_issues.sql's CHECK on labels.color, not from production.
const LABEL_COLORS = ['red', 'orange', 'green', 'blue', 'purple', 'gray']
const LABEL_ERR = { name: 'name must be 1 to 40 characters', color: `color must be one of ${LABEL_COLORS.join(', ')}` }
const labelNames = [
  'Docs',
  ' Docs ',
  'Bug',
  '',
  ' ',
  '​',
  ' ​ ',
  'ㅤ',
  'Docs​',
  '\u0085Docs',
  '\ud800',
  'x'.repeat(40),
  ` ${'x'.repeat(40)} `,
  'x'.repeat(41),
  '😀'.repeat(40),
  '😀'.repeat(41),
]
const labelArbitrary = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constant('object' as const),
      name: fc.option(
        fc.oneof(
          { arbitrary: fc.constantFrom<Json>(...labelNames), weight: 4 },
          { arbitrary: fc.string({ unit: 'binary', maxLength: 4 }), weight: 1 },
          { arbitrary: fc.constantFrom<Json>(42, null, ['Docs']), weight: 1 },
        ),
        { nil: undefined, freq: 8 },
      ),
      color: fc.option(fc.oneof(fc.constantFrom<Json>(...LABEL_COLORS), fc.constantFrom<Json>('pink', 'Red', '', null, 3)), {
        nil: undefined,
        freq: 2,
      }),
      extra: fc.option(fc.constantFrom('id', '__proto__', 'toString'), { nil: undefined }),
    }),
    weight: 6,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant('other' as const),
      value: fc.option(fc.oneof(fc.constantFrom<Json>(null, true, 0, 'x'), fc.array(fc.constantFrom('todo', 'x'), { maxLength: 2 })), {
        nil: undefined,
      }),
    }),
    weight: 1,
  },
) as fc.Arbitrary<LabelHistory>

function labelText(history: LabelHistory): string | undefined {
  if (history.kind === 'other') return history.value === undefined ? undefined : JSON.stringify(history.value)
  const entries = (['name', 'color'] as const)
    .filter((field) => history[field] !== undefined)
    .map((field) => `${JSON.stringify(field)}:${JSON.stringify(history[field])}`)
  if (history.extra !== undefined) entries.push(`${JSON.stringify(history.extra)}:99`)
  return `{${entries.join(',')}}`
}

// The label rules: a name with something visible and at most 40 code points once trimmed with JS trim (Nick's decision); a color absent or known
// (null is not absent: Nick's decision). Both invalid: either message.
function labelModel(history: LabelHistory): Expected & { name?: string } {
  if (history.kind === 'other') return { allowed: [{ ok: false, error: ERR.body }] }
  const { name, color } = history
  const nameOk = typeof name === 'string' && !blank(name.trim()) && codePoints(name.trim()) <= 40
  const colorOk = color === undefined || (typeof color === 'string' && LABEL_COLORS.includes(color))
  if (nameOk && colorOk) return { allowed: [{ ok: true, value: { name: name.trim(), color } }], name: name.trim() }
  return {
    allowed: [
      ...(nameOk ? [] : [{ ok: false as const, error: LABEL_ERR.name }]),
      ...(colorOk ? [] : [{ ok: false as const, error: LABEL_ERR.color }]),
    ],
  }
}
function labelReached(history: LabelHistory, expected: Expected): string[] {
  if (history.kind === 'other') return ['not-an-object']
  const accepted = expected.allowed.some((outcome) => outcome.ok)
  const states = [accepted ? 'accepted' : 'field-invalid']
  if (accepted && history.color === undefined) states.push('no-color')
  if (accepted && typeof history.name === 'string' && history.name !== history.name.trim()) states.push('trimmed')
  return states
}

function labelDriver(history: LabelHistory, observe: (checkpoint: string, value: unknown) => void) {
  const text = labelText(history)
  try {
    observe('result', parseNewLabel(text === undefined ? undefined : JSON.parse(text)))
  } catch (error) {
    observe('result', { threw: String(error) })
  }
}

const label = (name: Slot, color: Slot = undefined): LabelHistory => ({ kind: 'object', name, color, extra: undefined })

const LABEL_LAW = 'new label body'
oracleProperty({
  id: 'issue-input/new-label',
  owns: ['worker/issue-input.ts#parseNewLabel'],
  law: {
    statement:
      'For every JSON body, parseNewLabel accepts exactly a plain object whose name is a string with something to see and at most 40 code points once trimmed, and whose color is absent or one of red, orange, green, blue, purple, gray; it returns the trimmed name and the color as sent, ignores other fields, refuses the rest with the message of one invalid part, and never throws.',
    authority:
      "worker/issue-input.test.ts 'a new label needs a name; its color is optional but must be known'; worker/issue-input.ts error messages; the labels.color CHECK in migrations/0001_issues.sql; docs/data.md ('a new label takes the least-used color unless one is given', 'limits count characters as people do'); Decision by Nick (GitHub Reuzehagel), 2026-12-11: the name is trimmed with JavaScript's trim, so invisible characters at its ends stay; a null color is refused, not read as absent",
    limits:
      'Which invalid part a refusal names is open. Whether a name is already taken (COLLATE NOCASE) is checked by the Worker. Lone surrogates count as visible and as one character. color: undefined is compared as a value, not as a missing key.',
  },
  histories: {
    arbitrary: labelArbitrary,
    runs: 300,
    fixedSeeds: [20261211],
    states: ['accepted', 'trimmed', 'no-color', 'field-invalid', 'not-an-object'],
    constructed: [
      { name: 'padded name, no color', enters: ['accepted', 'trimmed', 'no-color'], build: () => label(' Docs ') },
      { name: 'forty emoji', enters: ['accepted', 'no-color'], build: () => label('😀'.repeat(40)) },
      { name: 'padded to one over the limit', enters: ['accepted', 'trimmed', 'no-color'], build: () => label(` ${'x'.repeat(40)} `) },
      { name: 'gray', enters: ['accepted'], build: () => label('Bug', 'gray') },
      { name: 'invisible character kept at the end', enters: ['accepted', 'no-color'], build: () => label('Docs​') },
      { name: 'forty-one emoji', enters: ['field-invalid'], build: () => label('😀'.repeat(41)) },
      { name: 'an invisible name', enters: ['field-invalid'], build: () => label(' ​ ') },
      { name: 'an unknown color', enters: ['field-invalid'], build: () => label('Docs', 'pink') },
      { name: 'a null color', enters: ['field-invalid'], build: () => label('Docs', null) },
      { name: 'a capitalized color', enters: ['field-invalid'], build: () => label('Docs', 'Red') },
      { name: 'a name that is a number and a bad color', enters: ['field-invalid'], build: () => label(42, 'pink') },
      { name: 'an array body', enters: ['not-an-object'], build: (): LabelHistory => ({ kind: 'other', value: ['x'] }) },
    ],
  },
  model: labelModel,
  reached: (history, _trace, expected) => labelReached(history, expected),
  driver: labelDriver,
  check: check(LABEL_LAW),
  calibrations: [
    {
      name: 'name stored untrimmed',
      law: LABEL_LAW,
      history: { constructed: 'padded name, no color' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { name: ' Docs ', color: undefined } })),
    },
    {
      name: 'null color read as absent',
      law: LABEL_LAW,
      history: { constructed: 'a null color' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { name: 'Docs', color: null } })),
    },
    {
      name: 'limit counted in UTF-16 units',
      law: LABEL_LAW,
      history: { constructed: 'forty emoji' },
      corrupt: (trace) => withResult(trace, () => ({ ok: false, error: LABEL_ERR.name })),
    },
  ],
})

// A label made in an issue's properties is set on the issue next (issue-properties.tsx), so a patch must keep the name.
const ROUND_TRIP_LAW = 'a new label fits on an issue'
oracleProperty({
  id: 'issue-input/new-label-on-issue',
  owns: ['worker/issue-input.ts#parseNewLabel', 'worker/issue-input.ts#parseIssuePatch'],
  law: {
    statement: 'For every body parseNewLabel accepts, parseIssuePatch({ labels: [name] }) accepts the returned name and keeps it unchanged.',
    authority:
      "src/components/issues/issue-properties.tsx (creates the label, then sets the issue's labels to [...issue.labels, label.name]); the issue patch body law",
    limits: 'Only one new name is set at a time, as the client does; the patch law covers lists of names.',
  },
  histories: {
    arbitrary: labelArbitrary,
    runs: 300,
    fixedSeeds: [20261211],
    states: ['set-on-issue'],
    measured: ['not-created'],
    constructed: [
      { name: 'padded name', enters: ['set-on-issue'], build: () => label(' Docs ') },
      { name: 'forty emoji', enters: ['set-on-issue'], build: () => label('😀'.repeat(40)) },
      { name: 'invisible character at the end', enters: ['set-on-issue'], build: () => label('Docs​') },
    ],
  },
  model: (history) => {
    const { name } = labelModel(history)
    return { allowed: name === undefined ? [] : [{ ok: true, value: { labels: [name] } }] }
  },
  reached: (_history, _trace, expected) => [expected.allowed.length > 0 ? 'set-on-issue' : 'not-created'],
  driver: (history, observe) => {
    const text = labelText(history)
    const created = parseNewLabel(text === undefined ? undefined : JSON.parse(text))
    if (!created.ok) return
    try {
      observe('result', parseIssuePatch(JSON.parse(JSON.stringify({ labels: [created.value.name] }))))
    } catch (error) {
      observe('result', { threw: String(error) })
    }
  },
  check: (_history, observations, expected) => {
    const result = observations.find((observation) => observation.checkpoint === 'result')
    if (expected.allowed.length === 0)
      return result === undefined
        ? pass
        : violation('result', 'a refused label was set on an issue', ROUND_TRIP_LAW, { actual: result.value, expected: 'no patch' })
    return differs('result', ROUND_TRIP_LAW, result?.value, expected.allowed[0]) ?? pass
  },
  calibrations: [
    {
      name: 'patch trims the end again',
      law: ROUND_TRIP_LAW,
      history: { constructed: 'invisible character at the end' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { labels: ['Docs'] } })),
    },
    {
      name: 'patch refuses the name',
      law: ROUND_TRIP_LAW,
      history: { constructed: 'forty emoji' },
      corrupt: (trace) => withResult(trace, () => ({ ok: false, error: ERR.labels })),
    },
  ],
})

// Label changes. The same bodies as a new label: here the name is optional too, and a body must change something.
const LABEL_PATCH_LAW = 'label patch body'
function labelPatchModel(history: LabelHistory): Expected {
  if (history.kind === 'other') return { allowed: [{ ok: false, error: ERR.body }] }
  const { name, color } = history
  const nameOk = name === undefined || (typeof name === 'string' && !blank(name.trim()) && codePoints(name.trim()) <= 40)
  const colorOk = color === undefined || (typeof color === 'string' && LABEL_COLORS.includes(color))
  if (!nameOk || !colorOk) {
    return {
      allowed: [
        ...(nameOk ? [] : [{ ok: false as const, error: LABEL_ERR.name }]),
        ...(colorOk ? [] : [{ ok: false as const, error: LABEL_ERR.color }]),
      ],
    }
  }
  if (name === undefined && color === undefined) return { allowed: [{ ok: false, error: ERR.nothing }] }
  // Only the fields the body holds: a patch that names no color leaves the color alone.
  return {
    allowed: [{ ok: true, value: { ...(name === undefined ? {} : { name: (name as string).trim() }), ...(color === undefined ? {} : { color }) } }],
  }
}

oracleProperty({
  id: 'issue-input/label-patch',
  owns: ['worker/issue-input.ts#parseLabelPatch'],
  law: {
    statement:
      'For every JSON body, parseLabelPatch accepts exactly a plain object whose name, when present, is a string with something to see and at most 40 code points once trimmed, whose color, when present, is one of red, orange, green, blue, purple, gray, and which holds at least one of the two; it returns only the fields present, the name trimmed and the color as sent, ignores other fields, refuses the rest with Body must be a JSON object, Nothing to update or the message of one invalid field, and never throws.',
    authority:
      "Decision by Nick (GitHub Reuzehagel), 2026-12-12: a label patch takes the new label's name rule and colors; a null name or color is refused, not read as absent; a body with only unknown fields is Nothing to update. The labels.color CHECK in migrations/0001_issues.sql; worker/issue-input.ts error messages; docs/data.md ('PATCH /api/labels/:name renames it ... or changes its color')",
    limits:
      'Which invalid field a refusal names is open. Whether the label exists, and whether another label already has the new name (COLLATE NOCASE), are checked by the Worker. Lone surrogates count as visible and as one character.',
  },
  histories: {
    arbitrary: labelArbitrary,
    runs: 300,
    fixedSeeds: [20261212],
    states: ['accepted', 'trimmed', 'name-only', 'color-only', 'nothing', 'field-invalid', 'not-an-object'],
    constructed: [
      { name: 'padded name only', enters: ['accepted', 'trimmed', 'name-only'], build: () => label(' Docs ') },
      { name: 'forty emoji', enters: ['accepted', 'name-only'], build: () => label('😀'.repeat(40)) },
      { name: 'color only', enters: ['accepted', 'color-only'], build: () => label(undefined, 'blue') },
      { name: 'name and color', enters: ['accepted', 'trimmed'], build: () => label(` ${'x'.repeat(40)} `, 'gray') },
      {
        name: 'an unknown field only',
        enters: ['nothing'],
        build: (): LabelHistory => ({ kind: 'object', name: undefined, color: undefined, extra: 'id' }),
      },
      { name: 'a null name', enters: ['field-invalid'], build: () => label(null, 'red') },
      { name: 'a null color', enters: ['field-invalid'], build: () => label(undefined, null) },
      { name: 'forty-one emoji', enters: ['field-invalid'], build: () => label('😀'.repeat(41)) },
      { name: 'an invisible name and a capitalized color', enters: ['field-invalid'], build: () => label(' ​ ', 'Red') },
      { name: 'not JSON', enters: ['not-an-object'], build: (): LabelHistory => ({ kind: 'other', value: undefined }) },
    ],
  },
  model: labelPatchModel,
  reached: (history: LabelHistory, _trace, expected: Expected) => {
    if (history.kind === 'other') return ['not-an-object']
    const outcome = expected.allowed[0]!
    if (!outcome.ok) return ['error' in outcome && outcome.error === ERR.nothing ? 'nothing' : 'field-invalid']
    const states = ['accepted']
    if (typeof history.name === 'string' && history.name !== history.name.trim()) states.push('trimmed')
    if (history.color === undefined) states.push('name-only')
    if (history.name === undefined) states.push('color-only')
    return states
  },
  driver: (history: LabelHistory, observe) => {
    const text = labelText(history)
    try {
      observe('result', parseLabelPatch(text === undefined ? undefined : JSON.parse(text)))
    } catch (error) {
      observe('result', { threw: String(error) })
    }
  },
  check: check(LABEL_PATCH_LAW),
  calibrations: [
    {
      name: 'name stored untrimmed',
      law: LABEL_PATCH_LAW,
      history: { constructed: 'padded name only' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { name: ' Docs ' } })),
    },
    {
      name: 'absent color filled in',
      law: LABEL_PATCH_LAW,
      history: { constructed: 'padded name only' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { name: 'Docs', color: 'gray' } })),
    },
    {
      name: 'empty patch accepted',
      law: LABEL_PATCH_LAW,
      history: { constructed: 'an unknown field only' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: {} })),
    },
    {
      name: 'null name read as absent',
      law: LABEL_PATCH_LAW,
      history: { constructed: 'a null name' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { color: 'red' } })),
    },
  ],
})

// New projects. A body with a name and a key, or anything else; the names are the label names above.
type ProjectHistory = { kind: 'object'; name: Slot; key: Slot; extra: string | undefined } | OtherBody
const PROJECT_ERR = { name: 'name must be 1 to 40 characters', key: 'key must be 2 to 5 letters or digits, starting with a letter' }
// Keys at, under and over the length limit, padded, lowercase, starting with a digit, with a dash, and letters whose
// uppercase is ASCII ('ß' is 'SS', 'ı' is 'I') or isn't ('é').
const projectKeys = [
  'WEB',
  'web',
  ' web ',
  ' Web ',
  'W',
  'WE',
  'OP',
  'TCK1',
  'TCK12',
  'WEBSI',
  'WEBSIT',
  '1AB',
  'A-B',
  'A B',
  'ß',
  'ıb',
  'éa',
  '',
  ' ',
  'WEB\n',
]
const projectArbitrary = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constant('object' as const),
      name: fc.option(
        fc.oneof(
          { arbitrary: fc.constantFrom<Json>(...labelNames, ' Website ', 'Website', 'Tack', 'Ops', 'Straße'), weight: 4 },
          { arbitrary: fc.constantFrom<Json>(42, null), weight: 1 },
        ),
        { nil: undefined, freq: 8 },
      ),
      key: fc.option(
        fc.oneof(
          { arbitrary: fc.constantFrom<Json>(...projectKeys), weight: 4 },
          { arbitrary: fc.string({ unit: 'binary', maxLength: 6 }), weight: 2 },
          { arbitrary: fc.constantFrom<Json>(42, null, ['WEB']), weight: 1 },
        ),
        { nil: undefined, freq: 8 },
      ),
      extra: fc.option(fc.constantFrom('id', '__proto__', 'toString'), { nil: undefined }),
    }),
    weight: 6,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant('other' as const),
      value: fc.option(fc.oneof(fc.constantFrom<Json>(null, true, 0, 'x'), fc.array(fc.constantFrom('todo', 'x'), { maxLength: 2 })), {
        nil: undefined,
      }),
    }),
    weight: 1,
  },
) as fc.Arbitrary<ProjectHistory>

function projectText(history: ProjectHistory): string | undefined {
  if (history.kind === 'other') return history.value === undefined ? undefined : JSON.stringify(history.value)
  const entries = (['name', 'key'] as const)
    .filter((field) => history[field] !== undefined)
    .map((field) => `${JSON.stringify(field)}:${JSON.stringify(history[field])}`)
  if (history.extra !== undefined) entries.push(`${JSON.stringify(history.extra)}:99`)
  return `{${entries.join(',')}}`
}

// The project rules: the name as a label's; the key trimmed, uppercased, then a letter and 1 to 4 letters or digits
// (Nick's decision, 2026-12-12). Both invalid: either message. A missing field is invalid.
function projectModel(history: ProjectHistory): Expected {
  if (history.kind === 'other') return { allowed: [{ ok: false, error: ERR.body }] }
  const { name, key } = history
  const nameOk = typeof name === 'string' && !blank(name.trim()) && codePoints(name.trim()) <= 40
  const stored = typeof key === 'string' ? key.trim().toUpperCase() : undefined
  const keyOk = stored !== undefined && /^[A-Z][A-Z0-9]{1,4}$/.test(stored)
  if (nameOk && keyOk) return { allowed: [{ ok: true, value: { name: name.trim(), key: stored } }] }
  return {
    allowed: [
      ...(nameOk ? [] : [{ ok: false as const, error: PROJECT_ERR.name }]),
      ...(keyOk ? [] : [{ ok: false as const, error: PROJECT_ERR.key }]),
    ],
  }
}
function projectReached(history: ProjectHistory, expected: Expected): string[] {
  if (history.kind === 'other') return ['not-an-object']
  const accepted = expected.allowed.some((outcome) => outcome.ok)
  const states = [accepted ? 'accepted' : 'field-invalid']
  if (accepted && typeof history.key === 'string' && history.key !== history.key.trim().toUpperCase()) states.push('key-changed')
  return states
}

function projectDriver(history: ProjectHistory, observe: (checkpoint: string, value: unknown) => void) {
  const text = projectText(history)
  try {
    observe('result', parseNewProject(text === undefined ? undefined : JSON.parse(text)))
  } catch (error) {
    observe('result', { threw: String(error) })
  }
}

const project = (name: Slot, key: Slot): ProjectHistory => ({ kind: 'object', name, key, extra: undefined })

const PROJECT_LAW = 'new project body'
oracleProperty({
  id: 'issue-input/new-project',
  owns: ['worker/issue-input.ts#parseNewProject'],
  law: {
    statement:
      'For every JSON body, parseNewProject accepts exactly a plain object whose name is a string with something to see and at most 40 code points once trimmed, and whose key is a string that, trimmed and uppercased, is a letter A to Z followed by 1 to 4 letters A to Z or digits; it returns the trimmed name and that key, ignores other fields, refuses the rest with the message of one invalid part, and never throws.',
    authority:
      'Decision by Nick (GitHub Reuzehagel), 2026-12-12: a project has a name and a 2 to 5 letter key, its key trimmed and uppercased then a letter followed by 1 to 4 letters or digits; the name follows the label name rule (worker/issue-input.ts parseNewLabel)',
    limits:
      'Which invalid part a refusal names is open. Whether a key is already taken is checked by the Worker (the projects.key UNIQUE constraint).',
  },
  histories: {
    arbitrary: projectArbitrary,
    runs: 300,
    fixedSeeds: [20261212],
    states: ['accepted', 'key-changed', 'field-invalid', 'not-an-object'],
    constructed: [
      { name: 'padded name and lowercase key', enters: ['accepted', 'key-changed'], build: () => project(' Website ', ' web ') },
      { name: 'five characters', enters: ['accepted'], build: () => project('Tack', 'TCK12') },
      { name: 'two characters', enters: ['accepted'], build: () => project('Ops', 'OP') },
      { name: 'a key that uppercases to ASCII', enters: ['accepted', 'key-changed'], build: () => project('Straße', 'ß') },
      { name: 'one character', enters: ['field-invalid'], build: () => project('Website', 'W') },
      { name: 'six characters', enters: ['field-invalid'], build: () => project('Website', 'WEBSIT') },
      { name: 'starts with a digit', enters: ['field-invalid'], build: () => project('Website', '1AB') },
      { name: 'a dash inside', enters: ['field-invalid'], build: () => project('Website', 'A-B') },
      { name: 'a letter outside A to Z', enters: ['field-invalid'], build: () => project('Website', 'éa') },
      { name: 'no key', enters: ['field-invalid'], build: () => project('Website', undefined) },
      { name: 'an invisible name', enters: ['field-invalid'], build: () => project(' ​ ', 'WEB') },
      { name: 'a name that is a number and a bad key', enters: ['field-invalid'], build: () => project(42, 'W') },
      { name: 'an array body', enters: ['not-an-object'], build: (): ProjectHistory => ({ kind: 'other', value: ['x'] }) },
    ],
  },
  model: projectModel,
  reached: (history, _trace, expected) => projectReached(history, expected),
  driver: projectDriver,
  check: check(PROJECT_LAW),
  calibrations: [
    {
      name: 'key kept lowercase',
      law: PROJECT_LAW,
      history: { constructed: 'padded name and lowercase key' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { name: 'Website', key: 'web' } })),
    },
    {
      name: 'name stored untrimmed',
      law: PROJECT_LAW,
      history: { constructed: 'padded name and lowercase key' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { name: ' Website ', key: 'WEB' } })),
    },
    {
      name: 'one-character key accepted',
      law: PROJECT_LAW,
      history: { constructed: 'one character' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { name: 'Website', key: 'W' } })),
    },
  ],
})

// Project patches: any of name, key and archived, or anything else. Names and keys come from the new-project lists.
type ProjectPatchHistory = { kind: 'object'; name: Slot; key: Slot; archived: Slot; extra: string | undefined } | OtherBody
const PATCH_FIELDS = ['name', 'key', 'archived'] as const
const ARCHIVED_ERR = 'archived must be true or false'
const projectPatchArbitrary = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constant('object' as const),
      name: fc.option(
        fc.oneof(
          { arbitrary: fc.constantFrom<Json>(...labelNames, ' Website ', 'Website', 'Straße'), weight: 4 },
          { arbitrary: fc.constantFrom<Json>(42, null), weight: 1 },
        ),
        { nil: undefined, freq: 2 },
      ),
      key: fc.option(
        fc.oneof(
          { arbitrary: fc.constantFrom<Json>(...projectKeys), weight: 4 },
          { arbitrary: fc.string({ unit: 'binary', maxLength: 6 }), weight: 2 },
          { arbitrary: fc.constantFrom<Json>(42, null, ['WEB']), weight: 1 },
        ),
        { nil: undefined, freq: 2 },
      ),
      // Booleans, and the near misses a client could send for them.
      archived: fc.option(fc.constantFrom<Json>(true, false, null, 0, 1, 'true', 'false', []), { nil: undefined, freq: 2 }),
      extra: fc.option(fc.constantFrom('id', '__proto__', 'toString', 'formerKeys'), { nil: undefined }),
    }),
    weight: 6,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant('other' as const),
      value: fc.option(fc.oneof(fc.constantFrom<Json>(null, true, 0, 'x'), fc.array(fc.constantFrom('todo', 'x'), { maxLength: 2 })), {
        nil: undefined,
      }),
    }),
    weight: 1,
  },
) as fc.Arbitrary<ProjectPatchHistory>

function projectPatchText(history: ProjectPatchHistory): string | undefined {
  if (history.kind === 'other') return history.value === undefined ? undefined : JSON.stringify(history.value)
  const entries = PATCH_FIELDS.filter((field) => history[field] !== undefined).map(
    (field) => `${JSON.stringify(field)}:${JSON.stringify(history[field])}`,
  )
  if (history.extra !== undefined) entries.push(`${JSON.stringify(history.extra)}:99`)
  return `{${entries.join(',')}}`
}

// Each present field's rule: name and key as a new project's (Nick's decision, 2026-12-12), archived a boolean. A
// field that is present must be valid; one or more invalid allow any of their messages; none present is nothing to
// update; otherwise exactly the present fields, as stored.
function projectPatchModel(history: ProjectPatchHistory): Expected {
  if (history.kind === 'other') return { allowed: [{ ok: false, error: ERR.body }] }
  const rule = (field: (typeof PATCH_FIELDS)[number], raw: Json): Option => {
    if (field === 'name')
      return typeof raw === 'string' && !blank(raw.trim()) && codePoints(raw.trim()) <= 40 ? { value: raw.trim() } : { error: PROJECT_ERR.name }
    if (field === 'key') {
      const stored = typeof raw === 'string' ? raw.trim().toUpperCase() : ''
      return /^[A-Z][A-Z0-9]{1,4}$/.test(stored) ? { value: stored } : { error: PROJECT_ERR.key }
    }
    return typeof raw === 'boolean' ? { value: raw } : { error: ARCHIVED_ERR }
  }
  const present = PATCH_FIELDS.flatMap((field) => (history[field] === undefined ? [] : [[field, rule(field, history[field])] as const]))
  if (present.length === 0) return { allowed: [{ ok: false, error: ERR.nothing }] }
  const errors = present.flatMap(([, option]) => ('error' in option ? [{ ok: false as const, error: option.error }] : []))
  if (errors.length > 0) return { allowed: errors }
  return { allowed: [{ ok: true, value: Object.fromEntries(present.map(([field, option]) => [field, (option as { value: unknown }).value])) }] }
}
function projectPatchReached(history: ProjectPatchHistory, expected: Expected): string[] {
  if (history.kind === 'other') return ['not-an-object']
  const outcome = expected.allowed[0]!
  if (outcome.ok) return ['accepted', ...PATCH_FIELDS.filter((field) => field in outcome.value).map((field) => `${field}-set`)]
  return [outcome.error === ERR.nothing ? 'nothing' : 'field-invalid']
}

function projectPatchDriver(history: ProjectPatchHistory, observe: (checkpoint: string, value: unknown) => void) {
  const text = projectPatchText(history)
  try {
    observe('result', parseProjectPatch(text === undefined ? undefined : JSON.parse(text)))
  } catch (error) {
    observe('result', { threw: String(error) })
  }
}

const projectPatch = (fields: Partial<Record<(typeof PATCH_FIELDS)[number], Slot>> & { extra?: string }): ProjectPatchHistory => ({
  kind: 'object',
  name: undefined,
  key: undefined,
  archived: undefined,
  extra: undefined,
  ...fields,
})

const PROJECT_PATCH_LAW = 'project patch body'
oracleProperty({
  id: 'issue-input/project-patch',
  owns: ['worker/issue-input.ts#parseProjectPatch'],
  law: {
    statement:
      "For every JSON body, parseProjectPatch accepts exactly a plain object holding at least one of name, key and archived, each one present valid: name and key by parseNewProject's rules (name trimmed, something to see and at most 40 code points; key trimmed and uppercased, a letter A to Z then 1 to 4 letters A to Z or digits), archived true or false. It returns exactly the present ones as stored, ignores other fields, refuses a body with none of them with 'Nothing to update', refuses an invalid one with the message of one invalid field, and never throws.",
    authority:
      "Decision by Nick (GitHub Reuzehagel), 2026-12-12: a project patch renames, rekeys, archives or unarchives a project; name and key follow parseNewProject's rules; archived is a boolean, null refused; a patch with none of them is 'Nothing to update', as an issue patch is",
    limits:
      'Which invalid field a refusal names is open. Whether the key is taken, and whether the project may be archived (the last open one may not), are checked by the Worker after parsing, in worker/api-projects.test.ts.',
  },
  histories: {
    arbitrary: projectPatchArbitrary,
    runs: 300,
    fixedSeeds: [20261212],
    states: ['accepted', 'name-set', 'key-set', 'archived-set', 'field-invalid', 'nothing', 'not-an-object'],
    constructed: [
      { name: 'a padded name', enters: ['accepted', 'name-set'], build: () => projectPatch({ name: ' Website ' }) },
      { name: 'a lowercase padded key', enters: ['accepted', 'key-set'], build: () => projectPatch({ key: ' web ' }) },
      { name: 'archive', enters: ['accepted', 'archived-set'], build: () => projectPatch({ archived: true }) },
      { name: 'unarchive', enters: ['accepted', 'archived-set'], build: () => projectPatch({ archived: false }) },
      {
        name: 'all three',
        enters: ['accepted', 'name-set', 'key-set', 'archived-set'],
        build: () => projectPatch({ name: 'Website', key: 'OP', archived: false }),
      },
      { name: 'archived null', enters: ['field-invalid'], build: () => projectPatch({ archived: null }) },
      { name: 'archived as text', enters: ['field-invalid'], build: () => projectPatch({ archived: 'true' }) },
      { name: 'archived as a number', enters: ['field-invalid'], build: () => projectPatch({ archived: 1 }) },
      { name: 'a one-character key', enters: ['field-invalid'], build: () => projectPatch({ key: 'W' }) },
      { name: 'a key starting with a digit', enters: ['field-invalid'], build: () => projectPatch({ key: '1AB' }) },
      { name: 'an invisible name', enters: ['field-invalid'], build: () => projectPatch({ name: ' ​ ' }) },
      { name: 'a forty-one character name', enters: ['field-invalid'], build: () => projectPatch({ name: 'x'.repeat(41) }) },
      { name: 'a good name and a bad key', enters: ['field-invalid'], build: () => projectPatch({ name: 'Website', key: 'WEBSIT' }) },
      { name: 'only an unknown field', enters: ['nothing'], build: () => projectPatch({ extra: 'id' }) },
      { name: 'an empty object', enters: ['nothing'], build: () => projectPatch({}) },
      {
        name: 'an unknown field beside a name',
        enters: ['accepted', 'name-set'],
        build: () => projectPatch({ name: 'Website', extra: '__proto__' }),
      },
      { name: 'a null body', enters: ['not-an-object'], build: (): ProjectPatchHistory => ({ kind: 'other', value: null }) },
      { name: 'text that is not JSON', enters: ['not-an-object'], build: (): ProjectPatchHistory => ({ kind: 'other', value: undefined }) },
    ],
  },
  model: projectPatchModel,
  reached: (history, _trace, expected) => projectPatchReached(history, expected),
  driver: projectPatchDriver,
  check: check(PROJECT_PATCH_LAW),
  calibrations: [
    {
      name: 'archived null read as absent',
      law: PROJECT_PATCH_LAW,
      history: { constructed: 'archived null' },
      corrupt: (trace) => withResult(trace, () => ({ ok: false, error: ERR.nothing })),
    },
    {
      name: 'archived text accepted',
      law: PROJECT_PATCH_LAW,
      history: { constructed: 'archived as text' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { archived: true } })),
    },
    {
      name: 'absent fields filled in',
      law: PROJECT_PATCH_LAW,
      history: { constructed: 'archive' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { archived: true, key: 'TCK' } })),
    },
    {
      name: 'key kept lowercase',
      law: PROJECT_PATCH_LAW,
      history: { constructed: 'a lowercase padded key' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { key: 'web' } })),
    },
    {
      name: 'empty patch accepted',
      law: PROJECT_PATCH_LAW,
      history: { constructed: 'an empty object' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: {} })),
    },
  ],
})
