import { createContext, useContext } from 'react'
import type { Priority, Status } from '@/data/issues'

export type NewIssueDefaults = Partial<{ status: Status; priority: Priority; assignee: string; description: string }>

// Provided by the app shell, which owns the new-issue dialog, so any list or header can open it prefilled.
export const NewIssueContext = createContext<(defaults?: NewIssueDefaults) => void>(() => {})

export const useNewIssue = () => useContext(NewIssueContext)
