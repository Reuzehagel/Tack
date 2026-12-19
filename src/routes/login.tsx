import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { hasSession, setUp, setupNeeded, signIn } from '@/data/session'
import { AuthCard, AuthField } from './-auth-card'

// Where signing in leads: a page of this site that asked for it (/authorize, when an app is connecting), else the issues.
const after = (to: string | undefined) => (to && new URL(to, window.location.origin).origin === window.location.origin ? to : '/issues')

export const Route = createFileRoute('/login')({
  validateSearch: (search): { to?: string } => (typeof search.to === 'string' ? { to: search.to } : {}),
  beforeLoad: async ({ search }) => {
    if (await hasSession()) throw redirect({ href: after(search.to) })
  },
  // A server nobody can sign in to yet asks for its first account instead.
  loader: setupNeeded,
  component: Login,
})

function Login() {
  const navigate = useNavigate()
  const { to } = Route.useSearch()
  const firstAccount = Route.useLoaderData()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)

  const submit = async () => {
    setPending(true)
    const failure = firstAccount ? await setUp(email, name, password) : await signIn(email, password)
    setPending(false)
    if (failure) {
      setError(failure)
      return
    }
    navigate({ href: after(to) })
  }

  return (
    <AuthCard
      title={firstAccount ? 'Set up Tack' : 'Sign in to Tack'}
      description={firstAccount && 'Nobody has an account here yet. Make yours, then invite the others from Settings → Members.'}
      error={error}
      pending={pending}
      submit={firstAccount ? { label: 'Create account', pending: 'Creating…' } : { label: 'Sign in', pending: 'Signing in…' }}
      onSubmit={submit}
    >
      {firstAccount && <AuthField label="Name" autoComplete="name" autoFocus maxLength={80} value={name} onValueChange={setName} />}
      <AuthField label="Email" type="email" autoComplete="username" autoFocus={!firstAccount} value={email} onValueChange={setEmail} />
      <AuthField
        label="Password"
        type="password"
        autoComplete={firstAccount ? 'new-password' : 'current-password'}
        minLength={firstAccount ? 12 : undefined}
        hint={firstAccount ? 'At least 12 characters.' : undefined}
        value={password}
        onValueChange={setPassword}
        aria-invalid={error ? true : undefined}
      />
    </AuthCard>
  )
}
