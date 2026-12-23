import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowTopRightOnSquareIcon,
  ArrowUpIcon,
  Bars3BottomLeftIcon,
  BoldIcon,
  ChatBubbleLeftIcon,
  CheckCircleIcon,
  CheckIcon,
  ChevronDownIcon,
  CodeBracketIcon,
  CodeBracketSquareIcon,
  H1Icon,
  H2Icon,
  H3Icon,
  ItalicIcon,
  LinkIcon,
  ListBulletIcon,
  MinusIcon,
  NumberedListIcon,
  StrikethroughIcon,
  TableCellsIcon,
  TrashIcon,
} from '@heroicons/react/16/solid'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { Placeholder } from '@tiptap/extensions'
import { type Editor, EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { type EditorState, NodeSelection } from '@tiptap/pm/state'
import { Toggle } from '@ui-sdk/react/toggle'
import { Toolbar, ToolbarButton, ToolbarSeparator } from '@ui-sdk/react/toolbar'
import { TriggerMenu, TriggerMenuContent, TriggerMenuItem, TriggerMenuList, type TriggerMenuDataItem } from '@ui-sdk/react/trigger-menu'
import { type FocusEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { cn } from '../cn'
import { altText, imageFiles, linkAddress, parseMarkdown, pastedImages, safeHref, trustedImage } from '../markdown'
import { changes } from '../merge-text'
import { richTextNodes } from '../rich-text-nodes'
import { popup, popupItem } from '../styles'
import { type Saved, type SyncState, type TextSync, createTextSync } from '../text-sync'
import { tiptapAdapter } from '../tiptap-adapter'
import { writeMarkdown } from '../write-markdown'
import Button from './button'
import ImageDialog, { type ImageDialogProps } from './image-dialog'
import Input from './input'
import { toast } from './toast'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from './menu'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from './popover'
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from './tooltip'
import { lowlight } from '../code-highlight'

// The blocks the / menu inserts. `keys` is the Markdown that types the same block.
type Block = { value: string; label: string; icon: ReactNode; keys: string; run: (editor: Editor) => void }

const blocks: Block[] = [
  { value: 'h1', label: 'Heading 1', icon: <H1Icon />, keys: '#', run: (e) => e.chain().focus().setHeading({ level: 1 }).run() },
  { value: 'h2', label: 'Heading 2', icon: <H2Icon />, keys: '##', run: (e) => e.chain().focus().setHeading({ level: 2 }).run() },
  { value: 'h3', label: 'Heading 3', icon: <H3Icon />, keys: '###', run: (e) => e.chain().focus().setHeading({ level: 3 }).run() },
  { value: 'bullets', label: 'Bulleted list', icon: <ListBulletIcon />, keys: '-', run: (e) => e.chain().focus().toggleBulletList().run() },
  { value: 'numbers', label: 'Numbered list', icon: <NumberedListIcon />, keys: '1.', run: (e) => e.chain().focus().toggleOrderedList().run() },
  { value: 'tasks', label: 'Checklist', icon: <CheckCircleIcon />, keys: '[]', run: (e) => e.chain().focus().toggleTaskList().run() },
  { value: 'quote', label: 'Blockquote', icon: <ChatBubbleLeftIcon />, keys: '>', run: (e) => e.chain().focus().toggleBlockquote().run() },
  { value: 'code', label: 'Code block', icon: <CodeBracketSquareIcon />, keys: '```', run: (e) => e.chain().focus().toggleCodeBlock().run() },
  { value: 'divider', label: 'Divider', icon: <MinusIcon />, keys: '---', run: (e) => e.chain().focus().setHorizontalRule().run() },
  { value: 'table', label: 'Table', icon: <TableCellsIcon />, keys: '', run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3 }).run() },
]

