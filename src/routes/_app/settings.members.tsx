import { EllipsisHorizontalIcon, TrashIcon } from '@heroicons/react/16/solid'
import { createFileRoute } from '@tanstack/react-router'
import { Fragment, useEffect, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { isCompleted, useIssues } from '@/data/issues'
import { type Member, listMembers } from '@/data/members'
import { getMe } from '@/data/session'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/design-system/components/menu'
import { dayLabel } from '@/design-system/day'
import { holds } from '@/design-system/search-text'
import DeleteMemberDialog from './-delete-member'
import { SettingsTable, tableCell, tableRow } from './-settings-parts'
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
  const [members, setMembers] = useState<Member[]>()
  const [loadError, setLoadError] = useState<string>()
  const [filter, setFilter] = useState('')
  const [deleting, setDeleting] = useState<Member | null>(null)
  const issues = useIssues()
  const load = () => listMembers().then(setMembers, (error: Error) => setLoadError(error.message))
  useEffect(() => {
    load()
  }, [])

  const shown = (members ?? []).filter(
    (member) => filter.trim() === '' || holds(member.name, filter) || (member.email !== null && holds(member.email, filter)),
  )
  const groups = [
    { label: 'People', members: shown.filter((member) => !member.agent) },
    { label: 'Agents', members: shown.filter((member) => member.agent) },
  ].filter((group) => group.members.length > 0)
  const assigned = (id: string) => issues.filter((issue) => issue.assigneeId === id && !isCompleted(issue)).length

  return (
    <>
      <PageHeader title="Members" />
      {loadError && <EmptyState>Couldn’t load members. Reload to try again.</EmptyState>}
      {members && (
        <SettingsTable caption="Members" columns={columns} filter={filter} onFilterChange={setFilter} filterLabel="Filter by name or email">
          {groups.map((group) => (
            <Fragment key={group.label}>
              <tr>
                <th scope="colgroup" colSpan={columns.length} className="h-8 px-3 pt-2 text-sm font-normal text-fg-muted">
                  {group.label} <span className="tabular-nums">{group.members.length}</span>
                </th>
              </tr>
              {group.members.map((member) => (
                <tr key={member.id} className={tableRow}>
                  <td className={tableCell}>
                    <div className="flex min-w-0 items-center gap-2">
                      <Avatar name={member.name} src={member.avatarUrl} size="sm" />
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate font-medium">{member.name}</span>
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
                    {member.id !== getMe().id && (
                      <Menu>
                        <MenuTrigger render={<Button variant="ghost" size="sm" aria-label={`${member.name} actions`} />}>
                          <EllipsisHorizontalIcon aria-hidden="true" />
                        </MenuTrigger>
                        <MenuContent align="end">
                          <MenuItem onSelect={() => setDeleting(member)}>
                            <TrashIcon aria-hidden="true" />
                            Delete…
                          </MenuItem>
                        </MenuContent>
                      </Menu>
                    )}
                  </td>
                </tr>
              ))}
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
      <DeleteMemberDialog member={deleting} onClose={() => setDeleting(null)} onDeleted={load} />
    </>
  )
}
