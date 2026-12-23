import { BellIcon, LinkIcon, LockClosedIcon, SwatchIcon, UserIcon, XMarkIcon } from '@heroicons/react/16/solid'
import { Fragment, useEffect, useId, useState } from 'react'
import { getGitHub, linkGitHubAccount, unlinkGitHubAccount } from '@/data/github'
import {
  type EmailSettings,
  changePassword,
  getEmailSettings,
  saveEmailSettings,
  signOutOtherDevices,
  updateAccount,
  uploadAvatar,
} from '@/data/account'
import { setShowProgress, useShowProgress } from '@/data/progress-setting'
import { getMe } from '@/data/session'
import { cn } from '@/design-system/cn'
import { colorScheme, useColorScheme } from '@/design-system/color-scheme'
import { AvatarButton } from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import Select from '@/design-system/components/select'
import Switch from '@/design-system/components/switch'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@/design-system/components/tabs'
import { toast } from '@/design-system/components/toast'
import { maxName, minPassword } from '../../../worker/limits'
import { Row, Section, pickImage, useSubmit } from './-settings-parts'

// The picture saves the moment it's uploaded or removed; the name saves with the form.
function Picture() {
  const me = getMe()
  const [picture, setPicture] = useState(me.avatarUrl)
  const [busy, setBusy] = useState<'uploading' | 'removing'>()
  const change = async (kind: 'uploading' | 'removing', save: () => Promise<void>) => {
    setBusy(kind)
    try {
      await save()
      setPicture(getMe().avatarUrl)
    } catch (failure) {
      toast(kind === 'uploading' ? 'Couldn’t upload the picture' : 'Couldn’t remove the picture', { description: (failure as Error).message })
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <Row label="Profile picture">
      {picture && (
        <Button
          type="button"
          variant="ghost"
          disabled={busy !== undefined}
          onClick={() => change('removing', () => updateAccount({ avatarUrl: null }))}
        >
          {busy === 'removing' ? 'Removing…' : 'Remove'}
        </Button>
      )}
      <AvatarButton
        name={me.name}
        src={picture}
        size="md"
        label={picture ? 'Change profile picture' : 'Upload a profile picture'}
        disabled={busy !== undefined}
        onClick={() => pickImage((file) => change('uploading', () => uploadAvatar(file)))}
      />
    </Row>
  )
}

function Profile() {
  const me = getMe()
  const ids = useId()
  const [name, setName] = useState(me.name)
  const { error, pending, submit } = useSubmit(() => updateAccount({ name }), 'Profile saved')

  return (
    <Section
      onSubmit={submit}
      error={error}
      action={
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? 'Saving…' : 'Save profile'}
        </Button>
      }
      rows={[
        <Picture key="picture" />,
        <Row key="email" label="Email">
          <span className="min-w-0 truncate text-fg-muted">{me.email}</span>
        </Row>,
        <Row key="name" label="Full name" field={`${ids}-name`}>
          <Input id={`${ids}-name`} required autoComplete="name" maxLength={maxName} value={name} onValueChange={setName} className="w-full" />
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

// Your GitHub account, linked through Tack's GitHub App, so pull requests you open show as yours.
function Connections() {
  const [github, setGitHub] = useState<{ connected: boolean; login: string | null }>()
  const [busy, setBusy] = useState(false)
  const load = () =>
    getGitHub().then(
      (status) => setGitHub({ connected: status.app !== null, login: status.githubLogin }),
      (failure: Error) => toast('Couldn’t load your connections', { description: failure.message }),
    )
  useEffect(() => {
    load()
  }, [])
  const act = async (action: () => Promise<unknown>, failed: string) => {
    setBusy(true)
    try {
      await action()
      await load()
    } catch (failure) {
      toast(failed, { description: (failure as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section
      rows={[
        <Row
          key="github"
          label="GitHub"
          hint={
            !github
              ? undefined
              : github.login
                ? `Linked as ${github.login}`
                : github.connected
                  ? 'Link it so the pull requests you open show as yours.'
                  : 'Someone connects GitHub to Tack in Settings → GitHub first.'
          }
        >
          {github?.login ? (
            <Button type="button" disabled={busy} onClick={() => act(unlinkGitHubAccount, "Couldn't unlink GitHub")}>
              Unlink
            </Button>
          ) : (
            github?.connected && (
              <Button type="button" disabled={busy} onClick={() => act(linkGitHubAccount, "Couldn't open GitHub")}>
                {busy ? 'Opening GitHub…' : 'Link GitHub'}
              </Button>
            )
          )}
        </Row>,
      ]}
    />
  )
}

const themes = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
]

function Appearance() {
  const ids = useId()
  const scheme = useColorScheme()
  const showProgress = useShowProgress()
  return (
    <Section
      rows={[
        <Row key="theme" label="Theme" hint="System follows your device.">
          <Select
            label="Theme"
            items={themes}
            value={scheme}
            onValueChange={(value) => colorScheme.set(value as 'light' | 'dark' | 'system')}
            className="w-32"
          />
        </Row>,
        <Row key="progress" label="Project progress" hint="The bars in the sidebar and on a project’s page." field={`${ids}-progress`} wide={false}>
          <Switch id={`${ids}-progress`} checked={showProgress} onCheckedChange={setShowProgress} />
        </Row>,
      ]}
    />
  )
}

const emails = [
  { kind: 'question', label: 'A question asked of you' },
  { kind: 'mention', label: 'A mention' },
  { kind: 'assigned', label: 'An issue assigned to you' },
] as const

// Each switch saves at once.
function Notifications({ settings, onChange }: { settings: EmailSettings; onChange: (settings: EmailSettings) => void }) {
  const ids = useId()
  const save = async (kind: (typeof emails)[number]['kind'], on: boolean) => {
    onChange({ ...settings, [kind]: on })
    try {
      onChange(await saveEmailSettings({ [kind]: on }))
    } catch (failure) {
      onChange(settings)
      toast('Couldn’t save the setting', { description: (failure as Error).message })
    }
  }

  return (
    <Section
      title="Email"
      rows={emails.map(({ kind, label }) => (
        <Row key={kind} label={label} field={`${ids}-${kind}`} wide={false}>
          <Switch id={`${ids}-${kind}`} checked={settings[kind]} onCheckedChange={(on) => save(kind, on)} />
        </Row>
      ))}
    />
  )
}

// The nav's groups, as Linear's: your account, then how Tack looks to you.
const groups = [
  {
    label: 'Account',
    pages: [
      { value: 'profile', label: 'Profile', icon: <UserIcon aria-hidden="true" />, content: <Profile /> },
      { value: 'connections', label: 'Connections', icon: <LinkIcon aria-hidden="true" />, content: <Connections /> },
      {
        value: 'security',
        label: 'Security',
        icon: <LockClosedIcon aria-hidden="true" />,
        content: (
          <>
            <Password />
            <OtherDevices />
          </>
        ),
      },
    ],
  },
  {
    label: 'Preferences',
    pages: [{ value: 'appearance', label: 'Appearance', icon: <SwatchIcon aria-hidden="true" />, content: <Appearance /> }],
  },
]

// Your own settings, over whatever page you're on, with their nav beside them; the workspace's are the full-screen /settings.
// `page` is the tab it opens on.
export default function PreferencesDialog({ open, page, onOpenChange }: { open: boolean; page: string; onOpenChange: (open: boolean) => void }) {
  // Notifications shows only when Tack can send email.
  const [email, setEmail] = useState<EmailSettings>()
  useEffect(() => {
    if (open) getEmailSettings().then(setEmail, () => setEmail(undefined))
  }, [open])
  const shown = groups.map((group) =>
    group.label === 'Preferences' && email?.enabled
      ? {
          ...group,
          pages: [
            ...group.pages,
            {
              value: 'notifications',
              label: 'Notifications',
              icon: <BellIcon aria-hidden="true" />,
              content: <Notifications settings={email} onChange={setEmail} />,
            },
          ],
        }
      : group,
  )
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="split" className="mx-4 w-auto sm:mx-auto sm:w-full">
        <DialogTitle className="sr-only">Preferences</DialogTitle>
        <Tabs defaultValue={page} orientation="vertical" className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <div className="shrink-0 border-b border-edge p-3 sm:w-56 sm:border-r sm:border-b-0 sm:pt-5">
            <TabsList aria-label="Preferences" className="gap-0.5">
              {shown.map((group, index) => (
                <Fragment key={group.label}>
                  {/* A visual label only: each tab's own name says what it is. */}
                  <span aria-hidden="true" className={cn('px-2 pb-1 text-sm text-fg-muted', index > 0 && 'pt-4')}>
                    {group.label}
                  </span>
                  {group.pages.map((page) => (
                    <TabsTab key={page.value} value={page.value}>
                      {page.icon}
                      <span>{page.label}</span>
                    </TabsTab>
                  ))}
                </Fragment>
              ))}
            </TabsList>
          </div>
          {shown.flatMap((group) =>
            group.pages.map((page) => (
              <TabsPanel key={page.value} value={page.value} className="flex min-h-0 flex-1 flex-col">
                <div className="flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto p-4 sm:px-10 sm:py-8">
                  <h2 className="px-1 text-xl font-semibold text-balance">{page.label}</h2>
                  {page.content}
                </div>
              </TabsPanel>
            )),
          )}
        </Tabs>
        <DialogClose render={<Button variant="ghost" aria-label="Close" className="absolute top-3 right-3" />}>
          <XMarkIcon aria-hidden="true" />
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}