// What the / menu offers inside a table, whose cells hold only lines of text.
const tableCommands: Block[] = [
  { value: 'row-below', label: 'Add row below', icon: <ArrowDownIcon />, keys: '', run: (e) => e.chain().focus().addRowAfter().run() },
  { value: 'row-above', label: 'Add row above', icon: <ArrowUpIcon />, keys: '', run: (e) => e.chain().focus().addRowBefore().run() },
  { value: 'column-right', label: 'Add column right', icon: <ArrowRightIcon />, keys: '', run: (e) => e.chain().focus().addColumnAfter().run() },
  { value: 'column-left', label: 'Add column left', icon: <ArrowLeftIcon />, keys: '', run: (e) => e.chain().focus().addColumnBefore().run() },
  { value: 'delete-row', label: 'Delete row', icon: <TrashIcon />, keys: '', run: (e) => e.chain().focus().deleteRow().run() },
  { value: 'delete-column', label: 'Delete column', icon: <TrashIcon />, keys: '', run: (e) => e.chain().focus().deleteColumn().run() },
  { value: 'delete-table', label: 'Delete table', icon: <TrashIcon />, keys: '', run: (e) => e.chain().focus().deleteTable().run() },
]
const commands = [...blocks, ...tableCommands]

const textStyles = [
  { label: 'Regular text', icon: <Bars3BottomLeftIcon />, level: 0 },
  { label: 'Heading 1', icon: <H1Icon />, level: 1 },
  { label: 'Heading 2', icon: <H2Icon />, level: 2 },
  { label: 'Heading 3', icon: <H3Icon />, level: 3 },
] as const

const toolbarButton =
  'inline-flex h-7 min-w-7 cursor-default items-center justify-center gap-0.5 rounded-md px-1.5 text-fg-muted outline-none transition-[color,background-color,scale] duration-150 ease-out motion-safe:not-data-disabled:active:scale-96 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-ring data-pressed:bg-selected data-pressed:text-fg data-open:bg-hover [&_svg]:size-4 [&_svg]:shrink-0 [&_svg+svg]:size-4'

export type RichTextEditorProps = {
  label: string
  // Markdown. Changes from outside show up at once, merged with what's being typed; when both changed the same lines,
  // the editor keeps what's on screen and asks which to keep.
  value: string
  // Runs with the Markdown once typing pauses for 3 seconds, or focus leaves, and the text changed.
  // base: the stored text it grew from. Resolve to true once it's stored to show "Saved"; false means it failed and says
  // why itself, and the editor keeps the text and offers to try again. When the stored text is no longer `base`, resolve
  // to it as { current }: the editor merges and saves again, or asks.
  onCommit: (markdown: string, base: string) => Promise<Saved>
  placeholder?: string
  // Stores a pasted or dropped image and resolves to its URL, which goes into the text as ![name](url).
  // Without it, pasting an image does nothing.
  uploadImage?: (file: File) => Promise<string>
  // Names the text, like "document-4", so one that couldn't be stored before a reload or a page change comes back.
  draftKey?: string
  className?: string
}

// The change that shows `markdown` in place of the document, touching only the blocks that differ, so the caret and the
// undo history of the rest stay. `typing` keeps the empty line someone just started.
function showMarkdown(state: EditorState, markdown: string, typing: boolean) {
  const { doc, schema, tr } = state
  const next = schema.nodeFromJSON(parseMarkdown(markdown))
  const children = (parent: ProseMirrorNode) => Array.from({ length: parent.childCount }, (_, index) => parent.child(index))
  const old = children(doc)
  const text = (node: ProseMirrorNode) => writeMarkdown(schema.topNodeType.create(null, node))
  // The same Markdown, like a line whose last space isn't written.
  const same = (a: ProseMirrorNode, b: ProseMirrorNode) =>
    a.eq(b) || (a.type === b.type && a.textContent.trimEnd() === b.textContent.trimEnd() && text(a) === text(b))
  const starts: number[] = []
  doc.forEach((_, offset) => starts.push(offset))
  for (const { start, end, items } of changes(old, children(next), same).reverse()) {
    const from = starts[start] ?? doc.content.size
    const to = starts[end] ?? doc.content.size
    const [before, after] = [old[start], items[0]]
    const blank = typing && old.length > 1 && end > start && old.slice(start, end).every((node) => node.type.name === 'paragraph' && !node.childCount)
    if (blank) {
      if (items.length > 0) tr.insert(from, items)
    } else if (end - start === 1 && items.length === 1 && before!.isTextblock && before!.sameMarkup(after!)) {
      const at = before!.content.findDiffStart(after!.content)!
      const { a, b } = before!.content.findDiffEnd(after!.content)!
      // From "aa" to "aaa" the two searches pass each other.
      const overlap = Math.max(at - Math.min(a, b), 0)
      tr.replace(from + 1 + at, from + 1 + a + overlap, after!.slice(at, b + overlap))
    } else tr.replaceWith(from, to, items)
  }
  return tr
}

