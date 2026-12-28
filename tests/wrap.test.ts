import { expect, test } from 'claude-code/testing'

import { wrapLines } from '../hooks/bookmark'

test('wraps English at words and marks what was left out', async () => {
  expect(wrapLines('the cache misses because both keys differ', 16, 3)).toEqual(['the cache misses', 'because both', 'keys differ'])
  expect(wrapLines('the cache misses because both keys differ', 16, 2)).toEqual(['the cache misses', 'because both…'])
})

test('counts a full-width character as two columns, and breaks between them', async () => {
  expect(wrapLines('反映済みの項目を確認する', 10, 3)).toEqual(['反映済みの', '項目を確認', 'する'])
  expect(wrapLines('反映済みの項目を確認する', 10, 2)).toEqual(['反映済みの', '項目を確…'])
  expect(wrapLines('PR #188 を反映済み', 10, 3)).toEqual(['PR #188 を', '反映済み'])
})

test('counts half-width kana as one column, and an emoji of several code points as one of two', async () => {
  expect(wrapLines('ｶﾀｶﾅ', 4, 2)).toEqual(['ｶﾀｶﾅ'])
  expect(wrapLines('👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧', 4, 2)).toEqual(['👨‍👩‍👧👨‍👩‍👧', '👨‍👩‍👧'])
})

test('continues a word wider than the line on the next one', async () => {
  expect(wrapLines('see https://example.com/a', 10, 4)).toEqual(['see', 'https://ex', 'ample.com/', 'a'])
})
