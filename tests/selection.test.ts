import { describe, expect, test } from 'claude-code/testing'

import { createHost, mountPane, mountPreview, runCommand, startSession } from './host'

const REPLY = 'Keep the key stable. The cache misses because both keys include the request time. Drop it.'
const PASSAGE = 'both keys include the request time'
const POLL_MS = 400

describe('selecting a passage', () => {
  test('shows a preview that outlives the highlight, and saves exactly that passage', async ($, on) => {
    const host = createHost(on, { messages: [{ role: 'assistant', text: REPLY }] })
    await startSession($)
    const preview = await mountPreview($)
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()

    host.highlight = { text: `  ${PASSAGE}\n`, requestId: 'reply-1' }
    await host.clock.advance(POLL_MS)
    expect((await preview.find({ type: 'Text', text: /^Selection/ }))?.text).toBe(`Selection · ${PASSAGE}`)

    host.highlight = undefined
    await host.clock.advance(POLL_MS)
    expect((await preview.find({ type: 'Text', text: /^Selection/ }))?.text).toBe(`Selection · ${PASSAGE}`)

    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.saved()).toHaveLength(1)
    expect(host.saved()[0]).toMatchObject({ role: 'assistant', text: PASSAGE, rowId: 'reply-1', note: '' })
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()
  })

  test('saves the whole passage when the preview had to shorten it', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)
    const long = 'word '.repeat(60).trim()

    host.highlight = { text: long, requestId: 'reply-1' }
    await host.clock.advance(POLL_MS)
    expect((await preview.find({ type: 'Text', text: /^Selection/ }))?.text).toEndWith('…')

    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.saved().map(b => b.text)).toEqual([long])
  })

  test('follows the newest highlight', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)

    host.highlight = { text: 'first passage', requestId: 'reply-1' }
    await host.clock.advance(POLL_MS)
    host.highlight = { text: 'second passage', requestId: 'reply-2' }
    await host.clock.advance(POLL_MS)
    expect((await preview.find({ type: 'Text', text: /^Selection/ }))?.text).toBe('Selection · second passage')

    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.saved()).toMatchObject([{ text: 'second passage', rowId: 'reply-2' }])
  })

  test('credits a passage from your own message to you', async ($, on) => {
    const host = createHost(on, { messages: [{ role: 'user', text: 'Why does the second call miss?' }] })
    await startSession($)
    const preview = await mountPreview($)

    host.highlight = { text: 'second call miss' }
    await host.clock.advance(POLL_MS)
    await preview.press({ key: 'bookmark-save-selection' })
    expect(host.saved()).toMatchObject([{ role: 'user', text: 'second call miss' }])
  })

  test('Cancel saves nothing, and the same passage can be selected again later', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)

    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(POLL_MS)
    await preview.press({ key: 'bookmark-dismiss-selection' })
    // The host still reports the old highlight: it must not come back by itself.
    await host.clock.advance(POLL_MS)
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()
    expect(host.saved()).toEqual([])

    host.highlight = undefined
    await host.clock.advance(POLL_MS)
    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(POLL_MS)
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeDefined()
  })

  test('a double click on Save makes one bookmark', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)

    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(POLL_MS)
    await Promise.allSettled([
      preview.press({ key: 'bookmark-save-selection' }),
      preview.press({ key: 'bookmark-save-selection' }),
    ])
    await host.clock.advance(POLL_MS)
    expect(host.saved()).toHaveLength(1)
  })

  test('a failed save says so and keeps the preview', async ($, on) => {
    const host = createHost(on)
    await startSession($)
    const preview = await mountPreview($)

    host.highlight = { text: PASSAGE, requestId: 'reply-1' }
    await host.clock.advance(POLL_MS)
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

    host.highlight = { text: 'first passage' }
    await host.clock.advance(POLL_MS)
    host.isStoreBroken = true
    host.holdNextAnswer = new Promise(resolve => (answer = resolve))
    const saving = preview.press({ key: 'bookmark-save-selection' })
    await host.clock.settle()
    host.highlight = { text: 'second passage' }
    await host.clock.advance(POLL_MS)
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

    host.highlight = { text: PASSAGE }
    await host.clock.advance(POLL_MS)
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
    host.highlight = { text: PASSAGE }
    await host.clock.advance(POLL_MS)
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
    await host.clock.advance(POLL_MS)
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()
  })
})
