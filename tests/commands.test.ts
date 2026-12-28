import { describe, expect, test } from 'claude-code/testing'

import { bookmark, createHost, mountPane, mountPreview, runCommand, startSession } from './host'

const MESSAGES = [
  { role: 'user', text: 'Why does the cookie expire?' },
  { role: 'assistant', text: 'The middleware refreshes tokens hourly.' },
  { role: 'user', text: 'And the second call?' },
  { role: 'assistant', text: 'It reuses the first token.' },
  { role: 'user', text: '<command-name>/bm</command-name>' },
] as const

test('registers its commands when a session starts', async ($, on) => {
  const host = createHost(on)
  await startSession($)
  expect([...host.commands].sort()).toEqual(['bm', 'bm-group', 'bm-tag', 'bookmarks'])
})

describe('/bm', () => {
  const cases = [
    { args: '', role: 'assistant', text: 'It reuses the first token.', note: '' },
    { args: 'me', role: 'user', text: 'And the second call?', note: '' },
    { args: 'MIDDLEWARE', role: 'assistant', text: 'The middleware refreshes tokens hourly.', note: '' },
    { args: 'cookie -- #gotcha check this', role: 'user', text: 'Why does the cookie expire?', note: '#gotcha check this' },
    { args: '-- use foo -- not bar', role: 'assistant', text: 'It reuses the first token.', note: 'use foo -- not bar' },
    { args: '-- #todo', role: 'assistant', text: 'It reuses the first token.', note: '#todo' },
  ]
  for (const { args, ...expected } of cases) {
    test(`"/bm ${args}" saves "${expected.text}"`, async ($, on) => {
      const host = createHost(on, { messages: MESSAGES })
      await startSession($)
      await runCommand($, 'bm', args)
      expect(host.saved()).toMatchObject([expected])
      expect(host.openedPanes).toEqual(['bookmarks'])
    })
  }

  test('saves the highlighted passage and takes its preview down', async ($, on) => {
    const host = createHost(on, { messages: MESSAGES })
    await startSession($)
    const preview = await mountPreview($)
    host.highlight = { text: 'refreshes tokens', requestId: 'reply-1' }
    await host.clock.advance(400)
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeDefined()

    await runCommand($, 'bm')
    await host.clock.advance(400)
    expect(host.saved()).toMatchObject([{ role: 'assistant', text: 'refreshes tokens', rowId: 'reply-1' }])
    expect(await preview.find({ key: 'bookmark-save-selection' })).toBeUndefined()
  })

  test("saves Claude's last reply where the selection cannot be read", async ($, on) => {
    const host = createHost(on, { messages: MESSAGES })
    host.isSelectionUnavailable = true
    await startSession($)
    await runCommand($, 'bm')
    expect(host.saved()).toMatchObject([{ role: 'assistant', text: 'It reuses the first token.' }])
  })

  test('says so when nothing matches', async ($, on) => {
    const host = createHost(on, { messages: MESSAGES })
    await startSession($)
    const answer = await runCommand($, 'bm', 'kubernetes')
    expect(answer.text).toBe('No message found matching "kubernetes".')
    expect(host.saved()).toEqual([])
  })
})

test('/bookmarks opens the pane', async ($, on) => {
  const host = createHost(on)
  await startSession($)
  await runCommand($, 'bookmarks')
  expect(host.openedPanes).toEqual(['bookmarks'])
})

test('/bm-tag tags the newest bookmark, once per tag', async ($, on) => {
  const host = createHost(on, { stored: [bookmark('old'), bookmark('new', { note: 'why #gotcha' })] })
  await startSession($)
  await runCommand($, 'bm-tag', 'gotcha #Decision')
  expect(host.saved().map(b => b.note)).toEqual(['', 'why #gotcha #decision'])
})

test('/bm-group moves the newest bookmark in and out of a group', async ($, on) => {
  const host = createHost(on, { stored: [bookmark('old'), bookmark('new')] })
  await startSession($)
  await runCommand($, 'bm-group', 'Auth  refactor')
  expect(host.saved().map(b => b.group)).toEqual([undefined, 'Auth refactor'])
  await runCommand($, 'bm-group')
  expect(host.saved().map(b => b.group)).toEqual([undefined, undefined])
})

test('All lists bookmarks from an earlier session, newest first, and kept when one is added', async ($, on) => {
  // As 0.5.0 wrote them, the oldest from before colors and rows were recorded.
  const legacy = { id: 'legacy', role: 'user', text: 'An old question', note: '', cwd: '/work/other', savedAt: 1 } as const
  const host = createHost(on, { stored: [legacy, bookmark('recent', { group: 'Auth' })], messages: MESSAGES })
  await startSession($)

  const pane = await mountPane($)
  await pane.press({ key: 'tab-all' })
  const texts = (await pane.findAll({ type: 'Button', text: /An old question|Text of recent/ })).map(b => b.text)
  expect(texts).toEqual(['Text of recent', 'An old question'])

  await runCommand($, 'bm')
  expect(host.saved()).toHaveLength(3)
  expect(host.saved()[0]).toEqual(legacy)
})
