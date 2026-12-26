import { useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import DocumentIcon from '@/components/documents/document-icon'
import { searchDocuments } from '@/components/documents/search-documents'
import { runIssueKey, useIssueCommands } from '@/components/issues/issue-commands'
import { type IssueKey, type IssuePage, issueKeys, issuesAtHand, trackPointing } from '@/components/issues/issue-keys'
import { useNewIssue } from '@/components/issues/new-issue'
import { matchDetail, searchIssues } from '@/components/issues/search-issues'
import StatusIcon from '@/components/issues/status-icon'
import AppPalette from '@/components/shell/app-palette'
import { destinations } from '@/components/shell/destinations'
import ShortcutsDialog, { type ShortcutGroup } from '@/components/shell/shortcuts-dialog'
import { searchComments, useCommentMatches } from '@/data/comment-search'
import { useDocuments } from '@/data/documents'
import { useIssues } from '@/data/issues'
import { useKeySequences, useShortcut, useShortcuts } from '@/design-system/shortcuts'

const direct = ['me', 'id', 'link', 'branch'] as const satisfies IssueKey[]
const steps = ['status', 'priority', 'assignee', 'labels', 'due', 'project'] as const satisfies (IssueKey & IssuePage)[]

const shortcutGroups: ShortcutGroup[] = [
  { label: 'On an issue, or the selected ones', rows: Object.values(issueKeys) },
  {
    label: 'Lists',
    rows: [
      { label: 'Next issue', keys: 'j' },
      { label: 'Previous issue', keys: 'k' },
      { label: 'Open', keys: 'Enter' },
      { label: 'Select', keys: 'x' },
      { label: 'Select the next too', keys: 'shift+ArrowDown' },
      { label: 'Select all', keys: 'mod+a' },
      { label: 'Clear the selection', keys: 'Escape' },
      { label: 'Filter', keys: 'f' },
      { label: 'Archive in the Inbox', keys: 'e' },
    ],
  },
  {
    label: 'Anywhere',
    rows: [
      { label: 'Search and commands', keys: 'mod+k' },
      { label: 'New issue', keys: 'c' },
      { label: 'Keyboard shortcuts', keys: '?' },
    ],
  },
  { label: 'Go to', rows: destinations.flatMap(({ key, label }) => (key ? [{ label, keys: `g ${key}` }] : [])) },
]

// ⌘K, every shortcut that works on all pages, and the list of them. `open` is the palette's pages, and `numbers` the
// issues at hand as it opened: they stay the same while the page behind it changes. `openIssue` is the one on screen.
export default function Commands({
  open,
  numbers,
  finalFocus,
  openIssue,
  projectId,
  onOpenChange,
  onOpen,
  shortcutsOpen,
  onShortcutsOpenChange,
}: {
  open: string[] | null
  numbers: number[]
  finalFocus: (() => HTMLElement | null) | undefined
  openIssue: number | undefined
  projectId: number | undefined
  onOpenChange: (open: string[] | null) => void
  onOpen: (page?: IssuePage) => void
  shortcutsOpen: boolean
  onShortcutsOpenChange: (open: boolean) => void
}) {
  const navigate = useNavigate()
  const newIssue = useNewIssue()
  const issues = useIssues()
  const documents = useDocuments()
  const comments = useCommentMatches()
  const issue = useIssueCommands(numbers)
  // Issues by key, title, description or comment, then documents by title or text; an item found in its text says where.
  const search = (query: string) => {
    const issueResults = searchIssues(issues, query, comments).map((issue) => ({
      value: issue.key,
      prefix: issue.key,
      label: issue.title,
      detail: matchDetail(issue, query, comments),
      icon: <StatusIcon status={issue.status} />,
      onSelect: () => navigate({ to: '/issues/$key', params: { key: issue.key } }),
    }))
    const documentResults = searchDocuments(documents, query).map(({ document, detail }) => ({
      value: String(document.id),
      label: document.title,
      detail,
      icon: <DocumentIcon document={document} />,
      onSelect: () => navigate({ to: '/documents/$id', params: { id: String(document.id) } }),
    }))
    return [
      { label: 'Matching issues', items: issueResults },
      { label: 'Matching documents', items: documentResults },
    ].filter((group) => group.items.length > 0)
  }

  useEffect(trackPointing, [])
  useShortcut('c', () => newIssue(), { description: 'New issue' })
  useShortcut('?', () => onShortcutsOpenChange(true))
  useShortcut('mod+/', () => onShortcutsOpenChange(true))
  useKeySequences(Object.fromEntries(destinations.flatMap(({ key, to }) => (key ? [[`g ${key}`, () => navigate({ to })]] : []))))
  // Asked once, not per issue: it searches the page for the row at hand.
  const atHand = () => {
    const numbers = new Set(issuesAtHand(openIssue))
    return issues.filter((one) => numbers.has(one.number))
  }
  useShortcuts(
    Object.fromEntries([
      ...steps.map((page) => [issueKeys[page].keys, () => onOpen(page)]),
      ...direct.map((key) => [issueKeys[key].keys, () => runIssueKey(key, atHand())]),
    ]) as Record<string, () => void>,
    () => atHand().length > 0,
  )

  return (
    <>
      <AppPalette
        // Opened by Ctrl+K itself, it takes the issues at hand now.
        open={open}
        onOpenChange={(next) => (next && !open ? onOpen() : onOpenChange(next))}
        finalFocus={finalFocus}
        issue={issue}
        onNewIssue={() => newIssue()}
        onShowShortcuts={() => onShortcutsOpenChange(true)}
        search={search}
        onSearchChange={searchComments}
        projectId={projectId}
      />
      <ShortcutsDialog groups={shortcutGroups} open={shortcutsOpen} onOpenChange={onShortcutsOpenChange} />
    </>
  )
}
