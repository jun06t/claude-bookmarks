import { expect, test } from 'claude-code/testing'

import { createTranscript, jumpTo } from '../hooks/jump'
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
