import type { Elements, EngineInterface, RenderElement, RenderSurface } from 'claude-code'

import type { Bookmark } from '../types'
import { colorOf, marks, show, squash } from './bookmark'
import { openPane } from './pane'
import { addBookmark, readBookmarks, save } from './store'

/**
 * Draws a transcript row with its star: ★ when the whole of it is bookmarked, ☆ otherwise; a click toggles that.
 * Passages saved from it only frame it: they are removed in the pane. The star shows on hover, or always on a
 * framed row, inside the frame: the terminal does not draw it on the frame's edge.
 */
export async function star(
  $: EngineInterface,
  { Box, Text, Button }: Elements[RenderSurface],
  rowId: string,
  row: Pick<Bookmark, 'role' | 'text' | 'tool' | 'copy'>,
  drawn: RenderElement,
  fun: boolean,
) {
  const rowKey = squash(row.text)
  const sessionId = await $.session.id()
  const found = (await readBookmarks($)).filter(b => marks(b, rowId, rowKey, sessionId))
  const whole = found.filter(b => squash(b.text) === rowKey)
  const mark = whole[0] ?? found[0]
  const isFramed = mark !== undefined
  const isMarked = whole.length > 0
  const color = mark ? colorOf(mark) : undefined
  const toggle = async () => {
    if (isMarked) {
      await save($, all => all.filter(b => !whole.some(x => x.id === b.id)))
      $.ui.toast(show(fun, '💨', 'Bookmark removed'))
      return
    }
    await addBookmark($, { ...row, note: '', rowId })
    void openPane($)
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
        top={0}
        right={0}
        {...(isFramed ? {} : { display: 'none', hover: { display: 'flex' } })}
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
