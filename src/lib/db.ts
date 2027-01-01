import Dexie, { type EntityTable } from 'dexie'

export interface Item {
  id: string
  type: 'markdown'
  title: string
  aliases: string[]
  tags: string[]
  data: { body: string }
  schemaVersion: 1
  revision: number
  createdAt: number
  updatedAt: number
}

export type Database = Dexie & { items: EntityTable<Item, 'id'> }

// The name is prefixed because all github.io project sites share one origin.
export function openDatabase(name = 'gm-screen'): Database {
  const db = new Dexie(name) as Database
  db.version(1).stores({ items: 'id, type, updatedAt' })
  return db
}
