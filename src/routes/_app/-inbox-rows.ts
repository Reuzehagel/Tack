import { inboxEntries, useInbox, withoutAsked } from '@/data/inbox'
import { useMyQuestions } from '@/data/questions'

// What the Inbox lists, from the top: the open questions asked of you, then an entry per issue, or in Archived only the
// archived entries. The list and the issue open beside it (J and K) read the same rows. entries is undefined until loaded.
export function useInboxRows(archived: boolean) {
  const notifications = useInbox()
  const asked = useMyQuestions()
  const questions = archived ? [] : (asked ?? [])
  const entries = notifications && withoutAsked(inboxEntries(notifications), questions).filter((entry) => entry.archived === archived)
  return { questions, entries, everHadAny: !!notifications?.length }
}
