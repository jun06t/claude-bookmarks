export type Bookmark = {
  id: string
  role: 'user' | 'assistant' | 'tool'
  /** For a tool row: which tool (`Bash`, `Edit`, …). */
  tool?: string
  /** What Copy puts on the clipboard when it is not the text itself (a Bash command). */
  copy?: string
  text: string
  note: string
  cwd: string
  /** The folder its session was started in, which `cwd` may be beneath; absent on bookmarks saved before this was recorded. */
  root?: string
  /** The session it was saved in; absent on bookmarks saved before this was recorded. */
  sessionId?: string
  savedAt: number
  /** The transcript row it came from, when saved from a selection or with ☆: what a jump scrolls to. Absent on a whole message saved with `/bm`. */
  rowId?: string
  /** The group it sits under in the pane; absent for Ungrouped. */
  group?: string
  /** Its highlight color, one of the palette's; absent on bookmarks saved before colors. */
  color?: string
}

/** An ask a button sent whose answer has not finished: that button stays locked until it does. */
export type BusyAsk = {
  /** The button's key. */
  key: string
  /** The prompt it sent, to find the turn that answers it. */
  text: string
  /** When it was sent: a lock older than BUSY_MAX_MS lets go on its own. */
  at: number
  /** The turn answering it, once that turn starts; '' while it waits in the queue. */
  turnId: string
}

declare module 'claude-code' {
  interface PluginState {
    /**
     * - `list`: this session's copy of the stored bookmarks
     * - `tab`: whose bookmarks the pane lists, this session's or all
     * - `filter`: the tag the pane shows, '' for all
     * - `selecting`: whether cards show checkboxes; `selected`: the ids of the ticked ones
     * - `expanded`: the id of the card whose menu is open
     * - `busy`: the asks still being answered
     * - `collapsed`: the groups folded shut
     * - `editing`: the open field, `group:<bookmark id>`, `selection` or `rename:<group>`, or the open question
     *   `resume:<bookmark id>`
     * - `older`: a group's name ('' for no group), once for each time its `+N older` was pressed
     */
    bookmarks: {
      list: Bookmark[]
      tab: 'session' | 'all'
      filter: string
      selected: string[]
      selecting: boolean
      expanded: string
      busy: BusyAsk[]
      collapsed: string[]
      editing: string
      older: string[]
    }
  }
}
