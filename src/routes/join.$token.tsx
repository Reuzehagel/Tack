import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { invitedEmail, join } from '@/data/session'
import Button from '@/design-system/components/button'
import Card from '@/design-system/components/card'
import EmptyState from '@/design-system/components/empty-state'
import { AuthCard, AuthField } from './-auth-card'

// An invite link from Settings → Members: the invited person picks a name and password and is signed in.
export const Route = createFileRoute('/join/$token')({
  loader: ({ params }) => invitedEmail(params.token),
  component: Join,
})

function Join() {
  const navigate = useNavigate()
  const { token } = Route.useParams()
  const email = Route.useLoaderData()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)

  if (!email) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-4">
        <Card padding="lg" className="flex w-full max-w-sm flex-col items-center gap-2">
          <EmptyState>This invite has expired or was taken back. Ask whoever sent it for a new one.</EmptyState>
          <Button render={<Link to="/login" />}>Sign in</Button>
        </Card>
      </main>
    )
  }

  const submit = async () => {
    setPending(true)
    const failure = await join(token, name, password)
    setPending(false)
    if (failure) {
      setError(failure)
      return
    }
    navigate({ to: '/issues' })
  }

  return (
    <AuthCard title="Join Tack" error={error} pending={pending} submit={{ label: 'Join', pending: 'Joining…' }} onSubmit={submit}>
      <AuthField label="Email" type="email" autoComplete="username" value={email} readOnly />
      <AuthField label="Name" autoComplete="name" autoFocus maxLength={80} value={name} onValueChange={setName} />
      <AuthField
        label="Password"
        type="password"
        autoComplete="new-password"
        minLength={12}
        hint="At least 12 characters."
        value={password}
        onValueChange={setPassword}
        aria-invalid={error ? true : undefined}
      />
    </AuthCard>
  )
}
