import { createContext } from 'react'

// Provided by the app shell, whose sidebar is in a dialog below md: a page's header holds the button that opens it.
export const OpenNavContext = createContext<(() => void) | undefined>(undefined)
