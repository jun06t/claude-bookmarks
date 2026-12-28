import type { Elements, EngineInterface, RenderElement, RenderSurface } from 'claude-code'

import type { Bookmark } from '../types'
import { colorOf, marks, show, squash } from './bookmark'
import { addBookmark, readBookmarks, save } from './store'

/** Draws a transcript row with its star: ★ when bookmarked, ☆ revealed on hover otherwise; a click toggles it. */
export async function star(
  $: EngineInterface,
  { Box, Text, Button }: Elements[RenderSurface],
  rowId: string,
  row: Pick<Bookmark, 'role' | 'text' | 'tool' | 'copy'>,
  drawn: RenderElement,
  open: () => unknown,
  fun: boolean,
) {
  const rowKey = squash(row.text)
  const sessionId = await $.session.id()
  const found = (await readBookmarks($)).filter(b => marks(b, rowId, rowKey, sessionId))
  const [mark] = found
  const isMarked = mark !== undefined
  const color = mark ? colorOf(mark) : undefined
  const toggle = async () => {
    if (isMarked) {
      await save($, all => all.filter(b => !found.some(x => x.id === b.id)))
      $.ui.toast(show(fun, '💨', 'Bookmark removed'))
      return
    }
    await addBookmark($, { ...row, note: '', rowId })
    open()
    const what = row.role === 'tool' ? `the ${row.tool} call` : `${row.role === 'assistant' ? "Claude's" : 'your'} message`
    $.ui.toast(show(fun, '⭐', `Bookmarked ${what}`))
  }

  return (
    <Box
      key={`row-${rowId}`}
      flexDirection="column"
      {...(color ? { borderStyle: 'round', borderColor: color } : {})}
    >
      {drawn}
      <Box
        position="absolute"
        top={isMarked ? -1 : 0}
        right={isMarked ? 1 : 0}
        {...(isMarked ? {} : { display: 'none', hover: { display: 'flex' } })}
      >
        <Button key={`star-${rowId}`} plain onPress={toggle}>
          <Text color={color} dimColor={!isMarked}>
            {isMarked ? '★' : '☆'}
          </Text>
        </Button>
      </Box>
    </Box>
  )
}
