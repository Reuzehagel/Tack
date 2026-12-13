import { common, createLowlight } from 'lowlight'
import type { ReactNode } from 'react'

// highlight.js's common languages (about 35: TypeScript, JavaScript, Python, Go, Rust, CSS, HTML, JSON, SQL, Bash and
// more), shared by RichTextEditor and Markdown so a block is colored the same while edited and when read.
export const lowlight = createLowlight(common)

type Node = ReturnType<typeof lowlight.highlight>['children'][number]

// A code block's text as colored spans (`hljs-*` classes, styled in rich-text-editor.css), built as React elements so
// nothing in the code runs as HTML. A block with no language, or one highlight.js doesn't know, gets its best guess,
// as the editor does.
export function highlightedCode(code: string, language?: unknown): ReactNode[] {
  const tree = typeof language === 'string' && lowlight.registered(language) ? lowlight.highlight(language, code) : lowlight.highlightAuto(code)
  return tree.children.map(toReact)
}

function toReact(node: Node, index: number): ReactNode {
  if (node.type === 'text') return node.value
  if (node.type !== 'element') return null
  const className = node.properties.className
  return (
    <span key={index} className={Array.isArray(className) ? className.join(' ') : undefined}>
      {node.children.map(toReact)}
    </span>
  )
}
