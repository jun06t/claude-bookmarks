import { describe, expect, test } from 'claude-code/testing'

import { bookmark, createHost, mountPane, mountReply, runCommand, startSession } from './host'

const MESSAGES = [{ role: 'assistant', text: 'Saved here' }] as const

describe('with another session open on the same bookmarks', () => {
  test('saving keeps what the other session saved, and shows it', async ($, on) => {
    const host = createHost(on, { stored: [bookmark('a')], messages: MESSAGES })
    await startSession($)
    host.changeElsewhere(all => [...all, bookmark('b')])
    await runCommand($, 'bm')
    expect(host.saved().map(b => b.text)).toEqual(['Text of a', 'Text of b', 'Saved here'])
    const pane = await mountPane($)
    expect(await pane.find({ key: 'jump-b-0' })).toBeDefined()
  })

  test('saving at the same moment keeps both', async ($, on) => {
    const host = createHost(on, { messages: MESSAGES })
    await startSession($)
    host.beforeNextWrite = () => host.changeElsewhere(all => [...all, bookmark('b')])
    await runCommand($, 'bm')
    expect(host.saved().map(b => b.text)).toEqual(['Text of b', 'Saved here'])
  })

  test('removing, tagging and grouping touch only their own card', async ($, on) => {
    const host = createHost(on, { stored: [bookmark('a'), bookmark('b')] })
    await startSession($)
    host.changeElsewhere(all => [...all.map(b => ({ ...b, note: '#theirs' })), bookmark('c')])
    await runCommand($, 'bm-tag', 'theirs ours')
    await runCommand($, 'bm-group', 'G')
    const pane = await mountPane($)
    await pane.press({ key: 'remove-a' })
    expect(host.saved().map(({ id, note, group }) => ({ id, note, group }))).toEqual([
      { id: 'b', note: '#theirs #ours', group: undefined },
      { id: 'c', note: '', group: 'G' },
    ])
  })

  test('a bookmark the other session removed does not come back', async ($, on) => {
    const host = createHost(on, { stored: [bookmark('a'), bookmark('b')] })
    await startSession($)
    host.changeElsewhere(all => all.filter(b => b.id !== 'a'))
    await runCommand($, 'bm-group', 'G')
    expect(host.saved().map(b => b.id)).toEqual(['b'])
  })

  test('a command says so when its bookmark was removed there', async ($, on) => {
    const host = createHost(on, { stored: [bookmark('a')] })
    await startSession($)
    host.changeElsewhere(() => [])
    expect((await runCommand($, 'bm-tag', 'x')).text).toBe('That bookmark was removed in another session.')
    expect((await runCommand($, 'bm-tag', 'x')).text).toBe('No bookmarks in this session to tag yet.')
  })

  test('/bm-group says so too', async ($, on) => {
    const host = createHost(on, { stored: [bookmark('a')] })
    await startSession($)
    host.changeElsewhere(() => [])
    expect((await runCommand($, 'bm-group', 'G')).text).toBe('That bookmark was removed in another session.')
  })

  test('a filled star removes only the bookmark it stood for', async ($, on) => {
    const text = 'Keys must be stable'
    const host = createHost(on, { stored: [bookmark('a', { text })] })
    await startSession($)
    const reply = await mountReply($, 'reply-1', text)
    host.changeElsewhere(all => [...all, bookmark('b', { text, note: 'theirs' })])
    await reply.press({ key: 'star-reply-1' })
    expect(host.saved().map(b => b.id)).toEqual(['b'])
  })
})

test('two changes at once in one session both land and both show', async ($, on) => {
  const host = createHost(on, { stored: [bookmark('a'), bookmark('b'), bookmark('c')] })
  await startSession($)
  const pane = await mountPane($)
  await Promise.all([pane.press({ key: 'remove-a' }), pane.press({ key: 'remove-c' })])
  expect(host.saved().map(b => b.id)).toEqual(['b'])
  expect((await pane.findAll({ key: 'jump-b-0' })).length).toBe(1)
  expect(await pane.find({ key: 'jump-a-0' })).toBeUndefined()
  expect(await pane.find({ key: 'jump-c-0' })).toBeUndefined()
})

test('the pane keeps the latest list when an earlier save is answered last', async ($, on) => {
  const host = createHost(on, { stored: [bookmark('a'), bookmark('b'), bookmark('c')] })
  await startSession($)
  const pane = await mountPane($)
  let answer = () => {}
  host.holdNextAnswer = new Promise(resolve => (answer = resolve))
  const first = pane.press({ key: 'remove-a' })
  await host.clock.settle()
  await pane.press({ key: 'remove-c' })
  answer()
  await first
  expect(host.saved().map(b => b.id)).toEqual(['b'])
  expect(await pane.find({ key: 'jump-c-0' })).toBeUndefined()
})

test('a group that could not be saved says so and leaves the name field open', async ($, on) => {
  const host = createHost(on, { stored: [bookmark('a')] })
  await startSession($)
  const pane = await mountPane($)
  await pane.press({ key: 'menu-a' })
  await pane.press({ key: 'regroup-a' })
  host.isStoreBroken = true
  await pane.input({ key: 'edit-a-name', text: 'Caching' }).catch(() => undefined)
  expect(host.toasts).toEqual(['Could not save your bookmarks'])
  expect(await pane.find({ key: 'edit-a-name' })).toBeDefined()
})

test('saving one group leaves the editor of another card open', async ($, on) => {
  const host = createHost(on, { stored: [bookmark('a'), bookmark('b')] })
  await startSession($)
  const pane = await mountPane($)
  await pane.press({ key: 'menu-a' })
  await pane.press({ key: 'regroup-a' })
  let answer = () => {}
  host.holdNextAnswer = new Promise(resolve => (answer = resolve))
  const saving = pane.input({ key: 'edit-a-name', text: 'Caching' })
  await host.clock.settle()
  await pane.press({ key: 'menu-b' })
  await pane.press({ key: 'regroup-b' })
  answer()
  await saving
  expect(host.saved()[0]?.group).toBe('Caching')
  expect(await pane.find({ key: 'edit-b-cancel' })).toBeDefined()
})

test('a field this version does not know stays in the file when its card changes', async ($, on) => {
  const pinned = { ...bookmark('a'), pinned: true }
  const host = createHost(on, { stored: [pinned] })
  await startSession($)
  await runCommand($, 'bm-tag', 'x')
  expect(host.saved()).toEqual([{ ...pinned, note: '#x' }])
})