// A change the editor makes itself: it isn't typing, so it starts no autosave and makes no links.
function dispatch(editor: Editor, tr: EditorState['tr']) {
  tr.setMeta('preventUpdate', true).setMeta('preventAutolink', true)
  // With the page gone, an image that finishes uploading still goes into the text it left behind, which is then saved.
  if (editor.isDestroyed) editor.view.updateState(editor.state.reconfigure({ plugins: [] }).apply(tr))
  else editor.view.dispatch(tr)
}

const notices = {
  saved: 'Saved',
  failed: 'Your changes aren’t saved',
  conflict: 'Someone else changed the same lines while you were writing',
}

// The text's uploaded images in order, for ImageDialog, opened at the one at `pos`.
function viewImages(doc: ProseMirrorNode, pos: number) {
  const images: ImageDialogProps['images'] = []
  let index = 0
  doc.descendants((node, at) => {
    if (node.type.name !== 'image' || !trustedImage(node.attrs.src)) return
    if (at === pos) index = images.length
    images.push({ src: node.attrs.src, alt: node.attrs.alt ?? '' })
  })
  return { images, index, open: true }
}

// Rich text stored as Markdown: a toolbar over selected text, a / menu for blocks, and Markdown shortcuts as you type.
export default function RichTextEditor({ label, value, onCommit, placeholder, uploadImage, draftKey, className }: RichTextEditorProps) {
  // The editor's handlers are created once, so they read the current value and callbacks from here.
  const latest = useRef({ value, onCommit, uploadImage })
  useEffect(() => {
    latest.current = { value, onCommit, uploadImage }
  })
  // Images still uploading, and by its preview's address what each one that's done became: its URL, or null when it
  // failed. An undo and redo can bring a preview back after that.
  const uploads = useRef({ running: 0, done: new Map<string, string | null>() })
  const [menuOpen, setMenuOpen] = useState(false)
  const [syncState, setSyncState] = useState<SyncState>('idle')
  // The image open in ImageDialog. It stays set while the dialog closes, so the picture fades out with it.
  const [viewing, setViewing] = useState<ReturnType<typeof viewImages>>()
  // The handlers below are created once, before the editor exists, so they reach it through these.
  const editorRef = useRef<Editor | null>(null)
  const syncRef = useRef<TextSync>(undefined)

  // Puts finished uploads in place of their previews. Not steps to undo: undoing one would bring the preview's dead
  // address back.
  const placeUploads = (editor: Editor) => {
    const { doc, tr } = editor.state
    const { done } = uploads.current
    const found: { pos: number; src: string }[] = []
    doc.descendants((node, pos) => {
      if (node.type.name === 'image' && done.has(node.attrs.src)) found.push({ pos, src: node.attrs.src })
    })
    if (found.length === 0) return
    for (const { pos, src } of found.reverse()) {
      const url = done.get(src)
      if (url) tr.setNodeAttribute(pos, 'src', url)
      else tr.delete(pos, pos + 1)
    }
    dispatch(editor, tr.setMeta('addToHistory', false))
  }

  // Shows each image at once from the file itself, faded, at `at` (else the caret), and swaps in its URL once
  // uploaded, which saves like any edit (at once if focus has left). A failed upload takes the image out again.
  const insertImages = (files: File[], at?: number) => {
    const editor = editorRef.current
    const sync = syncRef.current
    const upload = latest.current.uploadImage
    if (!editor || !sync || !upload) return
    files.forEach((file, index) => {
      const preview = URL.createObjectURL(file)
      editor
        .chain()
        .focus()
        .insertContentAt(index === 0 && at !== undefined ? at : editor.state.selection, {
          type: 'image',
          attrs: { src: preview, alt: altText(file) },
        })
        .run()
      uploads.current.running++
      const settle = (src: string | null) => {
        uploads.current.running--
        uploads.current.done.set(preview, src)
        URL.revokeObjectURL(preview)
        placeUploads(editor)
        // The page went away meanwhile, or focus did and no blur will save it.
        if (editor.isDestroyed) sync.late()
        else if (editor.isFocused) sync.edited()
        else void sync.save()
      }
      upload(file).then(settle, (cause: unknown) => {
        settle(null)
        toast(`Couldn’t upload ${file.name}`, { description: cause instanceof Error ? cause.message : undefined })
      })
    })
  }

  const editor = useEditor({
    extensions: [
      ...richTextNodes,
      // Code blocks come colored as you type, from the same highlighter Markdown reads them with.
      CodeBlockLowlight.configure({ lowlight }),
      // The whole-editor placeholder while empty; after that, a hint on the empty line being typed on.
      Placeholder.configure({ placeholder: ({ editor }) => (editor.isEmpty ? (placeholder ?? '') : 'Type / for commands…') }),
    ],
    content: parseMarkdown(value),
    editorProps: {
      attributes: {
        'aria-label': label,
        'aria-multiline': 'true',
        role: 'textbox',
        // Reads as plain text: the caret alone shows focus, with no ring or hover background.
        class: 'rich-text -mx-2 w-full rounded-md px-2 py-1 outline-none',
      },
      handleClickOn: (view, _pos, node, nodePos) => {
        if (node.type.name === 'image' && trustedImage(node.attrs.src)) setViewing(viewImages(view.state.doc, nodePos))
        return false
      },
      // A click opens a link, as on any page; the arrow keys and a selection still reach its text.
      handleClick: (_view, _pos, event) => {
        const href = safeHref((event.target as Element).closest('a')?.getAttribute('href'))
        if (!href || event.button !== 0 || event.shiftKey) return false
        window.open(href, '_blank', 'noopener,noreferrer')
        return true
      },
      // Ctrl+S (⌘S on a Mac) saves now instead of opening the browser's save dialog. Enter opens an uploaded image
      // the arrow keys have selected.
      handleKeyDown: (view, event) => {
        const { selection } = view.state
        if (
          event.key === 'Enter' &&
          selection instanceof NodeSelection &&
          selection.node.type.name === 'image' &&
          trustedImage(selection.node.attrs.src)
        ) {
          setViewing(viewImages(view.state.doc, selection.from))
          return true
        }
        if (event.key.toLowerCase() !== 's' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return false
        event.preventDefault()
        void syncRef.current?.save({ asked: true })
        return true
      },
      handlePaste: (_view, event) => {
        const files = pastedImages(event.clipboardData)
        if (files.length === 0 || !latest.current.uploadImage) return false
        insertImages(files)
        return true
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = imageFiles(event.dataTransfer)
        if (moved || files.length === 0 || !latest.current.uploadImage) return false
        event.preventDefault()
        insertImages(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos)
        return true
      },
    },
    onUpdate: ({ editor }) => {
      placeUploads(editor)
      setSyncState((state) => (state === 'saved' ? 'idle' : state))
      syncRef.current?.edited()
    },
    onBlur: () => void syncRef.current?.save(),
  })

  useEffect(() => {
    editorRef.current = editor
  }, [editor])

  useEffect(() => {
    if (!editor) return
    const sync = createTextSync(
      latest.current.value,
      {
        read: (base) => writeMarkdown(editor.state.doc, base),
        write: (markdown, { undoable = false } = {}) =>
          dispatch(editor, showMarkdown(editor.state, markdown, !undoable && editor.isFocused).setMeta('addToHistory', undoable)),
        commit: (markdown, base) => latest.current.onCommit(markdown, base),
        onState: setSyncState,
      },
      draftKey,
    )
    syncRef.current = sync
    sync.restore()
    const save = () => void sync.save()
    const onHide = () => document.visibilityState === 'hidden' && save()
    // Asks before the page closes only when the text couldn't follow: an upload running, or a save that can't finish.
    const onLeave = (event: BeforeUnloadEvent) => {
      if (uploads.current.running > 0 || sync.atRisk()) event.preventDefault()
    }
    window.addEventListener('beforeunload', onLeave)
    window.addEventListener('pagehide', sync.leave)
    window.addEventListener('online', save)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('beforeunload', onLeave)
      window.removeEventListener('pagehide', sync.leave)
      window.removeEventListener('online', save)
      document.removeEventListener('visibilitychange', onHide)
      sync.close()
    }
  }, [editor, draftKey])
  useEffect(() => syncRef.current?.receive(value), [editor, value])
  // The "Saved" note goes again after a moment.
  useEffect(() => {
    if (syncState !== 'saved') return
    const timer = setTimeout(() => setSyncState((state) => (state === 'saved' ? 'idle' : state)), 2000)
    return () => clearTimeout(timer)
  }, [syncState])

  const inTable = useEditorState({ editor, selector: ({ editor }) => editor?.isActive('table') ?? false })
  const adapter = useMemo(() => (editor ? tiptapAdapter(editor) : undefined), [editor])

  return (
    <div className={cn('relative', className)}>
      <TriggerMenu
        editor={adapter}
        triggers={[{ char: '/', items: (inTable ? tableCommands : blocks).map(({ value, label }) => ({ value, label })), boundary: 'word' }]}
        onOpenChange={setMenuOpen}
        onSelect={(value, details) => {
          details.preventDefault()
          if (!editor) return
          editor.chain().focus().deleteRange({ from: details.match.start, to: details.match.end }).run()
          commands.find((command) => command.value === value)?.run(editor)
        }}
      >
        <EditorContent
          editor={editor}
          // The / menu closes when nothing matches. While it's open, its keys go to the menu instead of moving the caret or splitting the line.
          onKeyDownCapture={(event) => {
            if (menuOpen && ['ArrowUp', 'ArrowDown', 'Enter', 'Tab'].includes(event.key)) event.preventDefault()
          }}
        />
        <TriggerMenuContent className={cn(popup, 'w-64 p-1')}>
          <TriggerMenuList className="max-h-72 overflow-y-auto overscroll-contain">
            {(state) =>
              (state.items as TriggerMenuDataItem[]).map((item) => {
                const block = commands.find((command) => command.value === item.value)!
                return (
                  <TriggerMenuItem key={block.value} value={block.value} label={block.label} className={popupItem}>
                    {block.icon}
                    {block.label}
                    <span aria-hidden="true" className="ml-auto font-mono text-sm text-fg-muted">
                      {block.keys}
                    </span>
                  </TriggerMenuItem>
                )
              })
            }
          </TriggerMenuList>
        </TriggerMenuContent>
      </TriggerMenu>
      {editor && <SelectionToolbar editor={editor} />}
      {viewing && (
        <ImageDialog images={viewing.images} index={viewing.index} open={viewing.open} onOpenChange={(open) => setViewing({ ...viewing, open })} />
      )}
      {syncState === 'failed' || syncState === 'conflict' ? (
        // In view wherever the text is scrolled, since what's typed isn't stored until this is settled.
        <div className="sticky bottom-3 z-10 mt-2 flex w-fit max-w-full flex-wrap items-center gap-2 rounded-xl bg-raised px-3 py-2 text-base shadow-md ring-1 ring-edge-control">
          <span className="text-pretty">{notices[syncState]}</span>
          {syncState === 'failed' ? (
            <Button size="sm" onClick={() => void syncRef.current?.save()}>
              Try again
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" onClick={() => syncRef.current?.settle('mine')}>
                Keep mine
              </Button>
              <Button size="sm" onClick={() => syncRef.current?.settle('theirs')}>
                Use theirs
              </Button>
            </div>
          )}
        </div>
      ) : (
        // The visible note stays mounted so it can fade out; screen readers hear the status line change instead.
        <p
          aria-hidden="true"
          className={cn(
            'mt-2 flex items-center gap-1 text-sm text-fg-muted transition-opacity duration-150 ease-out [&_svg]:size-4',
            syncState !== 'saved' && 'opacity-0',
          )}
        >
          <CheckIcon />
          Saved
        </p>
      )}
      <p role="status" className="sr-only">
        {syncState === 'idle' ? '' : notices[syncState]}
      </p>
    </div>
  )
}

