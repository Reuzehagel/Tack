import { Textarea as TextareaBase } from '@ui-sdk/react/textarea'
import {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuList,
  type TriggerMenuDataItem,
} from '@ui-sdk/react/trigger-menu'
import type { Placed } from '../placed'
import { cn } from '../cn'
import { altText, imageFiles } from '../markdown'
import { toast } from './toast'
import { popup, popupItem } from '../styles'
import Avatar from './avatar'

const variants = {
  // A boxed field, for forms.
  field: 'min-h-16 rounded-lg bg-control px-2.5 py-1.5 text-touch shadow-sm ring-1 ring-edge-control sm:text-base',
  // A title that reads as plain text, edited in place: the caret alone shows focus, with no ring.
  // The negative margin keeps it aligned with its column.
  heading: '-mx-2 rounded-md px-2 py-0.5 text-2xl font-semibold outline-none',
  // Bare text inside a surface that already frames it, like a comment box: the caret alone shows focus.
  plain: 'min-h-10 px-3 pt-2.5 pb-1 text-touch outline-none sm:text-base',
}

type Mentionable = { value: string; label: string; avatarUrl?: string | null; agent?: boolean }

export type TextareaProps = Placed<typeof TextareaBase> & {
  variant?: keyof typeof variants
  // People to mention: typing @ lists them, and choosing one inserts "@" and their name.
  mentions?: Mentionable[]
  // Stores a pasted or dropped image and resolves to its URL, which goes into the text as ![name](url).
  uploadImage?: (file: File) => Promise<string>
}

// Changes the text the way typing would, so the field's onValueChange runs even after it lost focus.
function setText(field: HTMLTextAreaElement, text: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

// Puts "![Uploading name…]()" at the caret for each image, and swaps in the image's Markdown once uploaded, or takes
// it out again with a toast if the upload fails.
function insertImages(field: HTMLTextAreaElement, files: File[], upload: (file: File) => Promise<string>) {
  const images = files.map((file) => ({ file, alt: altText(file), placeholder: `![Uploading ${altText(file)}…]()` }))
  const { selectionStart: start, selectionEnd: end, value } = field
  const inserted = images.map((image) => image.placeholder).join('\n')
  setText(field, value.slice(0, start) + inserted + value.slice(end))
  field.setSelectionRange(start + inserted.length, start + inserted.length)
  for (const { file, alt, placeholder } of images) {
    // Keeps the caret where it was in the text around the placeholder, for someone still typing.
    const replace = (markdown: string) => {
      const at = field.value.indexOf(placeholder)
      if (at === -1) return
      const caret = field.selectionStart + (field.selectionStart > at ? markdown.length - placeholder.length : 0)
      setText(field, field.value.replace(placeholder, markdown))
      field.setSelectionRange(caret, caret)
    }
    upload(file).then(
      (url) => replace(`![${alt}](${url})`),
      (cause: unknown) => {
        replace('')
        toast(`Couldn't upload ${file.name}`, { description: cause instanceof Error ? cause.message : undefined })
      },
    )
  }
}

export default function Textarea({ variant = 'field', mentions, uploadImage, className, ...props }: TextareaProps) {
  const take = (data: DataTransfer | null, field: HTMLTextAreaElement) => {
    const files = imageFiles(data)
    if (!uploadImage || files.length === 0) return false
    insertImages(field, files, uploadImage)
    return true
  }
  const field = (
    <TextareaBase
      {...props}
      onPaste={(event) => {
        props.onPaste?.(event)
        if (take(event.clipboardData, event.currentTarget)) event.preventDefault()
      }}
      onDrop={(event) => {
        props.onDrop?.(event)
        if (take(event.dataTransfer, event.currentTarget)) event.preventDefault()
      }}
      className={cn(
        'field-sizing-content min-w-0 resize-none text-fg transition-colors duration-100 ease-out placeholder:text-fg-muted aria-invalid:ring-1 aria-invalid:ring-danger data-disabled:opacity-50',
        variants[variant],
        className,
      )}
    />
  )
  if (!mentions) return field
  return (
    <TriggerMenu triggers={[{ char: '@', items: mentions, spaces: 2 }]} autoHighlight>
      <TriggerMenuInput render={field} />
      <TriggerMenuContent className={cn(popup, 'w-56 p-1')}>
        <TriggerMenuList className="max-h-72 overflow-y-auto overscroll-contain">
          {(state) =>
            (state.items as (TriggerMenuDataItem & Mentionable)[]).map((item) => (
              <TriggerMenuItem key={item.value} value={item.value} label={item.label} className={popupItem}>
                <Avatar name={item.label} src={item.avatarUrl} agent={item.agent} size="sm" />
                <span className="min-w-0 truncate">{item.label}</span>
                {item.agent && <span className="shrink-0 text-sm text-fg-muted">Agent</span>}
              </TriggerMenuItem>
            ))
          }
        </TriggerMenuList>
      </TriggerMenuContent>
    </TriggerMenu>
  )
}
