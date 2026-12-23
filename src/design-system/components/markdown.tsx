import type { JSONContent } from '@tiptap/react'
import { Fragment, type ReactNode, useMemo } from 'react'
import { cn } from '../cn'
import { highlightedCode } from '../code-highlight'
import { parseMarkdown, safeHref, trustedImage } from '../markdown'
import ImageDialog, { type ImageDialogProps } from './image-dialog'

export type MarkdownProps = {
  children: string
  // Texts to set off in the accent color wherever they appear, like the "@Ada Lovelace" a comment mentions.
  highlight?: string[]
  className?: string
}

function splitHighlights(text: string, pattern: RegExp | null): ReactNode {
  if (!pattern) return text
  // The capture group keeps each match in split's result, at the odd indexes.
  return text.split(pattern).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="font-medium text-fg-accent">
        {part}
      </span>
    ) : (
      part
    ),
  )
}

function renderText(node: JSONContent, pattern: RegExp | null): ReactNode {
  let content: ReactNode = splitHighlights(node.text ?? '', pattern)
  for (const mark of node.marks ?? []) {
    if (mark.type === 'bold') content = <strong>{content}</strong>
    else if (mark.type === 'italic') content = <em>{content}</em>
    else if (mark.type === 'strike') content = <s>{content}</s>
    else if (mark.type === 'underline') content = <u>{content}</u>
    else if (mark.type === 'code') content = <code>{content}</code>
    else if (mark.type === 'link' && safeHref(mark.attrs?.href)) {
      content = (
        <a href={safeHref(mark.attrs?.href)} target="_blank" rel="noreferrer">
          {content}
        </a>
      )
    }
  }
  return content
}

// What renderNode needs from the whole text: the highlight pattern, and its uploaded images in order, for the viewer
// to step through.
type Context = { pattern: RegExp | null; imageNodes: JSONContent[]; images: ImageDialogProps['images'] }

function trustedImages(node: JSONContent): JSONContent[] {
  if (node.type === 'image') return trustedImage(node.attrs?.src) ? [node] : []
  return node.content?.flatMap(trustedImages) ?? []
}

function renderNode(node: JSONContent, key: number, context: Context): ReactNode {
  const { pattern } = context
  const children = node.content?.map((child, index) => renderNode(child, index, context))
  switch (node.type) {
    case 'text':
      return <Fragment key={key}>{renderText(node, pattern)}</Fragment>
    case 'hardBreak':
      return <br key={key} />
    case 'image': {
      // As the editor shows it: an image from elsewhere is a link to it.
      const { src, alt, title } = node.attrs ?? {}
      if (trustedImage(src)) {
        return (
          <ImageDialog key={key} images={context.images} index={context.imageNodes.indexOf(node)}>
            <img src={src} alt={alt ?? ''} title={title ?? undefined} loading="lazy" />
          </ImageDialog>
        )
      }
      const href = safeHref(src)
      return href ? (
        <a key={key} href={href} target="_blank" rel="noreferrer">
          {alt || href}
        </a>
      ) : (
        <Fragment key={key}>{alt}</Fragment>
      )
    }
    case 'paragraph':
      return (
        <p key={key} className="text-pretty">
          {children}
        </p>
      )
    case 'heading': {
      const Heading = `h${Math.min(Math.max(Number(node.attrs?.level) || 1, 1), 3)}` as 'h1' | 'h2' | 'h3'
      return <Heading key={key}>{children}</Heading>
    }
    case 'bulletList':
      return <ul key={key}>{children}</ul>
    case 'orderedList':
      return (
        <ol key={key} start={Number(node.attrs?.start) || undefined}>
          {children}
        </ol>
      )
    case 'listItem':
      return <li key={key}>{children}</li>
    case 'taskList':
      return (
        <ul key={key} data-type="taskList">
          {children}
        </ul>
      )
    case 'taskItem':
      // The same shape as the editor's, so the rich-text styles apply. Read-only: a comment's checkbox isn't a control.
      return (
        <li key={key} data-checked={node.attrs?.checked ? 'true' : 'false'}>
          <label>
            <input type="checkbox" checked={Boolean(node.attrs?.checked)} disabled aria-label={node.attrs?.checked ? 'Done' : 'Not done'} />
          </label>
          <div>{children}</div>
        </li>
      )
    case 'blockquote':
      return <blockquote key={key}>{children}</blockquote>
    case 'codeBlock':
      return (
        <pre key={key}>
          <code>{highlightedCode(node.content?.map((child) => child.text).join('') ?? '', node.attrs?.language)}</code>
        </pre>
      )
    case 'table': {
      const row = (one: JSONContent, index: number) => renderNode(one, index, context)
      return (
        <div key={key} className="tableWrapper">
          <table>
            <thead>{node.content?.slice(0, 1).map(row)}</thead>
            <tbody>{node.content?.slice(1).map(row)}</tbody>
          </table>
        </div>
      )
    }
    case 'tableRow':
      return <tr key={key}>{children}</tr>
    case 'tableHeader':
    case 'tableCell': {
      const Cell = node.type === 'tableHeader' ? 'th' : 'td'
      return (
        <Cell key={key} style={{ textAlign: node.attrs?.align ?? undefined }}>
          {children}
        </Cell>
      )
    }
    case 'horizontalRule':
      return <hr key={key} />
    default:
      return children
  }
}

// Markdown shown read-only, looking like RichTextEditor's content: a comment, say. Built as React elements from the
// parsed text, so nothing in it runs as HTML.
export default function Markdown({ children, highlight = [], className }: MarkdownProps) {
  const doc = useMemo(() => parseMarkdown(children), [children])
  // Longest first, so "@Ada Lovelace" wins over an "@Ada".
  const texts = [...highlight].sort((a, b) => b.length - a.length).map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const pattern = texts.length > 0 ? new RegExp(`(${texts.join('|')})`, 'iu') : null
  const imageNodes = useMemo(() => trustedImages(doc), [doc])
  const images = useMemo(() => imageNodes.map((node) => ({ src: node.attrs?.src, alt: node.attrs?.alt ?? '' })), [imageNodes])
  const context = { pattern, imageNodes, images }
  return <div className={cn('rich-text break-words', className)}>{doc.content?.map((node, index) => renderNode(node, index, context))}</div>
}