function SelectionToolbar({ editor }: { editor: Editor }) {
  // Shown from the moment the editor takes focus until a click or focus lands outside the editor, the toolbar and
  // its menus (all marked with data-formatting-toolbar). Moving from one menu to the next never counts as leaving.
  const [visible, setVisible] = useState(editor.isFocused)
  useEffect(() => {
    const show = () => setVisible(true)
    const hideIfOutside = (event: Event) => {
      const target = event.target
      const inside = target instanceof Element && (editor.view.dom.contains(target) || target.closest('[data-formatting-toolbar]'))
      if (!inside) setVisible(false)
    }
    editor.on('focus', show)
    document.addEventListener('pointerdown', hideIfOutside, true)
    document.addEventListener('focusin', hideIfOutside)
    return () => {
      editor.off('focus', show)
      document.removeEventListener('pointerdown', hideIfOutside, true)
      document.removeEventListener('focusin', hideIfOutside)
    }
  }, [editor])
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      level: ([1, 2, 3] as const).find((level) => editor.isActive('heading', { level })) ?? 0,
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      strike: editor.isActive('strike'),
      code: editor.isActive('code'),
      link: editor.isActive('link'),
      table: editor.isActive('table'),
      list: editor.isActive('taskList') ? 'tasks' : editor.isActive('orderedList') ? 'numbers' : editor.isActive('bulletList') ? 'bullets' : '',
    }),
  })

  // `keys` only labels the tooltip; Tiptap's own keymap binds these.
  const marks = [
    { key: 'bold', label: 'Bold', keys: 'mod+b', icon: <BoldIcon />, pressed: active.bold, run: () => editor.chain().focus().toggleBold().run() },
    {
      key: 'italic',
      label: 'Italic',
      keys: 'mod+i',
      icon: <ItalicIcon />,
      pressed: active.italic,
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      key: 'strike',
      label: 'Strikethrough',
      keys: 'mod+shift+s',
      icon: <StrikethroughIcon />,
      pressed: active.strike,
      run: () => editor.chain().focus().toggleStrike().run(),
    },
    {
      key: 'code',
      label: 'Code',
      keys: 'mod+e',
      icon: <CodeBracketIcon />,
      pressed: active.code,
      run: () => editor.chain().focus().toggleCode().run(),
    },
  ]
  const lists = blocks.filter((block) => ['bullets', 'numbers', 'tasks'].includes(block.value))
  const style = textStyles.find((s) => s.level === active.level)!

  return (
    <BubbleMenu
      editor={editor}
      // Tiptap makes its wrapper a tab stop. Marked as ours it no longer counts as leaving, and it passes focus on:
      // Tab from the editor lands on the toolbar's current button, Shift+Tab from the toolbar returns to the editor.
      // The wrapper is Tiptap's own div, not one React renders: Tiptap attaches onFocus to it as a native focusin
      // listener and swaps it on each render. A ref won't do: Tiptap calls it every render and drops its cleanup.
      // relatedTarget comes from nativeEvent, since Tiptap's stand-in event can't read it.
      data-formatting-toolbar=""
      onFocus={(event: FocusEvent<HTMLDivElement>) => {
        const wrapper = event.currentTarget
        if (event.target !== wrapper) return
        if (wrapper.contains(event.nativeEvent.relatedTarget as Node | null)) editor.commands.focus()
        else wrapper.querySelector<HTMLElement>('[aria-label="Formatting"] [tabindex="0"]')?.focus()
      }}
      options={{ placement: 'top-start', offset: 8 }}
      shouldShow={({ editor, state }) => !state.selection.empty && !editor.isActive('codeBlock')}
    >
      <Toolbar data-formatting-toolbar="" aria-label="Formatting" hidden={!visible} className={cn(popup, 'flex items-center gap-0.5 p-1 shadow-md')}>
        {/* A table's cells hold only lines of text. */}
        {!active.table && (
          <>
            <Menu>
              <Hint label="Text style">
                <TooltipTrigger
                  render={<MenuTrigger render={<ToolbarButton aria-label={`Text style: ${style.label}`} className={toolbarButton} />} />}
                >
                  {style.icon}
                  <ChevronDownIcon aria-hidden="true" />
                </TooltipTrigger>
              </Hint>
              <MenuContent data-formatting-toolbar="">
                {textStyles.map((s) => (
                  <MenuItem
                    key={s.level}
                    onClick={() =>
                      s.level === 0 ? editor.chain().focus().setParagraph().run() : editor.chain().focus().setHeading({ level: s.level }).run()
                    }
                  >
                    {s.icon}
                    {s.label}
                    {s.level === active.level && <CheckIcon aria-hidden="true" className="ml-auto" />}
                  </MenuItem>
                ))}
              </MenuContent>
            </Menu>
            <Menu>
              <Hint label="Lists">
                <TooltipTrigger render={<MenuTrigger render={<ToolbarButton aria-label="Lists" className={toolbarButton} />} />}>
                  <ListBulletIcon aria-hidden="true" />
                  <ChevronDownIcon aria-hidden="true" />
                </TooltipTrigger>
              </Hint>
              <MenuContent data-formatting-toolbar="">
                {lists.map((list) => (
                  <MenuItem key={list.value} onClick={() => list.run(editor)}>
                    {list.icon}
                    {list.label}
                    {list.value === active.list && <CheckIcon aria-hidden="true" className="ml-auto" />}
                  </MenuItem>
                ))}
                <MenuSeparator />
                <MenuItem onClick={() => editor.chain().focus().setParagraph().run()}>
                  <Bars3BottomLeftIcon />
                  No list
                </MenuItem>
              </MenuContent>
            </Menu>
            <ToolbarSeparator className="mx-0.5 h-4 w-px bg-edge-strong" />
          </>
        )}
        {marks.map((mark) => (
          <Hint key={mark.key} label={mark.label} keys={mark.keys}>
            <TooltipTrigger render={<Toggle aria-label={mark.label} pressed={mark.pressed} onPressedChange={mark.run} className={toolbarButton} />}>
              {mark.icon}
            </TooltipTrigger>
          </Hint>
        ))}
        <LinkButton editor={editor} active={active.link} />
      </Toolbar>
    </BubbleMenu>
  )
}

