import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { resetEmail, resetPassword } from '@/data/session'
import Button from '@/design-system/components/button'
import Card from '@/design-system/components/card'
import EmptyState from '@/design-system/components/empty-state'
import { AuthCard, AuthField } from './-auth-card'

// A reset link an admin made in Settings → Members: the person picks a new password and is signed in.
export const Route = createFileRoute('/reset/$code')({
  loader: ({ params }) => resetEmail(params.code),
  component: Reset,
})

function Reset() {
  const navigate = useNavigate()
  const { code } = Route.useParams()
  const email = Route.useLoaderData()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)

  if (!email) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-4">
        <Card padding="lg" className="flex w-full max-w-sm flex-col items-center gap-2">
          <EmptyState>This reset link has expired or was used. Ask an admin for a new one.</EmptyState>
          <Button render={<Link to="/login" />}>Sign in</Button>
        </Card>
      </main>
    )
  }

  const submit = async () => {
    setPending(true)
    const failure = await resetPassword(code, password)
    setPending(false)
    if (failure) {
      setError(failure)
      return
    }
    navigate({ to: '/issues' })
  }

  return (
    <AuthCard title="Set a new password" error={error} pending={pending} submit={{ label: 'Save and sign in', pending: 'Saving…' }} onSubmit={submit}>
      <AuthField label="Email" type="email" autoComplete="username" value={email} readOnly />
      <AuthField
        label="New password"
        type="password"
        autoComplete="new-password"
        autoFocus
        minLength={12}
        hint="At least 12 characters. You’re signed out everywhere else."
        value={password}
        onValueChange={setPassword}
        aria-invalid={error ? true : undefined}
      />
    </AuthCard>
  )
}
