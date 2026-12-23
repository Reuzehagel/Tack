import { Textarea as TextareaBase } from '@ui-sdk/react/textarea'
import {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuList,
  type TriggerMenuDataItem,
} from '@ui-sdk/react/trigger-menu'
import { useEffect, useImperativeHandle, useRef } from 'react'
import type { Placed } from '../placed'
import { cn } from '../cn'
import { altText, imageFiles } from '../markdown'
import { toast } from './toast'
import { popup, popupItem } from '../styles'
import { endUpload, nextEnded, onUploadEnd, startUpload } from '../uploading'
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
  // Stores a pasted or dropped image and resolves to its URL, which goes into the text as ![name](url). Until then the
  // text isn't ready to be stored: hold it while uploading(text) (../uploading).
  uploadImage?: (file: File) => Promise<string>
}

// Changes the text the way typing would, so the field's onValueChange runs even after it lost focus.
function setText(field: HTMLTextAreaElement, text: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

// Puts a placeholder at the caret for each image, which takeIn swaps for the image's Markdown once uploaded, or takes out
// again, with a toast, if the upload fails.
function insertImages(field: HTMLTextAreaElement, files: File[], upload: (file: File) => Promise<string>) {
  const { selectionStart: start, selectionEnd: end, value } = field
  const images = files.map((file) => ({ file, placeholder: startUpload(altText(file), value) }))
  const inserted = images.map((image) => image.placeholder).join('\n')
  setText(field, value.slice(0, start) + inserted + value.slice(end))
  field.setSelectionRange(start + inserted.length, start + inserted.length)
  for (const { file, placeholder } of images) {
    upload(file).then(
      (url) => endUpload(placeholder, `![${altText(file)}](${url})`),
      (cause: unknown) => {
        endUpload(placeholder, '')
        toast(`Couldn’t upload ${file.name}`, { description: cause instanceof Error ? cause.message : undefined })
      },
    )
  }
}

// Swaps in an ended upload the field's text still has a placeholder for, keeping the caret where it was in the text
// around it, for someone still typing. One at a time: the new text shows only once React has rendered it.
function takeIn(field: HTMLTextAreaElement) {
  const ended = nextEnded(field.value)
  if (!ended) return
  const { at, placeholder, markdown } = ended
  const caret = field.selectionStart + (field.selectionStart > at ? markdown.length - placeholder.length : 0)
  setText(field, field.value.slice(0, at) + markdown + field.value.slice(at + placeholder.length))
  field.setSelectionRange(caret, caret)
}

// The images on a clipboard, unless it holds text too: Office puts a picture of the copied cells beside them. A file
// copied from a folder can bring its own name as text, which doesn't count.
function pastedImages(data: DataTransfer) {
  const files = imageFiles(data)
  const text = data.getData('text/plain').trim()
  return text && !files.some((file) => file.name === text) ? [] : files
}

export default function Textarea({ variant = 'field', mentions, uploadImage, className, ref, ...props }: TextareaProps) {
  const own = useRef<HTMLTextAreaElement>(null)
  useImperativeHandle(ref, () => own.current!)
  const uploads = !!uploadImage
  useEffect(() => {
    if (uploads) return onUploadEnd(() => own.current && takeIn(own.current))
  }, [uploads])
  // A draft put back in the field may hold images that finished uploading while it was away; each one taken in changes
  // the value, which brings this to the next.
  useEffect(() => {
    if (uploads && own.current) takeIn(own.current)
  }, [uploads, props.value])

  const take = (files: File[], field: HTMLTextAreaElement) => {
    if (!uploadImage || files.length === 0) return false
    insertImages(field, files, uploadImage)
    return true
  }
  const field = (
    <TextareaBase
      {...props}
      ref={own}
      onPaste={(event) => {
        props.onPaste?.(event)
        if (take(pastedImages(event.clipboardData), event.currentTarget)) event.preventDefault()
      }}
      onDrop={(event) => {
        props.onDrop?.(event)
        if (take(imageFiles(event.dataTransfer), event.currentTarget)) event.preventDefault()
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
