import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from './db'
import { EditorSession } from './editorSession'
import { parseMarkdownFile } from './importMarkdown'
import { ConflictError, createLibrary, NameError, type Library } from './library'
import { filterItems } from './search'

let library: Library

beforeEach(() => {
  library = createLibrary(openDatabase(crypto.randomUUID()))
})

const content = { title: 'Goblin', aliases: [], tags: [], body: 'text' }

describe('library', () => {
  it('numbers clashing titles and drops taken aliases on add', async () => {
    await library.add({ title: 'Goblin', aliases: ['Gob'] })
    const second = await library.add({
      title: 'gob',
      aliases: ['GOBLIN', 'Snik'],
    })
    expect(second.title).toBe('gob 2')
    expect(second.aliases).toEqual(['Snik'])
  })

  it('rejects taken or reserved names and stale revisions', async () => {
    await library.add({ title: 'Orc' })
    const item = await library.add(content)
    const save = (title: string, revision = 1) =>
      library.save(item.id, revision, { ...content, title })

    await expect(save(' orc ')).rejects.toThrow(NameError)
    await expect(save('a|b')).rejects.toThrow(NameError)
    await expect(save('  ')).rejects.toThrow(NameError)
    await save('Hobgoblin')
    await expect(save('Bugbear', 1)).rejects.toThrow(ConflictError)
  })
})

describe('EditorSession', () => {
  it('saves the text even when the new title is taken', async () => {
    await library.add({ title: 'Orc' })
    const item = await library.add(content)
    const session = new EditorSession(library, item)

    session.update({ title: 'Orc', body: 'new text' })
    await session.flush()

    expect(session.state.kind).toBe('name')
    expect(await library.get(item.id)).toMatchObject({
      title: 'Goblin',
      data: { body: 'new text' },
    })
  })

  it('keeps conflicting edits as a copy instead of overwriting', async () => {
    const item = await library.add(content)
    const session = new EditorSession(library, item)
    await library.save(item.id, 1, { ...content, body: 'theirs' })

    session.update({ body: 'mine' })
    await session.close()

    const bodies = (await library.list()).map((i) => [i.title, i.data.body])
    expect(bodies.sort()).toEqual([
      ['Goblin (conflicted copy)', 'mine'],
      ['Goblin', 'theirs'],
    ])
  })

  it('can overwrite after a conflict', async () => {
    const item = await library.add(content)
    const session = new EditorSession(library, item)
    await library.save(item.id, 1, { ...content, body: 'theirs' })
    session.update({ body: 'mine' })
    await session.flush()
    expect(session.state.kind).toBe('conflict')

    await session.overwrite()

    expect((await library.get(item.id))?.data.body).toBe('mine')
  })

  it('does not bring back a deleted document', async () => {
    const item = await library.add(content)
    const session = new EditorSession(library, item)
    session.update({ body: 'pending' })
    session.discard()
    await library.remove(item.id)
    await session.close()

    expect(await library.list()).toEqual([])
  })
})

describe('parseMarkdownFile', () => {
  it('reads frontmatter', () => {
    const text = '\uFEFF---\r\ntitle: Vex\r\ntags: [npc]\r\naliases: V, Vee\r\n---\r\n\r\nHi'
    expect(parseMarkdownFile('file.md', text)).toEqual({
      title: 'Vex',
      tags: ['npc'],
      aliases: ['V', ' Vee'],
      body: 'Hi',
    })
  })

  it('keeps the whole text when there is no usable frontmatter', () => {
    const text = '---\nJust: [a rule\n---\nHi'
    expect(parseMarkdownFile('My Notes.md', text)).toMatchObject({
      title: 'My Notes',
      body: text,
    })
  })
})

describe('filterItems', () => {
  it('requires every word and honours the tag', async () => {
    await library.add({ title: 'Vex', tags: ['NPC'], body: 'a sly fence' })
    await library.add({ title: 'Docks', tags: ['place'], body: 'sly' })
    const items = await library.list()

    expect(filterItems(items, 'sly vex').map((i) => i.title)).toEqual(['Vex'])
    expect(filterItems(items, 'sly', 'npc').map((i) => i.title)).toEqual([
      'Vex',
    ])
  })
})
