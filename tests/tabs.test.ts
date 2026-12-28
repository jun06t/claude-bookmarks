import { describe, expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { bookmark, createHost, mountPane, runCommand, SESSION, startSession } from './host'

const OTHER = { sessionId: 'session-0' }

const pins = async ($: Engine) => {
  const { sections } = await $.prompt.compose({
    model: 'claude-test',
    promptModel: 'claude-test',
    surfaces: ['terminal'],
    tools: [],
    outputStyle: null,
    traits: [],
  })
  return sections.map(s => s.text).join('\n')
}

describe('the tabs', () => {
  test('show this session first, and every bookmark under All', async ($, on) => {
    const { sessionId: _, ...unrecorded } = bookmark('old')
    createHost(on, { stored: [unrecorded, bookmark('theirs', OTHER), bookmark('mine')] })
    await startSession($)
    const pane = await mountPane($)
    expect((await pane.find({ key: 'tab-session' }))?.text).toBe('This session 1')
    expect((await pane.find({ key: 'tab-all' }))?.text).toBe('All 3')
    expect(await pane.find({ key: 'jump-mine' })).toBeDefined()
    expect(await pane.find({ key: 'jump-theirs' })).toBeUndefined()
    expect(await pane.find({ key: 'jump-old' })).toBeUndefined()

    await pane.press({ key: 'tab-all' })
    for (const id of ['mine', 'theirs', 'old']) expect(await pane.find({ key: `jump-${id}` })).toBeDefined()
    await pane.press({ key: 'tab-session' })
    expect(await pane.find({ key: 'jump-theirs' })).toBeUndefined()
  })

  test('stay reachable when this session has nothing', async ($, on) => {
    createHost(on, { stored: [bookmark('theirs', OTHER)] })
    await startSession($)
    const pane = await mountPane($)
    await pane.press({ key: 'tab-all' })
    expect(await pane.find({ key: 'jump-theirs' })).toBeDefined()
  })

  test('drop the ticks when switching, so nothing out of sight is changed', async ($, on) => {
    const host = createHost(on, { stored: [bookmark('theirs', OTHER), bookmark('mine')] })
    await startSession($)
    const pane = await mountPane($)
    await pane.press({ key: 'tab-all' })
    await pane.press({ key: 'toggle-multi-select' })
    await pane.press({ key: 'pick-theirs' })
    await pane.press({ key: 'tab-session' })
    await runCommand($, 'bm-group', 'G')
    expect(host.saved().map(b => b.group)).toEqual([undefined, 'G'])
  })

  test('renaming a group leaves one of the same name in another session alone', async ($, on) => {
    const host = createHost(on, { stored: [bookmark('theirs', { ...OTHER, group: 'G' }), bookmark('mine', { group: 'G' })] })
    await startSession($)
    const pane = await mountPane($)
    await pane.press({ key: 'rename-G' })
    await pane.input({ key: 'rename-G-editor-name', text: 'H' })
    expect(host.saved().map(b => b.group)).toEqual(['G', 'H'])
  })
})

test('a new bookmark records its session', async ($, on) => {
  const host = createHost(on, { messages: [{ role: 'assistant', text: 'Saved here' }] })
  await startSession($)
  await runCommand($, 'bm')
  expect(host.saved()).toMatchObject([{ sessionId: SESSION }])
})

test('/bm-tag and /bm-group take the newest of this session', async ($, on) => {
  const host = createHost(on, { stored: [bookmark('mine'), bookmark('theirs', OTHER)] })
  await startSession($)
  await runCommand($, 'bm-tag', 'x')
  await runCommand($, 'bm-group', 'G')
  expect(host.saved()).toMatchObject([{ note: '#x', group: 'G' }, { note: '' }])
  expect(host.saved()[1]?.group).toBeUndefined()
})

test('only pins of this session reach Claude, and only its cards offer Pin', async ($, on) => {
  createHost(on, { stored: [bookmark('mine', { pinned: true }), bookmark('theirs', { ...OTHER, pinned: true })] })
  await startSession($)
  const sent = await pins($)
  expect(sent).toContain('Text of mine')
  expect(sent).not.toContain('Text of theirs')

  const pane = await mountPane($)
  await pane.press({ key: 'tab-all' })
  await pane.press({ key: 'menu-theirs' })
  expect(await pane.find({ key: 'copy-theirs' })).toBeDefined()
  expect(await pane.find({ key: 'pin-theirs' })).toBeUndefined()
})

test('after /clear the pane lists the new session', async ($, on) => {
  const host = createHost(on, { stored: [bookmark('mine')] })
  await startSession($)
  // The kit cannot stand in for `session.load`, so this checks what is drawn next, not that it redraws by itself.
  host.sessionId = 'session-2'
  const pane = await mountPane($)
  expect((await pane.find({ key: 'tab-session' }))?.text).toBe('This session 0')
  expect(await pane.find({ key: 'jump-mine' })).toBeUndefined()
  expect(await pins($)).toBe('')
})
