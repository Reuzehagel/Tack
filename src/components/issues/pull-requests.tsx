import { CodeBracketIcon } from '@heroicons/react/16/solid'
import { useId, useState } from 'react'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import Avatar from '@/design-system/components/avatar'
import { cn } from '@/design-system/cn'
import { usePeople, type Issue } from '@/data/issues'
import { mergePullRequest, usePullRequests, type Check, type PullRequest, type Reviewer } from '@/data/pull-requests'
import { useOpenQuestions, waitingOn } from '@/data/questions'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@/design-system/components/collapsible'
import { checkDuration, checkStates } from './check-states'
import PersonAvatar from './person-avatar'
import PullRequestIcon from '@/design-system/components/pull-request-icon'
import { signalText } from './pull-request-signal-text'
import PullRequestSignals from './pull-request-signals'
import { reviewStates } from './review-states'
import { pullRequestStates } from './pull-request-states'
import { WaitingOnLine } from './waiting-on'

const row = 'flex h-7 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-base text-fg transition-colors duration-100 ease-out hover:bg-hover'

// An open pull request's reviewers, people and agents (GitHub bots) apart, as in Linear, each with their review's icon:
// by their Tack name and picture once their GitHub account is linked, else by their login.
function Reviewers({ reviewers }: { reviewers: Reviewer[] }) {
  const people = usePeople()
  return [
    { label: 'People', rows: reviewers.filter((reviewer) => !reviewer.bot) },
    { label: 'Agents', rows: reviewers.filter((reviewer) => reviewer.bot) },
  ].map(
    ({ label, rows }) =>
      rows.length > 0 && (
        <div key={label} className="flex flex-col pl-8">
          <h3 className="flex h-6 items-center text-sm text-balance text-fg-muted">{label}</h3>
          <ul className="flex flex-col">
            {rows.map((reviewer) => {
              const person = people.find((one) => one.id === reviewer.userId)
              const name = person?.name ?? reviewer.login.replace(/\[bot\]$/, '')
              const review = reviewStates[reviewer.state]
              return (
                <li key={reviewer.login}>
                  <Tooltip type="label">
                    <TooltipTrigger render={<span className="flex h-6 items-center gap-2 pr-2 text-sm text-fg" />}>
                      <Avatar name={name} src={person?.avatarUrl} size="xs" />
                      <span className="flex-1 truncate">{name}</span>
                      <span className={cn('flex shrink-0', review.color)}>
                        <review.Icon aria-hidden="true" className="size-4" />
                        <span className="sr-only">{review.label}</span>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>
                      {review.label} by {reviewer.login}
                    </TooltipContent>
                  </Tooltip>
                </li>
              )
            })}
          </ul>
        </div>
      ),
  )
}

// A line under a pull request: its icon where the PR's #number starts, its text 24px on, smaller than the PR's own row.
const detailRow = cn(row, 'h-6 text-sm')

// An open pull request's checks: the worst state's icon, the counts in words over a bar split by them (as in GitHub's
// merge box), which open the list of each check, failing first, with its duration and a link to its run on GitHub.
function Checks({ checks }: { checks: Check[] }) {
  if (!checks.length) return null
  const counts = (['failing', 'passing', 'running'] as const)
    .map((state) => ({ state, count: checks.filter((check) => check.state === state).length }))
    .filter(({ count }) => count > 0)
  const has = (state: Check['state']) => checks.some((check) => check.state === state)
  const worst = checkStates[has('failing') ? 'failing' : has('running') ? 'running' : 'passing']
  return (
    <Collapsible className="mr-2 ml-8">
      <CollapsibleTrigger chevron="end" className="h-6 w-full">
        <worst.Icon aria-hidden="true" className={cn('size-4 shrink-0', worst.color)} />
        <span className="min-w-0 flex-1 truncate text-sm text-fg-muted">
          <span className="sr-only">Checks: </span>
          {counts.map(({ state, count }) => `${count} ${state}`).join(' · ')}
        </span>
      </CollapsibleTrigger>
      {/* From the text column to the trailing edge, below the chevron's row rather than beside it. */}
      <div aria-hidden="true" className="mb-1.5 ml-6 flex h-1.5 gap-0.5 overflow-hidden rounded-full">
        {counts.map(({ state, count }) => (
          <span key={state} style={{ flexGrow: count }} className={cn('bg-current', checkStates[state].color)} />
        ))}
      </div>
      <CollapsiblePanel>
        <ul className="-mx-2 flex flex-col">
          {checks.map((check) => {
            const state = checkStates[check.state]
            const duration = checkDuration(check.startedAt, check.completedAt)
            const content = (
              <>
                <state.Icon aria-hidden="true" className={cn('size-4 shrink-0', state.color)} />
                <span className="sr-only">{state.label}:</span>
                <span className="flex-1 truncate">{check.name}</span>
                {duration && <span className="shrink-0 text-sm text-fg-muted tabular-nums">{duration}</span>}
              </>
            )
            return (
              <li key={check.name}>
                {check.url ? (
                  <a href={check.url} target="_blank" rel="noreferrer" className={detailRow}>
                    {content}
                  </a>
                ) : (
                  <span className={cn(detailRow, 'hover:bg-transparent')}>{content}</span>
                )}
              </li>
            )
          })}
        </ul>
      </CollapsiblePanel>
    </Collapsible>
  )
}

