import type { Item } from './db'
import { ConflictError, NameError, type Library } from './library'
import { formatList, splitList } from './names'

export interface Draft {
  title: string
  aliases: string
  tags: string
  body: string
}

export type SaveState =
  | { kind: 'saved' | 'dirty' | 'saving' | 'conflict' }
  | { kind: 'name' | 'error'; message: string }

function toDraft(item: Item): Draft {
  return {
    title: item.title,
    aliases: formatList(item.aliases),
    tags: formatList(item.tags),
    body: item.data.body,
  }
}

/** Autosaves the edits to one item, without overwriting changes made elsewhere. */
export class EditorSession {
  draft: Draft
  state: SaveState = { kind: 'saved' }
  private stored: Item
  private dirty = false
  private saving = false
  private discarded = false
  /** Backup of conflicting edits, until the conflict is resolved. */
  private copy: Item | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private queue = Promise.resolve()

  constructor(
    private library: Library,
    item: Item,
    private onChange: () => void = () => {},
    private delay = 600,
  ) {
    this.stored = item
    this.draft = toDraft(item)
  }

  get unsaved() {
    // A rejected title or alias exists only in the draft.
    return this.dirty || this.saving || this.state.kind === 'name'
  }

  update(patch: Partial<Draft>) {
    this.draft = { ...this.draft, ...patch }
    this.dirty = true
    clearTimeout(this.timer)
    if (this.state.kind === 'conflict') return this.onChange()
    this.setState({ kind: 'dirty' })
    this.timer = setTimeout(() => void this.flush(), this.delay)
  }

  flush(): Promise<void> {
    clearTimeout(this.timer)
    return this.enqueue(() => this.save())
  }

  /** Saves before the page may go away, keeping conflicting edits as a copy. */
  preserve(): Promise<void> {
    void this.flush()
    return this.enqueue(() => this.saveCopy())
  }

  /** Picks up a newer stored version, unless there are local edits. */
  sync(item: Item) {
    if (this.unsaved || item.revision <= this.stored.revision) return
    this.reload(item)
  }

  reload(item: Item) {
    clearTimeout(this.timer)
    this.stored = item
    this.draft = toDraft(item)
    this.dirty = false
    this.setState({ kind: 'saved' })
    void this.enqueue(() => this.removeCopy())
  }

  async overwrite() {
    const latest = await this.library.get(this.stored.id)
    if (!latest) return
    this.stored = latest
    this.dirty = true
    this.state = { kind: 'dirty' }
    await this.flush()
    if (!this.dirty) await this.enqueue(() => this.removeCopy())
  }

  /** Deletes the document. If that fails, editing and autosave carry on. */
  async remove() {
    clearTimeout(this.timer)
    this.discarded = true
    try {
      await this.queue
      await this.library.remove(this.stored.id)
    } catch (error) {
      this.discarded = false
      void this.flush()
      throw error
    }
  }

  /** Saves on leaving. */
  async close() {
    if (!this.discarded) await this.preserve()
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const result = this.queue.then(task)
    this.queue = result.catch(() => {})
    return result
  }

  private async saveCopy() {
    if (this.discarded || this.state.kind !== 'conflict') return
    const { title, aliases, tags, body } = this.draft
    const content = { tags: splitList(tags), body }
    if (this.copy) {
      try {
        this.copy = await this.library.save(this.copy.id, this.copy.revision, {
          ...content,
          title: this.copy.title,
          aliases: this.copy.aliases,
        })
        return
      } catch (error) {
        if (!(error instanceof ConflictError)) throw error
      }
    }
    this.copy = await this.library.add({
      ...content,
      title: `${title} (conflicted copy)`,
      aliases: splitList(aliases),
    })
  }

  private async removeCopy() {
    if (!this.copy) return
    const { id, revision } = this.copy
    this.copy = undefined
    // Leave it alone if someone has edited it since.
    const latest = await this.library.get(id)
    if (latest?.revision === revision) await this.library.remove(id)
  }

  private async save() {
    if (!this.dirty || this.discarded || this.state.kind === 'conflict') return
    const { title, aliases, tags, body } = this.draft
    const content = {
      title,
      aliases: splitList(aliases),
      tags: splitList(tags),
      body,
    }
    this.dirty = false
    this.saving = true
    this.setState({ kind: 'saving' })
    try {
      let nameProblem: string | undefined
      try {
        await this.write(content)
      } catch (error) {
        if (!(error instanceof NameError)) throw error
        // Keep the text safe while the title or an alias is unusable.
        nameProblem = error.message
        await this.write({
          ...content,
          title: this.stored.title,
          aliases: this.stored.aliases,
        })
      }
      this.setState(
        nameProblem
          ? { kind: 'name', message: nameProblem }
          : { kind: this.dirty ? 'dirty' : 'saved' },
      )
    } catch (error) {
      this.dirty = true
      this.setState(
        error instanceof ConflictError
          ? { kind: 'conflict' }
          : { kind: 'error', message: String(error) },
      )
    } finally {
      this.saving = false
    }
  }

  private async write(content: Parameters<Library['save']>[2]) {
    this.stored = await this.library.save(
      this.stored.id,
      this.stored.revision,
      content,
    )
  }

  private setState(state: SaveState) {
    this.state = state
    this.onChange()
  }
}
