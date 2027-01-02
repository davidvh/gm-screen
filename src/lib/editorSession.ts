import type { Item } from './db'
import { ConflictError, NameError, type Library } from './library'
import {
  cleanName,
  formatList,
  nameKey,
  reservedCharacters,
  splitList,
} from './names'

export interface Draft {
  title: string
  aliases: string
  tags: string
  body: string
}

export type SaveState =
  | { kind: 'saved' | 'dirty' | 'saving' | 'conflict' }
  | { kind: 'name' | 'error'; message: string }

/** `partial`: the text is copied, but not every title or alias could be. */
export type Backup = 'pending' | 'saved' | 'partial' | 'failed'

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
  private attempt: { draft: Draft; result: Backup } | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private queue = Promise.resolve()
  onChange: () => void = () => {}

  constructor(
    private library: Library,
    item: Item,
    private delay = 600,
  ) {
    this.stored = item
    this.draft = toDraft(item)
  }

  get id() {
    return this.stored.id
  }

  get item() {
    return this.stored
  }

  /** How well the current draft is backed up, while it conflicts. */
  get backup(): Backup {
    return this.attempt?.draft === this.draft ? this.attempt.result : 'pending'
  }

  get unsaved() {
    // A rejected title or alias exists only in the draft.
    return this.dirty || this.saving || this.state.kind === 'name'
  }

  /** Whether dropping this session would lose text. */
  get needsKeeping() {
    if (this.discarded) return false
    if (this.state.kind === 'conflict') {
      return this.dirty && this.backup !== 'saved'
    }
    return this.unsaved
  }

  update(patch: Partial<Draft>) {
    this.draft = { ...this.draft, ...patch }
    this.dirty = true
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), this.delay)
    if (this.state.kind === 'conflict') this.onChange()
    else this.setState({ kind: 'dirty' })
  }

  /** Saves the draft, or backs it up as a copy if it conflicts. */
  flush(): Promise<void> {
    clearTimeout(this.timer)
    return this.enqueue(async () => {
      // A rejected name may have been freed since, so try it again.
      if (this.state.kind === 'name') this.dirty = true
      await this.save()
      await this.saveCopy()
    })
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
    if (!this.discarded) await this.flush()
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const result = this.queue.then(task)
    this.queue = result.catch(() => {})
    return result
  }

  private async saveCopy() {
    const draft = this.draft
    if (this.discarded || this.state.kind !== 'conflict') return
    if (this.backup === 'saved') return
    let result: Backup
    try {
      result = await this.writeCopy(draft)
    } catch {
      result = 'failed'
    }
    this.attempt = { draft, result }
    this.onChange()
  }

  private async writeCopy(draft: Draft): Promise<Backup> {
    const title = cleanName(draft.title)
    const aliases = splitList(draft.aliases)
    const { copy, original } = await this.library.putCopy(
      {
        title: `${title} (conflicted copy)`,
        aliases,
        tags: splitList(draft.tags),
        body: draft.body,
      },
      this.copy,
      this.stored.id,
    )
    this.copy = copy
    // Names the original document already holds are not lost.
    const held = new Set(
      [
        ...this.copy.aliases,
        ...(original ? [original.title, ...original.aliases] : []),
      ].map(nameKey),
    )
    return title.match(reservedCharacters) ||
      aliases.some((alias) => !held.has(nameKey(alias)))
      ? 'partial'
      : 'saved'
  }

  private async removeCopy() {
    if (!this.copy) return
    const copy = this.copy
    this.copy = undefined
    this.attempt = undefined
    // A copy that cannot be removed is only a harmless duplicate.
    await this.library.removeUnchanged(copy).catch(() => {})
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
