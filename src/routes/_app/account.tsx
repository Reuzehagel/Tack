import { createFileRoute } from '@tanstack/react-router'
import { type FormEvent, type ReactNode, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { changePassword, signOutOtherDevices, updateAccount } from '@/data/account'
import { getMe } from '@/data/session'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import Input from '@/design-system/components/input'
import Separator from '@/design-system/components/separator'
import { toast } from '@/design-system/components/toast'

export const Route = createFileRoute('/_app/account')({ component: Account })

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm text-fg-muted">{label}</span>
      {children}
      {hint && <span className="text-sm text-pretty text-fg-muted">{hint}</span>}
    </label>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-medium text-balance">{title}</h2>
      {children}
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
  const [name, setName] = useState(me.name)
  const [avatarUrl, setAvatarUrl] = useState(me.avatarUrl ?? '')
  const { error, pending, submit } = useSubmit(
    () => updateAccount({ name, avatarUrl: avatarUrl.trim() || null }),
    'Profile saved',
  )

  return (
    <Section title="Profile">
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <div className="flex items-center gap-3">
          <Avatar name={name || me.name} src={avatarUrl.trim() || null} size="lg" />
          <span className="min-w-0 truncate text-fg-muted">{me.email}</span>
        </div>
        <Field label="Name">
          <Input required autoComplete="name" maxLength={80} value={name} onValueChange={setName} className="w-full" />
        </Field>
        <Field label="Picture URL" hint="An https link to a picture, such as your GitHub avatar. Leave it empty to show your initials.">
          <Input
            type="url"
            inputMode="url"
            placeholder="https://"
            value={avatarUrl}
            onValueChange={setAvatarUrl}
            className="w-full"
          />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-pretty text-fg-danger">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={pending} className="self-start">
          {pending ? 'Saving…' : 'Save profile'}
        </Button>
      </form>
    </Section>
  )
}

function Password() {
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
    <Section title="Password">
      <form className="flex flex-col gap-4" onSubmit={submit}>
        {/* Lets a password manager tie the new password to this account. */}
        <input type="text" autoComplete="username" value={getMe().email} readOnly hidden />
        <Field label="Current password">
          <Input type="password" autoComplete="current-password" required value={current} onValueChange={setCurrent} className="w-full" />
        </Field>
        <Field label="New password" hint="At least 12 characters.">
          <Input type="password" autoComplete="new-password" required minLength={12} value={next} onValueChange={setNext} className="w-full" />
        </Field>
        <Field label="New password again">
          <Input type="password" autoComplete="new-password" required value={again} onValueChange={setAgain} className="w-full" />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-pretty text-fg-danger">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending} className="self-start">
          {pending ? 'Changing…' : 'Change password'}
        </Button>
      </form>
    </Section>
  )
}

function OtherDevices() {
  const { error, pending, submit } = useSubmit(signOutOtherDevices, 'Your other devices are signed out')

  return (
    <Section title="Other devices">
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <p className="text-sm text-pretty text-fg-muted">Signs you out of Tack everywhere else. This browser stays signed in.</p>
        {error && (
          <p role="alert" className="text-sm text-pretty text-fg-danger">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending} className="self-start">
          {pending ? 'Signing out…' : 'Sign out other devices'}
        </Button>
      </form>
    </Section>
  )
}

function Account() {
  return (
    <>
      <PageHeader title="Account" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-md flex-col gap-8 px-4 py-8">
          <Profile />
          <Separator />
          <Password />
          <Separator />
          <OtherDevices />
        </div>
      </div>
    </>
  )
}
