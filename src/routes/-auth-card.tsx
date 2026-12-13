import { type ReactNode, useEffect, useId } from 'react'
import Button from '@/design-system/components/button'
import Card from '@/design-system/components/card'
import Input, { type InputProps } from '@/design-system/components/input'

// The card the signed-out pages share: signing in, setting up the first account, and joining from an invite.
export function AuthCard({
  title,
  description,
  error,
  pending,
  submit,
  onSubmit,
  children,
}: {
  title: string
  description?: ReactNode
  error?: string
  pending: boolean
  submit: { label: string; pending: string }
  onSubmit: () => void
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
            <div className="flex items-center gap-2">
              <span className="flex size-6 items-center justify-center rounded-md bg-accent text-sm font-semibold text-fg-on-accent">T</span>
              <h1 className="text-lg font-semibold text-balance">{title}</h1>
            </div>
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
