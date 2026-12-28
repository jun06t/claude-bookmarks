import type { EngineInterface } from 'claude-code'

import type { Bookmark } from '../types'
import { squash } from './bookmark'

const MAX_ROWS = 2000
// A resumed conversation is drawn a moment after it is loaded.
const DRAW_TRIES = 20
const DRAW_WAIT_MS = 150

/** The messages drawn this session, so a bookmark can be traced back to the one it came from. */
export const createTranscript = () => {
  const rows = new Map<string, { role: Bookmark['role']; key: string; tool?: string }>()
  const add = (rowId: string, row: { role: Bookmark['role']; key: string; tool?: string }) => {
    rows.delete(rowId)
    rows.set(rowId, row)
    const [oldest] = rows.keys()
    if (rows.size > MAX_ROWS && oldest !== undefined) rows.delete(oldest)
  }

  return {
    clear: () => rows.clear(),

    remember: (rowId: string, role: 'user' | 'assistant', text: string) => add(rowId, { role, key: squash(text) }),

    /** `tool` is absent for a row of several tools. A tool call is only ever looked up by its row, so its text is not kept. */
    rememberTool: (rowId: string, tool: string | undefined) => add(rowId, { role: 'tool', key: '', ...(tool ? { tool } : {}) }),

    /** Whose a drawn row is and, for a tool call, which tool's. */
    sourceOf: (rowId: string): Pick<Bookmark, 'role' | 'tool'> | undefined => {
      const row = rows.get(rowId)
      return row && { role: row.role, ...(row.tool ? { tool: row.tool } : {}) }
    },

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

/** Swaps the conversation for another session's, or says why it cannot. */
export async function resumeSession($: Screen & { session: Pick<EngineInterface['session'], 'load'> }, sessionId: string) {
  const { skip } = await $.session.load({ id: sessionId }).catch((error: unknown) => ({
    // Claude Code puts the mod's name and the call before the reason.
    skip: (error instanceof Error ? error.message : String(error)).replace(/^.*\$\.session\.load: /, ''),
  }))
  if (skip !== undefined) $.ui.toast(`Can't resume that session: ${skip}`)
  return skip === undefined
}

/** Jumps to a message of a conversation that has only just been resumed. */
export async function jumpOnceDrawn(
  $: Screen & { clock: Pick<EngineInterface['clock'], 'sleep'> },
  transcript: Transcript,
  b: Bookmark,
  sessionId: string,
) {
  for (let tries = 0; tries < DRAW_TRIES; tries++) {
    const requestId = transcript.rowOf(b, sessionId)
    const moved = requestId ? await $.ui.scroll({ to: { requestId } }).catch(() => undefined) : undefined
    if (moved && moved.deny === undefined) return
    await $.clock.sleep(DRAW_WAIT_MS)
  }
  await jumpTo($, transcript.rowOf(b, sessionId))
}

const quoted = (text: string) => `'${text.replace(/'/g, "'\\''")}'`

/** What to type in a shell to return to a session of another project. */
export const resumeCommand = (cwd: string, sessionId: string) => `cd ${quoted(cwd)} && claude --resume ${quoted(sessionId)}`
