import { createFileRoute } from '@tanstack/react-router'
import { type FormEvent, Fragment, type ReactNode, useId, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { changePassword, signOutOtherDevices, updateAccount } from '@/data/account'
import { getMe } from '@/data/session'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import Card from '@/design-system/components/card'
import Input from '@/design-system/components/input'
import Separator from '@/design-system/components/separator'
import { toast } from '@/design-system/components/toast'

export const Route = createFileRoute('/_app/account')({ component: Account })

// One setting: its name and hint on the left, its value or field on the right. On a phone a text field drops below.
function Row({ label, hint, field, children }: { label: string; hint?: string; field?: string; children?: ReactNode }) {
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
      <div className={cn('flex justify-end', field ? 'sm:w-64 sm:shrink-0' : 'min-w-0')}>{children}</div>
    </div>
  )
}

// A titled card of rows, separated by hairlines. A form of several fields puts its button in a footer row (`action`);
// a one-row form keeps its button in that row. The footer also shows the form's error.
function Section({
  title,
  rows,
  error,
  action,
  onSubmit,
}: {
  title: string
  rows: ReactNode[]
  error?: string
  action?: ReactNode
  onSubmit: (event: FormEvent) => void
}) {
  const heading = useId()
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <h2 id={heading} className="px-1 font-medium text-balance">
        {title}
      </h2>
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

// Runs a form's save, holding the button and the error while it's on its way.
function useSubmit(save: () => Promise<unknown>, done: string) {
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setPending(true)
    setError(undefined)
    try {
      await save()
      toast(done)
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setPending(false)
    }
  }
  return { error, pending, submit }
}

function Profile() {
  const me = getMe()
  const ids = useId()
  const [name, setName] = useState(me.name)
  const [avatarUrl, setAvatarUrl] = useState(me.avatarUrl ?? '')
  const { error, pending, submit } = useSubmit(
    () => updateAccount({ name, avatarUrl: avatarUrl.trim() || null }),
    'Profile saved',
  )

  return (
    <Section
      title="Profile"
      onSubmit={submit}
      error={error}
      action={
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? 'Saving…' : 'Save profile'}
        </Button>
      }
      rows={[
        <Row key="picture" label="Profile picture" hint="Your initials show when there's no picture.">
          <Avatar name={name || me.name} src={avatarUrl.trim() || null} size="lg" />
        </Row>,
        <Row key="email" label="Email">
          <span className="min-w-0 truncate text-fg-muted">{me.email}</span>
        </Row>,
        <Row key="name" label="Full name" field={`${ids}-name`}>
          <Input id={`${ids}-name`} required autoComplete="name" maxLength={80} value={name} onValueChange={setName} className="w-full" />
        </Row>,
        <Row key="url" label="Picture URL" hint="An https link, such as your GitHub avatar." field={`${ids}-picture`}>
          <Input
            id={`${ids}-picture`}
            type="url"
            inputMode="url"
            placeholder="https://"
            value={avatarUrl}
            onValueChange={setAvatarUrl}
            className="w-full"
          />
        </Row>,
      ]}
    />
  )
}

function Password() {
  const ids = useId()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const { error, pending, submit } = useSubmit(async () => {
    if (next !== again) throw new Error("The two new passwords don't match.")
    await changePassword(current, next)
    setCurrent('')
    setNext('')
    setAgain('')
  }, 'Password changed. Your other devices are signed out.')

  return (
    <Section
      title="Password"
      onSubmit={submit}
      error={error}
      action={
        <Button type="submit" disabled={pending}>
          {pending ? 'Changing…' : 'Change password'}
        </Button>
      }
      rows={[
        <Row key="current" label="Current password" field={`${ids}-current`}>
          {/* Lets a password manager tie the new password to this account. */}
          <input type="text" autoComplete="username" value={getMe().email} readOnly hidden />
          <Input
            id={`${ids}-current`}
            type="password"
            autoComplete="current-password"
            required
            value={current}
            onValueChange={setCurrent}
            className="w-full"
          />
        </Row>,
        <Row key="next" label="New password" hint="At least 12 characters." field={`${ids}-next`}>
          <Input
            id={`${ids}-next`}
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            value={next}
            onValueChange={setNext}
            className="w-full"
          />
        </Row>,
        <Row key="again" label="New password again" field={`${ids}-again`}>
          <Input id={`${ids}-again`} type="password" autoComplete="new-password" required value={again} onValueChange={setAgain} className="w-full" />
        </Row>,
      ]}
    />
  )
}

function OtherDevices() {
  const { error, pending, submit } = useSubmit(signOutOtherDevices, 'Your other devices are signed out')

  return (
    <Section
      title="Other devices"
      onSubmit={submit}
      error={error}
      rows={[
        <Row key="others" label="Sign out other devices" hint="This browser stays signed in.">
          <Button type="submit" disabled={pending}>
            {pending ? 'Signing out…' : 'Sign out'}
          </Button>
        </Row>,
      ]}
    />
  )
}

function Account() {
  return (
    <>
      <PageHeader title="Account" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-8">
          <Profile />
          <Password />
          <OtherDevices />
        </div>
      </div>
    </>
  )
}
