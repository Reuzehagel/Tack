import {
  Cog6ToothIcon,
  DocumentDuplicateIcon,
  EllipsisHorizontalIcon,
  InboxIcon,
  LinkIcon,
  ListBulletIcon,
  MinusCircleIcon,
  PlusIcon,
  SignalIcon,
  Squares2X2Icon,
  TrashIcon,
  UserCircleIcon,
  UsersIcon,
  ViewColumnsIcon,
  PencilIcon,
} from '@heroicons/react/16/solid'
import { createFileRoute } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import Avatar, { AvatarButton } from '@/design-system/components/avatar'
import Badge from '@/design-system/components/badge'
import PullRequestIcon from '@/design-system/components/pull-request-icon'
import Button from '@/design-system/components/button'
import Card from '@/design-system/components/card'
import Checkbox from '@/design-system/components/checkbox'
import Combobox from '@/design-system/components/combobox'
import CommandPalette, { CommandPaletteButton } from '@/design-system/components/command-palette'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import Kbd from '@/design-system/components/kbd'
import Markdown from '@/design-system/components/markdown'
import Meter from '@/design-system/components/meter'
import RichTextEditor from '@/design-system/components/rich-text-editor'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@/design-system/components/menu'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/design-system/components/hover-card'
import ImageDialog from '@/design-system/components/image-dialog'
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from '@/design-system/components/popover'
import ChoiceList from '@/design-system/components/choice-list'
import { SegmentedControl, SegmentedControlItem } from '@/design-system/components/segmented-control'
import Select from '@/design-system/components/select'
import Separator from '@/design-system/components/separator'
import Switch from '@/design-system/components/switch'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@/design-system/components/tabs'
import Textarea from '@/design-system/components/textarea'
import { toast } from '@/design-system/components/toast'
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from '@/design-system/components/tooltip'
import { colorScheme, useColorScheme } from '@/design-system/color-scheme'
import StatusIcon from '@/components/issues/status-icon'
import { uploadImage } from '@/data/uploads'

export const Route = createFileRoute('/_app/settings/design-system')({ component: DesignSystem })

const statuses = [
  { value: 'backlog', label: 'Backlog', icon: <StatusIcon status="backlog" /> },
  { value: 'todo', label: 'Todo', icon: <StatusIcon status="todo" /> },
  { value: 'in-progress', label: 'In progress', icon: <StatusIcon status="in-progress" /> },
  { value: 'in-review', label: 'In review', icon: <StatusIcon status="in-review" /> },
  { value: 'done', label: 'Done', icon: <StatusIcon status="done" /> },
]

const people = ['Ada Lovelace', 'Grace Hopper', 'Alan Turing', 'Katherine Johnson', 'Linus Torvalds'].map((name) => ({
  value: name.toLowerCase().replace(' ', '-'),
  label: name,
  icon: <Avatar name={name} size="sm" />,
}))

