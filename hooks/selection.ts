import type { EngineInterface, On } from 'claude-code'

import { clip, isBookmarkable, show, squash } from './bookmark'
import type { Transcript } from './jump'
import { openPane } from './pane'
import { addBookmark } from './store'

const POLL_MS = 400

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

/** Bookmarks the passage as highlighted, credited to whose row it is in or, with that unknown, the latest one that holds it. */
export async function saveSelection($: EngineInterface, transcript: Transcript, { text, requestId }: Selection, note: string) {
  const key = squash(text)
  const message = key === '' ? undefined : (await bookmarkableMessages($)).findLast(m => squash(m.text).includes(key))
  const source = (requestId && transcript.sourceOf(requestId)) || { role: message?.role ?? 'assistant' }
  await addBookmark($, { ...source, text, note, ...(requestId ? { rowId: requestId } : {}) })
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
  // Highlighted at the last look.
  let seen: Selection | undefined

  return {
    current: () => shown,

    /**
     * Takes in what is highlighted now; true when that puts a new passage on show. That waits until two
     * looks in a row find the same: the preview moves the conversation up as it appears, and under a drag
     * near the bottom the selection would run into the preview.
     */
    follow: (highlighted: Selection | undefined) => {
      const isSettled = isSame(highlighted, seen)
      seen = highlighted
      if (highlighted && isSame(highlighted, handled)) return false
      // With no row it lies in the list, the prompt or across messages: there is no one message to return to.
      // A handled passage scrolled far away loses its row too, and must still not come back.
      if (highlighted && !highlighted.requestId && highlighted.text === handled?.text) return false
      handled = undefined
      if (!highlighted?.requestId || !isSettled || isSame(highlighted, shown)) return false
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

    /** Takes everything down when the conversation is swapped: what was highlighted belongs to the one before. */
    dismiss: () => {
      handled = seen ?? shown ?? handled
      shown = saving = undefined
    },

    clear: () => {
      shown = saving = handled = seen = undefined
    },
  }
}

export type SelectionPreview = ReturnType<typeof createSelectionPreview>

let poll: ReturnType<EngineInterface['clock']['every']> | undefined

/** Keeps the preview up to date. No event tells of a new highlight, so this asks. */
export function watchSelection($: EngineInterface, preview: SelectionPreview) {
  poll?.cancel()
  preview.clear()
  poll = $.clock.every(POLL_MS, async () => {
    if (preview.follow(await readSelection($))) $.ui.invalidate('ui.render')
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
        void openPane($)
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
