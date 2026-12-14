import { createColorScheme, createLocalStorage } from '@ui-sdk/core'
import { usePreference } from '@ui-sdk/react/preferences'

// Without this, every color transition on the page fires at once when the theme flips and the switch smears.
// Called before the scheme changes: the override is in place when the new colors resolve, then leaves after a paint.
function suppressTransitions() {
  const style = document.createElement('style')
  style.append(document.createTextNode('*,*::before,*::after{transition:none !important}'))
  document.head.append(style)
  requestAnimationFrame(() => {
    void document.body.offsetHeight
    requestAnimationFrame(() => style.remove())
  })
}

// index.html reads the same storage key before first paint, so a saved dark choice doesn't flash light.
export const colorScheme = createColorScheme({
  defaultValue: 'system',
  storage: createLocalStorage('tack-color-scheme'),
  global: true,
  onValueChange: suppressTransitions,
  onSystemValueChange: suppressTransitions,
})

export const useColorScheme = () => usePreference(colorScheme).value
