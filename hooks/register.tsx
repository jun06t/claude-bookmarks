import type { EngineInterface, Register } from 'claude-code'

import { registerAskLocks } from './asks'
import { clip, groupName, isBookmarkable, show, tagsOf, toolBookmark, toTags } from './bookmark'
import { createTranscript } from './jump'
import { clearSelected, PANE, readSelected, registerPane, showSwapped } from './pane'
import { bookmarkableMessages, createSelectionPreview, readSelection, registerSelectionPreview, saveSelection, watchSelection } from './selection'
import { star } from './star'
import { addBookmark, changeBookmarks, loadBookmarks, moveToGroup, readBookmarks } from './store'

// The entry point: which event leads where. Each feature lives in the file it is imported from.

// A slim sidebar on the right of the fullscreen transcript; the person's own drag still wins.
const openPane = ($: EngineInterface) => $.ui.open({ id: PANE, title: 'Bookmarks', columns: 44 })

/** The newest bookmark of this session: what the commands act on when no card is ticked. */
const newestHere = async ($: EngineInterface) => {
  const sessionId = await $.session.id()
  return (await readBookmarks($)).findLast(b => b.sessionId === sessionId)
}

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
  registerSelectionPreview(on, preview, transcript, fun)
  registerAskLocks(on)
  registerPane(on, transcript, preview, fun)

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

  // Bare `/bm` takes the highlighted passage first. Anything after the first ` -- ` becomes a note on the bookmark.
  on('command.run', { command: 'bm' }, async ($, e) => {
    const dashes = /(?:^|\s+)--(?:\s+|$)/.exec(e.args)
    const query = e.args.slice(0, dashes?.index).trim()
    const note = dashes ? e.args.slice(dashes.index + dashes[0].length).trim() : ''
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
      await saveSelection($, transcript, found, note)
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
    const newest = await newestHere($)
    if (!newest) return { text: 'No bookmarks in this session to tag yet.' }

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
    const newest = ticked.length > 0 ? undefined : await newestHere($)
    const ids = newest ? [newest.id] : ticked
    if (ids.length === 0) return { text: 'No bookmarks in this session to group yet.' }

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
    transcript.rememberTool(e.requestId, tool)
    if (isRunning) return drawn
    return star($, $.ui.resolve(e), e.requestId, toolBookmark(tool, input, output), drawn, () => openPane($), fun)
  })

  // Calls folded into one row ("Ran 2 shell commands"). Text selected in it is reported under the row's own id.
  on('ui.render', { component: 'ToolGroup' }, (_, e, next) => {
    const tools = new Set(e.props.calls.map(call => call.tool))
    transcript.rememberTool(e.requestId, tools.size === 1 ? [...tools][0] : undefined)
    return next(e)
  })

  // `/clear`, `/resume` and `/branch` go on under another session id without a new `session.start`, and
  // empty `$.state` on the way.
  on('session.load', async ($, e, next) => {
    const loaded = await next(e)
    if (loaded.skip === undefined) await showSwapped($, transcript, preview)
    return loaded
  })
}
