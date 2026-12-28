import type { Bookmark } from '../types'

// What a bookmark is made of and how it reads: plain functions, nothing here touches Claude Code.

const PALETTE = ['yellow', 'cyan', 'magenta', 'green', 'blue', 'red']
const GROUP_MAX = 40
const TOOL_TEXT = 8_000

/** The color at a position in the palette, wrapping around. */
export const colorAt = (n: number) => PALETTE[n % PALETTE.length] ?? 'yellow'

// Slash-command records and engine reminders show up as user rows; they are not something to bookmark.
export const isBookmarkable = (text: string) => {
  const t = text.trim()
  return t !== '' && !t.startsWith('<command-') && !t.startsWith('<local-command') && !t.startsWith('<system-reminder>')
}

export const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

// The screen shows rendered markdown, the transcript holds the source: compare letters and digits only.
export const squash = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

// A character as a person sees it: an emoji or a letter with its accents may take several code points.
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const charactersOf = (text: string) => [...graphemes.segment(text)].map(s => s.segment)

// What a terminal draws two columns wide: Chinese, Japanese and Korean, full-width forms and emoji. Half-width kana take one.
const WIDE =
  /^(?![\uFF61-\uFFDC])[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3001-\u303E\u30FB\u30FC\uFF01-\uFF60\uFFE0-\uFFE6\p{Emoji_Presentation}]|\uFE0F/u

const columnsOf = (characters: readonly string[]) => characters.reduce((n, c) => n + (WIDE.test(c) ? 2 : 1), 0)

// The pieces a line may break between: each wide character, and each run of others up to a space.
const piecesOf = (word: string) => {
  const pieces: string[][] = []
  let run: string[] | undefined
  for (const c of charactersOf(word)) {
    if (WIDE.test(c)) {
      pieces.push([c])
      run = undefined
    } else if (run) run.push(c)
    else pieces.push((run = [c]))
  }
  return pieces
}

// Wraps into at most `max` lines of `width` columns, the last ending in … when text is left over.
export const wrapLines = (text: string, width: number, max: number) => {
  const lines: string[][] = [[]]
  let isCut = false
  const put = (piece: readonly string[], isAfterSpace: boolean) => {
    const line = lines.at(-1) ?? []
    const added = isAfterSpace && line.length > 0 ? [' ', ...piece] : piece
    if (columnsOf(line) + columnsOf(added) <= width) line.push(...added)
    else if (line.length > 0 && lines.length === max) isCut = true
    else if (line.length > 0) {
      lines.push([])
      put(piece, false)
    } else {
      // Wider than a whole line: fill this one and go on with the rest.
      let fits = 1
      while (columnsOf(piece.slice(0, fits + 1)) <= width) fits += 1
      line.push(...piece.slice(0, fits))
      if (fits < piece.length) put(piece.slice(fits), false)
    }
  }

  // More than the lines can hold, even of emoji made of many code points: a long message costs no more to draw.
  const enough = oneLine(text).slice(0, width * max * 12)
  for (const word of enough.split(' ')) {
    for (const [i, piece] of piecesOf(word).entries()) {
      put(piece, i === 0)
      if (isCut) break
    }
    if (isCut) break
  }
  if (isCut) {
    const last = lines.at(-1) ?? []
    while (last.length > 0 && columnsOf(last) >= width) last.pop()
    last.push('…')
  }
  return lines.map(line => line.join('')).filter(line => line !== '')
}

export const clip = (text: string, max: number) => {
  const flat = oneLine(text)
  return flat.length > max ? `${flat.slice(0, Math.max(1, max - 1))}…` : flat
}

// Claude Code keeps conversations by the folder they were started in: that is what makes a project here.
export const projectOf = (b: Bookmark) => b.root ?? b.cwd

