import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { join, linkEmail } from '@/data/session'
import { maxName, minPassword } from '../../worker/limits'
import { AuthCard, AuthField, DeadLink, useSignedOutForm } from './-auth-card'

// An invite link from Settings → Members: the invited person picks a name and password and is signed in.
export const Route = createFileRoute('/join/$token')({
  loader: ({ params }) => linkEmail('join', params.token),
  component: Join,
})

const title = 'Join Tack'

function Join() {
  const { token } = Route.useParams()
  const found = Route.useLoaderData()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const form = useSignedOutForm(() => join(token, name, password))

  if (typeof found === 'string') {
    return (
      <DeadLink title={title} link="invite" unknown={found === 'unknown'}>
        This invite has expired or was taken back. Ask whoever sent it for a new one.
      </DeadLink>
    )
  }

  return (
    <AuthCard {...form} title={title} submit={{ label: 'Join', pending: 'Joining…' }}>
      <AuthField label="Email" type="email" autoComplete="username" value={found.email} readOnly />
      <AuthField label="Name" autoComplete="name" autoFocus maxLength={maxName} value={name} onValueChange={setName} />
      <AuthField
        label="Password"
        type="password"
        autoComplete="new-password"
        minLength={minPassword}
        hint={`At least ${minPassword} characters.`}
        value={password}
        onValueChange={setPassword}
        aria-invalid={form.error ? true : undefined}
      />
    </AuthCard>
  )
}
