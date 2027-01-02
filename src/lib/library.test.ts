import 'fake-indexeddb/auto'
import { get } from 'svelte/store'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from './db'
import { EditorSession } from './editorSession'
import { parseMarkdownFile } from './importMarkdown'
import { ConflictError, createLibrary, NameError, type Library } from './library'
import { reclaim, retained, retire } from './retained'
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

  it('keeps one backup of a conflict until it is resolved', async () => {
    const item = await library.add(content)
    const session = new EditorSession(library, item)
    await library.save(item.id, 1, { ...content, body: 'theirs' })
    const bodies = async () =>
      (await library.list()).map((i) => i.data.body).sort()

    session.update({ body: 'mine' })
    await session.flush()
    session.update({ body: 'mine, more' })
    await Promise.all([session.flush(), session.flush()])
    expect(await bodies()).toEqual(['mine, more', 'theirs'])

    await session.overwrite()
    expect(await bodies()).toEqual(['mine, more'])
  })

  it('keeps rejected names when a newer version arrives', async () => {
    await library.add({ title: 'Orc' })
    const item = await library.add(content)
    const session = new EditorSession(library, item)
    session.update({ title: 'Orc' })
    await session.flush()

    session.sync({ ...item, revision: 9 })

    expect(session.unsaved).toBe(true)
    expect(session.draft.title).toBe('Orc')
  })

  it('keeps saving after a failed delete', async () => {
    const item = await library.add(content)
    vi.spyOn(library, 'remove').mockRejectedValueOnce(new Error('disk'))
    const session = new EditorSession(library, item)
    session.update({ body: 'pending' })

    await expect(session.remove()).rejects.toThrow('disk')
    await session.flush()

    expect((await library.get(item.id))?.data.body).toBe('pending')
  })

  it('keeps commas inside an alias or tag', async () => {
    const names = ['Waterdeep, North', 'Bob "Knife" Lee', '"Red"']
    const item = await library.add({ aliases: names, tags: names })
    const session = new EditorSession(library, item)

    session.update({ body: 'edited' })
    await session.flush()

    expect(await library.get(item.id)).toMatchObject({
      aliases: names,
      tags: names,
    })
  })

  it('retains a draft that cannot be saved until a retry works', async () => {
    const item = await library.add(content)
    const save = vi
      .spyOn(library, 'save')
      .mockRejectedValue(new Error('quota'))
    const session = new EditorSession(library, item)
    session.update({ body: 'precious' })

    await retire(session)
    expect(get(retained)).toMatchObject([{ failed: true }])

    save.mockRestore()
    const reclaimed = reclaim(item.id)!
    expect(reclaimed.draft.body).toBe('precious')
    await retire(reclaimed)

    expect(get(retained)).toEqual([])
    expect((await library.get(item.id))?.data.body).toBe('precious')
  })

  it('does not delete a conflicted copy that was edited since', async () => {
    const item = await library.add(content)
    const copy = await library.add({ title: 'Copy' })
    await library.save(copy.id, 1, { ...content, title: 'Copy', body: 'newer' })

    await library.removeUnchanged(copy)
    expect(await library.get(copy.id)).toBeDefined()
    await library.removeUnchanged(item)
    expect(await library.get(item.id)).toBeUndefined()
  })

  it('updates the backup names and flags any it cannot keep', async () => {
    await library.add({ title: 'Orc' })
    const item = await library.add({ ...content, aliases: ['Gob'] })
    const session = new EditorSession(library, item)
    await library.save(item.id, 1, { ...content, body: 'theirs' })

    session.update({ body: 'mine' })
    await session.flush()
    expect(session.backup).toBe('saved')

    session.update({ title: 'Boss', aliases: 'Chief' })
    await session.flush()
    expect(session.needsKeeping).toBe(false)
    expect(
      (await library.list()).find((i) => i.data.body === 'mine'),
    ).toMatchObject({
      title: 'Boss (conflicted copy)',
      aliases: ['Chief'],
    })

    session.update({ aliases: 'Orc' })
    await session.flush()
    expect(session.backup).toBe('partial')
    expect(session.needsKeeping).toBe(true)
  })

  it('retains a draft when an original alias is claimed by another item', async () => {
    const item = await library.add({ ...content, aliases: ['Gob'] })
    const session = new EditorSession(library, item)
    await library.save(item.id, item.revision, { ...content, body: 'theirs' })
    await library.add({ title: 'Other', aliases: ['gob'] })

    session.update({ body: 'mine' })
    await session.flush()

    expect(session.backup).toBe('partial')
    expect(session.needsKeeping).toBe(true)
    expect((await library.list()).find((i) => i.data.body === 'mine')?.aliases)
      .toEqual([])
  })

  it('counts aliases still held by the current original as preserved', async () => {
    const item = await library.add({ ...content, aliases: ['Gob'] })
    const session = new EditorSession(library, item)
    await library.save(item.id, item.revision, {
      ...content,
      aliases: ['GOB'],
      body: 'theirs',
    })

    session.update({ body: 'mine' })
    await session.flush()

    expect(session.backup).toBe('saved')
    expect(session.needsKeeping).toBe(false)
  })

  it('saves a rejected title once it is freed', async () => {
    const orc = await library.add({ title: 'Orc' })
    const item = await library.add(content)
    const session = new EditorSession(library, item)
    session.update({ title: 'Orc' })
    await session.flush()

    await library.remove(orc.id)
    await session.flush()

    expect(session.state.kind).toBe('saved')
    expect((await library.get(item.id))?.title).toBe('Orc')
  })

  it('does not bring back a deleted document', async () => {
    const item = await library.add(content)
    const session = new EditorSession(library, item)
    session.update({ body: 'pending' })
    await session.remove()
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
      aliases: ['V', 'Vee'],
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