// Stand-ins for a review's screenshots, wide and tall, for ImageDialog to step through.
const screenshots = [
  [1280, 800],
  [390, 844],
  [1280, 800],
  [800, 600],
  [390, 844],
].map(([width, height], index) => ({
  src: `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#e8e8ec"/><text x="50%" y="50%" font-family="sans-serif" font-size="64" text-anchor="middle" dominant-baseline="middle" fill="#60646c">${index + 1}</text></svg>`,
  )}`,
  alt: `Screenshot ${index + 1}, ${width} wide`,
}))

const ran = (value: string) => () => toast(`Ran “${value}”`)

const commands = [
  {
    label: 'Navigation',
    items: [
      { value: 'inbox', label: 'Go to inbox', icon: <InboxIcon />, keys: ['G', 'I'], onSelect: ran('inbox') },
      { value: 'my-issues', label: 'Go to my issues', icon: <UserCircleIcon />, keys: ['G', 'M'], onSelect: ran('my-issues') },
      { value: 'board', label: 'Go to board', icon: <ViewColumnsIcon />, keys: ['G', 'B'], onSelect: ran('board') },
    ],
  },
  {
    label: 'Issue',
    items: [
      { value: 'create', label: 'Create issue', icon: <PlusIcon />, keys: ['C'], onSelect: ran('create') },
      { value: 'assign', label: 'Assign to…', icon: <UsersIcon />, keys: ['A'], page: 'assign' },
    ],
  },
  {
    label: 'Settings',
    items: [{ value: 'settings', label: 'Open settings', icon: <Cog6ToothIcon />, keys: ['G', 'S'], onSelect: ran('settings') }],
  },
]

// Search results the caller filters itself, shown after the actions while something is typed and not filtered again.
// One is found in text the row doesn't show, so its `detail` says where.
const searchable = [
  {
    value: 'TCK-11',
    prefix: 'TCK-11',
    label: 'Fix login redirect loop',
    text: 'Signing in sends you back to the login page forever.',
    onSelect: ran('TCK-11'),
  },
  { value: 'TCK-12', prefix: 'TCK-12', label: 'Add keyboard shortcuts to the board', text: 'J and K move between cards.', onSelect: ran('TCK-12') },
]
const searchCommands = (query: string) => {
  const typed = query.trim().toLowerCase()
  const items = searchable.flatMap(({ text, ...item }) => {
    if (`${item.prefix} ${item.label}`.toLowerCase().includes(typed)) return [item]
    return text.toLowerCase().includes(typed) ? [{ ...item, detail: text }] : []
  })
  return typed && items.length ? [{ label: 'Search results', items }] : []
}

// A step of its own: Assign to… opens it, and a digit picks from it.
const names = ['Ada Lovelace', 'Grace Hopper', 'Alan Turing']
const palettePages = {
  assign: {
    title: 'Assign to',
    groups: [
      {
        label: 'Assign to',
        items: names.map((name, index) => ({ value: name, label: name, digit: String(index + 1), checked: index === 0, onSelect: ran(name) })),
      },
    ],
  },
}

function PaletteSample() {
  const [open, setOpen] = useState<string[] | null>(null)
  return (
    <>
      <CommandPaletteButton onClick={() => setOpen([])} />
      <CommandPalette
        open={open}
        onOpenChange={setOpen}
        context="TCK-11 Fix login redirect loop"
        groups={commands}
        pages={palettePages}
        search={searchCommands}
      />
    </>
  )
}

// Markdown with a fenced block, as a description or a comment holds it, with one of most token kinds.
const codeSample = `Run **this** to list labeled issues:

\`\`\`ts
// Every open issue with the label, newest first
export async function labeled(label: string, limit = 20): Promise<Issue[]> {
  const issues = await api<Issue[]>(\`/api/issues?label=\${label}\`)
  return issues.filter((issue) => issue.status !== 'done').slice(0, limit)
}
\`\`\``

function Tile({ title, wide, children }: { title: string; wide?: boolean; children: ReactNode }) {
  return (
    <Card variant="raised" padding="lg" className={wide ? 'flex flex-col gap-4 sm:col-span-2' : 'flex flex-col gap-4'}>
      <h2 className="text-sm font-medium text-balance text-fg-muted">{title}</h2>
      <div className="flex flex-1 flex-wrap items-center gap-3">{children}</div>
    </Card>
  )
}

function DesignSystem() {
  const scheme = useColorScheme()

  return (
    <>
      <PageHeader title="Design system">
        <SegmentedControl aria-label="Color scheme" value={scheme} onValueChange={(value) => colorScheme.set(value as 'light' | 'dark' | 'system')}>
          <SegmentedControlItem value="light">Light</SegmentedControlItem>
          <SegmentedControlItem value="dark">Dark</SegmentedControlItem>
          <SegmentedControlItem value="system">System</SegmentedControlItem>
        </SegmentedControl>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-8">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Tile title="Button" wide>
              <Button variant="primary">
                <PlusIcon aria-hidden="true" />
                <span>New issue</span>
              </Button>
              <Button>Secondary</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="danger">Delete</Button>
              <Button disabled>Disabled</Button>
              <Button size="sm">Small</Button>
              <Button variant="tag" size="xs">
                <MinusCircleIcon aria-hidden="true" className="text-fg-danger" />
                <span>2</span>
              </Button>
              <Button variant="outline" size="xs">
                <span className="tabular-nums">1/4</span>
              </Button>
              <Button variant="ghost" aria-label="More actions">
                <EllipsisHorizontalIcon aria-hidden="true" />
              </Button>
              <Button onClick={() => new Promise((resolve) => setTimeout(resolve, 1500))} pendingAnnouncement="Saving">
                Save (pending)
              </Button>
            </Tile>

            <Tile title="Command palette">
              <PaletteSample />
            </Tile>

            <Tile title="Switch and Checkbox">
              <Switch aria-label="Notifications" defaultChecked />
              <Switch aria-label="Weekly digest" />
              <Checkbox aria-label="Select TCK-11" />
              <Checkbox aria-label="Select TCK-12" defaultChecked />
              <Checkbox aria-label="Select all" checked="indeterminate" />
            </Tile>

            <Tile title="Select and Combobox">
              <Select label="Status" items={statuses} defaultValue="todo" className="w-40" />
              <Combobox label="Assignee" items={people} placeholder="Assign" className="w-48" />
            </Tile>

            <Tile title="Segmented control">
              <SegmentedControl aria-label="Layout" defaultValue="list">
                <SegmentedControlItem value="list">
                  <ListBulletIcon aria-hidden="true" />
                  List
                </SegmentedControlItem>
                <SegmentedControlItem value="board">
                  <Squares2X2Icon aria-hidden="true" />
                  Board
                </SegmentedControlItem>
              </SegmentedControl>
            </Tile>

            <Tile title="Tabs">
              <Tabs defaultValue="inbox" orientation="vertical" className="flex w-full gap-4">
                <TabsList aria-label="Example pages" className="w-36">
                  <TabsTab value="inbox">
                    <InboxIcon aria-hidden="true" />
                    <span>Inbox</span>
                  </TabsTab>
                  <TabsTab value="people">
                    <UsersIcon aria-hidden="true" />
                    <span>People</span>
                  </TabsTab>
                </TabsList>
                <TabsPanel value="inbox">
                  <p className="text-fg-muted">Inbox page</p>
                </TabsPanel>
                <TabsPanel value="people">
                  <p className="text-fg-muted">People page</p>
                </TabsPanel>
              </Tabs>
            </Tile>

            <Tile title="ChoiceList" wide>
              <div className="flex w-full flex-col gap-4">
                <ChoiceList
                  label="Options"
                  suggested="month"
                  suggestedNote="Claude’s pick"
                  onChoose={() => {}}
                  items={[
                    { value: 'month', label: 'Keep it a month', description: 'Old links keep working while people move' },
                    { value: 'now', label: 'Switch at once', description: 'One URL to support' },
                    { value: 'own', label: 'Write your own…', marker: <PencilIcon aria-hidden="true" /> },
                  ]}
                />
                <ChoiceList
                  label="Options as pills"
                  layout="pills"
                  value="now"
                  suggested="month"
                  suggestedNote="Claude’s pick"
                  onChoose={() => {}}
                  items={[
                    { value: 'month', label: 'Keep it a month', description: 'Old links keep working while people move' },
                    { value: 'now', label: 'Switch at once', description: 'One URL to support' },
                  ]}
                />
              </div>
            </Tile>

            <Tile title="Badge">
              <Badge>Backlog</Badge>
              <Badge tone="accent">In progress</Badge>
              <Badge tone="success">Done</Badge>
              <Badge tone="warning">
                <SignalIcon aria-hidden="true" />
                High
              </Badge>
              <Badge tone="danger">Urgent</Badge>
            </Tile>

            <Tile title="Meter">
              <Meter label="Tack progress" value={18} detail="2 of 11 done" showDetail className="w-full" />
              <Meter label="Website progress" value={100} detail="3 of 3 done" className="w-40" />
            </Tile>

            <Tile title="PullRequestIcon">
              <PullRequestIcon state="open" />
              <PullRequestIcon state="merged" />
              <PullRequestIcon state="closed" />
              <span className="text-fg-muted">
                <PullRequestIcon />
              </span>
            </Tile>

            <Tile title="Avatar, AvatarButton, Kbd and Separator">
              <Avatar name="Ada Lovelace" />
              <Avatar name="Katherine Johnson" size="xs" />
              <Avatar name="Grace Hopper" size="sm" />
              <Avatar name="Alan Turing" size="lg" />
              <AvatarButton name="Ada Lovelace" label="Change profile picture" onClick={() => toast('Pick a picture')} />
              <Separator orientation="vertical" className="h-5" />
              <span className="flex items-center gap-1 text-fg-muted">
                <Kbd>G</Kbd>
                <Kbd>I</Kbd>
                to go to inbox
              </span>
            </Tile>

            <Tile title="Markdown and RichTextEditor, with a highlighted code block" wide>
              <Markdown className="w-full">{codeSample}</Markdown>
              {/* Saves nowhere: "Saved" shows after a pause, as it would on a document. */}
              <RichTextEditor label="Example document" value={codeSample} onCommit={async () => true} className="w-full" />
            </Tile>

            <Tile title="Input and Textarea" wide>
              <Input placeholder="Issue title" aria-label="Issue title" className="w-64" />
              <Input placeholder="Invalid" aria-label="Invalid example" aria-invalid="true" className="w-64" />
              <Textarea placeholder="Add description…" aria-label="Description" className="w-full" />
              <Card variant="raised" padding="none" className="w-full">
                <Textarea
                  variant="plain"
                  placeholder="Leave a comment, or paste an image…"
                  aria-label="Comment"
                  uploadImage={uploadImage}
                  className="w-full"
                />
              </Card>
            </Tile>

            <Tile title="Menu, Popover, HoverCard and Tooltip" wide>
              <Menu>
                <MenuTrigger render={<Button />}>Actions</MenuTrigger>
                <MenuContent>
                  <MenuGroup>
                    <MenuGroupLabel>Issue</MenuGroupLabel>
                    <MenuSub>
                      <MenuSubTrigger>
                        <StatusIcon status="todo" />
                        Status
                      </MenuSubTrigger>
                      <MenuSubContent>
                        <MenuRadioGroup defaultValue="todo">
                          {statuses.map((status) => (
                            <MenuRadioItem key={status.value} value={status.value} label={status.label}>
                              {status.icon}
                              {status.label}
                            </MenuRadioItem>
                          ))}
                        </MenuRadioGroup>
                      </MenuSubContent>
                    </MenuSub>
                    <MenuItem value="copy-link" shortcut="mod+shift+c">
                      <LinkIcon aria-hidden="true" />
                      Copy link
                    </MenuItem>
                    <MenuItem value="duplicate">
                      <DocumentDuplicateIcon aria-hidden="true" />
                      Duplicate
                    </MenuItem>
                  </MenuGroup>
                  <MenuSeparator />
                  <MenuItem value="delete">
                    <TrashIcon aria-hidden="true" />
                    Delete
                  </MenuItem>
                </MenuContent>
              </Menu>

              <Popover>
                <PopoverTrigger render={<Button />}>Details</PopoverTrigger>
                <PopoverContent className="flex flex-col gap-1">
                  <PopoverTitle>TCK-12</PopoverTitle>
                  <PopoverDescription>Created by Ada Lovelace two days ago.</PopoverDescription>
                </PopoverContent>
              </Popover>

              <HoverCard>
                <HoverCardTrigger render={<Button />}>Blocked</HoverCardTrigger>
                <HoverCardContent className="flex flex-col gap-1">
                  <span className="text-sm text-fg-muted">Blocked by TCK-3</span>
                  <span className="font-medium">D1 schema and migrations for issues</span>
                </HoverCardContent>
              </HoverCard>

              <Tooltip shortcut="c">
                <TooltipTrigger render={<Button variant="ghost" aria-label="Create issue" />}>
                  <PlusIcon aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent>
                  Create issue
                  <TooltipShortcut />
                </TooltipContent>
              </Tooltip>
            </Tile>

            <Tile title="Dialog, ImageDialog and Toast" wide>
              <Dialog>
                <DialogTrigger render={<Button variant="danger" />}>Delete issue</DialogTrigger>
                <DialogContent size="sm" className="flex flex-col gap-4">
                  <div className="flex flex-col gap-1">
                    <DialogTitle>Delete TCK-12?</DialogTitle>
                    <DialogDescription>The issue and its comments are deleted for everyone.</DialogDescription>
                  </div>
                  <div className="flex justify-end gap-2">
                    <DialogClose render={<Button />}>Cancel</DialogClose>
                    <DialogClose render={<Button variant="danger" />}>Delete</DialogClose>
                  </div>
                </DialogContent>
              </Dialog>

              <ImageDialog images={[{ src: '/favicon.svg', alt: 'The Tack logo' }]}>
                <img src="/favicon.svg" alt="The Tack logo" className="size-7" />
              </ImageDialog>

              {/* One text's images: each opens the viewer at itself, and the arrows step through all five. */}
              <div className="flex gap-1">
                {screenshots.map((shot, index) => (
                  <ImageDialog key={shot.src} images={screenshots} index={index}>
                    <img src={shot.src} alt={shot.alt} className="h-7 rounded-sm" />
                  </ImageDialog>
                ))}
              </div>

              <Button
                onClick={() =>
                  toast('Issue created', {
                    description: 'TCK-13 · Fix login redirect',
                    action: { label: 'Undo', onAction: () => toast('Creation undone') },
                  })
                }
              >
                Show toast
              </Button>
            </Tile>
          </div>
        </div>
      </div>
    </>
  )
}
