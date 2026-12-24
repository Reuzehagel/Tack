import { ClipboardDocumentIcon } from '@heroicons/react/16/solid'
import { type FormEvent, Fragment, type ReactNode, useId, useState } from 'react'
import { copy } from '@/components/issues/copy'
import PageHeader from '@/components/issues/page-header'
import { plainWords } from '@/data/plain-words'
import { getMe } from '@/data/session'
import EmptyState from '@/design-system/components/empty-state'
import { cn } from '@/design-system/cn'
import Button from '@/design-system/components/button'
import Card from '@/design-system/components/card'
import { DialogClose, DialogDescription } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import Separator from '@/design-system/components/separator'
import { toast } from '@/design-system/components/toast'

// The parts every settings page lays its settings out with.

// One setting: its name and hint on the left, its value or field on the right. On a phone a text field drops below,
// and so do the controls of a `wide` row (a picker), which also take the field's column so they line up with it.
export function Row({
  icon,
  label,
  hint,
  error,
  field,
  wide = field !== undefined,
  children,
}: {
  // Beside the name and hint, like an agent's avatar, so the hint starts under the name.
  icon?: ReactNode
  label: ReactNode
  hint?: string
  // What went wrong with this row's own action, when the section has several.
  error?: string
  field?: string
  wide?: boolean
  children?: ReactNode
}) {
  const Name = field ? 'label' : 'span'
  const text = (
    <div className="flex min-w-0 flex-col gap-0.5">
      <Name htmlFor={field} className="font-medium text-fg">
        {label}
      </Name>
      {hint && <span className="text-sm text-pretty text-fg-muted">{hint}</span>}
      {error && (
        <span role="alert" className="text-sm text-pretty text-fg-danger">
          {error}
        </span>
      )}
    </div>
  )
  return (
    <div
      className={cn(
        'flex gap-2 px-4 py-3 sm:gap-6',
        wide ? 'flex-col sm:flex-row sm:items-center sm:justify-between' : 'flex-row items-center justify-between',
      )}
    >
      {icon ? (
        <div className="flex min-w-0 items-center gap-2">
          {icon}
          {text}
        </div>
      ) : (
        text
      )}
      <div className={cn('flex shrink-0 justify-end gap-2', wide ? 'sm:w-64' : 'min-w-0')}>{children}</div>
    </div>
  )
}

// A card of rows, separated by hairlines, titled unless it's the only one under its page's own title.
// A form of several fields puts its button in a footer row (`action`); a one-row form keeps its button in that row.
// The footer also shows the form's error.
export function Section({
  title,
  description,
  rows,
  error,
  action,
  onSubmit = (event) => event.preventDefault(),
}: {
  title?: string
  description?: ReactNode
  rows: ReactNode[]
  error?: string
  action?: ReactNode
  onSubmit?: (event: FormEvent) => void
}) {
  const heading = useId()
  return (
    <section aria-labelledby={title ? heading : undefined} className="flex flex-col gap-3">
      {title && (
        <div className="flex flex-col gap-1 px-1">
          <h2 id={heading} className="font-medium text-balance">
            {title}
          </h2>
          {description && <p className="text-sm text-pretty text-fg-muted">{description}</p>}
        </div>
      )}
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
      setError(plainWords((failure as Error).message))
    } finally {
      setPending(false)
    }
  }
  return { error, pending, submit }
}

// Asks for a file from a button or a menu item, without a file field on the page.
export function pickFile(accept: string, onPick: (file: File) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.addEventListener('change', () => input.files?.[0] && onPick(input.files[0]))
  input.click()
}

export const pickImage = (onPick: (file: File) => void) => pickFile('image/png,image/jpeg,image/gif,image/webp', onPick)

// Under a dialog's title: a secret that shows only now, like a token or an invite link. `what` names it on Copy.
// `children` are choices that change the secret, above it.
export function ShownOnce({ description, secret, what, children }: { description: string; secret?: string; what: string; children?: ReactNode }) {
  return (
    <>
      <DialogDescription>{description}</DialogDescription>
      {children}
      <pre className="overflow-x-auto rounded-lg bg-sunken p-3 font-mono text-sm break-all whitespace-pre-wrap">{secret}</pre>
      <div className="flex justify-end gap-2">
        <Button onClick={() => secret && copy(secret, what)}>
          <ClipboardDocumentIcon aria-hidden="true" />
          <span>Copy {what}</span>
        </Button>
        <DialogClose render={<Button variant="primary" />}>Done</DialogClose>
      </div>
    </>
  )
}

// A column of a SettingsTable. `className` sets its width or hides it on a phone (`max-sm:hidden`, on its cells too);
// `hidden` keeps the heading for screen readers only, like an actions column's.
export type Column = { label: string; className?: string; hidden?: boolean }

// A settings page that lists things across the full width, like Members and Labels: a filter by name, then a table.
// The page renders its own rows with `tableRow` and `tableCell`.
export function SettingsTable({
  caption,
  columns,
  filter,
  onFilterChange,
  filterLabel,
  noMatch,
  children,
}: {
  caption: string
  columns: Column[]
  filter: string
  onFilterChange: (filter: string) => void
  filterLabel: string
  // The row shown when the filter leaves none.
  noMatch: string | false
  children: ReactNode
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex flex-col gap-3 p-4">
        <Input
          type="search"
          aria-label={filterLabel}
          placeholder={filterLabel}
          value={filter}
          onValueChange={onFilterChange}
          className="w-full sm:w-64"
        />
        {/* Auto layout: the first column takes what the others leave, so a column hidden on a phone takes no room. */}
        <table className="w-full text-left">
          <caption className="sr-only">{caption}</caption>
          <thead className="text-sm text-fg-muted">
            <tr>
              {columns.map((column) => (
                <th key={column.label} scope="col" className={cn('h-8 px-3 font-normal whitespace-nowrap first:w-full', column.className)}>
                  <span className={cn(column.hidden && 'sr-only')}>{column.label}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {children}
            {noMatch && (
              <tr>
                <td colSpan={columns.length} className="px-3 py-12 text-center text-fg-muted">
                  {noMatch}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export const tableRow = 'h-11 hover:bg-hover'
export const tableCell = 'px-3 whitespace-nowrap first:max-w-0 first:rounded-l-md last:rounded-r-md'

// The scrolling column a settings page's sections sit in.
export function SettingsBody({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-8">{children}</div>
    </div>
  )
}

// A settings page only admins use (worker/routes/table.ts, restricted): anyone else sees what an admin does there.
export const forAdmins = (title: string, what: string, Page: () => ReactNode) => () =>
  getMe().admin ? (
    <Page />
  ) : (
    <>
      <PageHeader title={title} />
      <EmptyState>Only admins can {what}.</EmptyState>
    </>
  )
