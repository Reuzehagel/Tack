import { Link, useNavigate } from '@tanstack/react-router'
import { type ReactNode, useEffect, useId, useState } from 'react'
import Button from '@/design-system/components/button'
import Card from '@/design-system/components/card'
import EmptyState from '@/design-system/components/empty-state'
import Input, { type InputProps } from '@/design-system/components/input'

// What the signed-out pages share: signing in, setting up the first account, joining from an invite and resetting a password.

// Runs a signed-out page's form, then opens the app. `send` resolves to an error message, or undefined once signed in;
// the last error stays in view while a retry is on its way.
export function useSignedOutForm(send: () => Promise<string | undefined>) {
  const navigate = useNavigate()
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)
  const onSubmit = async () => {
    setPending(true)
    const failure = await send()
    setPending(false)
    if (failure) setError(failure)
    else navigate({ to: '/issues' })
  }
  return { error, pending, onSubmit }
}

export function AuthCard({
  title,
  description,
  error,
  pending,
  submit,
  onSubmit,
  children,
}: ReturnType<typeof useSignedOutForm> & {
  title: string
  description?: ReactNode
  submit: { label: string; pending: string }
  children: ReactNode
}) {
  useEffect(() => {
    document.title = `${title} · Tack`
  }, [title])
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <Card padding="lg" className="w-full max-w-sm">
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            onSubmit()
          }}
        >
          <div className="flex flex-col gap-1">
            <h1 className="text-lg font-semibold text-balance">{title}</h1>
            {description && <p className="text-sm text-pretty text-fg-muted">{description}</p>}
          </div>
          {children}
          {error && (
            <p role="alert" className="text-sm text-pretty text-fg-danger">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" disabled={pending} className="w-full">
            {pending ? submit.pending : submit.label}
          </Button>
        </form>
      </Card>
    </main>
  )
}

// In the form's place when an invite or reset link no longer works.
export function DeadLink({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <Card padding="lg" className="flex w-full max-w-sm flex-col items-center gap-2">
        <EmptyState>{children}</EmptyState>
        <Button render={<Link to="/login" />}>Sign in</Button>
      </Card>
    </main>
  )
}

export function AuthField({ label, hint, ...props }: InputProps & { label: string; hint?: string }) {
  const hintId = useId()
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm text-fg-muted">{label}</span>
      <Input required {...props} aria-describedby={hint ? hintId : undefined} className="w-full" />
      {hint && (
        <span id={hintId} className="text-sm text-fg-muted">
          {hint}
        </span>
      )}
    </label>
  )
}
