import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { hasSession, setUp, setupNeeded, signIn } from '@/data/session'
import { AuthCard, AuthField } from './-auth-card'

export const Route = createFileRoute('/login')({
  beforeLoad: async () => {
    if (await hasSession()) throw redirect({ to: '/issues' })
  },
  // A server nobody can sign in to yet asks for its first account instead.
  loader: setupNeeded,
  component: Login,
})

function Login() {
  const navigate = useNavigate()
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
    navigate({ to: '/issues' })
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
