import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import Button from '@/design-system/components/button'
import Card from '@/design-system/components/card'
import Input from '@/design-system/components/input'
import { hasSession, signIn } from '@/data/session'

export const Route = createFileRoute('/login')({
  beforeLoad: async () => {
    if (await hasSession()) throw redirect({ to: '/issues' })
  },
  component: Login,
})

function Login() {
  const navigate = useNavigate()
  useEffect(() => {
    document.title = 'Sign in · Tack'
  }, [])
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)

  const submit = async () => {
    setPending(true)
    const failure = await signIn(email, password)
    setPending(false)
    if (failure) {
      setError(failure)
      return
    }
    navigate({ to: '/issues' })
  }

  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <Card padding="lg" className="w-full max-w-sm">
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <div className="flex items-center gap-2">
            <span className="flex size-6 items-center justify-center rounded-md bg-accent text-sm font-semibold text-fg-on-accent">
              T
            </span>
            <h1 className="text-lg font-semibold text-balance">Sign in to Tack</h1>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-fg-muted">Email</span>
            <Input
              type="email"
              autoComplete="username"
              autoFocus
              required
              value={email}
              onValueChange={setEmail}
              className="w-full"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-fg-muted">Password</span>
            <Input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onValueChange={setPassword}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'login-error' : undefined}
              className="w-full"
            />
          </label>
          {error && (
            <p id="login-error" role="alert" className="text-sm text-pretty text-fg-danger">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" disabled={pending} className="w-full">
            {pending ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
      </Card>
    </main>
  )
}
