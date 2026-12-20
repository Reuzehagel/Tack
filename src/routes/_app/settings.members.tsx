import {
  ArrowPathIcon,
  ClipboardDocumentIcon,
  EllipsisHorizontalIcon,
  EnvelopeIcon,
  KeyIcon,
  NoSymbolIcon,
  ShieldCheckIcon,
  TrashIcon,
  UserPlusIcon,
} from '@heroicons/react/16/solid'
import { createFileRoute } from '@tanstack/react-router'
import { Fragment, type ReactNode, useEffect, useId, useState } from 'react'
import { copy } from '@/components/issues/copy'
import PageHeader from '@/components/issues/page-header'
import { type Invite, emailEnabled, invite, listInvites, revokeInvite } from '@/data/invites'
import { isCompleted, useIssues } from '@/data/issues'
import { type Member, listMembers, makeResetLink, setAdmin } from '@/data/members'
import { getMe } from '@/data/session'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import Badge from '@/design-system/components/badge'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/design-system/components/menu'
import { toast } from '@/design-system/components/toast'
import { dayLabel } from '@/design-system/day'
import { holds } from '@/design-system/search-text'
import DeleteMemberDialog from './-delete-member'
import { SettingsTable, tableCell, tableRow, useSubmit } from './-settings-parts'
import EmptyState from '@/design-system/components/empty-state'

export const Route = createFileRoute('/_app/settings/members')({ component: Members })

const columns = [
  { label: 'Name' },
  { label: 'Email', className: 'max-sm:hidden' },
  { label: 'Assigned', className: 'w-24 max-sm:hidden' },
  { label: 'Joined', className: 'w-28' },
  { label: 'Actions', className: 'w-12', hidden: true },
]

