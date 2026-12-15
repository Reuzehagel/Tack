import { ChatBubbleLeftIcon, CheckBadgeIcon, ExclamationCircleIcon } from '@heroicons/react/16/solid'

// A review's state as an icon and its name, for a pull request's signal and each reviewer's row.
export const reviewStates = {
  approved: { label: 'Approved', Icon: CheckBadgeIcon, color: 'text-fg-success' },
  changes_requested: { label: 'Changes requested', Icon: ExclamationCircleIcon, color: 'text-fg-danger' },
  commented: { label: 'Commented', Icon: ChatBubbleLeftIcon, color: 'text-fg-muted' },
}
