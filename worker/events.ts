// Every kind of event in an issue's activity (issue_events.kind). The issue_events CHECK repeats them and
// worker/schema.test.ts checks that it takes each one; src/data/activity.ts must describe each, or it doesn't compile.
export const eventKinds = [
  'created',
  'comment',
  'status',
  'priority',
  'assignee',
  'labels',
  'parent',
  'relation',
  'due-date',
  'due',
  'project',
  'pr-merged',
  'pr-linked',
  'pr-closed',
  'pr-moved',
  'pr-review',
  'pr-checks',
] as const
export type EventKind = (typeof eventKinds)[number]
