import { Preferences } from '@ui-sdk/react/preferences'
import { type ReactNode, useEffect } from 'react'
import { colorScheme, useColorScheme } from './color-scheme'
import Toaster from './components/toast'

// Phones color their status bar and browser chrome from theme-color: the canvas of the scheme in use, Tack's own choice
// or the system's.
function ThemeColor() {
  const scheme = useColorScheme()
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]')
    const paint = () => meta?.setAttribute('content', getComputedStyle(document.body).backgroundColor)
    paint()
    const dark = matchMedia('(prefers-color-scheme: dark)')
    dark.addEventListener('change', paint)
    return () => dark.removeEventListener('change', paint)
  }, [scheme])
  return null
}

// Wraps the app once: applies the color scheme and hosts the toasts.
export default function DesignSystemProvider({ children }: { children: ReactNode }) {
  return (
    <Preferences preferences={[colorScheme]}>
      <ThemeColor />
      {children}
      <Toaster />
    </Preferences>
  )
}
