// Reading an issue's activity (issue_events): the issue page's feed, comments and the Inbox all answer with these.
import { questionOf } from '../questions'

// A comment's reactions, oldest first, as a JSON list of { emoji, userId }.
export const reactionsOf = (id: string) =>
  `(SELECT json_group_array(json_object('emoji', emoji, 'userId', user_id)) FROM (SELECT emoji, user_id FROM comment_reactions WHERE event_id = ${id} ORDER BY created_at, rowid))`
export const eventColumns = `id, kind, user_id AS userId, body, from_value AS "from", to_value AS "to", created_at AS createdAt, edited_at AS editedAt, parent_id AS parentId,
  mentions, ${reactionsOf('issue_events.id')} AS reactions, ${questionOf('issue_events.id')} AS question`
export type EventRow = { kind: string; from: string | null; to: string | null; reactions: string; mentions: string | null; question: string | null }
// A labels event holds JSON lists of names, a parent event issue numbers or null, a project event project ids, a
// relation event relations as JSON { type, number } or null, a pull request event's (pr-merged, pr-linked, pr-closed, pr-moved, pr-review, pr-checks) to its pull request as JSON; every other
// value is plain text. Only comments carry reactions, mentions (the ids of the people they mention) and the question
// they ask, if any (questions.ts).
export const toEvent = ({ reactions, mentions, question, ...row }: EventRow) =>
  row.kind === 'labels'
    ? { ...row, from: JSON.parse(row.from ?? '[]') as string[], to: JSON.parse(row.to ?? '[]') as string[] }
    : row.kind === 'parent' || row.kind === 'project' || row.kind === 'relation'
      ? { ...row, from: row.from && (JSON.parse(row.from) as unknown), to: row.to && (JSON.parse(row.to) as unknown) }
      : row.kind.startsWith('pr-')
        ? { ...row, to: JSON.parse(row.to!) as unknown }
        : row.kind === 'comment'
          ? {
              ...row,
              reactions: JSON.parse(reactions) as { emoji: string; userId: string }[],
              mentions: JSON.parse(mentions ?? '[]') as string[],
              question: question && (JSON.parse(question) as unknown),
            }
          : row
