/*
This oracle owns what the issue list shows and in what order: which issues a view lets through, the count beside each
filter value, the order of each ordering, and the due state a row shows. It owns `visible`, `countBy`, `ordered` and
`dueState` in `src/components/issues/list-view.ts`, checked on what each returns on this device's clock.

```ts
visible(issues, { filters: { labels: ['Bug'] }, excluded: ['labels'] }) // → the issues without Bug, unlabelled ones too
countBy(issues, view, 'priority') // → per priority, what picking it alone would show
ordered(issues, 'updated') // → most recently updated first, the newest issue first on a tie
ordered(issues, 'priority') // → open issues urgent to none, then finished ones, last finished first
dueState({ dueDate: today, status: 'done' }) // → null: a finished issue is neither due today nor overdue
```

Why does the Today filter show a done issue due today, when its row shows no due state? The filter reads "due today,
whatever its status" and the row reads "open and due today": the two share a day but not a status rule, and an
implementation that derives one from the other gets the other wrong.

Three parts decide the answers. The day: today on this device's calendar, which overdue and today read. The pick: the
values a field has picked, and whether the field is "is not". The key: what an ordering sorts by before its tiebreak.

For every list of issues and every view, an issue shows exactly when the Completed setting lets it through (open; or
All; or Past week and finished 7 days ago or since, or its save not back yet), the sub-issue switch lets it
through (shown, or no parent), and every field with values picked holds one of them, or none of them when the field is
"is not". Status, priority and project hold their value, an issue with no assignee holds Unassigned, labels hold any of
the issue's labels, overdue is open and due before today and today is due today whatever the status. Shown issues keep
the list's order. For every view, field and value, the count beside the value is what the list would show with that
value alone picked as "is" in that field and every other field as it is; values nobody holds have no count. For every
list and ordering, the result is the same issues sorted: Manual lowest place first, Priority urgent to none, Due date
soonest first and no due date last then by priority, Last updated and Created most recent first, and each with the
newest issue first on a tie. Priority and Due date rank what to do next, so under them finished issues come after every
open one, last finished first whatever their priority or due date, one whose save is not back yet as finished just now. For every issue and day, the due state is null with no due date, when finished or when
due later, today when due that day, and overdue before it. The sources are the comments in `list-view.ts` and
`src/data/view.ts`, `list-view.test.ts`, docs/app.md (the filters, Display → Ordering), and a decision by Nick (GitHub
Reuzehagel), 2026-12-19: Last updated and Created break ties by the newest issue first, like the other orderings.
Decision by Nick (GitHub Reuzehagel), 2026-12-23: under Priority and Due date, finished issues come last, last finished first.
Past week includes an issue finished exactly 7 days ago, as a session stays good at its expiry instant (`worker/auth.ts`):
decided by Claude at Nick's request (GitHub Reuzehagel), 2026-12-20.

The model holds its own tables of each field's values, the Completed rule and the orderings' keys, and computes the day
from the history's calendar day, never from production. Histories are up to ten issues with every status, priority,
assignee, project, sub-issue, label set, due day around today (and one past the month's end), finish time and tied
timestamps and places, under every filter, "is not", Completed and sub-issue setting, at any minute of three days. The
driver fakes the clock to the history's moment and calls the functions with no day or time, as the list does.

Limits. A finish in the future (a device clock behind the server's) is not generated: whether Past week shows it is not
decided. Labels are unique per issue and come from three names.
*/
import fc from 'fast-check'
import { vi } from 'vitest'
import { differs, oracleProperty, pass, type Observation } from '@tanstack/oracles'
import type { Issue, Priority, Status } from '@/data/issues'
import type { FilterField, ViewOptions } from '@/data/view'
import { countBy, dueState, ordered, visible } from './list-view'

