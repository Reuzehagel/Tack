// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { FunctionComponent } from 'react'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { api } from '@/data/api'
import { useIssues, useLabels, useProjects } from '@/data/issues'
import { toast } from '@/design-system/components/toast'
import AgentWebhookDialog from './-agent-webhook-dialog'
import { pickFile } from './-settings-parts'
import { Route as AgentsRoute } from './settings.agents'
import { Route as ExportRoute } from './settings.export'
import { Route as MembersRoute } from './settings.members'

vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: object) => ({ options }) }))
vi.mock('@/components/issues/page-header', () => ({ default: ({ children }: { children?: React.ReactNode }) => <header>{children}</header> }))
vi.mock('@/data/api', () => ({ api: vi.fn() }))
vi.mock('@/data/documents', () => ({ useDocuments: () => [] }))
vi.mock('@/data/issues', () => ({
  useIssues: vi.fn(),
  useIssuesStatus: () => 'ready',
  useLabels: vi.fn(),
  useProjects: vi.fn(),
  isCompleted: () => false,
}))
vi.mock('@/data/session', () => ({ getMe: () => ({ id: 'ada', admin: true }) }))
vi.mock('@/design-system/components/toast', () => ({ toast: vi.fn() }))
vi.mock('./-settings-parts', async (original) => ({ ...(await original<object>()), pickFile: vi.fn() }))

const starter = { id: 1, name: 'Tack', key: 'TCK', archived: false, formerKeys: [] }
const Agents = (AgentsRoute as unknown as { options: { component: FunctionComponent } }).options.component
const Export = (ExportRoute as unknown as { options: { component: FunctionComponent } }).options.component
const Members = (MembersRoute as unknown as { options: { component: FunctionComponent } }).options.component

beforeAll(() => {
  HTMLElement.prototype.showPopover ??= () => {}
  HTMLElement.prototype.hidePopover ??= () => {}
})
beforeEach(() => {
  vi.mocked(useIssues).mockReturnValue([])
  vi.mocked(useLabels).mockReturnValue([])
  vi.mocked(useProjects).mockReturnValue([starter])
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name, hidden: true }))
const picks = (text: string) => vi.mocked(pickFile).mockImplementation((_, onPick) => onPick(new File([text], 'file')))
const imports = () => vi.mocked(api).mock.calls.filter(([path]) => path === '/api/import').length

test('an import asks before it replaces projects or labels someone made', async () => {
  picks('{}')
  vi.mocked(api).mockRejectedValue(new Error('No'))
  vi.mocked(useProjects).mockReturnValue([starter, { ...starter, id: 2, name: 'Web', key: 'WEB' }])
  vi.mocked(useLabels).mockReturnValue([
    { name: 'Bug', color: 'red' },
    { name: 'Idea', color: 'blue' },
  ] as ReturnType<typeof useLabels>)
  render(<Export />)
  click('Import')
  expect(await screen.findByText(/deletes 1 project and 2 labels/)).toBeTruthy()
  expect(imports()).toBe(0)
  click('Replace and import')
  await waitFor(() => expect(imports()).toBe(1))
})

test('a new Tack imports without asking', async () => {
  picks('{}')
  vi.mocked(api).mockRejectedValue(new Error('No'))
  render(<Export />)
  click('Import')
  await waitFor(() => expect(imports()).toBe(1))
})

test('a Linear import’s error shows in Linear’s row', async () => {
  picks('ID')
  vi.mocked(api).mockRejectedValue(new Error('There are no issues to import'))
  render(<Export />)
  click('Import CSV')
  const error = await screen.findByRole('alert')
  expect(error.parentElement?.textContent).toContain('The CSV file from Linear')
})

test('a changed webhook address keeps the secret, and removing the webhook asks first', async () => {
  const onClose = vi.fn()
  const agent = { id: 'claude', name: 'Claude', avatarUrl: null, connected: true, webhookUrl: 'https://a.test/', createdAt: '' }
  vi.mocked(api).mockResolvedValue({ webhookUrl: 'https://a.test/', secret: null })
  render(<AgentWebhookDialog agent={agent} onClose={onClose} onChanged={() => {}} />)
  fireEvent.submit(screen.getByLabelText('Webhook URL').closest('form')!)
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  expect(toast).toHaveBeenCalledWith('Webhook saved')
  vi.mocked(api).mockClear()
  click('Remove…')
  expect(await screen.findByText('Remove Claude’s webhook?')).toBeTruthy()
  expect(api).not.toHaveBeenCalled()
  click('Remove webhook')
  expect(api).toHaveBeenCalledWith('/api/agents/claude/webhook', { method: 'DELETE' })
})

test('inviting an email again says the earlier link stopped working', async () => {
  const pending = { id: '1', email: 'new@tack.test', invitedBy: 'ada', createdAt: '', expiresAt: '2999-01-01T00:00:00Z' }
  vi.mocked(api).mockImplementation(async (path, init) => {
    if (path === '/api/email') return { enabled: true }
    if (path === '/api/members') return []
    return init ? { invite: pending, token: 't', sent: true } : [pending]
  })
  render(<Members />)
  await screen.findAllByText('new@tack.test')
  const invite = async (email: string) => {
    click('Invite')
    fireEvent.input(await screen.findByLabelText('Email', { selector: 'input' }), { target: { value: email } })
    await screen.findByDisplayValue(email)
    fireEvent.submit(screen.getByLabelText('Email', { selector: 'input' }).closest('form')!)
  }
  await invite('New@tack.test')
  await waitFor(() =>
    expect(toast).toHaveBeenLastCalledWith('New invite sent to New@tack.test', { description: 'The earlier link no longer works.' }),
  )
  await invite('other@tack.test')
  await waitFor(() => expect(toast).toHaveBeenLastCalledWith('Invite sent to other@tack.test'))
})

test('a new token’s command connects every project until one is picked, and asks only when there are several (TCK-318)', async () => {
  const agent = { id: 'claude', name: 'Claude', avatarUrl: null, connected: false, webhookUrl: null, createdAt: '' }
  vi.mocked(api).mockImplementation(async (path) => (path === '/api/agents' ? [agent] : { token: 'tok' }))
  const web = { ...starter, id: 2, name: 'Website', key: 'WEB' }
  vi.mocked(useProjects).mockReturnValue([starter, web, { ...starter, id: 3, name: 'Old', key: 'OLD', archived: true }])
  const { rerender } = render(<Agents />)
  fireEvent.click(await screen.findByRole('button', { name: 'New token' }))
  await screen.findByText(/api.mcp" --header "Authorization: Bearer tok"/)
  fireEvent.click(screen.getByRole('combobox', { name: 'Which project?', hidden: true }))
  expect((await screen.findAllByRole('option', { hidden: true })).map((option) => option.textContent)).toEqual(['All projects', 'Tack', 'Website'])
  fireEvent.click(screen.getByRole('option', { name: 'Website', hidden: true }))
  await screen.findByText(/api.mcp[?]project=WEB" --header/)
  vi.mocked(useProjects).mockReturnValue([starter])
  rerender(<Agents />)
  expect(screen.queryByRole('combobox', { name: 'Which project?', hidden: true })).toBeNull()
})
