import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useId, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { type EmailSettings, getEmailSettings, saveEmailSettings } from '@/data/account'
import { setShowProgress, useShowProgress } from '@/data/progress-setting'
import { colorScheme, useColorScheme } from '@/design-system/color-scheme'
import { setCharacterKeys, useCharacterKeys } from '@/design-system/shortcuts'
import Select from '@/design-system/components/select'
import Switch from '@/design-system/components/switch'
import { toast } from '@/design-system/components/toast'
import { Row, Section, SettingsBody } from './-settings-parts'

export const Route = createFileRoute('/_app/settings/preferences')({ component: Preferences })

function Preferences() {
  // The emails show only when Tack can send any.
  const [email, setEmail] = useState<EmailSettings>()
  useEffect(() => {
    getEmailSettings().then(setEmail, (failure: Error) => toast('Couldn’t load your email settings', { description: failure.message }))
  }, [])
  return (
    <>
      <PageHeader title="Preferences" />
      <SettingsBody>
        <Appearance />
        <Keyboard />
        {email?.enabled && <Emails settings={email} onChange={setEmail} />}
      </SettingsBody>
    </>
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
      title="Appearance"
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

function Keyboard() {
  const ids = useId()
  const on = useCharacterKeys()
  return (
    <Section
      title="Keyboard"
      rows={[
        <Row key="keys" label="Single-key shortcuts" hint="Like S for status. Shortcuts with Ctrl or ⌘ stay on." field={`${ids}-keys`} wide={false}>
          <Switch id={`${ids}-keys`} checked={on} onCheckedChange={setCharacterKeys} />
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
function Emails({ settings, onChange }: { settings: EmailSettings; onChange: (settings: EmailSettings) => void }) {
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
      title="Email me about"
      rows={emails.map(({ kind, label }) => (
        <Row key={kind} label={label} field={`${ids}-${kind}`} wide={false}>
          <Switch id={`${ids}-${kind}`} checked={settings[kind]} onCheckedChange={(on) => save(kind, on)} />
        </Row>
      ))}
    />
  )
}
