import { BoltIcon, ClipboardDocumentIcon, EllipsisHorizontalIcon, NoSymbolIcon, PhotoIcon, TrashIcon, XMarkIcon } from '@heroicons/react/16/solid'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useId, useState } from 'react'
import { copy } from '@/components/issues/copy'
import PageHeader from '@/components/issues/page-header'
import { type Agent, addAgent, connectCommand, listAgents, newAgentToken, removeAgentAvatar, revokeAgentToken, setAgentAvatar } from '@/data/agents'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/design-system/components/menu'
import { toast } from '@/design-system/components/toast'
import AgentWebhookDialog from './-agent-webhook-dialog'
import DeleteMemberDialog from './-delete-member'
import { Row, Section, SettingsBody, pickImage, useSubmit } from './-settings-parts'

export const Route = createFileRoute('/_app/settings/agents')({ component: Agents })

type Confirming = { agent: Agent; action: 'replace' | 'revoke' } | null

function Agents() {
  const ids = useId()
  const [agents, setAgents] = useState<Agent[]>()
  const [loadError, setLoadError] = useState<string>()
  const [name, setName] = useState('')
  // The token just made, shown once with the command that uses it.
  const [shown, setShown] = useState<{ agent: string; token: string } | null>(null)
  const [confirming, setConfirming] = useState<Confirming>(null)
  const [deleting, setDeleting] = useState<Agent | null>(null)
  const [webhookFor, setWebhookFor] = useState<Agent | null>(null)

  const load = () => listAgents().then(setAgents, (error: Error) => setLoadError(error.message))
  useEffect(() => {
    load()
  }, [])

  const { error, pending, submit } = useSubmit(async () => {
    const added = await addAgent(name)
    setName('')
    setShown({ agent: added.agent.name, token: added.token })
    await load()
  })

  const confirm = async () => {
    if (!confirming) return
    const { agent, action } = confirming
    try {
      if (action === 'replace') setShown({ agent: agent.name, token: await newAgentToken(agent.id) })
      else {
        await revokeAgentToken(agent.id)
        toast(`${agent.name} can't use Tack until it gets a new token`)
      }
      await load()
    } catch (failure) {
      toast(action === 'replace' ? "Couldn't make a new token" : "Couldn't revoke the token", { description: (failure as Error).message })
    }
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
                label={
                  <span className="flex items-center gap-2">
                    <Avatar name={agent.name} src={agent.avatarUrl} size="sm" />
                    <span className="truncate">{agent.name}</span>
                  </span>
                }
                hint={agent.connected ? 'Has a token' : "No token: it can't use Tack"}
              >
                <Button type="button" onClick={() => (agent.connected ? setConfirming({ agent, action: 'replace' }) : confirmFresh(agent))}>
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
                maxLength={80}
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
            {confirming?.action === 'revoke' ? `Revoke ${confirming.agent.name}'s token?` : `New token for ${confirming?.agent.name}?`}
          </DialogTitle>
          <DialogDescription>
            {confirming?.action === 'revoke'
              ? 'It stops working at once. The agent stays, with its issues and activity, and can get a new token later.'
              : 'The old token stops working at once, so connect Claude Code again with the new one.'}
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <DialogClose render={<Button variant={confirming?.action === 'revoke' ? 'danger' : 'primary'} onClick={confirm} />}>
              {confirming?.action === 'revoke' ? 'Revoke' : 'Make new token'}
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>

      <DeleteMemberDialog member={deleting} onClose={() => setDeleting(null)} onDeleted={load} />

      <AgentWebhookDialog agent={webhookFor} onClose={() => setWebhookFor(null)} onChanged={load} />

      <Dialog open={shown !== null} onOpenChange={(open) => !open && setShown(null)}>
        <DialogContent size="md" className="flex flex-col gap-4">
          <DialogTitle>Connect {shown?.agent}</DialogTitle>
          <DialogDescription>Run this in a terminal to add Tack to Claude Code. The token is shown only now.</DialogDescription>
          <pre className="overflow-x-auto rounded-lg bg-sunken p-3 font-mono text-sm break-all whitespace-pre-wrap">
            {shown && connectCommand(shown.token)}
          </pre>
          <div className="flex justify-end gap-2">
            <Button onClick={() => shown && copy(connectCommand(shown.token), 'command')}>
              <ClipboardDocumentIcon aria-hidden="true" />
              <span>Copy command</span>
            </Button>
            <DialogClose render={<Button variant="primary" />}>Done</DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )

  // A picture saves the moment it's uploaded or removed, as your own does.
  function changePicture(agent: Agent, save: () => Promise<Agent>) {
    save().then(load, (failure: Error) => toast(`Couldn't change ${agent.name}'s picture`, { description: failure.message }))
  }

  // An agent with no token has nothing to lose, so it gets one without asking.
  function confirmFresh(agent: Agent) {
    newAgentToken(agent.id).then(
      (token) => {
        setShown({ agent: agent.name, token })
        load()
      },
      (failure: Error) => toast("Couldn't make a new token", { description: failure.message }),
    )
  }
}
