import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Bookmark } from '../types'
import { colorAt, withGroup } from './bookmark'

// The bookmarks live in `$.store`, one list shared by every session on this machine; `list` is the copy
// this session draws. The store's name, its key and the shape of `Bookmark` are the saved format:
// changing one loses people's bookmarks.

const STORE_KEY = 'list'
const MAX = 500
const MAX_TRIES = 20

const list = atom({ plugin: 'bookmarks', key: 'list' } as const, [])

export function readBookmarks($: EngineInterface) {
  return read($, list)
}

// The store holds only what `save` wrote. Dropping an entry here would delete it at the next save.
const asBookmarks = (stored: unknown) => (Array.isArray(stored) ? (stored as Bookmark[]) : [])

export async function loadBookmarks($: EngineInterface) {
  const stored = asBookmarks(await $.store.get(STORE_KEY))
  await update($, list, () => stored)
}

// Reads are numbered as they return. A write lands only on what its read returned, so of two saves the
// one that read later wrote later, in whatever order the answers to the writes come back.
let reads = 0
let shownRead = 0

/**
 * Applies a change to what is stored now, not to this session's copy, which another session may have
 * outdated. When it cannot be written, nothing changes here or on disk: it says so and rejects.
 * `change` runs again when another write got in between, so it must only compute.
 */
export async function save($: EngineInterface, change: (all: Bookmark[]) => Bookmark[]) {
  try {
    for (let tries = 0; tries < MAX_TRIES; tries++) {
      const { value, version } = await $.store.get(STORE_KEY, { isVersioned: true })
      const read = ++reads
      const next = change(asBookmarks(value)).slice(-MAX)
      const { isSet } = await $.store.set(STORE_KEY, next, { ifVersion: version })
      if (!isSet) continue
      shownRead = Math.max(shownRead, read)
      // Saved is saved: were this to fail, reporting it would invite a second copy. The next save draws it.
      await update($, list, shown => (read === shownRead ? next : shown)).catch(() => undefined)
      return next
    }
    throw new Error('the bookmarks kept changing while being saved')
  } catch (error) {
    $.ui.toast('Could not save your bookmarks')
    throw error
  }
}

/** Every way of bookmarking ends here. */
export async function addBookmark($: EngineInterface, made: Omit<Bookmark, 'id' | 'cwd' | 'root' | 'sessionId' | 'savedAt' | 'color'>) {
  const now = await $.clock.now()
  const bookmark = {
    ...made,
    id: `${now.toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    cwd: await $.session.cwd(),
    root: await $.session.root(),
    sessionId: await $.session.id(),
    savedAt: now,
  }
  await save($, all => [...all, { ...bookmark, color: colorAt(all.length) }])
}

export function changeBookmarks($: EngineInterface, ids: readonly string[], change: (b: Bookmark) => Bookmark) {
  return save($, all => all.map(b => (ids.includes(b.id) ? change(b) : b)))
}

/** Puts bookmarks in a group; '' takes them out of theirs. */
export function moveToGroup($: EngineInterface, ids: readonly string[], group: string) {
  return changeBookmarks($, ids, b => withGroup(b, group))
}
