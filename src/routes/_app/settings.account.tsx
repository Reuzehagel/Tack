import { createFileRoute } from '@tanstack/react-router'
import { useId, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { changePassword, signOutOtherDevices, updateAccount } from '@/data/account'
import { getMe } from '@/data/session'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import Input from '@/design-system/components/input'
import { Row, Section, SettingsBody, useSubmit } from './-settings-parts'

export const Route = createFileRoute('/_app/settings/account')({ component: Account })

function Profile() {
  const me = getMe()
  const ids = useId()
  const [name, setName] = useState(me.name)
  const [avatarUrl, setAvatarUrl] = useState(me.avatarUrl ?? '')
  const { error, pending, submit } = useSubmit(() => updateAccount({ name, avatarUrl: avatarUrl.trim() || null }), 'Profile saved')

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
      <SettingsBody>
        <Profile />
        <Password />
        <OtherDevices />
      </SettingsBody>
    </>
  )
}
