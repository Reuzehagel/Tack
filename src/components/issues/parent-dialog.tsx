import { MinusCircleIcon } from '@heroicons/react/16/solid'
import Combobox from '@/design-system/components/combobox'
import { Dialog, DialogContent, DialogTitle } from '@/design-system/components/dialog'
import { type Issue, updateIssue, useIssues, withSubIssues } from '@/data/issues'
import { useIssueOptions } from './options'

const NO_PARENT = 'none'

// Picks the parent issue of one issue or several, from the row's or card's menu: the route for what a drag with Alt
// does. None of them can go under itself or anything below it.
export default function ParentDialog({ issues, onClose }: { issues: Issue[]; onClose: () => void }) {
  const all = useIssues()
  const options = [
    { value: NO_PARENT, label: 'No parent issue', icon: <MinusCircleIcon className="text-fg-subtle" /> },
    ...useIssueOptions(new Set(issues.flatMap((issue) => [...withSubIssues(all, issue.number)]))),
  ]
  const parents = new Set(issues.map((issue) => (issue.parentNumber === null ? NO_PARENT : String(issue.parentNumber))))

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm" className="flex flex-col gap-4">
        <DialogTitle>Parent issue of {issues.length > 1 ? `${issues.length} issues` : issues[0]?.key}</DialogTitle>
        <Combobox
          label="Parent issue"
          items={options}
          value={parents.size === 1 ? [...parents][0] : ''}
          onValueChange={(value) => {
            const parentNumber = value === NO_PARENT ? null : Number(value)
            issues.filter((issue) => issue.parentNumber !== parentNumber).forEach((issue) => updateIssue(issue.number, { parentNumber }))
            onClose()
          }}
          emptyText="No issues match"
        />
      </DialogContent>
    </Dialog>
  )
}
