import type { EngineInterface } from 'claude-code'

import type { Bookmark } from '../types'
import { squash } from './bookmark'

const MAX_ROWS = 500

/** The messages drawn this session, so a bookmark can be traced back to the one it came from. */
export const createTranscript = () => {
  const rows = new Map<string, { role: Bookmark['role']; key: string }>()

  return {
    clear: () => rows.clear(),

    remember: (rowId: string, role: Bookmark['role'], text: string) => {
      rows.delete(rowId)
      rows.set(rowId, { role, key: squash(text) })
      const [oldest] = rows.keys()
      if (rows.size > MAX_ROWS && oldest !== undefined) rows.delete(oldest)
    },

    /** Who wrote a drawn message. */
    roleOf: (rowId: string) => rows.get(rowId)?.role,

    // A whole message bookmarked with `/bm` records no row. It can still be found when exactly one drawn message has its text.
    rowOf: (b: Bookmark, sessionId: string) => {
      if (b.rowId !== undefined) return b.rowId
      const key = squash(b.text)
      if (b.sessionId !== sessionId || key === '') return undefined
      const matches = [...rows].filter(([, row]) => row.role === b.role && row.key === key)
      return matches.length === 1 ? matches[0]?.[0] : undefined
    },
  }
}

export type Transcript = ReturnType<typeof createTranscript>

type Screen = { ui: Pick<EngineInterface['ui'], 'scroll' | 'toast'> }

/** Scrolls the conversation to a message, or says why it cannot. */
export async function jumpTo($: Screen, requestId: string | undefined) {
  if (!requestId) {
    $.ui.toast("Can't jump: the original message is not available in this session")
    return
  }
  const { deny } = await $.ui.scroll({ to: { requestId } }).catch(() => ({ deny: 'not supported here' }))
  if (deny !== undefined) $.ui.toast(`Can't jump to that message: ${deny}`)
}
