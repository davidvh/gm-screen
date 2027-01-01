import { parse } from 'yaml'
import type { ItemContent } from './library'
import { splitList } from './names'

function toList(value: unknown): string[] {
  if (typeof value === 'string') return splitList(value)
  return Array.isArray(value)
    ? value.filter((v) => v != null).map(String)
    : []
}

function readFrontmatter(text: string) {
  const match = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text)
  if (!match) return
  try {
    const fields: unknown = parse(match[1])
    if (fields && typeof fields === 'object' && !Array.isArray(fields)) {
      return {
        fields: fields as Record<string, unknown>,
        body: text.slice(match[0].length).replace(/^\n/, ''),
      }
    }
  } catch {
    // Not YAML: keep the text as it is.
  }
}

export function parseMarkdownFile(name: string, text: string): ItemContent {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const front = readFrontmatter(normalized)
  const title = front?.fields.title
  return {
    title:
      typeof title === 'string' || typeof title === 'number'
        ? String(title)
        : name.replace(/\.(md|markdown|txt)$/i, ''),
    aliases: toList(front?.fields.aliases),
    tags: toList(front?.fields.tags),
    body: front ? front.body : normalized,
  }
}
