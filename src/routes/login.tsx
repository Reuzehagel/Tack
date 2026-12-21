import { createFileRoute, redirect } from '@tanstack/react-router'
import { useState } from 'react'
import { hasSession, setUp, setupNeeded, signIn } from '@/data/session'
import { maxName, minPassword } from '../../worker/limits'
import { AuthCard, AuthField, useSignedOutForm } from './-auth-card'

export const Route = createFileRoute('/login')({
  beforeLoad: async () => {
    if (await hasSession()) throw redirect({ to: '/issues' })
  },
  // A server nobody can sign in to yet asks for its first account instead.
  loader: setupNeeded,
  component: Login,
})

function Login() {
  const firstAccount = Route.useLoaderData()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const form = useSignedOutForm(() => (firstAccount ? setUp(email, name, password) : signIn(email, password)))

  return (
    <AuthCard
      {...form}
      title={firstAccount ? 'Set up Tack' : 'Sign in to Tack'}
      description={firstAccount && 'Nobody has an account here yet. Make yours, then invite the others from Settings → Members.'}
      submit={firstAccount ? { label: 'Create account', pending: 'Creating…' } : { label: 'Sign in', pending: 'Signing in…' }}
    >
      {firstAccount && <AuthField label="Name" autoComplete="name" autoFocus maxLength={maxName} value={name} onValueChange={setName} />}
      <AuthField label="Email" type="email" autoComplete="username" autoFocus={!firstAccount} value={email} onValueChange={setEmail} />
      <AuthField
        label="Password"
        type="password"
        autoComplete={firstAccount ? 'new-password' : 'current-password'}
        minLength={firstAccount ? minPassword : undefined}
        hint={firstAccount ? `At least ${minPassword} characters.` : undefined}
        value={password}
        onValueChange={setPassword}
        aria-invalid={form.error ? true : undefined}
      />
    </AuthCard>
  )
}