export const ago = (now: number, then: number) => {
  const s = Math.max(0, Math.round((now - then) / 1000))
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.round(s / 60)}m`
  if (s < 86400) return `${Math.round(s / 3600)}h`
  return `${Math.round(s / 86400)}d`
}

// Tags live in the note as #words, so `/bm -- #gotcha why` and `/bm-tag` share one source.
export const tagsOf = (b: Bookmark) => [...new Set((b.note.match(/#[\p{L}\p{N}_-]+/gu) ?? []).map(t => t.toLowerCase()))]

export const toTags = (words: string) =>
  words
    .split(/[\s,]+/)
    .map(w => w.replace(/^#+/, '').toLowerCase())
    .filter(w => /^[\p{L}\p{N}_-]+$/u.test(w))
    .map(w => `#${w}`)

// A bookmark saved before colors existed gets a stable one from its id.
export const colorOf = (b: Bookmark) => {
  if (b.color !== undefined) return b.color
  let n = 0
  for (const ch of b.id) n = (n * 31 + ch.charCodeAt(0)) >>> 0
  return colorAt(n)
}

export const withNextColor = (b: Bookmark): Bookmark => ({ ...b, color: colorAt(PALETTE.indexOf(colorOf(b)) + 1) })

// A group name as typed, tidied; '' takes the bookmark out of its group.
export const groupName = (typed: string) => oneLine(typed).slice(0, GROUP_MAX)

export const withGroup = (b: Bookmark, name: string): Bookmark => {
  const { group: _old, ...rest } = b
  return name === '' ? rest : { ...rest, group: name }
}

// Group names, the one holding the newest bookmark first.
export const groupsOf = (all: readonly Bookmark[]) => {
  const newest = new Map<string, number>()
  for (const b of all) if (b.group) newest.set(b.group, Math.max(newest.get(b.group) ?? 0, b.savedAt))
  return [...newest.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name)
}

// A bookmark marks a transcript row when it was made from that row. One that recorded no row marks those
// of its own session where one text holds the other.
export const marks = (b: Bookmark, rowId: string, rowKey: string, sessionId: string) => {
  if (b.rowId !== undefined) return b.rowId === rowId
  if (b.sessionId !== sessionId) return false
  const key = squash(b.text)
  return key.length >= 12 && rowKey.length >= 12 && (key.includes(rowKey) || rowKey.includes(key))
}

// Emoji that draw as emoji without a variation selector, so terminals give them a steady two cells.
const ROLE_EMOJI = { assistant: '🤖', user: '🙋', tool: '🔧' } as const

const TAG_EMOJI: Readonly<Record<string, string>> = {
  '#gotcha': '🐛',
  '#bug': '🐞',
  '#decision': '🧭',
  '#todo': '📝',
  '#idea': '💡',
  '#question': '❓',
  '#learn': '🎓',
  '#perf': '🚀',
  '#security': '🔒',
  '#fix': '🩹',
}

// `fun` is the emoji setting: the plain glyphs stand in when it is off.
export const show = (fun: boolean, emoji: string, text: string) => (fun ? `${emoji} ${text}` : text)

export const labelOf = (b: Bookmark, fun: boolean) => {
  const name = b.role === 'assistant' ? 'Claude' : b.role === 'tool' ? (b.tool ?? 'Tool') : 'You'
  if (fun) return `${ROLE_EMOJI[b.role]} ${name}`
  return `${b.role === 'assistant' ? '◆' : b.role === 'tool' ? '▸' : '●'} ${name}`
}

export const tagLabel = (fun: boolean, tag: string) => (fun && TAG_EMOJI[tag] ? `${TAG_EMOJI[tag]} ${tag}` : tag)

// Copy takes a tool's command, else the first code block, else the whole text.
export const copyTextOf = (b: Bookmark) => {
  if (b.copy) return b.copy
  const fence = b.text.match(/```[^\n]*\n([\s\S]*?)```/)
  return fence?.[1]?.replace(/\n$/, '') ?? b.text
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}

const asText = (value: unknown) => {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  const r = asRecord(value)
  const parts = [r.stdout, r.stderr, r.content, r.text, r.output].filter((v): v is string => typeof v === 'string' && v !== '')
  if (parts.length > 0) return parts.join('\n')
  return JSON.stringify(value, null, 2) ?? ''
}

// A tool row as one bookmark: what was called, then what came back.
export const toolBookmark = (tool: string, input: unknown, output: unknown) => {
  const i = asRecord(input)
  const what = [i.command, i.file_path, i.pattern, i.url, i.query, i.description].find(
    (v): v is string => typeof v === 'string' && v !== '',
  )
  const call = what ?? clip(JSON.stringify(input) ?? '', 300)
  const result = asText(output)
  const text = `${tool}: ${call}${result ? `\n\n${result}` : ''}`
  const copy = [i.command, i.file_path].find(v => typeof v === 'string')
  return {
    role: 'tool' as const,
    tool,
    text: text.length > TOOL_TEXT ? `${text.slice(0, TOOL_TEXT)}\n… (cut)` : text,
    ...(copy ? { copy } : {}),
  }
}
