import { createFileRoute, redirect } from '@tanstack/react-router'
import { useState } from 'react'
import { listAgents } from '@/data/agents'
import { api } from '@/data/api'
import { getMe, hasSession } from '@/data/session'
import Button from '@/design-system/components/button'
import Card from '@/design-system/components/card'
import EmptyState from '@/design-system/components/empty-state'
import Select from '@/design-system/components/select'
import { AuthCard } from './-auth-card'

type Asking = { clientName: string; redirectHost: string; redirectIsLoopback: boolean }
type Answer = { redirectTo: string }

// Where an app connecting to Tack's MCP server over OAuth (claude.ai's connectors) sends the browser: a signed-in
// person allows it, acting as themself or as an agent, or denies it (worker/oauth.ts).
export const Route = createFileRoute('/authorize')({
  validateSearch: (search): { handle: string } => ({ handle: typeof search.handle === 'string' ? search.handle : '' }),
  beforeLoad: async ({ location }) => {
    if (!(await hasSession())) throw redirect({ to: '/login', search: { to: location.href } })
  },
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => ({
    asking: await api<Asking>(`/api/oauth/consent?handle=${encodeURIComponent(deps.handle)}`).catch(() => null),
    agents: await listAgents().catch(() => []),
  }),
  component: Authorize,
})

function Authorize() {
  const { handle } = Route.useSearch()
  const { asking, agents } = Route.useLoaderData()
  const me = getMe()
  const [as, setAs] = useState(me.id)
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)

  if (!asking) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-4">
        <Card padding="lg" className="w-full max-w-sm">
          <EmptyState>This request has expired. Start connecting again from the app.</EmptyState>
        </Card>
      </main>
    )
  }

  const answer = async (allow: boolean) => {
    setPending(true)
    try {
      const { redirectTo } = await api<Answer>('/api/oauth/consent', { method: 'POST', body: JSON.stringify({ handle, allow, as }) })
      window.location.assign(redirectTo)
    } catch (cause) {
      setError((cause as Error).message)
      setPending(false)
    }
  }

  return (
    <AuthCard
      title={`Connect ${asking.clientName} to Tack`}
      description={
        <>
          It will read and change issues, comments and documents as whoever you pick. Access goes to{' '}
          <strong className="font-medium text-fg">{asking.redirectIsLoopback ? 'an app on this computer' : asking.redirectHost}</strong>.
          {asking.redirectIsLoopback && ' Allow it only if you just started connecting from that app.'}
        </>
      }
      error={error}
      pending={pending}
      submit={{ label: 'Allow', pending: 'Connecting…' }}
      onSubmit={() => answer(true)}
      secondary={
        <Button variant="ghost" disabled={pending} className="w-full" onClick={() => answer(false)}>
          Deny
        </Button>
      }
    >
      <div className="flex flex-col gap-1.5">
        <span className="text-sm text-fg-muted">Act as</span>
        <Select
          label="Act as"
          items={[{ value: me.id, label: `${me.name} (you)` }, ...agents.map((agent) => ({ value: agent.id, label: `${agent.name} (agent)` }))]}
          value={as}
          onValueChange={setAs}
          className="w-full"
        />
      </div>
    </AuthCard>
  )
}
