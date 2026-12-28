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
  /** The transcript row it came from, when bookmarked from a mouse selection: what Jump scrolls to. */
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
     * `tab` is whose bookmarks the pane lists: this session's or all; `filter` is the tag the pane shows ('' for all); `selecting` enables bulk selection;
     * `selected` holds the checked ids; `expanded` is the card showing its action menu; `collapsed` the group headings
     * folded shut; `editing` the open name field: `group:<bookmark id>`, `selection` or `rename:<group>`; or
     * `resume:<bookmark id>`, the question asked before resuming another session.
     * `older` holds a group's name ('' for no group) once for each time its `+N older` was pressed.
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
