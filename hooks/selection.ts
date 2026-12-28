import type { EngineInterface, On } from 'claude-code'

import { clip, isBookmarkable, show, squash } from './bookmark'
import type { Transcript } from './jump'
import { addBookmark } from './store'

const POLL_MS = 400
// Claude Code goes on reporting a selection after a click elsewhere or Esc took it off the screen, and
// tells mods of neither. So the preview leaves by itself; `/bm` can still save the passage.
const PREVIEW_MS = 2_000

export type Selection = { text: string; requestId?: string }

/** What the person highlighted with the mouse; `undefined` with nothing highlighted or no way to tell. */
export async function readSelection($: EngineInterface): Promise<Selection | undefined> {
  const selection = await $.ui.selection().catch(() => undefined)
  const text = selection?.text.trim()
  return text ? { text, requestId: selection?.requestId } : undefined
}

export async function bookmarkableMessages($: EngineInterface) {
  return (await $.session.messages()).filter(m => isBookmarkable(m.text))
}

/** Bookmarks the passage as highlighted, credited to who wrote the message it is in or, with that unknown, the latest one that holds it. */
export async function saveSelection($: EngineInterface, transcript: Transcript, { text, requestId }: Selection, note: string) {
  const key = squash(text)
  const source = key === '' ? undefined : (await bookmarkableMessages($)).findLast(m => squash(m.text).includes(key))
  const role = (requestId && transcript.roleOf(requestId)) || source?.role || 'assistant'
  await addBookmark($, { role, text, note, ...(requestId ? { rowId: requestId } : {}) })
}

const isSame = (a: Selection | undefined, b: Selection | undefined) => a?.text === b?.text && a?.requestId === b?.requestId

/**
 * Which passage the preview shows. It keeps its own copy, so what Save stores is what the preview
 * shows, whatever has become of the highlight.
 */
export const createSelectionPreview = () => {
  let shown: Selection | undefined
  // Being saved: it comes back if that fails, unless it was replaced or saved another way meanwhile.
  let saving: Selection | undefined
  // Saved or cancelled: Claude Code goes on reporting that highlight, and it must not come back as a preview.
  let handled: Selection | undefined

  return {
    current: () => shown,

    /** Takes in what is highlighted now; true when that puts a new passage on show. */
    follow: (highlighted: Selection | undefined) => {
      if (highlighted && isSame(highlighted, handled)) return false
      handled = undefined
      if (!highlighted || isSame(highlighted, shown)) return false
      shown = highlighted
      saving = undefined
      return true
    },

    /** Takes a passage down for good: only highlighting it anew brings it back. */
    finish: (selection: Selection) => {
      handled = selection
      if (isSame(shown, selection)) shown = undefined
      if (isSame(saving, selection)) saving = undefined
    },

    /** Takes the passage on show down while it is saved. */
    startSaving: () => {
      handled = saving = shown
      shown = undefined
    },

    /** Puts back a passage that could not be saved. */
    restore: (selection: Selection) => {
      if (saving === selection) shown = selection
    },

    /** Takes down whatever is on show or being saved: its time is up, or the conversation was swapped. */
    dismiss: () => {
      handled = shown ?? handled
      shown = saving = undefined
    },

    clear: () => {
      shown = saving = handled = undefined
    },
  }
}

export type SelectionPreview = ReturnType<typeof createSelectionPreview>

let poll: ReturnType<EngineInterface['clock']['every']> | undefined

/** Keeps the preview up to date. No event tells of a new highlight, so this asks. */
export function watchSelection($: EngineInterface, preview: SelectionPreview) {
  poll?.cancel()
  preview.clear()
  let shownAt = 0
  poll = $.clock.every(POLL_MS, async () => {
    const isNew = preview.follow(await readSelection($))
    const now = await $.clock.now()
    if (isNew) shownAt = now
    const isOver = preview.current() !== undefined && now - shownAt >= PREVIEW_MS
    if (isOver) preview.dismiss()
    if (isNew || isOver) $.ui.invalidate('ui.render')
  })
}

/** Draws the preview above the prompt, with Save and Cancel. */
export function registerSelectionPreview(on: On, preview: SelectionPreview, transcript: Transcript, fun: boolean) {
  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    const shown = preview.current()
    if (e.surface !== 'terminal' || !e.viewport?.isFullscreen || !shown) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const onSave = async () => {
      // Taken down before saving, so a second click finds nothing to save.
      if (preview.current() !== shown) return
      preview.startSaving()
      $.ui.invalidate('ui.render')
      try {
        await saveSelection($, transcript, shown, '')
        $.ui.toast(show(fun, '⭐', 'Bookmarked your selection'))
      } catch {
        preview.restore(shown)
        $.ui.invalidate('ui.render')
      }
    }
    const onCancel = () => {
      if (preview.current() !== shown) return
      preview.finish(shown)
      $.ui.invalidate('ui.render')
    }

    return Box({
      flexDirection: 'column',
      children: [
        Text({ wrap: 'truncate-end', children: [`Selection · ${clip(shown.text, 100)}`] }),
        Box({
          flexDirection: 'row',
          children: [
            Button({ key: 'bookmark-save-selection', label: 'Save', onPress: onSave }),
            Button({ key: 'bookmark-dismiss-selection', label: 'Cancel', onPress: onCancel }),
          ],
        }),
      ],
    })
  })
}
