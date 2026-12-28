import { describe, expect, test } from 'claude-code/testing'

import { createSelectionPreview } from '../hooks/selection'
import { createHost, mountPane, mountPreview, mountReply, runCommand, startSession } from './host'

const REPLY = 'Keep the key stable. The cache misses because both keys include the request time. Drop it.'
const PASSAGE = 'both keys include the request time'
const POLL_MS = 400
// A passage is put on show once two looks in a row find it.
const SETTLE_MS = 2 * POLL_MS

describe('selecting a passage', () => {
  test('shows a preview that outlives the highlight, and saves exactly that passage', async ($, on) => {
    const host = createHost(on, { messages: [{ role: 'assistant', text: REPLY }] })
    await startSession($)
    const preview = await mountPreview($)
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()

    host.highlight = { text: `  ${PASSAGE}\n`, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    expect((await preview.find({ type: 'Text', text: /^Selection/ }))?.text).toBe(`Selection · ${PASSAGE}`)

    host.highlight = undefined
    await host.clock.advance(SETTLE_MS)
    expect((await preview.find({ type: 'Text', text: /^Selection/ }))?.text).toBe(`Selection · ${PASSAGE}`)

    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.saved()).toHaveLength(1)
    expect(host.saved()[0]).toMatchObject({ role: 'assistant', text: PASSAGE, rowId: 'reply-1', note: '' })
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()
  })

  test('Save opens the list; Cancel and a failed save do not', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)
    host.highlight = { text: 'not this', requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    await preview.press({ key: 'bookmark-dismiss-selection' })
    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    host.isStoreBroken = true
    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.openedPanes).toEqual([])
    host.isStoreBroken = false
    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.openedPanes).toEqual(['bookmarks'])
  })

  test('saves the whole passage when the preview had to shorten it', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)
    const long = 'word '.repeat(60).trim()

    host.highlight = { text: long, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    expect((await preview.find({ type: 'Text', text: /^Selection/ }))?.text).toEndWith('…')

    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.saved().map(b => b.text)).toEqual([long])
  })

  test('waits until the highlight stops changing, so it does not appear under a drag', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)
    const isShown = async () => (await preview.find({ key: 'bookmark-save-selection' })) !== undefined

    for (const text of ['both', 'both keys', 'both keys include', PASSAGE]) {
      host.highlight = { text, requestId: 'reply-1' }
      await host.clock.advance(POLL_MS)
      expect(await isShown()).toBe(false)
    }
    await host.clock.advance(POLL_MS)
    expect((await preview.find({ type: 'Text', text: /^Selection/ }))?.text).toBe(`Selection · ${PASSAGE}`)
  })

  test('a cancelled passage dragged over again at once is shown again', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)
    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    await preview.press({ key: 'bookmark-dismiss-selection' })
    host.highlight = { text: 'both keys', requestId: 'reply-1' }
    await host.clock.advance(POLL_MS)
    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeDefined()
  })

  test('text selected outside the conversation, as in the list, is not offered', async ($, on) => {
    const host = createHost(on, { messages: [{ role: 'assistant', text: REPLY }] })
    await startSession($)
    const preview = await mountPreview($)
    // Claude Code names no row for it.
    host.highlight = { text: PASSAGE }
    await host.clock.advance(SETTLE_MS)
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()
    await runCommand($, 'bm')
    expect(host.saved().map(b => b.text)).toEqual([PASSAGE])
  })

  test('a cancelled passage does not come back after its message was out of sight', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)
    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    await preview.press({ key: 'bookmark-dismiss-selection' })
    // Scrolled far away, the same selection is reported without its row.
    host.highlight = { text: PASSAGE }
    await host.clock.advance(SETTLE_MS)
    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()
  })

  test('follows the newest highlight', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)

    host.highlight = { text: 'first passage', requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    host.highlight = { text: 'second passage', requestId: 'reply-2' }
    await host.clock.advance(SETTLE_MS)
    expect((await preview.find({ type: 'Text', text: /^Selection/ }))?.text).toBe('Selection · second passage')

    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.saved()).toMatchObject([{ text: 'second passage', rowId: 'reply-2' }])
  })

  test('credits a passage from your own message to you', async ($, on) => {
    const host = createHost(on, { messages: [{ role: 'user', text: 'Why does the second call miss?' }] })
    await startSession($)
    const preview = await mountPreview($)

    host.highlight = { text: 'second call miss', requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.saved()).toMatchObject([{ role: 'user', text: 'second call miss' }])
  })

  test('credits the message it was selected in, even when a later one quotes it', async ($, on) => {
    const host = createHost(on, { messages: [{ role: 'assistant', text: REPLY }, { role: 'user', text: `You said: ${PASSAGE}` }] })
    await startSession($)
    await mountReply($, 'reply-1', REPLY)
    const preview = await mountPreview($)
    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.saved()).toMatchObject([{ role: 'assistant', rowId: 'reply-1' }])
  })

  test('credits a passage from a tool call to that tool', async ($, on) => {
    const host = createHost(on, { messages: [{ role: 'assistant', text: REPLY }] })
    await startSession($)
    await $.ui.mount({
      plugin: 'bookmarks',
      surface: 'terminal',
      component: 'ToolUse',
      requestId: 'tool-1',
      props: {
        tool_use_id: 'tool-1',
        tool: 'Bash',
        input: { command: 'make test' },
        output: { stdout: '3 tests failed', stderr: '' },
        isRunning: false,
        isErrored: false,
        isInterrupted: false,
      },
    })
    host.highlight = { text: '3 tests failed', requestId: 'tool-1' }
    await runCommand($, 'bm')
    expect(host.saved()).toMatchObject([{ role: 'tool', tool: 'Bash', text: '3 tests failed', rowId: 'tool-1' }])
  })

  test('credits a passage from a folded row of calls to their tool', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const call = { tool: 'Bash', input: { command: 'make test' }, isRunning: false, isErrored: false, isInterrupted: false }
    await $.ui.mount({
      plugin: 'bookmarks',
      surface: 'terminal',
      component: 'ToolGroup',
      requestId: 'collapsed-1',
      props: { calls: [{ ...call, tool_use_id: 'tool-1' }, { ...call, tool_use_id: 'tool-2' }], isActive: false, isExpanded: true },
    })
    host.highlight = { text: '3 tests failed', requestId: 'collapsed-1' }
    await runCommand($, 'bm')
    expect(host.saved()).toMatchObject([{ role: 'tool', tool: 'Bash', rowId: 'collapsed-1' }])
  })

  test('Cancel saves nothing, and the same passage can be selected again later', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)

    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    await preview.press({ key: 'bookmark-dismiss-selection' })
    // The host still reports the old highlight: it must not come back by itself.
    await host.clock.advance(SETTLE_MS)
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()
    expect(host.saved()).toEqual([])

    host.highlight = undefined
    await host.clock.advance(SETTLE_MS)
    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeDefined()
  })

  test('a double click on Save makes one bookmark', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)

    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    await Promise.allSettled([
      preview.press({ key: 'bookmark-save-selection' }),
      preview.press({ key: 'bookmark-save-selection' }),
    ])
    await host.clock.advance(SETTLE_MS)
    expect(host.saved()).toHaveLength(1)
  })

  test('a failed save says so and keeps the preview', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)

    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    host.isStoreBroken = true
    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.toasts).toEqual(['Could not save your bookmarks'])
    expect(host.saved()).toEqual([])
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeDefined()

    const pane = await mountPane($)
    expect(await pane.find({ text: /No bookmarks yet/ })).toBeDefined()
    host.isStoreBroken = false
    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.saved().map(b => b.text)).toEqual([PASSAGE])
    expect(await pane.findAll({ key: `remove-${host.saved()[0]?.id}` })).toHaveLength(1)
  })

  test('a failed save does not bring back a passage a newer one replaced', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)
    let answer = () => {}

    host.highlight = { text: 'first passage', requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    host.isStoreBroken = true
    host.holdNextAnswer = new Promise(resolve => (answer = resolve))
    const saving = preview.press({ key: 'bookmark-save-selection' })
    await host.clock.settle()
    host.highlight = { text: 'second passage', requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    await preview.press({ key: 'bookmark-dismiss-selection' })
    answer()
    await saving
    expect(host.toasts).toEqual(['Could not save your bookmarks'])
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()
  })

  test('a passage /bm saved does not come back when Save fails late', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)
    let answer = () => {}

    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    host.isStoreBroken = true
    host.holdNextAnswer = new Promise(resolve => (answer = resolve))
    const saving = preview.press({ key: 'bookmark-save-selection' })
    await host.clock.settle()
    host.isStoreBroken = false
    await runCommand($, 'bm')
    answer()
    await saving
    expect(host.saved().map(b => b.text)).toEqual([PASSAGE])
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()
  })

  test('a save that landed is not reported as failed when the list cannot be redrawn', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)
    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    host.isListStuck = true
    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.saved()).toHaveLength(1)
    expect(host.toasts).toEqual(['⭐ Bookmarked your selection'])
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()
  })

  test('outside fullscreen no preview is drawn', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($, { columns: 140, rows: 50, isFullscreen: false })

    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(SETTLE_MS)
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()
  })
})

test('a preview left from before /clear goes away, and its lingering highlight does not bring it back', async () => {
  const preview = createSelectionPreview()
  const settle = (text: string) => {
    preview.follow({ text, requestId: 'reply-1' })
    return preview.follow({ text, requestId: 'reply-1' })
  }
  expect(settle(PASSAGE)).toBe(true)
  preview.dismiss()
  expect(preview.current()).toBeUndefined()
  expect(settle(PASSAGE)).toBe(false)

  // Nor one swapped away before it was put on show.
  preview.follow({ text: 'just highlighted', requestId: 'reply-1' })
  preview.dismiss()
  expect(settle('just highlighted')).toBe(false)

  // Nor does a save that was under way and then failed.
  settle('another')
  const another = preview.current()
  if (!another) throw new Error('nothing is on show')
  preview.startSaving()
  preview.dismiss()
  preview.restore(another)
  expect(preview.current()).toBeUndefined()
})
