import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { linkEmail, resetPassword } from '@/data/session'
import { minPassword } from '../../worker/limits'
import { AuthCard, AuthField, DeadLink, useSignedOutForm } from './-auth-card'

// A reset link an admin made in Settings → Members: the person picks a new password and is signed in.
export const Route = createFileRoute('/reset/$code')({
  loader: ({ params }) => linkEmail('reset', params.code),
  component: Reset,
})

const title = 'Set a new password'

function Reset() {
  const { code } = Route.useParams()
  const found = Route.useLoaderData()
  const [password, setPassword] = useState('')
  const form = useSignedOutForm(() => resetPassword(code, password))

  if (typeof found === 'string') {
    return (
      <DeadLink title={title} link="reset link" unknown={found === 'unknown'}>
        This reset link has expired or was used. Ask an admin for a new one.
      </DeadLink>
    )
  }

  return (
    <AuthCard {...form} title={title} submit={{ label: 'Save and sign in', pending: 'Saving…' }}>
      <AuthField label="Email" type="email" autoComplete="username" value={found.email} readOnly />
      <AuthField
        label="New password"
        type="password"
        autoComplete="new-password"
        autoFocus
        minLength={minPassword}
        hint={`At least ${minPassword} characters. You’re signed out everywhere else.`}
        value={password}
        onValueChange={setPassword}
        aria-invalid={form.error ? true : undefined}
      />
    </AuthCard>
  )
}
