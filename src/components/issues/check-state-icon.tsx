import { cn } from '@/design-system/cn'
import { checkStates } from './check-states'

// A checks state's icon in its color; the text beside it says the state.
export default function CheckStateIcon({ state }: { state: keyof typeof checkStates }) {
  const { Icon, color } = checkStates[state]
  return <Icon aria-hidden="true" className={cn('size-4', color)} />
}
