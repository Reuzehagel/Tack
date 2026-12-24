import { createFileRoute } from '@tanstack/react-router'
import { useId, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { changePassword, signOutOtherDevices } from '@/data/account'
import { getMe } from '@/data/session'
import Button from '@/design-system/components/button'
import Input from '@/design-system/components/input'
import { minPassword } from '../../../worker/limits'
import { Row, Section, SettingsBody, useSubmit } from './-settings-parts'

export const Route = createFileRoute('/_app/settings/security')({ component: Security })

function Security() {
  return (
    <>
      <PageHeader title="Security" />
      <SettingsBody>
        <Password />
        <OtherDevices />
      </SettingsBody>
    </>
  )
}

function Password() {
  const ids = useId()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const { error, pending, submit } = useSubmit(async () => {
    if (next !== again) throw new Error('The two new passwords don’t match.')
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
        <Row key="next" label="New password" hint={`At least ${minPassword} characters.`} field={`${ids}-next`}>
          <Input
            id={`${ids}-next`}
            type="password"
            autoComplete="new-password"
            required
            minLength={minPassword}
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