// A tooltip naming a toolbar button, with its shortcut when it has one. The child is the TooltipTrigger.
function Hint({ label, keys, children }: { label: string; keys?: string; children: ReactNode }) {
  return (
    <Tooltip shortcut={keys}>
      {children}
      <TooltipContent data-formatting-toolbar="">
        {label}
        {keys && <TooltipShortcut />}
      </TooltipContent>
    </Tooltip>
  )
}

function LinkButton({ editor, active }: { editor: Editor; active: boolean }) {
  const [open, setOpen] = useState(false)
  const [href, setHref] = useState('')
  const [invalid, setInvalid] = useState(false)
  const errorId = useId()

  if (active) {
    const address = safeHref(editor.getAttributes('link').href)
    return (
      <>
        {address && (
          <Hint label="Open link">
            <TooltipTrigger
              render={
                <ToolbarButton
                  aria-label="Open link"
                  onClick={() => window.open(address, '_blank', 'noopener,noreferrer')}
                  className={toolbarButton}
                />
              }
            >
              <ArrowTopRightOnSquareIcon aria-hidden="true" />
            </TooltipTrigger>
          </Hint>
        )}
        <Hint label="Remove link">
          <TooltipTrigger
            render={
              <ToolbarButton
                aria-label="Remove link"
                data-pressed=""
                onClick={() => editor.chain().focus().unsetLink().run()}
                className={toolbarButton}
              />
            }
          >
            <LinkIcon aria-hidden="true" />
          </TooltipTrigger>
        </Hint>
      </>
    )
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setHref('')
        setInvalid(false)
      }}
    >
      <Hint label="Add link">
        <TooltipTrigger render={<PopoverTrigger render={<ToolbarButton aria-label="Add link" className={toolbarButton} />} />}>
          <LinkIcon aria-hidden="true" />
        </TooltipTrigger>
      </Hint>
      <PopoverContent data-formatting-toolbar="" className="flex flex-col gap-2">
        <PopoverTitle>Add link</PopoverTitle>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const address = linkAddress(href)
            if (!address && href.trim()) return setInvalid(true)
            if (address) editor.chain().focus().setLink({ href: address }).run()
            setOpen(false)
          }}
        >
          <Input
            autoFocus
            aria-label="Link address"
            aria-invalid={invalid}
            aria-describedby={invalid ? errorId : undefined}
            placeholder="https://…"
            value={href}
            onValueChange={(next) => {
              setHref(next)
              setInvalid(false)
            }}
            className="w-full"
          />
          <p role="alert" id={errorId} className="mt-2 text-sm text-pretty text-fg-danger empty:hidden">
            {invalid && 'Enter a web address, an email or a path like /issues'}
          </p>
        </form>
      </PopoverContent>
    </Popover>
  )
}
