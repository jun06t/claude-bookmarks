import { mock } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { Bookmark } from '../types'

export const CWD = '/work/app'
export const SESSION = 'session-1'
const NOW = 1_800_000_000_000
const VIEWPORT = { columns: 140, rows: 50, isFullscreen: true }

// The kit draws no transcript, so there `$.ui.scroll` to a message always rejects and no stub sees it.
// This toast is the proof that a press got as far as asking; jump.test.ts checks where it asks to go.
export const ASKED_TO_JUMP = "Can't jump to that message: not supported here"

type Highlight = { text: string; requestId?: string }

type World = {
  stored?: readonly Bookmark[]
  messages?: readonly { role: 'user' | 'assistant'; text: string }[]
}

/**
 * Stands in for the parts of Claude Code this mod talks to, all in memory: a test never reads the
 * person's real bookmarks and never reaches a model. `host` holds what a person could observe.
 */
export const createHost = (on: On, { stored, messages = [] }: World = {}) => {
  const store = new Map<string, unknown>(stored ? [['list', stored]] : [])
  // One version for the whole store is enough here: a mod may only compare a version, never read meaning into it.
  let version = 1
  const write = (key: string, value: unknown) => {
    store.set(key, value)
    version += 1
  }
  const host = {
    clock: mock.clock(on, { now: NOW }),
    /** What the person has highlighted; `undefined` once the host forgets it. */
    highlight: undefined as Highlight | undefined,
    /** Set where a surface cannot report a selection. */
    isSelectionUnavailable: false,
    /** Set to make the next saves fail, as a full disk would. */
    isStoreBroken: false,
    /** The session the person is in; `/clear` and `/resume` change it. */
    sessionId: SESSION,
    /** Where the shell is; Claude's `cd` moves it, not the folder the session was started in. */
    cwd: CWD,
    commands: [] as string[],
    toasts: [] as string[],
    prompts: [] as string[],
    copied: [] as string[],
    openedPanes: [] as string[],
    /** Set to make redrawing the list fail, after a save has landed. */
    isListStuck: false,
    /** Runs once, just before this session's next write lands: when another session can slip in. */
    beforeNextWrite: undefined as (() => void) | undefined,
    /** Holds back the answer to this session's next write, which has landed by then. */
    holdNextAnswer: undefined as Promise<void> | undefined,
    /** What another Claude Code session on this machine does to the same bookmarks. */
    changeElsewhere: (change: (all: Bookmark[]) => Bookmark[]) => write('list', change(host.saved())),
    /** The bookmarks on disk, as the next session would read them. */
    saved: () => (store.get('list') ?? []) as Bookmark[],
  }

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: host.cwd }))
  on('session.root', () => ({ value: CWD }))
  on('session.id', () => ({ value: host.sessionId }))
  on('session.messages', () => ({ value: messages.map(m => ({ ...m, toolUses: [] })) }))
  on('command.register', (_, e) => {
    host.commands.push(e.name)
    return { value: { command: e.name } }
  })
  on('store.get', (_, e) => {
    const value = store.get(e.key)
    return e.isVersioned ? { value, version: store.has(e.key) ? version : 0 } : { value }
  })
  on('store.set', async (_, e) => {
    const held = host.holdNextAnswer
    host.holdNextAnswer = undefined
    if (host.isStoreBroken) {
      await held
      return { deny: 'disk full' }
    }
    const slipIn = host.beforeNextWrite
    host.beforeNextWrite = undefined
    slipIn?.()
    if (e.ifVersion === undefined) {
      write(e.key, e.value)
      return { value: undefined }
    }
    const isSet = e.ifVersion === (store.has(e.key) ? version : 0)
    if (isSet) write(e.key, e.value)
    const answer = { value: { isSet, version } }
    await held
    return answer
  })
  on('state.set', (_, e, next) => (host.isListStuck && e.key === 'list' ? { deny: 'stuck' } : next(e)))
  on('prompt.submit', (_, e) => {
    host.prompts.push(e.text)
    return { text: e.text }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('prompt.compose', () => ({ sections: [] }))
  on('ui.selection', () => (host.isSelectionUnavailable ? { deny: 'no selection here' } : { value: host.highlight }))
  on('ui.toast', (_, e) => {
    host.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.open', (_, e) => {
    host.openedPanes.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('ui.copy', (_, e) => {
    host.copied.push(e.text)
    return { value: { isCopied: true } }
  })

  return host
}

export const startSession = ($: Engine) => $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })

export const runCommand = ($: Engine, command: string, args = '') =>
  $.command.run({ command, args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 140 } })

/** The row above the prompt, where the selection preview is drawn. */
export const mountPreview = ($: Engine, viewport = VIEWPORT) =>
  $.ui.mount({
    plugin: 'bookmarks',
    surface: 'terminal',
    component: 'AbovePrompt',
    viewport,
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 10,
      bodyColumns: 140,
      scroll: { offset: 0, bodyRows: 10 },
      view: {},
    },
  })

export const mountPane = ($: Engine) =>
  $.ui.mount({
    plugin: 'bookmarks',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'bookmarks',
    viewport: VIEWPORT,
    props: {
      title: 'Bookmarks',
      isFocused: false,
      bodyColumns: 44,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 40 },
      view: {},
    },
  })

export const mountReply = ($: Engine, requestId: string, text: string) =>
  $.ui.mount({
    plugin: 'bookmarks',
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId,
    viewport: VIEWPORT,
    props: { text, isFirstOfReply: true },
  })

export const bookmark = (id: string, fields: Partial<Bookmark> = {}): Bookmark => ({
  id,
  role: 'assistant',
  text: `Text of ${id}`,
  note: '',
  cwd: CWD,
  sessionId: SESSION,
  savedAt: NOW - 60_000,
  color: 'cyan',
  ...fields,
})
