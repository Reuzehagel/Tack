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
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/design-system/components/hover-card'
import { checkDuration, checkStates, useNow } from './check-states'
import PersonAvatar from './person-avatar'
import PullRequestIcon from '@/design-system/components/pull-request-icon'
import PullRequestSignals from './pull-request-signals'
import { pullRequestStates, reviewStates, signalText } from './pull-request-states'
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
        <div key={label} className="flex flex-col px-2 pt-1">
          <h3 className="flex h-6 items-center text-sm text-balance text-fg-muted">{label}</h3>
          <ul className="flex flex-col">
            {rows.map((reviewer) => {
              const person = people.find((one) => one.id === reviewer.userId)
              const name = person?.name ?? reviewer.login.replace(/\[bot\]$/, '')
              const review = reviewStates[reviewer.state]
              return (
                <li key={reviewer.login}>
                  <Tooltip type="label">
                    <TooltipTrigger render={<span className="flex h-7 items-center gap-2 text-base text-fg" />}>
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

const order = ['failing', 'running', 'passing'] as const

// A check state's filled circle at 14px reads as heavy as the PR row's 16px line icon; 1px each side keeps the 16px column.
const stateIcon = 'mx-px size-3.5 shrink-0'

// Each check of an open pull request, in the Checks row's hover card: its state, name and duration (counting up while
// it runs), linking to its run on GitHub.
function CheckList({ checks }: { checks: Check[] }) {
  const now = useNow(checks.some((check) => check.state === 'running' && check.startedAt))
  // As far into the hover card's padding below as at the sides, so the last row's hover sits as close to the edge.
  return (
    <ul className="-mx-2 -mb-2 flex flex-col">
      {checks.map((check) => {
        const state = checkStates[check.state]
        const duration = checkDuration(check.startedAt, check.completedAt, check.state === 'running' ? now : undefined)
        const content = (
          <>
            <state.Icon aria-hidden="true" className={cn(stateIcon, state.color)} />
            <span className="sr-only">{state.label}:</span>
            <span className="flex-1 truncate">{check.name}</span>
            {duration && <span className="shrink-0 text-sm text-fg-muted tabular-nums">{duration}</span>}
          </>
        )
        return (
          <li key={check.name}>
            {check.url ? (
              <a href={check.url} target="_blank" rel="noreferrer" className={cn(row, 'h-6 text-sm')}>
                {content}
              </a>
            ) : (
              <span className={cn(row, 'h-6 text-sm hover:bg-transparent')}>{content}</span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// An open pull request's checks as one row, as in Linear: the worst state's icon and "Checks", opening the PR's checks
// on GitHub, with a hover card listing each; a short bar at the end, a segment per check, whose tooltip counts each state.
function Checks({ pr, checks }: { pr: PullRequest; checks: Check[] }) {
  const counts = order.map((state) => ({ state, count: checks.filter((check) => check.state === state).length })).filter(({ count }) => count > 0)
  if (!counts[0]) return null
  const worst = checkStates[counts[0].state]
  const heading = `${counts.map(({ state, count }) => `${count} ${checkStates[state].label.toLowerCase()}`).join(', ')} ${checks.length === 1 ? 'check' : 'checks'}`
  return (
    <div className={cn(row, 'relative')}>
      <HoverCard>
        <HoverCardTrigger
          render={
            <a
              href={`${pr.url}/checks`}
              target="_blank"
              rel="noreferrer"
              className="flex min-w-0 flex-1 items-center gap-2 after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
            />
          }
        >
          <worst.Icon aria-hidden="true" className={cn(stateIcon, worst.color)} />
          <span aria-hidden="true" className="truncate">
            Checks
          </span>
          <span className="sr-only">Checks: {heading}</span>
        </HoverCardTrigger>
        <HoverCardContent align="start" className="flex flex-col gap-1">
          <span className="text-sm text-fg-muted">{heading}</span>
          <CheckList checks={checks} />
        </HoverCardContent>
      </HoverCard>
      {/* Above the row's stretched link, so hovering it opens only its own tooltip. */}
      <Tooltip type="label">
        <TooltipTrigger render={<span className="relative z-10 flex h-4 w-12 shrink-0 items-center gap-0.5" />}>
          {/* A segment per check while they fit, else one per state, as wide as its count. */}
          {(checks.length <= 8
            ? checks.map(({ name, state }) => ({ key: name, state, count: 1 }))
            : counts.map((one) => ({ key: one.state, ...one }))
          ).map(({ key, state, count }) => (
            <span key={key} style={{ flexGrow: count }} className={cn('h-1.5 basis-0 rounded-full bg-current', checkStates[state].color)} />
          ))}
        </TooltipTrigger>
        <TooltipContent side="bottom" className="gap-3">
          {counts.map(({ state, count }) => (
            <span key={state} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn('size-2 rounded-xs bg-current', checkStates[state].color)} />
              {checkStates[state].label}
              <span className="text-fg-inverted-muted tabular-nums">{count}</span>
            </span>
          ))}
        </TooltipContent>
      </Tooltip>
    </div>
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
      {/* It describes the button, whose name stays the text it shows. */}
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="row"
              className="self-start"
              disabled={held || merging}
              focusableWhenDisabled
              onClick={() => setConfirming(true)}
            />
          }
        >
          <PullRequestIcon state="merged" />
          <span className="text-fg-muted">{merging ? 'Merging…' : 'Squash and merge'}</span>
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
          <ul className="-mx-2 flex flex-col">
            {pullRequests.map((pr, index) => {
              const signals = signalText(pr)
              // An open one has rows of its own under it, so space sets it apart; the others are one line each.
              const next = pullRequests[index + 1]
              const apart = next && (pr.state === 'open' || next.state === 'open')
              return (
                <li key={`${pr.repo}#${pr.number}`} className={cn('flex flex-col gap-0.5', apart && 'mb-4')}>
                  <Tooltip>
                    <TooltipTrigger render={<a href={pr.url} target="_blank" rel="noreferrer" className={row} />}>
                      <PullRequestIcon state={pr.state} />
                      <span className="sr-only">{pullRequestStates[pr.state]}:</span>
                      <span className="shrink-0 text-sm text-fg-muted tabular-nums">#{pr.number}</span>
                      <span className="flex-1 truncate">{pr.title}</span>
                      {!pr.fixes && <span className="shrink-0 text-sm text-fg-muted">Mentions</span>}
                      <PullRequestSignals pr={pr} checks={false} />
                      {pr.authorId && <PersonAvatar id={pr.authorId} />}
                    </TooltipTrigger>
                    <TooltipContent>
                      {pullRequestStates[pr.state]}
                      {signals && `, ${signals}`} · {pr.fixes ? 'Fixes' : 'Only mentions'} this issue · {pr.repo}#{pr.number} by {pr.author}
                    </TooltipContent>
                  </Tooltip>
                  {pr.state === 'open' && (
                    <>
                      {/* The merge gate: Tack holds a PR while its issue waits on an answer. */}
                      <WaitingOnLine issue={issue.number} className="h-7 px-2" />
                      <Checks pr={pr} checks={pr.checkList} />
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