// Squash-merges an open pull request as Tack's GitHub App, after a confirmation: not a draft, and not while the issue
// waits on an answer (the merge gate, which the server holds too).
function Merge({ issue, pr }: { issue: number; pr: PullRequest }) {
  const held = waitingOn(useOpenQuestions(), issue).length > 0
  const [confirming, setConfirming] = useState(false)
  const [merging, setMerging] = useState(false)
  if (pr.draft) return null
  const merge = async () => {
    setMerging(true)
    await mergePullRequest(issue, pr)
    setMerging(false)
  }
  return (
    <>
      <Tooltip type="label">
        <TooltipTrigger
          render={
            <Button size="sm" className="mt-1 ml-8 self-start" disabled={held || merging} focusableWhenDisabled onClick={() => setConfirming(true)} />
          }
        >
          <PullRequestIcon state="merged" />
          <span>{merging ? 'Merging…' : 'Squash and merge'}</span>
        </TooltipTrigger>
        <TooltipContent>{held ? 'Waiting on an answer' : `Merge ${pr.repo}#${pr.number} on GitHub`}</TooltipContent>
      </Tooltip>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent size="sm" className="flex flex-col gap-4">
          <DialogTitle>Squash and merge #{pr.number}?</DialogTitle>
          <DialogDescription>
            “{pr.title}” is squashed into one commit on its base branch in {pr.repo}, as Tack’s GitHub App. GitHub’s branch protection still applies.
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <DialogClose render={<Button variant="primary" onClick={merge} />}>Squash and merge</DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

// The pull requests and commits on GitHub that mention the issue's key, each opening on GitHub. Shows nothing until
// there's one: they come from GitHub, not from Tack. A PR that only mentions the issue, and never moves it, says so.
export default function PullRequests({ issue }: { issue: Issue }) {
  const links = usePullRequests(issue.number, issue.updatedAt)
  const pullsHeading = useId()
  const commitsHeading = useId()
  if (!links) return null
  const { pullRequests, commits } = links
  return (
    <>
      {pullRequests.length > 0 && (
        <section aria-labelledby={pullsHeading} className="flex flex-col gap-1.5">
          <h2 id={pullsHeading} className="text-sm text-fg-muted">
            Pull requests
          </h2>
          <ul className="-mx-2 flex flex-col gap-2">
            {pullRequests.map((pr) => {
              const signals = signalText(pr)
              return (
                <li key={`${pr.repo}#${pr.number}`} className="flex flex-col">
                  <Tooltip>
                    <TooltipTrigger render={<a href={pr.url} target="_blank" rel="noreferrer" className={row} />}>
                      <PullRequestIcon state={pr.state} />
                      <span className="sr-only">{pullRequestStates[pr.state].label}:</span>
                      <span className="shrink-0 text-sm text-fg-muted tabular-nums">#{pr.number}</span>
                      <span className="flex-1 truncate">{pr.title}</span>
                      {!pr.fixes && <span className="shrink-0 text-sm text-fg-muted">Mentions</span>}
                      <PullRequestSignals pr={pr} checks={false} />
                      {pr.authorId && <PersonAvatar id={pr.authorId} />}
                    </TooltipTrigger>
                    <TooltipContent>
                      {pullRequestStates[pr.state].label}
                      {signals && `, ${signals}`} · {pr.fixes ? 'Fixes' : 'Only mentions'} this issue · {pr.repo}#{pr.number} by {pr.author}
                    </TooltipContent>
                  </Tooltip>
                  {pr.state === 'open' && (
                    <>
                      {/* The merge gate: Tack holds a PR while its issue waits on an answer. */}
                      <WaitingOnLine issue={issue.number} className="my-1.5 ml-8" />
                      <Checks checks={pr.checkList} />
                      <Reviewers reviewers={pr.reviewers} />
                      <Merge issue={issue.number} pr={pr} />
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {commits.length > 0 && (
        <section aria-labelledby={commitsHeading} className="flex flex-col gap-1.5">
          <h2 id={commitsHeading} className="text-sm text-fg-muted">
            Commits
          </h2>
          <ul className="-mx-2 flex flex-col">
            {commits.map((commit) => (
              <li key={`${commit.repo}@${commit.sha}`}>
                <Tooltip>
                  <TooltipTrigger render={<a href={commit.url} target="_blank" rel="noreferrer" className={row} />}>
                    <CodeBracketIcon aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
                    <span className="shrink-0 font-mono text-sm text-fg-muted">{commit.sha.slice(0, 7)}</span>
                    <span className="flex-1 truncate">{commit.message}</span>
                    {commit.authorId && <PersonAvatar id={commit.authorId} />}
                  </TooltipTrigger>
                  <TooltipContent>
                    {commit.repo}@{commit.sha.slice(0, 7)}
                    {commit.author && ` by ${commit.author}`}
                  </TooltipContent>
                </Tooltip>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