// From src/data/issues.ts's types and docs/app.md, not from production's tables.
const STATUSES: Status[] = ['backlog', 'todo', 'in-progress', 'in-review', 'done', 'canceled']
const FINISHED: Status[] = ['done', 'canceled']
// Urgent first, no priority last (Display → Ordering → Priority).
const PRIORITIES: Priority[] = ['urgent', 'high', 'medium', 'low', 'none']
const PEOPLE = ['ada', 'grace']
const PROJECTS = [1, 2, 3]
const LABELS = ['Bug', 'UI', 'Docs']
const FIELDS: FilterField[] = ['status', 'priority', 'assignee', 'labels', 'project', 'due']
const ORDERINGS: ViewOptions['ordering'][] = ['manual', 'priority', 'due', 'created', 'updated']
// Timestamps with ties: two issues can be created or updated in the same millisecond (a relation sets both).
const STAMPS = ['2026-11-01T00:00:00.000Z', '2026-12-05T08:00:00.000Z', '2026-12-09T23:59:59.999Z']
const PLACES = [-1.5, 0, 1, 2]
const DAY_MS = 24 * 60 * 60 * 1000
// How long before the history's moment a finished issue was finished; 'unsaved' is its save not back yet.
const FINISHES = {
  unsaved: null,
  'just now': 0,
  '6 days': 6 * DAY_MS,
  'a week less 1 ms': 7 * DAY_MS - 1,
  'a week exactly': 7 * DAY_MS,
  'a week and 1 ms': 7 * DAY_MS + 1,
  '30 days': 30 * DAY_MS,
}
type Finish = keyof typeof FINISHES

type IssueHistory = {
  number: number
  status: Status
  priority: Priority
  assignee: string | null
  project: number
  parent: boolean
  labels: string[]
  // Days from today, or null for no due date; 25 crosses into next year.
  due: number | null
  finish: Finish
  created: number
  updated: number
  place: number
}
type History = {
  issues: IssueHistory[]
  filters: ViewOptions['filters']
  excluded: FilterField[]
  completed: ViewOptions['completed']
  showSubIssues: boolean
  // The moment: day 10, 11 or 12 of December 2026 at a minute of it, on this device's calendar.
  day: number
  minute: number
  field: FilterField
  ordering: ViewOptions['ordering']
}

const pickOf = <T>(values: T[]) =>
  fc.oneof({ arbitrary: fc.subarray(values, { maxLength: 0 }), weight: 3 }, { arbitrary: fc.subarray(values, { minLength: 1 }), weight: 1 })
const issueArbitrary: fc.Arbitrary<IssueHistory> = fc.record({
  number: fc.integer({ min: 1, max: 30 }),
  status: fc.constantFrom(...STATUSES),
  priority: fc.constantFrom(...PRIORITIES),
  assignee: fc.constantFrom(null, ...PEOPLE),
  project: fc.constantFrom(...PROJECTS),
  parent: fc.boolean(),
  labels: fc.subarray(LABELS),
  due: fc.constantFrom(null, -3, -1, 0, 1, 3, 25),
  finish: fc.constantFrom(...(Object.keys(FINISHES) as Finish[])),
  created: fc.integer({ min: 0, max: STAMPS.length - 1 }),
  updated: fc.integer({ min: 0, max: STAMPS.length - 1 }),
  place: fc.integer({ min: 0, max: PLACES.length - 1 }),
})
const historyArbitrary: fc.Arbitrary<History> = fc.record({
  issues: fc.uniqueArray(issueArbitrary, { maxLength: 10, selector: (issue) => issue.number }),
  filters: fc.record({
    status: pickOf(STATUSES),
    priority: pickOf(PRIORITIES),
    assignee: pickOf(['unassigned', ...PEOPLE]),
    labels: pickOf(LABELS),
    project: pickOf(PROJECTS),
    due: pickOf<ViewOptions['filters']['due'][number]>(['overdue', 'today']),
  }),
  excluded: fc.subarray(FIELDS),
  completed: fc.constantFrom<ViewOptions['completed']>('all', 'week', 'none'),
  showSubIssues: fc.boolean(),
  day: fc.integer({ min: 10, max: 12 }),
  minute: fc.integer({ min: 0, max: 24 * 60 - 1 }),
  field: fc.constantFrom(...FIELDS),
  ordering: fc.constantFrom(...ORDERINGS),
})

