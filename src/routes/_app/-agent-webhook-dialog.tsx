import { ClipboardDocumentIcon } from '@heroicons/react/16/solid'
import { type FormEvent, useId, useState } from 'react'
import { copy } from '@/components/issues/copy'
import { type Agent, removeAgentWebhook, setAgentWebhook } from '@/data/agents'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { toast } from '@/design-system/components/toast'

// Sets or removes an agent's webhook (Settings → Agents), then shows the signing secret once.
export default function AgentWebhookDialog({ agent, onClose, onChanged }: { agent: Agent | null; onClose: () => void; onChanged: () => void }) {
  const id = useId()
  const [url, setUrl] = useState('')
  const [secret, setSecret] = useState<string>()
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)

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
      setSecret((await setAgentWebhook(agent.id, url)).secret)
      onChanged()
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
    <Dialog open={agent !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md" className="flex flex-col gap-4">
        <DialogTitle>Webhook for {agent?.name}</DialogTitle>
        {secret ? (
          <>
            <DialogDescription>
              Every delivery is signed with this secret in the Tack-Signature header. It’s shown only now; saving the webhook again makes a new one.
            </DialogDescription>
            <pre className="overflow-x-auto rounded-lg bg-sunken p-3 font-mono text-sm break-all whitespace-pre-wrap">{secret}</pre>
            <div className="flex justify-end gap-2">
              <Button onClick={() => copy(secret, 'secret')}>
                <ClipboardDocumentIcon aria-hidden="true" />
                <span>Copy secret</span>
              </Button>
              <DialogClose render={<Button variant="primary" />}>Done</DialogClose>
            </div>
          </>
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
              maxLength={2000}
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
                <DialogClose render={<Button variant="danger" className="mr-auto" />} onClick={() => remove(agent)}>
                  Remove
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
  )
}
