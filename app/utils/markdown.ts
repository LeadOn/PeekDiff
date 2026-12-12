/**
 * A deliberately small Markdown reader for the changelog's texts: paragraphs, `- ` lists, `**bold**`,
 * `*italic*`, `` `code` `` and `[links](https://…)`. It returns a tree that `MarkdownText` renders
 * with Vue's own elements, never through `v-html`: whatever a text holds — raw HTML included — can
 * only ever come out as text, so there is nothing to sanitise. Links keep `http(s)` URLs and
 * site paths only; any other target (`javascript:`, `data:`) leaves its label as plain text.
 */

export type MarkdownInline =
  | { type: 'text', value: string }
  | { type: 'code', value: string }
  | { type: 'strong', children: MarkdownInline[] }
  | { type: 'em', children: MarkdownInline[] }
  | { type: 'link', href: string, external: boolean, children: MarkdownInline[] }

export type MarkdownBlock =
  | { type: 'paragraph', children: MarkdownInline[] }
  | { type: 'list', items: MarkdownInline[][] }

const LIST_ITEM = /^\s*[-*+]\s+(.*)$/
const ESCAPABLE = /[\\`*_[\]()#+\-.!<>]/
const WORD_CHAR = /[\p{L}\p{N}]/u

/** `https://…`, `http://…` or a path on this site (`/stats`); anything else is refused. */
export function safeHref(raw: string): { href: string, external: boolean } | null {
  const href = raw.trim()
  if (/^\/(?!\/)/.test(href)) return { href, external: false }
  try {
    const url = new URL(href)
    return url.protocol === 'https:' || url.protocol === 'http:' ? { href: url.href, external: true } : null
  } catch {
    return null
  }
}

function pushText(nodes: MarkdownInline[], value: string): void {
  if (!value) return
  const last = nodes.at(-1)
  if (last?.type === 'text') last.value += value
  else nodes.push({ type: 'text', value })
}

/** Index of the next unescaped `marker` at or after `from`, or -1. */
function findClosing(source: string, marker: string, from: number): number {
  for (let index = from; index <= source.length - marker.length; index++) {
    if (source[index] === '\\') { index++; continue }
    if (source.startsWith(marker, index)) return index
  }
  return -1
}

/** Index of the `)` closing a link target that starts at `from`, balanced parentheses allowed; or -1. */
function findTargetEnd(source: string, from: number): number {
  let depth = 0
  for (let index = from; index < source.length; index++) {
    if (source[index] === '(') depth++
    else if (source[index] === ')' && depth-- === 0) return index
  }
  return -1
}

/** Parses one paragraph's inline content. */
export function parseInline(source: string): MarkdownInline[] {
  const nodes: MarkdownInline[] = []
  let index = 0

  while (index < source.length) {
    const char = source[index]!

    if (char === '\\' && index + 1 < source.length && ESCAPABLE.test(source[index + 1]!)) {
      pushText(nodes, source[index + 1]!)
      index += 2
      continue
    }

    if (char === '`') {
      const end = source.indexOf('`', index + 1)
      if (end > index + 1) {
        nodes.push({ type: 'code', value: source.slice(index + 1, end) })
        index = end + 1
        continue
      }
    }

    if (source.startsWith('**', index)) {
      const end = findClosing(source, '**', index + 2)
      if (end > index + 2) {
        nodes.push({ type: 'strong', children: parseInline(source.slice(index + 2, end)) })
        index = end + 2
        continue
      }
    }

    // `_` only emphasises between word boundaries, so snake_case stays as typed.
    const opensUnderscore = char === '_' && !WORD_CHAR.test(source[index - 1] ?? '')
    if ((char === '*' && source[index + 1] !== '*') || opensUnderscore) {
      const end = findClosing(source, char, index + 1)
      const closes = char === '*' || !WORD_CHAR.test(source[end + 1] ?? '')
      if (end > index + 1 && closes && source[index + 1] !== ' ') {
        nodes.push({ type: 'em', children: parseInline(source.slice(index + 1, end)) })
        index = end + 1
        continue
      }
    }

    if (char === '[') {
      const labelEnd = findClosing(source, ']', index + 1)
      if (labelEnd > index + 1 && source[labelEnd + 1] === '(') {
        const targetEnd = findTargetEnd(source, labelEnd + 2)
        if (targetEnd !== -1) {
          const children = parseInline(source.slice(index + 1, labelEnd))
          const target = safeHref(source.slice(labelEnd + 2, targetEnd))
          if (target) {
            nodes.push({ type: 'link', ...target, children })
          } else {
            for (const child of children) {
              if (child.type === 'text') pushText(nodes, child.value)
              else nodes.push(child)
            }
          }
          index = targetEnd + 1
          continue
        }
      }
    }

    pushText(nodes, char)
    index++
  }

  return nodes
}

/** Parses a whole text: blank lines separate blocks, a run of `- ` lines is a list. */
export function parseMarkdown(source: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = []
  const chunks = source.replace(/\r\n?/g, '\n').split(/\n\s*\n/)

  for (const chunk of chunks) {
    const lines = chunk.split('\n').filter(line => line.trim())
    if (!lines.length) continue

    let paragraph: string[] = []
    let items: string[] = []
    const flushParagraph = () => {
      if (paragraph.length) blocks.push({ type: 'paragraph', children: parseInline(paragraph.join(' ')) })
      paragraph = []
    }
    const flushList = () => {
      if (items.length) blocks.push({ type: 'list', items: items.map(parseInline) })
      items = []
    }

    for (const line of lines) {
      const item = LIST_ITEM.exec(line)
      if (item) {
        flushParagraph()
        items.push(item[1]!.trim())
      } else if (items.length && /^\s+/.test(line)) {
        // An indented line continues the list item above it.
        items[items.length - 1] += ` ${line.trim()}`
      } else {
        flushList()
        paragraph.push(line.trim())
      }
    }
    flushParagraph()
    flushList()
  }

  return blocks
}
