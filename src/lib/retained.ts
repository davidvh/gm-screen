import { get, writable } from 'svelte/store'
import type { EditorSession } from './editorSession'

interface Retained {
  session: EditorSession
  failed: boolean
}

/** Sessions whose editor has closed but whose text is not yet safe. */
export const retained = writable<Retained[]>([])

function put(session: EditorSession, failed: boolean) {
  retained.update((all) => [
    ...all.filter((entry) => entry.session.id !== session.id),
    { session, failed },
  ])
}

function holds(session: EditorSession) {
  return get(retained).some((entry) => entry.session === session)
}

/** Hands a retained session back to an editor. */
export function reclaim(id: string): EditorSession | undefined {
  const session = get(retained).find((e) => e.session.id === id)?.session
  if (session) {
    retained.update((all) => all.filter((e) => e.session !== session))
  }
  return session
}

async function settle(session: EditorSession, save: () => Promise<void>) {
  await save().catch(() => {})
  // An editor may have reclaimed it while we were saving.
  if (!holds(session)) return
  if (session.needsKeeping) put(session, true)
  else reclaim(session.id)
}

export function retire(session: EditorSession) {
  session.onChange = () => {}
  put(session, false)
  return settle(session, () => session.close())
}

export function retry(session: EditorSession) {
  return settle(session, () => session.flush())
}
