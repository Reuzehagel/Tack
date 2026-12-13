import { type FormEvent, Fragment, type ReactNode, useId, useState } from 'react'
import { cn } from '@/design-system/cn'
import Card from '@/design-system/components/card'
import Separator from '@/design-system/components/separator'
import { toast } from '@/design-system/components/toast'

// The parts every settings page lays its settings out with.

// One setting: its name and hint on the left, its value or field on the right. On a phone a text field drops below.
export function Row({ label, hint, field, children }: { label: ReactNode; hint?: string; field?: string; children?: ReactNode }) {
  const Name = field ? 'label' : 'span'
  return (
    <div
      className={cn(
        'flex gap-2 px-4 py-3 sm:gap-6',
        field ? 'flex-col sm:flex-row sm:items-center sm:justify-between' : 'flex-row items-center justify-between',
      )}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <Name htmlFor={field} className="font-medium text-fg">
          {label}
        </Name>
        {hint && <span className="text-sm text-pretty text-fg-muted">{hint}</span>}
      </div>
      <div className={cn('flex shrink-0 justify-end gap-2', field ? 'sm:w-64' : 'min-w-0')}>{children}</div>
    </div>
  )
}

// A titled card of rows, separated by hairlines. A form of several fields puts its button in a footer row (`action`);
// a one-row form keeps its button in that row. The footer also shows the form's error.
export function Section({
  title,
  description,
  rows,
  error,
  action,
  onSubmit,
}: {
  title: string
  description?: ReactNode
  rows: ReactNode[]
  error?: string
  action?: ReactNode
  onSubmit: (event: FormEvent) => void
}) {
  const heading = useId()
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 px-1">
        <h2 id={heading} className="font-medium text-balance">
          {title}
        </h2>
        {description && <p className="text-sm text-pretty text-fg-muted">{description}</p>}
      </div>
      <Card variant="raised" padding="none">
        <form onSubmit={onSubmit} className="flex flex-col">
          {rows.map((row, index) => (
            <Fragment key={index}>
              {index > 0 && <Separator className="mx-4" />}
              {row}
            </Fragment>
          ))}
          {(action || error) && (
            <>
              <Separator className="mx-4" />
              <div className="flex flex-wrap items-center justify-end gap-3 px-4 py-3">
                {error && (
                  <p role="alert" className="mr-auto text-sm text-pretty text-fg-danger">
                    {error}
                  </p>
                )}
                {action}
              </div>
            </>
          )}
        </form>
      </Card>
    </section>
  )
}

// Runs a form's save, holding the button and the error while it's on its way. `done` is the toast after, if any.
export function useSubmit(save: () => Promise<unknown>, done?: string) {
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setPending(true)
    setError(undefined)
    try {
      await save()
      if (done) toast(done)
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setPending(false)
    }
  }
  return { error, pending, submit }
}

// The scrolling column a settings page's sections sit in.
export function SettingsBody({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-8">{children}</div>
    </div>
  )
}
