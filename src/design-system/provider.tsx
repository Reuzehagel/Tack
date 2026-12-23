import { Preferences } from '@ui-sdk/react/preferences'
import { type ReactNode, useEffect } from 'react'
import { useAnnouncement } from './announce'
import { colorScheme, useColorScheme } from './color-scheme'
import Toaster from './components/toast'

// Phones color their status bar and browser chrome from theme-color: the canvas of the scheme in use, Tack's own choice
// or the system's.
function ThemeColor() {
  const scheme = useColorScheme()
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]')
    // The light canvas computes as oklch(), which older browsers can't read in theme-color: a pixel gives plain rgb.
    const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const paint = () => {
      if (!pixel) return
      pixel.fillStyle = getComputedStyle(document.body).backgroundColor
      pixel.fillRect(0, 0, 1, 1)
      const [red, green, blue] = pixel.getImageData(0, 0, 1, 1).data
      meta?.setAttribute('content', `rgb(${red}, ${green}, ${blue})`)
    }
    paint()
    const dark = matchMedia('(prefers-color-scheme: dark)')
    dark.addEventListener('change', paint)
    return () => dark.removeEventListener('change', paint)
  }, [scheme])
  return null
}

// Always there, since a new region's first words go unread.
const Announcer = () => (
  <p role="status" className="sr-only">
    {useAnnouncement()}
  </p>
)

// Wraps the app once: applies the color scheme and hosts the toasts and what announce() says.
export default function DesignSystemProvider({ children }: { children: ReactNode }) {
  return (
    <Preferences preferences={[colorScheme]}>
      <ThemeColor />
      {children}
      <Toaster />
      <Announcer />
    </Preferences>
  )
}
