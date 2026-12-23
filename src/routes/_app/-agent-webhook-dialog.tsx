import { type FormEvent, useId, useState } from 'react'
import { type Agent, removeAgentWebhook, setAgentWebhook } from '@/data/agents'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { toast } from '@/design-system/components/toast'
import { maxUrl } from '../../../worker/limits'
import { ShownOnce } from './-settings-parts'

// Sets, changes or removes an agent's webhook (Settings → Agents). A new one's signing secret shows once.
export default function AgentWebhookDialog({ agent, onClose, onChanged }: { agent: Agent | null; onClose: () => void; onChanged: () => void }) {
  const id = useId()
  const [url, setUrl] = useState('')
  const [secret, setSecret] = useState<string>()
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)
  const [removing, setRemoving] = useState<Agent | null>(null)

  // Opening for an agent starts fresh; closing keeps the content through the exit animation.
  const [openedFor, setOpenedFor] = useState(agent)
  if (agent !== openedFor) {
    setOpenedFor(agent)
    if (agent) {
      setUrl(agent.webhookUrl ?? '')
      setSecret(undefined)
      setError(undefined)
    }
  }

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!agent) return
    setPending(true)
    setError(undefined)
    try {
      const saved = await setAgentWebhook(agent.id, url)
      onChanged()
      if (saved.secret) return setSecret(saved.secret)
      toast('Webhook saved')
      onClose()
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setPending(false)
    }
  }

  const remove = (target: Agent) =>
    removeAgentWebhook(target.id).then(
      () => {
        toast(`${target.name} has no webhook`)
        onChanged()
      },
      (failure: Error) => toast('Couldn’t remove the webhook', { description: failure.message }),
    )

  return (
    <>
      <Dialog open={agent !== null} onOpenChange={(open) => !open && onClose()}>
        <DialogContent size="md" className="flex flex-col gap-4">
          <DialogTitle>Webhook for {agent?.name}</DialogTitle>
          {secret ? (
            <ShownOnce
              description="Every delivery is signed with this secret in the Tack-Signature header. It’s shown only now. For a new one, remove the webhook and add it again."
              secret={secret}
              what="secret"
            />
          ) : (
            <form onSubmit={save} className="flex flex-col gap-4">
              <DialogDescription>
                Tack posts to this address when {agent?.name} is assigned an issue or mentioned, so a Claude Code routine or a GitHub Action can start
                work on it.
              </DialogDescription>
              <label htmlFor={`${id}-url`} className="sr-only">
                Webhook URL
              </label>
              <Input
                id={`${id}-url`}
                type="url"
                required
                maxLength={maxUrl}
                placeholder="https://"
                value={url}
                onValueChange={setUrl}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${id}-error` : undefined}
              />
              {error && (
                <p id={`${id}-error`} className="text-sm text-pretty text-fg-danger">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                {agent?.webhookUrl && (
                  <DialogClose render={<Button variant="danger" className="mr-auto" />} onClick={() => setRemoving(agent)}>
                    Remove…
                  </DialogClose>
                )}
                <DialogClose render={<Button />}>Cancel</DialogClose>
                <Button type="submit" variant="primary" disabled={pending}>
                  {pending ? 'Saving…' : 'Save'}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent size="sm" className="flex flex-col gap-4">
          <DialogTitle>Remove {removing?.name}’s webhook?</DialogTitle>
          <DialogDescription>
            Tack stops posting to it at once, and its signing secret is gone. Adding a webhook again makes a new secret.
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <DialogClose render={<Button variant="danger" />} onClick={() => removing && remove(removing)}>
              Remove webhook
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
