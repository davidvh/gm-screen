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
  /**
   * Never fails on a name clash: numbers the title and drops taken aliases.
   * Replaces `previous` if nobody has changed it since, otherwise adds.
   */
  function put(
    content: Partial<ItemContent>,
    previous?: Item,
  ): Promise<Item> {
    return db.transaction('rw', db.items, async () => {
      const found = previous && (await db.items.get(previous.id))
      const current =
        found && found.revision === previous.revision ? found : undefined
      const taken = takenNames(
        (await db.items.toArray()).filter((item) => item.id !== current?.id),
      )
      const base =
        cleanName((content.title ?? '').replace(reservedCharacters, '')) ||
        'Untitled'
      let title = base
      for (let n = 2; taken.has(nameKey(title)); n++) title = `${base} ${n}`
      taken.add(nameKey(title))

      const now = Date.now()
      const item: Item = {
        id: current?.id ?? crypto.randomUUID(),
        type: 'markdown',
        title,
        aliases: unique(content.aliases ?? []).filter(
          (alias) =>
            !taken.has(nameKey(alias)) && !alias.match(reservedCharacters),
        ),
        tags: unique(content.tags ?? []),
        data: { body: content.body ?? '' },
        schemaVersion: 1,
        revision: (current?.revision ?? 0) + 1,
        createdAt: current?.createdAt ?? now,
        updatedAt: now,
      }
      await db.items.put(item)
      return item
    })
  }

  const add = (content: Partial<ItemContent>) => put(content)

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
    putCopy: (
      content: Partial<ItemContent>,
      previous: Item | undefined,
      originalId: string,
    ) =>
      db.transaction('rw', db.items, async () => {
        const copy = await put(content, previous)
        const original = await db.items.get(originalId)
        return { copy, original }
      }),
    remove: (id: string) => db.items.delete(id),
    removeUnchanged: ({ id, revision }: Item) =>
      db.transaction('rw', db.items, async () => {
        if ((await db.items.get(id))?.revision === revision) {
          await db.items.delete(id)
        }
      }),
    addAll: (contents: Partial<ItemContent>[]) =>
      db.transaction('rw', db.items, async () => {
        const items: Item[] = []
        for (const content of contents) items.push(await add(content))
        return items
      }),
  }
}

export type Library = ReturnType<typeof createLibrary>
