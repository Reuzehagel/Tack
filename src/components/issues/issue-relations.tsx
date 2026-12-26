import { LinkIcon, PlusIcon } from '@heroicons/react/16/solid'
import { type ReactNode, useId, useState } from 'react'
import Button from '@/design-system/components/button'
import { MultiCombobox } from '@/design-system/components/combobox'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/design-system/components/menu'
import { type Issue, type RelationType, setRelation, updateIssue, useIssues, useIssuesHere, useIssuesNear, withSubIssues } from '@/data/issues'
import IssueLink from './issue-link'
import { relationLabels, useIssueOptions } from './options'

const order: RelationType[] = ['blocked-by', 'blocks', 'related', 'duplicate-of', 'duplicated-by']

// The parent sits with the relations, as one more link to another issue, though it is a field of the issue itself.
type Group = 'parent' | RelationType
const PARENT_LABEL = 'Parent issue'

// How an issue relates to others: its parent, then a list per relation type, each with a picker that adds and removes
// issues of that type. "Add relation" opens the picker of a group the issue has nothing in yet. Key it by the issue,
// so that choice resets.
export default function IssueRelations({ issue }: { issue: Issue }) {
  const issues = useIssues()
  const near = useIssuesNear(issue.number)
  const emptyText = useIssuesHere() ? 'No issues match' : 'Loading issues…'
  const options = useIssueOptions(new Set([issue.number]))
  // An issue can't sit under itself or under anything below it.
  const parentOptions = useIssueOptions(withSubIssues(issues, issue.number))
  const [adding, setAdding] = useState<Group | null>(null)
  const heading = useId()
  // The lists open beside this block, whose top stays put while issues come and go.
  const [block, setBlock] = useState<HTMLElement | null>(null)

  const numbers = (type: RelationType) => issue.relations.filter((relation) => relation.type === type).map((relation) => relation.number)
  const shown = order.filter((type) => type === adding || numbers(type).length > 0)
  // Once the group has something it stands on its own, so it goes when that's removed, here or elsewhere.
  if (adding && (adding === 'parent' ? issue.parentNumber !== null : numbers(adding).length > 0)) setAdding(null)
  // A pair of issues has one relation, so picking an issue under another type moves it there.
  const change = (type: RelationType, values: string[]) => {
    const before = numbers(type)
    const after = values.map(Number)
    after.filter((number) => !before.includes(number)).forEach((number) => setRelation(issue.number, number, type))
    before.filter((number) => !after.includes(number)).forEach((number) => setRelation(issue.number, number, null))
  }
  const parent = issue.parentNumber === null ? [] : [issue.parentNumber]
  // An issue has one parent, so picking another replaces it, and unpicking it leaves none.
  const changeParent = (values: string[]) => {
    const picked = values.map(Number).find((number) => number !== issue.parentNumber)
    updateIssue(issue.number, { parentNumber: picked ?? null })
  }

  const group = (key: Group, label: string, picker: ReactNode, list: number[]) => (
    <div key={key} className="flex flex-col">
      <div className="flex items-center justify-between">
        <h3 className="text-sm text-balance text-fg-muted">{label}</h3>
        {picker}
      </div>
      <ul className="-mx-2 flex flex-col">
        {list.map((number) => {
          const other = near.find((candidate) => candidate.number === number)
          return (
            other && (
              <li key={number}>
                <IssueLink issue={other} />
              </li>
            )
          )
        })}
      </ul>
    </div>
  )

  return (
    <section ref={setBlock} aria-labelledby={heading} className="flex flex-col gap-1.5">
      <h2 id={heading} className="text-sm text-fg-muted">
        Relations
      </h2>
      {(parent.length > 0 || adding === 'parent') &&
        group(
          'parent',
          PARENT_LABEL,
          <MultiCombobox
            label={PARENT_LABEL}
            triggerLabel={`Edit “${PARENT_LABEL}”`}
            variant="icon"
            defaultOpen={adding === 'parent'}
            anchor={block}
            items={parentOptions}
            value={parent.map(String)}
            onValueChange={changeParent}
            emptyText={emptyText}
          >
            <PlusIcon aria-hidden="true" />
          </MultiCombobox>,
          parent,
        )}
      {shown.map((type) =>
        group(
          type,
          relationLabels[type],
          <MultiCombobox
            label={relationLabels[type]}
            triggerLabel={`Edit “${relationLabels[type]}”`}
            variant="icon"
            defaultOpen={type === adding}
            anchor={block}
            items={options}
            value={numbers(type).map(String)}
            onValueChange={(values) => change(type, values)}
            emptyText={emptyText}
          >
            <PlusIcon aria-hidden="true" />
          </MultiCombobox>,
          numbers(type),
        ),
      )}
      <Menu>
        <MenuTrigger render={<Button variant="ghost" size="row" className="-mx-2 self-start" />}>
          <LinkIcon aria-hidden="true" />
          <span className="text-fg-muted">Add relation</span>
        </MenuTrigger>
        <MenuContent>
          {issue.parentNumber === null && <MenuItem onSelect={() => setAdding('parent')}>{PARENT_LABEL}…</MenuItem>}
          {order
            .filter((type) => type !== 'duplicated-by')
            .map((type) => (
              <MenuItem key={type} onSelect={() => setAdding(type)}>
                {relationLabels[type]}…
              </MenuItem>
            ))}
        </MenuContent>
      </Menu>
    </section>
  )
}
