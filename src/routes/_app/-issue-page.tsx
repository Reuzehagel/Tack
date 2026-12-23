import { ChevronRightIcon, XMarkIcon } from '@heroicons/react/16/solid'
import { Link } from '@tanstack/react-router'
import { useEffect } from 'react'
import LinkedDocuments from '@/components/documents/linked-documents'
import { branchName, copy, copyBranchKeys } from '@/components/issues/copy'
import EditableText from '@/components/issues/editable-text'
import IssueActivity from '@/components/issues/issue-activity'
import IssueProperties from '@/components/issues/issue-properties'
import IssueRelations from '@/components/issues/issue-relations'
import IssueStepper, { type StepWithin } from '@/components/issues/issue-stepper'
import PageHeader from '@/components/issues/page-header'
import PullRequests from '@/components/issues/pull-requests'
import SubIssues from '@/components/issues/sub-issues'
import { WaitingOnLine } from '@/components/issues/waiting-on'
import { useReadWhileOpen } from '@/data/inbox'
import { issueKey, saveIssueText, updateIssue, useIssueByKey, useIssuesStatus, useProjects } from '@/data/issues'
import { uploadImage } from '@/data/uploads'
import RichTextEditor from '@/design-system/components/rich-text-editor'
import EmptyState from '@/design-system/components/empty-state'
import { cn } from '@/design-system/cn'
import Button from '@/design-system/components/button'
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from '@/design-system/components/tooltip'
import { useShortcut } from '@/design-system/shortcuts'
import { maxTitle } from '../../../worker/limits'

// An issue's page, at /issues/$key or beside the Inbox at /inbox/$key. moved takes the issue to its key now when the
// URL holds one it had before it moved (an old link, or the page it was on when it moved). within is the list J and K
// step through, when it isn't the issue list. onClose adds a close button, also on Escape, as beside the Inbox.
export default function IssuePage({
  issueKey: key,
  moved,
  within,
  onClose,
}: {
  issueKey: string
  moved: (key: string) => void
  within?: StepWithin
  onClose?: () => void
}) {
  useShortcut(onClose ? 'Escape' : undefined, () => onClose?.())
  const issue = useIssueByKey(key)
  useShortcut(issue ? copyBranchKeys : undefined, () => issue && copy(branchName(issue), 'branch name'))
  const project = useProjects().find((one) => one.id === issue?.projectId)
  const status = useIssuesStatus()
  useReadWhileOpen(issue?.number)
  useEffect(() => {
    if (issue && issue.key !== key) moved(issue.key)
  }, [issue, key, moved])

  // Until the issues arrive, a missing issue isn't "not found" yet.
  if (!issue && status === 'loading') return <PageHeader title={key} />

  if (!issue) {
    return (
      <>
        <PageHeader title="Issue not found" />
        <EmptyState>
          There’s no {key}.{' '}
          <Link to="/issues" className="text-fg-accent hover:underline">
            Back to issues
          </Link>
        </EmptyState>
      </>
    )
  }

  const subIssue = issue.parentNumber !== null
  return (
    <>
      <PageHeader
        pageTitle={`${issue.key} ${issue.title}`}
        titled
        title={
          <>
            {/* On a phone a sub-issue's header has room for its parent and itself. */}
            {project ? (
              <Link
                to="/projects/$key"
                params={{ key: project.key }}
                className={cn('truncate text-fg-muted hover:text-fg', subIssue && '@max-sm:hidden')}
              >
                {project.name}
              </Link>
            ) : (
              <Link to="/issues" className={cn('text-fg-muted hover:text-fg', subIssue && '@max-sm:hidden')}>
                Issues
              </Link>
            )}
            <ChevronRightIcon aria-hidden="true" className={cn('size-4 shrink-0 text-fg-subtle', subIssue && '@max-sm:hidden')} />
            {issue.parentNumber !== null && (
              <>
                <Link
                  to="/issues/$key"
                  params={{ key: issueKey(issue.parentNumber) }}
                  className="min-w-0 truncate text-fg-muted tabular-nums hover:text-fg"
                >
                  {issueKey(issue.parentNumber)}
                </Link>
                <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-fg-subtle" />
              </>
            )}
            <span className="shrink-0 tabular-nums">{issue.key}</span>
          </>
        }
      >
        <IssueStepper number={issue.number} within={within} />
        {onClose && (
          <Tooltip shortcut="Escape">
            <TooltipTrigger render={<Button variant="ghost" size="sm" aria-label="Close" onClick={onClose} />}>
              <XMarkIcon aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>
              Close
              <TooltipShortcut />
            </TooltipContent>
          </Tooltip>
        )}
      </PageHeader>
      <div className="@container min-h-0 flex-1 overflow-y-auto">
        {/* Content and properties sit side by side in one centered block, so neither drifts to a screen edge. By the page's
            own width, not the window's: beside the Inbox or the sidebar it gets only part of that. */}
        <div className="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-8 @2xl:flex-row @3xl:gap-12 @3xl:px-10 @3xl:py-12">
          <article className="flex min-w-0 flex-1 flex-col gap-3">
            {/* Named by the title alone: some screen readers skip a text field inside a heading. */}
            <h1 tabIndex={-1} aria-label={issue.title} className="flex flex-col gap-3 outline-none">
              <EditableText
                key={`title-${issue.number}`}
                label="Title"
                maxLength={maxTitle}
                value={issue.title}
                onSave={(title, base) => saveIssueText(issue.number, 'title', title, base)}
              />
            </h1>
            <WaitingOnLine issue={issue.number} />
            <RichTextEditor
              key={issue.number}
              label="Description"
              placeholder="Add a description, or type / for commands…"
              value={issue.description}
              onCommit={(description, base) => saveIssueText(issue.number, 'description', description, base)}
              uploadImage={uploadImage}
              draftKey={`issue-${issue.number}`}
              className="w-full"
            />
            <SubIssues issue={issue} />
            <div className="mt-8">
              <IssueActivity key={issue.number} issue={issue} />
            </div>
          </article>
          <aside aria-label="Issue properties" className="flex shrink-0 flex-col gap-6 @2xl:w-56">
            <IssueProperties issue={issue} />
            <IssueRelations key={issue.number} issue={issue} />
            <PullRequests issue={issue} />
            <LinkedDocuments ids={issue.documents} onChange={(documents) => updateIssue(issue.number, { documents })} />
          </aside>
        </div>
      </div>
    </>
  )
}
