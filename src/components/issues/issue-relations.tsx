import { LinkIcon, PlusIcon } from '@heroicons/react/16/solid'
import { useId, useState } from 'react'
import Button from '@/design-system/components/button'
import { MultiCombobox } from '@/design-system/components/combobox'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/design-system/components/menu'
import { type Issue, type RelationType, setRelation, useIssues } from '@/data/issues'
import IssueLink from './issue-link'
import { relationLabels, useIssueOptions } from './options'

const order: RelationType[] = ['blocked-by', 'blocks', 'related', 'duplicate-of', 'duplicated-by']

// How an issue relates to others, a list per type with a picker that adds and removes issues of that type. "Add
// relation" opens the picker of a type the issue has none of yet. Key it by the issue, so that choice resets.
export default function IssueRelations({ issue }: { issue: Issue }) {
  const issues = useIssues()
  const options = useIssueOptions(new Set([issue.number]))
  const [adding, setAdding] = useState<RelationType | null>(null)
  const heading = useId()
  // The lists open beside this block, whose top stays put while issues come and go.
  const [block, setBlock] = useState<HTMLElement | null>(null)

  const numbers = (type: RelationType) => issue.relations.filter((relation) => relation.type === type).map((relation) => relation.number)
  const shown = order.filter((type) => type === adding || numbers(type).length > 0)
  // A pair of issues has one relation, so picking an issue under another type moves it there.
  const change = (type: RelationType, values: string[]) => {
    const before = numbers(type)
    const after = values.map(Number)
    after.filter((number) => !before.includes(number)).forEach((number) => setRelation(issue.number, number, type))
    before.filter((number) => !after.includes(number)).forEach((number) => setRelation(issue.number, number, null))
  }

  return (
    <section ref={setBlock} aria-labelledby={heading} className="flex flex-col gap-1.5">
      <h2 id={heading} className="text-sm text-fg-muted">
        Relations
      </h2>
      {shown.map((type) => (
        <div key={type} className="flex flex-col">
          <div className="flex items-center justify-between">
            <h3 className="text-sm text-balance text-fg-subtle">{relationLabels[type]}</h3>
            <MultiCombobox
              label={relationLabels[type]}
              triggerLabel={`Edit “${relationLabels[type]}”`}
              variant="icon"
              defaultOpen={type === adding}
              anchor={block}
              items={options}
              value={numbers(type).map(String)}
              onValueChange={(values) => change(type, values)}
              emptyText="No issues match"
            >
              <PlusIcon aria-hidden="true" />
            </MultiCombobox>
          </div>
          <ul className="-mx-2 flex flex-col">
            {numbers(type).map((number) => {
              const other = issues.find((candidate) => candidate.number === number)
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
      ))}
      <Menu>
        <MenuTrigger render={<Button variant="ghost" size="row" className="-mx-2 self-start" />}>
          <LinkIcon aria-hidden="true" />
          <span className="text-fg-muted">Add relation</span>
        </MenuTrigger>
        <MenuContent>
          {order.slice(0, 4).map((type) => (
            <MenuItem key={type} onSelect={() => setAdding(type)}>
              {relationLabels[type]}…
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
    </section>
  )
}
