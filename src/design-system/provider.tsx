import { Preferences } from '@ui-sdk/react/preferences'
import type { ReactNode } from 'react'
import { colorScheme } from './color-scheme'
import Toaster from './components/toast'

// Wraps the app once: applies the color scheme and hosts the toasts.
export default function DesignSystemProvider({ children }: { children: ReactNode }) {
  return (
    <Preferences preferences={[colorScheme]}>
      {children}
      <Toaster />
    </Preferences>
  )
}
