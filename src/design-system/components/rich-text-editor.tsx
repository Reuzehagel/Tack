import {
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
} from '@heroicons/react/16/solid'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Placeholder } from '@tiptap/extensions'
import { Markdown } from '@tiptap/markdown'
import { type Editor, EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { NodeSelection } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import { Toggle } from '@ui-sdk/react/toggle'
import { Toolbar, ToolbarButton, ToolbarSeparator } from '@ui-sdk/react/toolbar'
import {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuEmpty,
  TriggerMenuItem,
  TriggerMenuList,
  type TriggerMenuDataItem,
} from '@ui-sdk/react/trigger-menu'
import { type FocusEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '../cn'
import { ImageNode, altText, imageFiles, parseMarkdown, trustedImage } from '../markdown'
import { popup, popupItem } from '../styles'
import { tiptapAdapter } from '../tiptap-adapter'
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
]

const textStyles = [
  { label: 'Regular text', icon: <Bars3BottomLeftIcon />, level: 0 },
  { label: 'Heading 1', icon: <H1Icon />, level: 1 },
  { label: 'Heading 2', icon: <H2Icon />, level: 2 },
  { label: 'Heading 3', icon: <H3Icon />, level: 3 },
] as const

const toolbarButton =
  'inline-flex h-7 min-w-7 cursor-default items-center justify-center gap-0.5 rounded-md px-1.5 text-fg-muted outline-none transition-[color,background-color,scale] duration-150 ease-out not-data-disabled:active:scale-96 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-ring data-pressed:bg-selected data-pressed:text-fg data-open:bg-hover [&_svg]:size-4 [&_svg]:shrink-0 [&_svg+svg]:size-4'

export type RichTextEditorProps = {
  label: string
  // Markdown. Changes from outside show up while the editor isn't focused.
  value: string
  // Runs with the Markdown once typing pauses for 3 seconds, or focus leaves, and the text changed.
  // Resolve to true once it's stored to show "Saved"; false means it failed and says so itself.
  onCommit: (markdown: string) => Promise<boolean>
  placeholder?: string
  // Stores a pasted or dropped image and resolves to its URL, which goes into the text as ![name](url).
  // Without it, pasting an image does nothing.
  uploadImage?: (file: File) => Promise<string>
  className?: string
}

const AUTOSAVE_MS = 3000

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
export default function RichTextEditor({ label, value, onCommit, placeholder, uploadImage, className }: RichTextEditorProps) {
  // The editor's handlers are created once, so they read the current value and callbacks from here.
  const latest = useRef({ value, onCommit, uploadImage })
  useEffect(() => {
    latest.current = { value, onCommit, uploadImage }
  })
  // Images still uploading. Their previews are local blob: URLs, so nothing saves until they're done.
  const uploads = useRef(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [saved, setSaved] = useState(false)
  // The image open in ImageDialog. It stays set while the dialog closes, so the picture fades out with it.
  const [viewing, setViewing] = useState<ReturnType<typeof viewImages>>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // The key handler below is created once, before the editor exists, so it reaches the editor through this.
  const editorRef = useRef<Editor | null>(null)

  const showSaved = () => {
    setSaved(true)
    timer.current = setTimeout(() => setSaved(false), 2000)
  }

  // `asked` is a save the person asked for (Ctrl+S), which confirms "Saved" even when nothing changed.
  const save = async (markdown: string, { asked = false } = {}) => {
    clearTimeout(timer.current)
    if (uploads.current > 0) return
    if (markdown === latest.current.value.trim()) {
      if (asked) showSaved()
      return
    }
    if (await latest.current.onCommit(markdown)) showSaved()
  }

  // Shows each image at once from the file itself, faded, at `at` (else the caret), and swaps in its URL once
  // uploaded, which saves like any edit (at once if focus has left). A failed upload takes the image out again.
  const insertImages = (files: File[], at?: number) => {
    const editor = editorRef.current
    const upload = latest.current.uploadImage
    if (!editor || !upload) return
    files.forEach((file, index) => {
      const preview = URL.createObjectURL(file)
      const node = { type: 'image', attrs: { src: preview, alt: altText(file), uploading: true } }
      editor
        .chain()
        .focus()
        .insertContentAt(index === 0 && at !== undefined ? at : editor.state.selection, node)
        .run()
      uploads.current++
      const settle = (src: string | null) => {
        uploads.current--
        URL.revokeObjectURL(preview)
        if (editor.isDestroyed) return
        editor.state.doc.descendants((found, pos) => {
          if (found.type.name !== 'image' || found.attrs.src !== preview) return
          const { tr } = editor.state
          editor.view.dispatch(
            src ? tr.setNodeMarkup(pos, undefined, { ...found.attrs, src, uploading: false }) : tr.delete(pos, pos + found.nodeSize),
          )
          return false
        })
        // Focus already left, so no blur will save it, and leaving the page before the autosave would lose the image.
        if (!editor.isFocused) save(editor.getMarkdown().trim())
      }
      upload(file).then(settle, (cause: unknown) => {
        settle(null)
        toast(`Couldn’t upload ${file.name}`, { description: cause instanceof Error ? cause.message : undefined })
      })
    })
  }

  const editor = useEditor({
    extensions: [
      // Code blocks come colored as you type, from the same highlighter Markdown reads them with.
      StarterKit.configure({ link: { openOnClick: false, autolink: true }, codeBlock: false }),
      CodeBlockLowlight.configure({ lowlight }),
      TaskList,
      TaskItem.configure({ nested: true }),
      ImageNode,
      // The whole-editor placeholder while empty; after that, a hint on the empty line being typed on.
      Placeholder.configure({ placeholder: ({ editor }) => (editor.isEmpty ? (placeholder ?? '') : 'Type / for commands…') }),
      Markdown,
    ],
    // Through Tack's own reader, which keeps an image alone on its line in a paragraph (markdown.ts).
    content: parseMarkdown(value),
    editorProps: {
      attributes: {
        'aria-label': label,
        'aria-multiline': 'true',
        role: 'textbox',
        // Reads as plain text: the caret alone shows focus, with no ring or hover background.
        class: 'rich-text -mx-2 w-full rounded-md px-2 py-1 outline-none',
      },
      // A click on an uploaded image opens it large.
      handleClickOn: (view, _pos, node, nodePos) => {
        if (node.type.name === 'image' && trustedImage(node.attrs.src)) setViewing(viewImages(view.state.doc, nodePos))
        return false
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
        if (editorRef.current) save(editorRef.current.getMarkdown().trim(), { asked: true })
        return true
      },
      handlePaste: (_view, event) => {
        const files = imageFiles(event.clipboardData)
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
      setSaved(false)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => save(editor.getMarkdown().trim()), AUTOSAVE_MS)
    },
    onBlur: ({ editor }) => save(editor.getMarkdown().trim()),
  })
  useEffect(() => () => clearTimeout(timer.current), [])

  // Follow the saved value while nobody is typing, so a change from the server shows up.
  useEffect(() => {
    if (editor && !editor.isFocused && uploads.current === 0 && editor.getMarkdown().trim() !== value.trim()) {
      editor.commands.setContent(parseMarkdown(value), { emitUpdate: false })
    }
  }, [editor, value])

  useEffect(() => {
    editorRef.current = editor
  }, [editor])
  const adapter = useMemo(() => (editor ? tiptapAdapter(editor) : undefined), [editor])

  return (
    <div className={cn('relative', className)}>
      <TriggerMenu
        editor={adapter}
        triggers={[{ char: '/', items: blocks.map(({ value, label }) => ({ value, label })), boundary: 'word' }]}
        onOpenChange={setMenuOpen}
        onSelect={(value, details) => {
          details.preventDefault()
          if (!editor) return
          editor.chain().focus().deleteRange({ from: details.match.start, to: details.match.end }).run()
          blocks.find((block) => block.value === value)?.run(editor)
        }}
      >
        <EditorContent
          editor={editor}
          // While the / menu is open, its keys go to the menu instead of moving the caret or splitting the line.
          onKeyDownCapture={(event) => {
            if (menuOpen && ['ArrowUp', 'ArrowDown', 'Enter', 'Tab'].includes(event.key)) event.preventDefault()
          }}
        />
        <TriggerMenuContent className={cn(popup, 'w-64 p-1')}>
          <TriggerMenuEmpty className="px-2 py-1.5 text-fg-muted not-data-empty:hidden">No commands match</TriggerMenuEmpty>
          <TriggerMenuList className="max-h-72 overflow-y-auto overscroll-contain">
            {(state) =>
              (state.items as TriggerMenuDataItem[]).map((item) => {
                const block = blocks.find((b) => b.value === item.value)!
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
      {/* The visible note stays mounted so it can fade out; screen readers hear the status line change instead. */}
      <p
        aria-hidden="true"
        className={cn(
          'mt-2 flex items-center gap-1 text-sm text-fg-muted transition-opacity duration-150 ease-out [&_svg]:size-4',
          !saved && 'opacity-0',
        )}
      >
        <CheckIcon />
        Saved
      </p>
      <p role="status" className="sr-only">
        {saved ? 'Saved' : ''}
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
        <Menu>
          <Hint label="Text style">
            <TooltipTrigger render={<MenuTrigger render={<ToolbarButton aria-label={`Text style: ${style.label}`} className={toolbarButton} />} />}>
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

  if (active) {
    return (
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
    )
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setHref('')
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
            const url = href.trim()
            if (url)
              editor
                .chain()
                .focus()
                .setLink({ href: /^[a-z]+:/i.test(url) ? url : `https://${url}` })
                .run()
            setOpen(false)
          }}
        >
          <Input autoFocus aria-label="Link address" placeholder="https://…" value={href} onValueChange={setHref} className="w-full" />
        </form>
      </PopoverContent>
    </Popover>
  )
}
