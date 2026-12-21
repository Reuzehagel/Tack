import { createContext, useContext } from 'react'
import type { IssueFields } from '@/data/issues'

export type NewIssueDefaults = Partial<IssueFields>

// Provided by the app shell, which owns the new-issue dialog, so any list or header can open it prefilled.
export const NewIssueContext = createContext<(defaults?: NewIssueDefaults) => void>(() => {})

export const useNewIssue = () => useContext(NewIssueContext)
