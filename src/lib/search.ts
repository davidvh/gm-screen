import type { Item } from './db'
import { nameKey } from './names'

export function listTags(items: Item[]): string[] {
  const tags = new Map<string, string>()
  for (const tag of items.flatMap((item) => item.tags)) {
    tags.set(nameKey(tag), tags.get(nameKey(tag)) ?? tag)
  }
  return [...tags.values()].sort((a, b) => a.localeCompare(b))
}

/** Every word must appear somewhere in the document; results sort by title. */
export function filterItems(items: Item[], query: string, tag = ''): Item[] {
  const words = nameKey(query).split(' ')
  return items
    .filter((item) => {
      if (tag && !item.tags.some((t) => nameKey(t) === nameKey(tag))) {
        return false
      }
      const text = [
        item.title,
        ...item.aliases,
        ...item.tags,
        item.data.body,
      ]
        .join('\n')
        .normalize('NFC')
        .toLowerCase()
      return words.every((word) => text.includes(word))
    })
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))
}
