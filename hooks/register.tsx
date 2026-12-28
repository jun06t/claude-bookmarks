import type { EngineInterface, Register } from 'claude-code'

import { pinnedSection, registerAskLocks } from './asks'
import { clip, groupName, isBookmarkable, show, tagsOf, toolBookmark, toTags } from './bookmark'
import { createTranscript } from './jump'
import { clearSelected, PANE, readSelected, registerPane } from './pane'
import { bookmarkableMessages, createSelectionPreview, readSelection, registerSelectionPreview, saveSelection, watchSelection } from './selection'
import { star } from './star'
import { addBookmark, changeBookmarks, loadBookmarks, moveToGroup, readBookmarks } from './store'

// The entry point: which event leads where. Each feature lives in the file it is imported from.

// A slim sidebar on the right of the fullscreen transcript; the person's own drag still wins.
const openPane = ($: EngineInterface) => $.ui.open({ id: PANE, title: 'Bookmarks', columns: 44 })

const GONE = 'That bookmark was removed in another session.'

/** `me` → your last prompt, words → the latest message (either side) containing them, nothing → Claude's last reply. */
const findMessage = async ($: EngineInterface, query: string) => {
  const messages = await bookmarkableMessages($)
  const q = query.toLowerCase()
  if (q === '') return messages.findLast(m => m.role === 'assistant')
  if (q === 'me') return messages.findLast(m => m.role === 'user')
  return messages.findLast(m => m.text.toLowerCase().includes(q))
}

export const register: Register = (on, options) => {
  const fun = options.emoji !== false
  const transcript = createTranscript()
  const preview = createSelectionPreview()
  registerSelectionPreview(on, preview, fun)
  registerAskLocks(on)
  registerPane(on, transcript, fun)

  on('session.start', async ($, e, next) => {
    transcript.clear()
    await loadBookmarks($)

    await $.command.register({
      name: 'bm',
      description: 'Bookmark the text you highlighted, else Claude\'s last reply ("me" = your last prompt, words = search, "-- note" adds a note)',
      immediate: true,
      argumentHint: '[me | words] [-- note]',
    })
    await $.command.register({ name: 'bookmarks', description: 'Open the bookmarks side pane' })
    await $.command.register({
      name: 'bm-group',
      description: 'Put the ticked bookmarks (or your newest) in a group; no name takes them out',
      argumentHint: '[group name]',
      immediate: true,
    })
    await $.command.register({
      name: 'bm-tag',
      description: 'Tag your newest bookmark (e.g. /bm-tag gotcha decision)',
      argumentHint: '<tag> [tag…]',
      immediate: true,
    })

    watchSelection($, preview)

    return next(e)
  })

  // Bare `/bm` takes the highlighted passage first. Anything after ` -- ` becomes a note on the bookmark.
  on('command.run', { command: 'bm' }, async ($, e) => {
    const [query = '', note = ''] = e.args.split(/(?:^|\s+)--(?:\s+|$)/, 2).map(s => s.trim())
    const selection = query === '' ? await readSelection($) : undefined
    const found = selection ?? (await findMessage($, query))
    if (!found) {
      return { text: query ? `No message found matching "${query}".` : 'Nothing to bookmark yet.' }
    }

    let what = 'your selection'
    if ('role' in found) {
      await addBookmark($, { role: found.role, text: found.text, note })
      what = `${found.role === 'assistant' ? "Claude's" : 'your'} message`
    } else {
      await saveSelection($, found, note)
      preview.finish(found)
      $.ui.invalidate('ui.render')
    }
    void openPane($)
    $.ui.toast(show(fun, '⭐', `Bookmarked ${what}`))

    return { text: `Bookmarked: "${clip(found.text, 80)}"` }
  })

  on('command.run', { command: 'bm-tag' }, async ($, e) => {
    const tags = toTags(e.args)
    if (tags.length === 0) return { text: 'Usage: /bm-tag <tag> [tag…], e.g. /bm-tag gotcha' }
    const newest = (await readBookmarks($)).at(-1)
    if (!newest) return { text: 'No bookmarks to tag yet.' }

    const saved = await changeBookmarks($, [newest.id], b => {
      const added = tags.filter(t => !tagsOf(b).includes(t))
      return { ...b, note: [b.note, ...added].join(' ').trim() }
    })
    if (!saved.some(b => b.id === newest.id)) return { text: GONE }

    return { text: `Tagged "${clip(newest.text, 50)}" ${tags.join(' ')}` }
  })

  on('command.run', { command: 'bm-group' }, async ($, e) => {
    const name = groupName(e.args)
    const ticked = await readSelected($)
    const ids = ticked.length > 0 ? ticked : (await readBookmarks($)).slice(-1).map(b => b.id)
    if (ids.length === 0) return { text: 'No bookmarks to group yet.' }

    const moved = (await moveToGroup($, ids, name)).filter(b => ids.includes(b.id)).length
    await clearSelected($)
    if (moved === 0) return { text: GONE }
    const what = moved === 1 ? '1 bookmark' : `${moved} bookmarks`
    return { text: name ? `Moved ${what} to "${name}".` : `Took ${what} out of its group.` }
  })

  on('command.run', { command: 'bookmarks' }, async $ => {
    await openPane($)

    return { text: 'Bookmarks pane opened.' }
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const drawn = await next(e)
    const { text } = e.props
    if (!isBookmarkable(text)) return drawn
    transcript.remember(e.requestId, 'assistant', text)
    return star($, $.ui.resolve(e), e.requestId, { role: 'assistant', text }, drawn, () => openPane($), fun)
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const drawn = await next(e)
    const { text, origin } = e.props
    if (origin.kind !== 'composer' || !isBookmarkable(text)) return drawn
    transcript.remember(e.requestId, 'user', text)
    return star($, $.ui.resolve(e), e.requestId, { role: 'user', text }, drawn, () => openPane($), fun)
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const drawn = await next(e)
    const { isRunning, tool, input, output } = e.props
    if (isRunning) return drawn
    return star($, $.ui.resolve(e), e.requestId, toolBookmark(tool, input, output), drawn, () => openPane($), fun)
  })

  // Keeps this project's pins in Claude's context.
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    const here = await $.session.cwd()
    const text = pinnedSection((await readBookmarks($)).filter(b => b.pinned && b.cwd === here))
    if (text === undefined) return composed
    return { sections: [...composed.sections, { id: 'bookmarks:pins', text, scope: 'session' as const }] }
  })
}
