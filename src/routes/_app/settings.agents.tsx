import { BoltIcon, EllipsisHorizontalIcon, NoSymbolIcon, PhotoIcon, TrashIcon, XMarkIcon } from '@heroicons/react/16/solid'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useId, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { type Agent, addAgent, connectCommand, listAgents, newAgentToken, removeAgentAvatar, revokeAgentToken, setAgentAvatar } from '@/data/agents'
import { useProjects } from '@/data/issues'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/design-system/components/menu'
import Select from '@/design-system/components/select'
import { toast } from '@/design-system/components/toast'
import { maxName } from '../../../worker/limits'
import AgentWebhookDialog from './-agent-webhook-dialog'
import DeleteMemberDialog from './-delete-member'
import { Row, Section, SettingsBody, ShownOnce, forAdmins, pickImage, useSubmit } from './-settings-parts'

export const Route = createFileRoute('/_app/settings/agents')({ component: forAdmins('Agents', 'manage agents', Agents) })

// No project's key: those are capitals and digits.
const everyProject = '*'

type Confirming = { agent: Agent; action: 'replace' | 'revoke' } | null

function Agents() {
  const ids = useId()
  const [agents, setAgents] = useState<Agent[]>()
  const [loadError, setLoadError] = useState<string>()
  const [name, setName] = useState('')
  // The token just made, shown once with the command that uses it.
  const [shown, setShown] = useState<{ agent: string; token: string } | null>(null)
  // The project the command connects the agent to, by key; everyProject for none.
  const [projectKey, setProjectKey] = useState(everyProject)
  const projects = useProjects().filter((project) => !project.archived)
  const [confirming, setConfirming] = useState<Confirming>(null)
  const [deleting, setDeleting] = useState<Agent | null>(null)
  const [webhookFor, setWebhookFor] = useState<Agent | null>(null)

  const show = (agent: string, token: string) => {
    setProjectKey(everyProject)
    setShown({ agent, token })
  }

  const load = () => listAgents().then(setAgents, (error: Error) => setLoadError(error.message))
  useEffect(() => {
    load()
  }, [])

  const { error, pending, submit } = useSubmit(async () => {
    const added = await addAgent(name)
    setName('')
    show(added.agent.name, added.token)
    await load()
  })

  const giveToken = (agent: Agent) => {
    newAgentToken(agent.id).then(
      (token) => {
        show(agent.name, token)
        load()
      },
      (failure: Error) => toast('Couldn’t make a new token', { description: failure.message }),
    )
  }
  const revoke = (agent: Agent) => {
    revokeAgentToken(agent.id).then(
      () => {
        toast(`${agent.name} can’t use Tack until it gets a new token`)
        load()
      },
      (failure: Error) => toast('Couldn’t revoke the token', { description: failure.message }),
    )
  }

  return (
    <>
      <PageHeader title="Agents" />
      <SettingsBody>
        <Section
          title="Agent accounts"
          description="An agent, like Claude, works in Tack as its own user through MCP: it reads and changes issues, comments and documents under its own name, and can be assigned and mentioned like anyone."
          onSubmit={submit}
          error={error ?? loadError}
          rows={[
            ...(agents ?? []).map((agent) => (
              <Row
                key={agent.id}
                icon={<Avatar name={agent.name} src={agent.avatarUrl} size="sm" />}
                label={agent.name}
                hint={agent.connected ? 'Has a token' : 'No token: it can’t use Tack'}
              >
                {/* An agent with no token has nothing to lose, so it gets one without asking. */}
                <Button type="button" onClick={() => (agent.connected ? setConfirming({ agent, action: 'replace' }) : giveToken(agent))}>
                  New token
                </Button>
                <Menu>
                  <MenuTrigger render={<Button type="button" variant="ghost" aria-label={`${agent.name} actions`} />}>
                    <EllipsisHorizontalIcon aria-hidden="true" />
                  </MenuTrigger>
                  <MenuContent align="end">
                    <MenuItem onSelect={() => pickImage((file) => changePicture(agent, () => setAgentAvatar(agent.id, file)))}>
                      <PhotoIcon aria-hidden="true" />
                      Change picture…
                    </MenuItem>
                    {agent.avatarUrl && (
                      <MenuItem onSelect={() => changePicture(agent, () => removeAgentAvatar(agent.id))}>
                        <XMarkIcon aria-hidden="true" />
                        Remove picture
                      </MenuItem>
                    )}
                    <MenuSeparator />
                    <MenuItem onSelect={() => setWebhookFor(agent)}>
                      <BoltIcon aria-hidden="true" />
                      {agent.webhookUrl ? 'Edit webhook…' : 'Add webhook…'}
                    </MenuItem>
                    {agent.connected && (
                      <>
                        <MenuItem onSelect={() => setConfirming({ agent, action: 'revoke' })}>
                          <NoSymbolIcon aria-hidden="true" />
                          Revoke token…
                        </MenuItem>
                        <MenuSeparator />
                      </>
                    )}
                    <MenuItem onSelect={() => setDeleting(agent)}>
                      <TrashIcon aria-hidden="true" />
                      Delete agent…
                    </MenuItem>
                  </MenuContent>
                </Menu>
              </Row>
            )),
            <Row key="add" label="Add an agent" hint="Its name is how it shows in the activity, like Claude." field={`${ids}-name`}>
              <Input
                id={`${ids}-name`}
                required
                maxLength={maxName}
                placeholder="Claude"
                value={name}
                onValueChange={setName}
                className="min-w-0 flex-1"
              />
              <Button type="submit" variant="primary" disabled={pending}>
                {pending ? 'Adding…' : 'Add'}
              </Button>
            </Row>,
          ]}
        />
      </SettingsBody>

      <Dialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <DialogContent size="sm" className="flex flex-col gap-4">
          <DialogTitle>
            {confirming?.action === 'revoke' ? `Revoke ${confirming.agent.name}’s token?` : `New token for ${confirming?.agent.name}?`}
          </DialogTitle>
          <DialogDescription>
            {confirming?.action === 'revoke'
              ? 'It stops working at once. The agent stays, with its issues and activity, and can get a new token later.'
              : 'The old token stops working at once, so connect Claude Code again with the new one.'}
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <DialogClose
              render={<Button variant={confirming?.action === 'revoke' ? 'danger' : 'primary'} />}
              onClick={() => confirming && (confirming.action === 'revoke' ? revoke : giveToken)(confirming.agent)}
            >
              {confirming?.action === 'revoke' ? 'Revoke token' : 'Make new token'}
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>

      <DeleteMemberDialog agent member={deleting} onClose={() => setDeleting(null)} onDeleted={load} />

      <AgentWebhookDialog agent={webhookFor} onClose={() => setWebhookFor(null)} onChanged={load} />

      <Dialog open={shown !== null} onOpenChange={(open) => !open && setShown(null)}>
        <DialogContent size="md" className="flex flex-col gap-4">
          <DialogTitle>Connect {shown?.agent}</DialogTitle>
          <ShownOnce
            description="Run this in the folder where you use Claude Code. The token is shown only now."
            secret={shown ? connectCommand(shown.token, projectKey === everyProject ? undefined : projectKey) : undefined}
            what="command"
          >
            {projects.length > 1 && (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium text-fg">Which project?</span>
                  <span className="text-sm text-pretty text-fg-muted">
                    Where it searches and files issues by default. It can still open the others.
                  </span>
                </div>
                <Select
                  label="Which project?"
                  items={[
                    { value: everyProject, label: 'All projects' },
                    ...projects.map((project) => ({ value: project.key, label: project.name })),
                  ]}
                  value={projectKey}
                  onValueChange={setProjectKey}
                  className="sm:w-48 sm:shrink-0"
                />
              </div>
            )}
          </ShownOnce>
        </DialogContent>
      </Dialog>
    </>
  )

  // A picture saves the moment it's uploaded or removed, as your own does.
  function changePicture(agent: Agent, save: () => Promise<Agent>) {
    save().then(load, (failure: Error) => toast(`Couldn’t change ${agent.name}’s picture`, { description: failure.message }))
  }
}
