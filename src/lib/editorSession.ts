import type { Item } from './db'
import { ConflictError, NameError, type Library } from './library'
import { splitList } from './names'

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
    aliases: item.aliases.join(', '),
    tags: item.tags.join(', '),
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
    return this.dirty || this.saving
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
    this.queue = this.queue.then(() => this.save())
    return this.queue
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
  }

  async overwrite() {
    const latest = await this.library.get(this.stored.id)
    if (!latest) return
    this.stored = latest
    this.dirty = true
    this.state = { kind: 'dirty' }
    await this.flush()
  }

  discard() {
    clearTimeout(this.timer)
    this.discarded = true
  }

  /** Saves on leaving. Edits that conflict are kept as a separate copy. */
  async close() {
    if (this.discarded) return
    await this.flush()
    if (this.state.kind !== 'conflict' || !this.dirty) return
    const { title, aliases, tags, body } = this.draft
    await this.library.add({
      title: `${title} (conflicted copy)`,
      aliases: splitList(aliases),
      tags: splitList(tags),
      body,
    })
    this.dirty = false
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
