# Composition examples

- Composable components are used with all their parts:

```tsx
<Menu>
  <MenuTrigger render={<Button />}>Actions</MenuTrigger>
  <MenuContent>
    <MenuGroup>
      <MenuGroupLabel>Issue</MenuGroupLabel>
      <MenuItem value="copy-link" shortcut="mod+shift+c">
        <LinkIcon aria-hidden="true" />
        Copy link
      </MenuItem>
    </MenuGroup>
    <MenuSeparator />
    <MenuItem value="delete">Delete</MenuItem>
  </MenuContent>
</Menu>

// Right-click menu over an area, with a submenu that picks one value.
<Menu>
  <MenuContextTrigger className="flex items-center gap-2 data-open:bg-hover">…</MenuContextTrigger>
  <MenuContent>
    <MenuSub>
      <MenuSubTrigger>
        <StatusIcon status={issue.status} />
        Status
      </MenuSubTrigger>
      <MenuSubContent>
        <MenuRadioGroup value={issue.status} onValueChange={setStatus}>
          <MenuRadioItem value="todo" label="Todo" closeOnSelect>
            <StatusIcon status="todo" />
            Todo
          </MenuRadioItem>
        </MenuRadioGroup>
      </MenuSubContent>
    </MenuSub>
  </MenuContent>
</Menu>

<Dialog>
  <DialogTrigger render={<Button variant="danger" />}>Delete issue</DialogTrigger>
  <DialogContent size="sm" className="flex flex-col gap-4">
    <DialogTitle>Delete TCK-12?</DialogTitle>
    <DialogDescription>The issue and its comments are deleted for everyone.</DialogDescription>
    <div className="flex justify-end gap-2">
      <DialogClose render={<Button />}>Cancel</DialogClose>
      <DialogClose render={<Button variant="danger" />}>Delete</DialogClose>
    </div>
  </DialogContent>
</Dialog>

<Tooltip shortcut="c">
  <TooltipTrigger render={<Button variant="ghost" aria-label="Create issue" />}>
    <PlusIcon aria-hidden="true" />
  </TooltipTrigger>
  <TooltipContent>
    Create issue
    <TooltipShortcut />
  </TooltipContent>
</Tooltip>

<Popover>
  <PopoverTrigger render={<Button size="sm" />}>
    <AdjustmentsHorizontalIcon aria-hidden="true" />
    <span>Display</span>
  </PopoverTrigger>
  <PopoverContent align="end" className="flex flex-col gap-3">
    <PopoverTitle className="sr-only">Display options</PopoverTitle>
    {/* short form */}
  </PopoverContent>
</Popover>

<SegmentedControl
  aria-label="Layout"
  value={view.layout}
  onValueChange={(layout) => setView((current) => ({ ...current, layout: layout as Layout }))}
>
  <SegmentedControlItem value="list">
    <ListBulletIcon aria-hidden="true" />
    <span className="max-sm:sr-only">List</span>
  </SegmentedControlItem>
  <SegmentedControlItem value="board">
    <ViewColumnsIcon aria-hidden="true" />
    <span className="max-sm:sr-only">Board</span>
  </SegmentedControlItem>
</SegmentedControl>

<Collapsible open={open} onOpenChange={setOpen}>
  <CollapsibleTrigger className="flex-1">
    <StatusIcon status="todo" />
    Todo
  </CollapsibleTrigger>
  <CollapsiblePanel>
    <div className="flex flex-col gap-0.5 pt-1">{rows}</div>
  </CollapsiblePanel>
</Collapsible>

// A nav beside its pages, as in the preferences dialog (Dialog size="split").
<Tabs defaultValue="profile" orientation="vertical" className="flex min-h-0 flex-1 flex-col sm:flex-row">
  <TabsList aria-label="Preferences" className="sm:w-56">
    <TabsTab value="profile">
      <UserIcon aria-hidden="true" />
      <span>Profile</span>
    </TabsTab>
    <TabsTab value="appearance">
      <SwatchIcon aria-hidden="true" />
      <span>Appearance</span>
    </TabsTab>
  </TabsList>
  <TabsPanel value="profile" className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto p-8">{/* the page */}</div>
  </TabsPanel>
  <TabsPanel value="appearance" className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto p-8">{/* the page */}</div>
  </TabsPanel>
</Tabs>
```
