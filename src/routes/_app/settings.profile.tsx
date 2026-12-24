import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useId, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { updateAccount, uploadAvatar } from '@/data/account'
import { getGitHub, linkGitHubAccount, unlinkGitHubAccount } from '@/data/github'
import { getMe } from '@/data/session'
import { AvatarButton } from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import Input from '@/design-system/components/input'
import { toast } from '@/design-system/components/toast'
import { maxName } from '../../../worker/limits'
import { Row, Section, SettingsBody, pickImage, useSubmit } from './-settings-parts'

// GitHub sends the browser back here after linking your account, with `error` when something went wrong.
export const Route = createFileRoute('/_app/settings/profile')({
  validateSearch: (search: Record<string, unknown>): { error?: string } => (typeof search.error === 'string' ? { error: search.error } : {}),
  component: Profile,
})

function Profile() {
  const { error: returned } = Route.useSearch()
  const navigate = useNavigate()
  useEffect(() => {
    if (!returned) return
    toast('Couldn’t link your GitHub account', { description: returned })
    navigate({ to: '/settings/profile', search: {}, replace: true })
  }, [returned, navigate])

  return (
    <>
      <PageHeader title="Profile" />
      <SettingsBody>
        <You />
        <Connections />
      </SettingsBody>
    </>
  )
}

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

function You() {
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
        <Row key="name" label="Name" field={`${ids}-name`}>
          <Input id={`${ids}-name`} required autoComplete="name" maxLength={maxName} value={name} onValueChange={setName} className="w-full" />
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
      title="Connected accounts"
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
                  : 'An admin needs to connect GitHub to Tack first.'
          }
        >
          {github?.login ? (
            <Button type="button" disabled={busy} onClick={() => act(unlinkGitHubAccount, 'Couldn’t unlink GitHub')}>
              Unlink
            </Button>
          ) : (
            github?.connected && (
              <Button type="button" disabled={busy} onClick={() => act(linkGitHubAccount, 'Couldn’t open GitHub')}>
                {busy ? 'Opening GitHub…' : 'Link GitHub'}
              </Button>
            )
          )}
        </Row>,
      ]}
    />
  )
}
