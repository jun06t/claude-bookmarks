import { expect, test } from 'claude-code/testing'

import { createTranscript, jumpOnceDrawn, jumpTo, resumeSession } from '../hooks/jump'
import { bookmark, SESSION } from './host'

// The kit draws no transcript to scroll, so the two calls a jump makes are recorded here instead.
const createScreen = (deny?: string) => {
  const targets: unknown[] = []
  const toasts: string[] = []
  const ui = {
    scroll: async ({ to }: { to: unknown }) => {
      targets.push(to)
      return deny ? { deny } : {}
    },
    toast: (text = '') => void toasts.push(text),
  }
  return { ui, targets, toasts }
}

test('goes to the message the passage was highlighted in', async () => {
  const screen = createScreen()
  await jumpTo(screen, createTranscript().rowOf(bookmark('a', { rowId: 'reply-1' }), SESSION))
  expect(screen.targets).toEqual([{ requestId: 'reply-1' }])
  expect(screen.toasts).toEqual([])
})

test('without a recorded row, goes to the one drawn message with the same text and author', async () => {
  const transcript = createTranscript()
  transcript.remember('ask-1', 'user', 'Use stable keys')
  transcript.remember('reply-7', 'assistant', 'Use **stable** keys')
  transcript.remember('reply-8', 'assistant', 'Something else')
  const screen = createScreen()
  await jumpTo(screen, transcript.rowOf(bookmark('a', { text: 'Use stable keys' }), SESSION))
  expect(screen.targets).toEqual([{ requestId: 'reply-7' }])
})

test('goes nowhere when two messages match, or the bookmark is from another session', async () => {
  const transcript = createTranscript()
  transcript.remember('reply-1', 'assistant', 'Done.')
  transcript.remember('reply-2', 'assistant', 'Done.')
  transcript.remember('reply-3', 'assistant', 'Unique')
  const screen = createScreen()
  await jumpTo(screen, transcript.rowOf(bookmark('a', { text: 'Done.' }), SESSION))
  await jumpTo(screen, transcript.rowOf(bookmark('b', { text: 'Unique', sessionId: 'session-0' }), SESSION))
  expect(screen.targets).toEqual([])
  expect(screen.toasts).toHaveLength(2)
})

test('passes on why Claude Code would not move', async () => {
  const screen = createScreen('no such row')
  await jumpTo(screen, createTranscript().rowOf(bookmark('a', { rowId: 'gone' }), SESSION))
  expect(screen.toasts).toEqual(["Can't jump to that message: no such row"])
})

test('after resuming, waits for the message to be drawn', async () => {
  const transcript = createTranscript()
  const screen = createScreen()
  let waits = 0
  const sleep = async () => {
    waits += 1
    if (waits === 2) transcript.remember('reply-9', 'assistant', 'Drawn late')
  }
  await jumpOnceDrawn({ ...screen, clock: { sleep } }, transcript, bookmark('a', { text: 'Drawn late' }), SESSION)
  expect(waits).toBe(2)
  expect(screen.targets).toEqual([{ requestId: 'reply-9' }])
  expect(screen.toasts).toEqual([])
})

test('after resuming, gives up on a message that never appears and says so', async () => {
  const screen = createScreen('no such row')
  await jumpOnceDrawn({ ...screen, clock: { sleep: async () => undefined } }, createTranscript(), bookmark('a', { rowId: 'gone' }), SESSION)
  expect(screen.toasts).toEqual(["Can't jump to that message: no such row"])
})

test('resuming reports whether the conversation was swapped', async () => {
  const screen = createScreen()
  const loading = (load: () => Promise<{ id: string } | { skip: string }>) => ({ ...screen, session: { load } })
  expect(await resumeSession(loading(async () => ({ id: 'session-0' })), 'session-0')).toBe(true)
  expect(await resumeSession(loading(async () => ({ skip: 'on hold' })), 'session-0')).toBe(false)
  expect(await resumeSession(loading(async () => Promise.reject(new Error('bookmarks: $.session.load: a turn is running'))), 'session-0')).toBe(false)
  expect(screen.toasts).toEqual(["Can't resume that session: on hold", "Can't resume that session: a turn is running"])
})