// A calendar day as YYYY-MM-DD, `offset` days after day `day` of December 2026.
const calendarDay = (day: number, offset: number) => {
  const date = new Date(2026, 11, day + offset)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

type Plan = {
  issues: Issue[]
  view: Pick<ViewOptions, 'filters' | 'excluded' | 'completed' | 'showSubIssues'>
  now: number
  today: string
  field: FilterField
  ordering: ViewOptions['ordering']
}
function resolve(history: History): Plan {
  const now = new Date(2026, 11, history.day, 0, history.minute).getTime()
  const issues = history.issues.map((one): Issue => {
    const finished = FINISHED.includes(one.status)
    const ago = FINISHES[one.finish]
    return {
      number: one.number,
      title: `Issue ${one.number}`,
      description: '',
      status: one.status,
      priority: one.priority,
      assigneeId: one.assignee,
      parentNumber: one.parent ? 99 : null,
      projectId: one.project,
      key: `TCK-${one.number}`,
      formerKeys: [],
      labels: one.labels,
      documents: [],
      relations: [],
      dueDate: one.due === null ? null : calendarDay(history.day, one.due),
      sortOrder: PLACES[one.place]!,
      createdAt: STAMPS[one.created]!,
      updatedAt: STAMPS[one.updated]!,
      // An open issue has no finish time; a finished one may not have its save back yet.
      completedAt: finished && ago !== null ? new Date(now - ago).toISOString() : null,
    }
  })
  const { filters, excluded, completed, showSubIssues } = history
  return {
    issues,
    view: { filters, excluded, completed, showSubIssues },
    now,
    today: calendarDay(history.day, 0),
    field: history.field,
    ordering: history.ordering,
  }
}

// The model. Each rule is a sentence of the law block.
const isFinished = (issue: Issue) => FINISHED.includes(issue.status)
const isOverdue = (issue: Issue, today: string) => !isFinished(issue) && issue.dueDate !== null && issue.dueDate < today
// What an issue holds in each field.
const held = (issue: Issue, field: FilterField, today: string): unknown[] => {
  switch (field) {
    case 'status':
      return [issue.status]
    case 'priority':
      return [issue.priority]
    case 'assignee':
      return [issue.assigneeId ?? 'unassigned']
    case 'labels':
      return issue.labels
    case 'project':
      return [issue.projectId]
    case 'due':
      return [...(isOverdue(issue, today) ? ['overdue'] : []), ...(issue.dueDate === today ? ['today'] : [])]
  }
}
const lets = (plan: Plan, view: Plan['view'], issue: Issue) => {
  const finishedAt = issue.completedAt === null ? null : Date.parse(issue.completedAt)
  const completed =
    !isFinished(issue) || view.completed === 'all' || (view.completed === 'week' && (finishedAt === null || plan.now - finishedAt <= 7 * DAY_MS))
  const picks = FIELDS.every((field) => {
    const picked = view.filters[field] as unknown[]
    if (picked.length === 0) return true
    const holds = held(issue, field, plan.today).some((value) => picked.includes(value))
    return view.excluded.includes(field) ? !holds : holds
  })
  return completed && (view.showSubIssues || issue.parentNumber === null) && picks
}
const shownModel = (plan: Plan, view = plan.view) => plan.issues.filter((issue) => lets(plan, view, issue)).map((issue) => issue.number)
const DOMAIN: Record<FilterField, unknown[]> = {
  status: STATUSES,
  priority: PRIORITIES,
  assignee: ['unassigned', ...PEOPLE],
  labels: LABELS,
  project: PROJECTS,
  due: ['overdue', 'today'],
}
const byKey = (a: [unknown, number], b: [unknown, number]) => String(a[0]).localeCompare(String(b[0]))
const countsModel = (plan: Plan): [unknown, number][] =>
  DOMAIN[plan.field]
    .map((value): [unknown, number] => {
      const alone = {
        ...plan.view,
        filters: { ...plan.view.filters, [plan.field]: [value] },
        excluded: plan.view.excluded.filter((one) => one !== plan.field),
      }
      return [value, shownModel(plan, alone).length]
    })
    .filter(([, count]) => count > 0)
    .sort(byKey)
// What each ordering sorts by, smaller first, before the newest-issue tiebreak. Priority and Due date start with open (0)
// or finished (1), and a finished issue's key goes on with its finish alone.
const RANKS_OPEN_WORK: ViewOptions['ordering'][] = ['priority', 'due']
const sortKey = (issue: Issue, ordering: ViewOptions['ordering']): (number | string)[] => {
  if (RANKS_OPEN_WORK.includes(ordering) && isFinished(issue)) return [1, issue.completedAt === null ? -Infinity : -Date.parse(issue.completedAt)]
  switch (ordering) {
    case 'manual':
      return [issue.sortOrder]
    case 'priority':
      return [0, PRIORITIES.indexOf(issue.priority)]
    case 'due':
      return [0, issue.dueDate === null ? 1 : 0, issue.dueDate ?? '', PRIORITIES.indexOf(issue.priority)]
    case 'created':
      return [-Date.parse(issue.createdAt)]
    case 'updated':
      return [-Date.parse(issue.updatedAt)]
  }
}
const compareKeys = (a: (number | string)[], b: (number | string)[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]! ? -1 : 1
  return 0
}
const orderedModel = (plan: Plan) =>
  [...plan.issues]
    .sort((a, b) => compareKeys(sortKey(a, plan.ordering), sortKey(b, plan.ordering)) || b.number - a.number)
    .map((issue) => issue.number)
const dueModel = (plan: Plan) =>
  plan.issues.map((issue) => {
    if (issue.dueDate === null || isFinished(issue) || issue.dueDate > plan.today) return null
    return issue.dueDate === plan.today ? 'today' : 'overdue'
  })

// The driver: the clock faked to the history's moment, and the functions called with no day or time, as the list calls them.
function driver(plan: Plan, observe: (checkpoint: string, value: unknown) => void) {
  vi.useFakeTimers({ now: plan.now, toFake: ['Date'] })
  try {
    observe(
      'shown',
      visible(plan.issues, plan.view).map((issue) => issue.number),
    )
    observe('counts', [...countBy(plan.issues, plan.view, plan.field)].sort(byKey))
    observe(
      'ordered',
      ordered(plan.issues, plan.ordering).map((issue) => issue.number),
    )
    observe(
      'due',
      plan.issues.map((issue) => dueState(issue)),
    )
  } catch (error) {
    observe('threw', String(error))
  } finally {
    vi.useRealTimers()
  }
}
const observed = (observations: ReadonlyArray<Observation>, checkpoint: string) => observations.find((one) => one.checkpoint === checkpoint)?.value
const withValue = (trace: ReadonlyArray<Observation>, checkpoint: string, value: unknown) =>
  trace.map((one) => (one.checkpoint === checkpoint ? { ...one, value } : one))
const checkOne = (law: string, checkpoint: string) => (_plan: Plan, observations: ReadonlyArray<Observation>, expected: { value: unknown }) =>
  differs('threw', law, observed(observations, 'threw'), undefined) ??
  differs(checkpoint, law, observed(observations, checkpoint), expected.value) ??
  pass

// Builds a history inside the arbitrary's bounds from the parts a constructed history needs.
const issueAt = (number: number, patch: Partial<IssueHistory> = {}): IssueHistory => ({
  number,
  status: 'todo',
  priority: 'none',
  assignee: null,
  project: 1,
  parent: false,
  labels: [],
  due: null,
  finish: 'unsaved',
  created: 0,
  updated: 0,
  place: 0,
  ...patch,
})
const noPicks: ViewOptions['filters'] = { status: [], priority: [], assignee: [], labels: [], project: [], due: [] }
const historyOf = (issues: IssueHistory[], patch: Partial<History> = {}): History => ({
  issues,
  filters: noPicks,
  excluded: [],
  completed: 'all',
  showSubIssues: true,
  day: 12,
  minute: 12 * 60,
  field: 'status',
  ordering: 'priority',
  ...patch,
})
const SEEDS = [20261219]

const SHOWN_LAW = 'a view shows exactly the issues it lets through'
oracleProperty({
  id: 'list-view/shown',
  owns: ['src/components/issues/list-view.ts#visible'],
  law: {
    statement:
      'For every list of issues and every view, an issue shows exactly when Completed lets it through (open; All; or Past week and finished 7 days ago or since, or its save not back), the sub-issue switch lets it through, and every field with values picked holds one of them, or none when the field is "is not"; shown issues keep the list\'s order.',
    authority:
      "src/components/issues/list-view.ts ('Filters are OR within a field and AND across fields; an empty field doesn't filter. A field in `excluded` turns around'; 'Overdue is open and past due; today is due today, whatever its status'); src/data/view.ts (Completed: 'all of them, the ones finished in the past week, or none'); list-view.test.ts; docs/app.md (the filters); decided by Claude at Nick's request (GitHub Reuzehagel), 2026-12-20: Past week includes a finish exactly 7 days ago",
    limits: 'A finish in the future is not generated. Labels come from three names, unique per issue.',
  },
  histories: {
    arbitrary: historyArbitrary,
    runs: 150,
    fixedSeeds: SEEDS,
    states: ['is-not', 'two-fields', 'unassigned', 'overdue', 'today-finished', 'week-recent', 'week-edge', 'week-old', 'week-unsaved', 'sub-hidden'],
    constructed: [
      {
        name: 'labels is not Bug',
        enters: ['is-not'],
        build: (): History =>
          historyOf([issueAt(1, { labels: ['Bug'] }), issueAt(2, { labels: ['Bug', 'UI'] }), issueAt(3, { labels: ['UI'] }), issueAt(4)], {
            filters: { ...noPicks, labels: ['Bug'] },
            excluded: ['labels'],
          }),
      },
      {
        name: 'high or urgent, and UI',
        enters: ['two-fields'],
        build: (): History =>
          historyOf(
            [
              issueAt(1, { priority: 'high', labels: ['Bug'] }),
              issueAt(2, { priority: 'urgent', labels: ['UI'] }),
              issueAt(3, { priority: 'high', labels: ['UI'] }),
            ],
            { filters: { ...noPicks, priority: ['high', 'urgent'], labels: ['UI'] } },
          ),
      },
      {
        name: 'unassigned',
        enters: ['unassigned'],
        build: (): History => historyOf([issueAt(1, { assignee: 'ada' }), issueAt(2)], { filters: { ...noPicks, assignee: ['unassigned'] } }),
      },
      {
        name: 'overdue',
        enters: ['overdue'],
        build: (): History =>
          historyOf([issueAt(1, { due: -1 }), issueAt(2, { due: -1, status: 'done' }), issueAt(3, { due: 0 }), issueAt(4, { due: 1 })], {
            filters: { ...noPicks, due: ['overdue'] },
          }),
      },
      {
        name: 'due today, done',
        enters: ['today-finished'],
        build: (): History =>
          historyOf([issueAt(1, { due: 0, status: 'done', finish: 'just now' }), issueAt(2, { due: -1 })], {
            filters: { ...noPicks, due: ['today'] },
          }),
      },
      {
        name: 'past week',
        enters: ['week-recent', 'week-edge', 'week-old', 'week-unsaved'],
        build: (): History =>
          historyOf(
            [
              issueAt(1, { status: 'done', finish: 'a week less 1 ms' }),
              issueAt(2, { status: 'canceled', finish: 'a week and 1 ms' }),
              issueAt(3, { status: 'done', finish: 'unsaved' }),
              issueAt(4),
              issueAt(5, { status: 'done', finish: 'a week exactly' }),
            ],
            { completed: 'week' },
          ),
      },
      {
        name: 'sub-issues hidden',
        enters: ['sub-hidden'],
        build: (): History => historyOf([issueAt(1), issueAt(2, { parent: true })], { showSubIssues: false }),
      },
    ],
  },
  resolve,
  model: (plan) => {
    const active = FIELDS.filter((field) => plan.view.filters[field].length > 0)
    const sinceFinish = (issue: Issue) => (issue.completedAt === null ? null : plan.now - Date.parse(issue.completedAt))
    const week = plan.view.completed === 'week'
    const states = [
      ...(active.some((field) => plan.view.excluded.includes(field)) ? ['is-not'] : []),
      ...(active.length >= 2 ? ['two-fields'] : []),
      ...(plan.view.filters.assignee.includes('unassigned') && plan.issues.some((one) => one.assigneeId === null) ? ['unassigned'] : []),
      ...(plan.view.filters.due.includes('overdue') && plan.issues.some((one) => isOverdue(one, plan.today)) ? ['overdue'] : []),
      ...(plan.view.filters.due.includes('today') && plan.issues.some((one) => isFinished(one) && one.dueDate === plan.today)
        ? ['today-finished']
        : []),
      ...(week && plan.issues.some((one) => isFinished(one) && (sinceFinish(one) ?? Infinity) <= 7 * DAY_MS) ? ['week-recent'] : []),
      ...(week && plan.issues.some((one) => isFinished(one) && sinceFinish(one) === 7 * DAY_MS) ? ['week-edge'] : []),
      ...(week && plan.issues.some((one) => isFinished(one) && (sinceFinish(one) ?? 0) > 7 * DAY_MS) ? ['week-old'] : []),
      ...(week && plan.issues.some((one) => isFinished(one) && one.completedAt === null) ? ['week-unsaved'] : []),
      ...(!plan.view.showSubIssues && plan.issues.some((one) => one.parentNumber !== null) ? ['sub-hidden'] : []),
    ]
    return { value: shownModel(plan), states }
  },
  reached: (_plan, _trace, expected) => expected.states,
  driver,
  check: checkOne(SHOWN_LAW, 'shown'),
  calibrations: [
    {
      name: '"is not" hides the unlabelled issue',
      law: SHOWN_LAW,
      history: { constructed: 'labels is not Bug' },
      corrupt: (trace) => withValue(trace, 'shown', [3]),
    },
    {
      name: 'a finish exactly a week ago dropped',
      law: SHOWN_LAW,
      history: { constructed: 'past week' },
      corrupt: (trace) => withValue(trace, 'shown', [1, 3, 4]),
    },
    {
      name: 'the done issue due today left out',
      law: SHOWN_LAW,
      history: { constructed: 'due today, done' },
      corrupt: (trace) => withValue(trace, 'shown', []),
    },
  ],
})

const COUNTS_LAW = 'the count beside a value is what picking it alone shows'
oracleProperty({
  id: 'list-view/counts',
  owns: ['src/components/issues/list-view.ts#countBy'],
  law: {
    statement:
      'For every view, field and value, the count beside the value is the number of issues the list would show with that value alone picked as "is" in that field and every other field as it is; a value no issue shown that way holds has no count.',
    authority:
      "src/components/issues/list-view.ts ('How many issues hold each of a field's values, among those the other fields' filters let through: the counts beside a filter's values'); list-view.test.ts 'a value counts the issues its filter would show alongside the other fields, ignoring its own'; docs/app.md (the Filter menu picks values per field)",
    limits: 'As the shown law.',
  },
  histories: {
    arbitrary: historyArbitrary,
    runs: 150,
    fixedSeeds: SEEDS,
    states: ['own-field-picked', 'other-field-filters', 'several-labels', 'due-counts'],
    constructed: [
      {
        name: 'labels counted under high and "is not" UI',
        enters: ['own-field-picked', 'other-field-filters', 'several-labels'],
        build: (): History =>
          historyOf(
            [
              issueAt(1, { priority: 'high', labels: ['Bug', 'UI'] }),
              issueAt(2, { priority: 'high', labels: ['Bug'] }),
              issueAt(3, { priority: 'low', labels: ['UI'] }),
            ],
            { filters: { ...noPicks, priority: ['high'], labels: ['UI'] }, excluded: ['labels'], field: 'labels' },
          ),
      },
      {
        name: 'due counted',
        enters: ['due-counts'],
        build: (): History =>
          historyOf([issueAt(1, { due: 0, status: 'done', finish: 'just now' }), issueAt(2, { due: -3 }), issueAt(3, { due: 0 })], { field: 'due' }),
      },
    ],
  },
  resolve,
  model: (plan) => ({
    value: countsModel(plan),
    states: [
      ...(plan.view.filters[plan.field].length > 0 ? ['own-field-picked'] : []),
      ...(FIELDS.some((field) => field !== plan.field && plan.view.filters[field].length > 0) ? ['other-field-filters'] : []),
      ...(plan.field === 'labels' && plan.issues.some((one) => one.labels.length > 1) ? ['several-labels'] : []),
      ...(plan.field === 'due' && plan.issues.some((one) => one.dueDate !== null) ? ['due-counts'] : []),
    ],
  }),
  reached: (_plan, _trace, expected) => expected.states,
  driver,
  check: checkOne(COUNTS_LAW, 'counts'),
  calibrations: [
    {
      name: "the field's own pick narrows its counts",
      law: COUNTS_LAW,
      history: { constructed: 'labels counted under high and "is not" UI' },
      corrupt: (trace) => withValue(trace, 'counts', [['UI', 1]]),
    },
    {
      name: 'the done issue not counted as due today',
      law: COUNTS_LAW,
      history: { constructed: 'due counted' },
      corrupt: (trace) =>
        withValue(trace, 'counts', [
          ['overdue', 1],
          ['today', 1],
        ]),
    },
  ],
})

const ORDER_LAW = 'an ordering sorts by its key, then the newest issue first, with finished issues last where it ranks open work'
oracleProperty({
  id: 'list-view/ordered',
  owns: ['src/components/issues/list-view.ts#ordered'],
  law: {
    statement:
      'For every list and ordering, the result is the same issues sorted: Manual lowest place first, Priority urgent to none, Due date soonest first and no due date last then by priority, Last updated and Created most recent first, each with the newest issue first on a tie; under Priority and Due date, finished issues come after every open one, last finished first, one whose save is not back yet as finished just now.',
    authority:
      "src/components/issues/list-view.ts ('Soonest first and no due date last, then by priority'); list-view.test.ts (the four ordering tests); docs/app.md (Display → Ordering); Decision by Nick (GitHub Reuzehagel), 2026-12-19: Last updated and Created break ties by the newest issue first, like the other orderings; Decision by Nick (GitHub Reuzehagel), 2026-12-23: under Priority and Due date, finished issues come last, last finished first",
    limits: 'Timestamps come from three instants and places from four values, so ties are common by design.',
  },
  histories: {
    arbitrary: historyArbitrary,
    runs: 150,
    fixedSeeds: SEEDS,
    states: [
      ...ORDERINGS,
      ...ORDERINGS.map((ordering) => `${ordering}-tie`),
      ...RANKS_OPEN_WORK.flatMap((ordering) => [`${ordering}-finished`, `${ordering}-finished-unsaved`]),
    ],
    constructed: [
      ...ORDERINGS.map((ordering) => ({
        name: `${ordering}, tied`,
        enters: [ordering, `${ordering}-tie`],
        build: (): History =>
          historyOf(
            [
              issueAt(2, { priority: 'high', due: 1, place: 2, created: 1, updated: 1 }),
              issueAt(5, { priority: 'high', due: 1, place: 2, created: 1, updated: 1 }),
              issueAt(3, { priority: 'urgent', due: null, place: 0, created: 0, updated: 2 }),
              issueAt(4, { priority: 'low', due: -1, place: 3, created: 2, updated: 0 }),
            ],
            { ordering },
          ),
      })),
      // The older the finish, the higher the priority and the sooner the due date: sorting by either turns it around.
      ...RANKS_OPEN_WORK.map((ordering) => ({
        name: `${ordering}, finished`,
        enters: [`${ordering}-finished`, `${ordering}-finished-unsaved`],
        build: (): History =>
          historyOf(
            [
              issueAt(1, { status: 'done', finish: '6 days', priority: 'urgent', due: -3 }),
              issueAt(2, { status: 'canceled', finish: 'just now', priority: 'low', due: 1 }),
              issueAt(3),
              issueAt(4, { status: 'done', finish: 'unsaved', priority: 'none', due: 3 }),
              issueAt(5, { status: 'done', finish: 'just now', priority: 'low', due: 1 }),
            ],
            { ordering },
          ),
      })),
    ],
  },
  resolve,
  model: (plan) => {
    const keys = plan.issues.map((issue) => JSON.stringify(sortKey(issue, plan.ordering)))
    const finished = RANKS_OPEN_WORK.includes(plan.ordering) ? plan.issues.filter(isFinished) : []
    const states = [
      plan.ordering,
      ...(new Set(keys).size < keys.length ? [`${plan.ordering}-tie`] : []),
      ...(finished.length > 0 && finished.length < plan.issues.length && new Set(finished.map((one) => one.completedAt)).size > 1
        ? [`${plan.ordering}-finished`]
        : []),
      ...(finished.some((one) => one.completedAt === null) ? [`${plan.ordering}-finished-unsaved`] : []),
    ]
    return { value: orderedModel(plan), states }
  },
  reached: (_plan, _trace, expected) => expected.states,
  driver,
  check: checkOne(ORDER_LAW, 'ordered'),
  calibrations: [
    {
      name: "a Last updated tie in the store's order",
      law: ORDER_LAW,
      history: { constructed: 'updated, tied' },
      corrupt: (trace) => withValue(trace, 'ordered', [3, 2, 5, 4]),
    },
    {
      name: 'no due date first',
      law: ORDER_LAW,
      history: { constructed: 'due, tied' },
      corrupt: (trace) => withValue(trace, 'ordered', [3, 4, 5, 2]),
    },
    {
      name: 'finished issues ranked by priority among the open ones',
      law: ORDER_LAW,
      history: { constructed: 'priority, finished' },
      corrupt: (trace) => withValue(trace, 'ordered', [1, 5, 2, 4, 3]),
    },
    {
      name: 'an issue just set done at the end until its save is back',
      law: ORDER_LAW,
      history: { constructed: 'due, finished' },
      corrupt: (trace) => withValue(trace, 'ordered', [3, 5, 2, 1, 4]),
    },
  ],
})

const DUE_LAW = "a row's due state"
oracleProperty({
  id: 'list-view/due-state',
  owns: ['src/components/issues/list-view.ts#dueState'],
  law: {
    statement:
      'For every issue and day, the due state is null when the issue has no due date, is finished or is due later, today when it is due that day, and overdue when it was due before it.',
    authority:
      "src/components/issues/list-view.ts ('Whether an open issue is due today or was due before; null when it isn't, or is finished'); src/design-system/day.ts ('today is the day on this device's calendar')",
    limits: 'As the shown law.',
  },
  histories: {
    arbitrary: historyArbitrary,
    runs: 150,
    fixedSeeds: SEEDS,
    states: ['today', 'overdue', 'later', 'finished-past-due', 'finished', 'no-due-date'],
    constructed: [
      {
        name: 'every due state',
        enters: ['today', 'overdue', 'later', 'finished-past-due', 'finished', 'no-due-date'],
        build: (): History =>
          historyOf([
            issueAt(1, { due: 0 }),
            issueAt(2, { due: -1 }),
            issueAt(3, { due: 25 }),
            issueAt(4, { due: -3, status: 'canceled' }),
            issueAt(5),
            issueAt(6, { due: 0, status: 'done', finish: 'just now' }),
          ]),
      },
    ],
  },
  resolve,
  model: (plan) => {
    const states = new Set<string>()
    for (const issue of plan.issues) {
      if (issue.dueDate === null) states.add('no-due-date')
      else if (isFinished(issue)) states.add(issue.dueDate < plan.today ? 'finished-past-due' : 'finished')
      else states.add(issue.dueDate === plan.today ? 'today' : issue.dueDate < plan.today ? 'overdue' : 'later')
    }
    return { value: dueModel(plan), states: [...states] }
  },
  reached: (_plan, _trace, expected) => expected.states,
  driver,
  check: checkOne(DUE_LAW, 'due'),
  calibrations: [
    {
      name: 'a finished issue overdue',
      law: DUE_LAW,
      history: { constructed: 'every due state' },
      corrupt: (trace) => withValue(trace, 'due', ['today', 'overdue', null, 'overdue', null, null]),
    },
  ],
})