function Members() {
  const ids = useId()
  const [members, setMembers] = useState<Member[]>()
  const [invites, setInvites] = useState<Invite[]>([])
  const [loadError, setLoadError] = useState<string>()
  const [filter, setFilter] = useState('')
  const [deleting, setDeleting] = useState<Member | null>(null)
  const [inviting, setInviting] = useState(false)
  const [email, setEmail] = useState('')
  // The link just made, shown once: only its hash is kept.
  const [link, setLink] = useState<{ email: string; url: string; emailError?: string } | null>(null)
  const [canEmail, setCanEmail] = useState(false)
  // A reset link just made, shown once like an invite's.
  const [resetLink, setResetLink] = useState<{ name: string; url: string } | null>(null)
  const issues = useIssues()
  // Only admins invite and manage members (worker/routes/table.ts, adminOnly); everyone sees who's here.
  const { admin } = getMe()
  const load = () =>
    Promise.all([listMembers(), getMe().admin ? listInvites() : [], emailEnabled()]).then(
      ([people, pending, email]) => {
        setMembers(people)
        setInvites(pending)
        setCanEmail(email)
      },
      (error: Error) => setLoadError(error.message),
    )
  useEffect(() => {
    load()
  }, [])

  const closeInvite = () => {
    setInviting(false)
    setLink(null)
    setEmail('')
  }
  // Emailed when Tack can send email; otherwise, or when the email failed, the link is shown to pass on yourself.
  const inviteTo = async (to: string) => {
    const { url, sent, emailError } = await invite(to)
    load()
    if (sent) {
      toast(`Invite sent to ${to}`)
      closeInvite()
      return
    }
    setLink({ email: to, url, emailError })
    setInviting(true)
  }
  const { error, pending, submit } = useSubmit(() => inviteTo(email.trim()))
  const inviteAgain = (to: string) =>
    inviteTo(to).catch((failure: Error) =>
      toast(canEmail ? 'Couldn’t send the invite' : 'Couldn’t make an invite link', { description: failure.message }),
    )
  const toggleAdmin = (member: Member) =>
    setAdmin(member.id, !member.admin).then(
      () => {
        toast(member.admin ? `${member.name} is no longer an admin` : `${member.name} is an admin`)
        // Your own role changes what this page offers you, so it comes from the server again.
        if (member.id === getMe().id) window.location.reload()
        else load()
      },
      (failure: Error) => toast('Couldn’t change the admin role', { description: failure.message }),
    )
  const resetFor = (member: Member) =>
    makeResetLink(member.id).then(
      (url) => setResetLink({ name: member.name, url }),
      (failure: Error) => toast('Couldn’t make a reset link', { description: failure.message }),
    )
  const revoke = (pendingInvite: Invite) =>
    revokeInvite(pendingInvite.id).then(
      () => {
        toast(`${pendingInvite.email}'s invite link no longer works`)
        load()
      },
      (failure: Error) => toast('Couldn’t revoke the invite', { description: failure.message }),
    )

  const matches = (...texts: (string | null)[]) => filter.trim() === '' || texts.some((text) => text !== null && holds(text, filter))
  const shown = (members ?? []).filter((member) => matches(member.name, member.email))
  const shownInvites = invites.filter((pendingInvite) => matches(pendingInvite.email))
  const assigned = (id: string) => issues.filter((issue) => issue.assigneeId === id && !isCompleted(issue)).length
  const groups = [
    { label: 'People', rows: shown.filter((member) => !member.agent).map(memberRow) },
    { label: 'Invited', rows: shownInvites.map(inviteRow) },
    { label: 'Agents', rows: shown.filter((member) => member.agent).map(memberRow) },
  ].filter((group) => group.rows.length > 0)

  return (
    <>
      <PageHeader title="Members">
        {admin && (
          <Button variant="primary" size="sm" onClick={() => setInviting(true)}>
            <UserPlusIcon aria-hidden="true" />
            <span className="max-sm:sr-only">Invite</span>
          </Button>
        )}
      </PageHeader>
      {loadError && <EmptyState>Couldn’t load members. Reload to try again.</EmptyState>}
      {members && (
        <SettingsTable caption="Members" columns={columns} filter={filter} onFilterChange={setFilter} filterLabel="Filter by name or email">
          {groups.map((group) => (
            <Fragment key={group.label}>
              <tr>
                <th scope="colgroup" colSpan={columns.length} className="h-8 px-3 pt-2 text-sm font-normal text-fg-muted">
                  {group.label} <span className="tabular-nums">{group.rows.length}</span>
                </th>
              </tr>
              {group.rows}
            </Fragment>
          ))}
          {groups.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="px-3 py-12 text-center text-fg-muted">
                No one matches “{filter}”.
              </td>
            </tr>
          )}
        </SettingsTable>
      )}
      <Dialog open={resetLink !== null} onOpenChange={(open) => !open && setResetLink(null)}>
        <DialogContent size="sm">
          {resetLink && (
            <div className="flex flex-col gap-4">
              <DialogTitle>Reset link for {resetLink.name}</DialogTitle>
              <DialogDescription>Send it to them yourself. It sets a new password once, works for a day, and is shown only now.</DialogDescription>
              <pre className="rounded-lg bg-sunken p-3 font-mono text-sm break-all whitespace-pre-wrap">{resetLink.url}</pre>
              <div className="flex justify-end gap-2">
                <Button onClick={() => copy(resetLink.url, 'link')}>
                  <ClipboardDocumentIcon aria-hidden="true" />
                  <span>Copy link</span>
                </Button>
                <DialogClose render={<Button variant="primary" />}>Done</DialogClose>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <DeleteMemberDialog member={deleting} onClose={() => setDeleting(null)} onDeleted={load} />

      <Dialog open={inviting} onOpenChange={(open) => !open && closeInvite()}>
        <DialogContent size="sm">
          {link ? (
            <div className="flex flex-col gap-4">
              <DialogTitle>Invite link for {link.email}</DialogTitle>
              <DialogDescription>
                {link.emailError && `Couldn’t email it: ${link.emailError}. `}Send it to them yourself. It makes one account, works for 7 days, and is
                shown only now.
              </DialogDescription>
              <pre className="rounded-lg bg-sunken p-3 font-mono text-sm break-all whitespace-pre-wrap">{link.url}</pre>
              <div className="flex justify-end gap-2">
                <Button onClick={() => copy(link.url, 'link')}>
                  <ClipboardDocumentIcon aria-hidden="true" />
                  <span>Copy link</span>
                </Button>
                <DialogClose render={<Button variant="primary" />}>Done</DialogClose>
              </div>
            </div>
          ) : (
            <form onSubmit={submit} className="flex flex-col gap-4">
              <DialogTitle>Invite someone</DialogTitle>
              <DialogDescription>
                {canEmail ? 'They get an email with a link' : 'You get a link to send them'}, where they pick their name and password.
              </DialogDescription>
              <label htmlFor={`${ids}-email`} className="sr-only">
                Email
              </label>
              <Input
                id={`${ids}-email`}
                type="email"
                required
                autoFocus
                placeholder="name@example.com"
                value={email}
                onValueChange={setEmail}
                aria-invalid={error ? true : undefined}
                className="w-full"
              />
              {error && (
                <p role="alert" className="text-sm text-pretty text-fg-danger">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <DialogClose render={<Button />}>Cancel</DialogClose>
                <Button type="submit" variant="primary" disabled={pending}>
                  {canEmail ? (pending ? 'Sending…' : 'Send invite') : pending ? 'Making link…' : 'Make link'}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  )

  function memberRow(member: Member) {
    // A person who can't sign in yet (no password) can be sent a link to take their account.
    const invitable = !member.agent && !member.canSignIn && member.email !== null
    return (
      <tr key={member.id} className={tableRow}>
        <td className={tableCell}>
          <div className="flex min-w-0 items-center gap-2">
            <Avatar name={member.name} src={member.avatarUrl} agent={member.agent} size="sm" />
            <div className="flex min-w-0 flex-col">
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate font-medium">{member.name}</span>
                {member.admin && <Badge>Admin</Badge>}
              </span>
              {!member.canSignIn && <span className="truncate text-sm text-fg-muted">{member.agent ? 'No token' : 'Can’t sign in'}</span>}
              {member.canSignIn && member.email && <span className="truncate text-sm text-fg-muted sm:hidden">{member.email}</span>}
            </div>
          </div>
        </td>
        <td className={cn(tableCell, 'text-fg-muted max-sm:hidden')}>{member.email}</td>
        <td className={cn(tableCell, 'text-fg-muted tabular-nums max-sm:hidden')}>{assigned(member.id) || ''}</td>
        {/* shortcut: the day in UTC, a day off near midnight; read it as a local date if that ever matters. */}
        <td className={cn(tableCell, 'text-fg-muted')}>{dayLabel(member.createdAt.slice(0, 10))}</td>
        <td className={cn(tableCell, 'text-right')}>
          {admin &&
            !member.agent &&
            actions(
              member.name,
              <>
                <MenuItem onSelect={() => toggleAdmin(member)}>
                  <ShieldCheckIcon aria-hidden="true" />
                  {member.admin ? 'Remove admin' : 'Make admin'}
                </MenuItem>
                {invitable && (
                  <MenuItem onSelect={() => inviteAgain(member.email!)}>
                    <EnvelopeIcon aria-hidden="true" />
                    {canEmail ? 'Send invite' : 'Make invite link'}
                  </MenuItem>
                )}
                {member.canSignIn && member.id !== getMe().id && (
                  <MenuItem onSelect={() => resetFor(member)}>
                    <KeyIcon aria-hidden="true" />
                    Make reset link
                  </MenuItem>
                )}
                {member.id !== getMe().id && (
                  <MenuItem onSelect={() => setDeleting(member)}>
                    <TrashIcon aria-hidden="true" />
                    Delete…
                  </MenuItem>
                )}
              </>,
            )}
        </td>
      </tr>
    )
  }

  function inviteRow(pendingInvite: Invite) {
    const expired = pendingInvite.expiresAt < new Date().toISOString()
    const by = members?.find((member) => member.id === pendingInvite.invitedBy)?.name
    return (
      <tr key={pendingInvite.id} className={tableRow}>
        <td className={tableCell}>
          <div className="flex min-w-0 items-center gap-2">
            <Avatar name={pendingInvite.email} src={null} size="sm" />
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{pendingInvite.email}</span>
              <span className="truncate text-sm text-fg-muted">
                {expired ? 'Link expired' : `Link works until ${dayLabel(pendingInvite.expiresAt.slice(0, 10))}`}
                {by && ` · invited by ${by}`}
              </span>
            </div>
          </div>
        </td>
        <td className={cn(tableCell, 'text-fg-muted max-sm:hidden')}>{pendingInvite.email}</td>
        <td className={cn(tableCell, 'max-sm:hidden')} />
        <td className={tableCell} />
        <td className={cn(tableCell, 'text-right')}>
          {actions(
            pendingInvite.email,
            <>
              <MenuItem onSelect={() => inviteAgain(pendingInvite.email)}>
                <ArrowPathIcon aria-hidden="true" />
                {canEmail ? 'Resend invite' : 'New link'}
              </MenuItem>
              <MenuItem onSelect={() => revoke(pendingInvite)}>
                <NoSymbolIcon aria-hidden="true" />
                Revoke
              </MenuItem>
            </>,
          )}
        </td>
      </tr>
    )
  }

  function actions(name: string, items: ReactNode) {
    return (
      <Menu>
        <MenuTrigger render={<Button variant="ghost" size="sm" aria-label={`${name} actions`} />}>
          <EllipsisHorizontalIcon aria-hidden="true" />
        </MenuTrigger>
        <MenuContent align="end">{items}</MenuContent>
      </Menu>
    )
  }
}
