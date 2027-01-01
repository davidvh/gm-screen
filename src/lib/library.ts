import type { Database, Item } from './db'
import { cleanName, nameKey, reservedCharacters } from './names'

export interface ItemContent {
  title: string
  aliases: string[]
  tags: string[]
  body: string
}

/** The item changed or was deleted since it was loaded. */
export class ConflictError extends Error {}

export class NameError extends Error {}

function unique(values: string[]): string[] {
  const seen = new Map<string, string>()
  for (const value of values.map(cleanName)) {
    if (value && !seen.has(nameKey(value))) seen.set(nameKey(value), value)
  }
  return [...seen.values()]
}

function takenNames(items: Item[]): Set<string> {
  return new Set(
    items.flatMap((item) => [item.title, ...item.aliases].map(nameKey)),
  )
}

export function createLibrary(db: Database) {
  /** Never fails on a name clash: numbers the title and drops taken aliases. */
  function add(content: Partial<ItemContent>): Promise<Item> {
    return db.transaction('rw', db.items, async () => {
      const taken = takenNames(await db.items.toArray())
      const base =
        cleanName((content.title ?? '').replace(reservedCharacters, '')) ||
        'Untitled'
      let title = base
      for (let n = 2; taken.has(nameKey(title)); n++) title = `${base} ${n}`
      taken.add(nameKey(title))

      const now = Date.now()
      const item: Item = {
        id: crypto.randomUUID(),
        type: 'markdown',
        title,
        aliases: unique(content.aliases ?? []).filter(
          (alias) =>
            !taken.has(nameKey(alias)) && !alias.match(reservedCharacters),
        ),
        tags: unique(content.tags ?? []),
        data: { body: content.body ?? '' },
        schemaVersion: 1,
        revision: 1,
        createdAt: now,
        updatedAt: now,
      }
      await db.items.add(item)
      return item
    })
  }

  function save(
    id: string,
    revision: number,
    content: ItemContent,
  ): Promise<Item> {
    return db.transaction('rw', db.items, async () => {
      const current = await db.items.get(id)
      if (!current || current.revision !== revision) throw new ConflictError()

      const title = cleanName(content.title)
      const aliases = unique(content.aliases).filter(
        (alias) => nameKey(alias) !== nameKey(title),
      )
      if (!title) throw new NameError('Title is required.')
      if ([title, ...aliases].some((name) => name.match(reservedCharacters))) {
        throw new NameError('Titles and aliases cannot contain [ ] or |.')
      }
      const taken = takenNames(
        await db.items.where('id').notEqual(id).toArray(),
      )
      const clash = [title, ...aliases].find((name) => taken.has(nameKey(name)))
      if (clash) throw new NameError(`"${clash}" is already used.`)

      const item: Item = {
        ...current,
        title,
        aliases,
        tags: unique(content.tags),
        data: { body: content.body },
        revision: revision + 1,
        updatedAt: Date.now(),
      }
      await db.items.put(item)
      return item
    })
  }

  return {
    add,
    save,
    get: (id: string) => db.items.get(id),
    list: () => db.items.toArray(),
    remove: (id: string) => db.items.delete(id),
    addAll: (contents: Partial<ItemContent>[]) =>
      db.transaction('rw', db.items, async () => {
        const items: Item[] = []
        for (const content of contents) items.push(await add(content))
        return items
      }),
  }
}

export type Library = ReturnType<typeof createLibrary>
