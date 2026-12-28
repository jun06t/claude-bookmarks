import { atom, read, update } from 'claude-code'
import type { Elements, EngineInterface, On, RenderElement, RenderSurface } from 'claude-code'

import type { Bookmark, BusyAsk } from '../types'
import { ASKS, askOnce, askPrompt, GROUP_ASKS, groupPrompt, isBusy, readBusy } from './asks'
import { ago, colorOf, copyTextOf, groupName, groupsOf, labelOf, projectOf, show, tagLabel, tagsOf, withGroup, withNextColor, wrapLines } from './bookmark'
import { jumpOnceDrawn, jumpTo, resumeCommand, resumeSession } from './jump'
import type { Transcript } from './jump'
import type { SelectionPreview } from './selection'
import { changeBookmarks, loadBookmarks, moveToGroup, readBookmarks, save } from './store'

const PANE = 'bookmarks'
const SHOWN = 50
const PREVIEW_LINES = 3
// Not a name a group can have, so it never meets a group a person called "Ungrouped".
const UNGROUPED = ''

// What the pane remembers between drawings; types/index.d.ts says what each value means.
const tab = atom({ plugin: 'bookmarks', key: 'tab' } as const, 'session')
const filter = atom({ plugin: 'bookmarks', key: 'filter' } as const, '')
const selected = atom({ plugin: 'bookmarks', key: 'selected' } as const, [])
const selecting = atom({ plugin: 'bookmarks', key: 'selecting' } as const, false)
const expanded = atom({ plugin: 'bookmarks', key: 'expanded' } as const, '')
const collapsed = atom({ plugin: 'bookmarks', key: 'collapsed' } as const, [])
const editing = atom({ plugin: 'bookmarks', key: 'editing' } as const, '')
const older = atom({ plugin: 'bookmarks', key: 'older' } as const, [])

/** A slim sidebar on the right of the fullscreen transcript; the person's own drag still wins. */
export function openPane($: EngineInterface) {
  return $.ui.open({ id: PANE, title: 'Bookmarks', columns: 44 })
}

export function readSelected($: EngineInterface) {
  return read($, selected)
}

export function clearSelected($: EngineInterface) {
  return update($, selected, () => [])
}

/** Puts what belonged to the conversation before a swap away, and draws the one there is now. */
export async function showSwapped($: EngineInterface, transcript: Transcript, preview: SelectionPreview) {
  preview.dismiss()
  // Drawing every row again fills it back in. Left as it was, a short message found in both conversations would match twice.
  transcript.clear()
  await loadBookmarks($)
  await clearSelected($)
  $.ui.invalidate('ui.render')
}

/** What one drawing of the pane works from, read once at its start. */
type View = {
  elements: Elements[RenderSurface]
  /** The folder this session was started in. */
  here: string
  /** Whether the open tab lists it. */
  isListed: (b: Bookmark) => boolean
  now: number
  groups: readonly string[]
  picked: readonly string[]
  isSelecting: boolean
  openId: string
  asking: readonly BusyAsk[]
  folded: readonly string[]
  /** The cards of a group ('' for no group) that are drawn: what `+N older` has brought in so far. */
  drawnOf: (members: readonly Bookmark[], group: string) => readonly Bookmark[]
  naming: string
  /** Whether it was saved in another session: its message is not in this conversation. */
  isElsewhere: (b: Bookmark) => boolean
  jump: (b: Bookmark) => Promise<void>
  resume: (b: Bookmark) => Promise<void>
  fun: boolean
}

const toggled = (items: readonly string[], item: string) =>
  items.includes(item) ? items.filter(x => x !== item) : [...items, item]

// `editing` names the open field; a trailing NEW_NAME means its dropdown gave way to typing a new name.
const NEW_NAME = '|new'
const isEditing = (naming: string, what: string) => naming === what || naming === what + NEW_NAME
const toggleEditing = ($: EngineInterface, what: string) => update($, editing, open => (isEditing(open, what) ? '' : what))
const stopEditing = ($: EngineInterface) => update($, editing, () => '')

/**
 * Where a group name is chosen. With groups to choose from, a dropdown of them; `+ New group`, `Ungroup`
 * and `Cancel` as buttons beneath it. A text field only for a new name, for a rename, or when there is no
 * other group to pick. Where the surface has neither (mobile), the groups as buttons.
 */
const groupEditor = (
  $: EngineInterface,
  { elements, groups, naming }: View,
  editor: {
    /** What `editing` holds while this editor is open. */
    what: string
    key: string
    mode: 'pick' | 'rename'
    current: string
    canUngroup: boolean
    apply: (name: string) => Promise<unknown>
  },
) => {
  const { Box, Text, Button } = elements
  // Mobile has no text field: grouping there is /bm-group.
  const Input = 'Input' in elements ? elements.Input : undefined
  const Select = 'Select' in elements ? elements.Select : undefined
  const { what, key, mode, current } = editor
  const choose = async (name: string) => {
    await editor.apply(groupName(name))
    // Another card's editor may have been opened while this was saved.
    await update($, editing, open => (isEditing(open, what) ? '' : open))
  }
  const others = groups.filter(name => name !== current)
  const isTyping = mode === 'rename' || others.length === 0 || naming === what + NEW_NAME
  // Always in sight beneath the field or dropdown: a terminal dropdown shows only its current option.
  const ungroup = editor.canUngroup && (
    <Button key={`${key}-ungroup`} plain onPress={() => choose('')}>
      <Text color="red" dimColor>
        Ungroup
      </Text>
    </Button>
  )
  const cancel = (
    <Button key={`${key}-cancel`} plain onPress={() => stopEditing($)}>
      <Text dimColor>Cancel</Text>
    </Button>
  )

  if (isTyping && Input) {
    return (
      <Box key={key} flexDirection="column" paddingLeft={1}>
        <Input
          key={`${key}-name`}
          label={mode === 'rename' ? 'Rename ' : 'New group '}
          placeholder="a name, e.g. Auth refactor"
          value={mode === 'rename' ? current : ''}
          submitLabel="Save"
          autoFocus
          onSubmit={choose}
        />
        <Box flexDirection="row" columnGap={2}>
          {mode === 'pick' && others.length > 0 && (
            <Button key={`${key}-back`} plain onPress={() => update($, editing, () => what)}>
              <Text dimColor>Pick an existing group</Text>
            </Button>
          )}
          {mode === 'pick' && ungroup}
          {cancel}
        </Box>
      </Box>
    )
  }

  if (Select) {
    return (
      <Box key={key} flexDirection="column" paddingLeft={1}>
        <Select
          key={`${key}-pick`}
          label="Group "
          autoFocus
          options={others.map(name => ({ value: `g:${name}`, label: name }))}
          onSelect={value => choose(value.slice(2))}
        />
        <Box flexDirection="row" columnGap={2}>
          <Button key={`${key}-new`} plain onPress={() => update($, editing, () => what + NEW_NAME)}>
            <Text color="cyan">+ New group</Text>
          </Button>
          {ungroup}
          {cancel}
        </Box>
      </Box>
    )
  }

  return (
    <Box key={key} flexDirection="row" flexWrap="wrap" columnGap={2} paddingLeft={1}>
      {others.map(name => (
        <Button key={`${key}-to-${name}`} plain onPress={() => choose(name)}>
          <Text color="cyan">{name}</Text>
        </Button>
      ))}
      {ungroup}
      {cancel}
    </Box>
  )
}

const removeBookmark = async ($: EngineInterface, b: Bookmark, naming: string) => {
  await save($, all => all.filter(x => x.id !== b.id))
  await update($, selected, ids => ids.filter(id => id !== b.id))
  await update($, expanded, id => (id === b.id ? '' : id))
  if (isEditing(naming, `group:${b.id}`)) await stopEditing($)
}

type Action = {
  key: string
  label: string
  /** The row's first choice, drawn in the card's color. */
  isLead?: boolean
  /** Its ask is being answered: drawn dim with an ellipsis. */
  isBusy?: boolean
  onPress: (press: { surface: RenderSurface }) => unknown
}

/** What the … menu opens beneath a card. */
const cardMenu = ($: EngineInterface, view: View, b: Bookmark) => {
  const { Box, Text, Button } = view.elements
  const { fun, now } = view
  const color = colorOf(b)
  const editorId = `group:${b.id}`

  const asks: Action[] = Object.entries(ASKS).map(([kind, { label, ask }]) => {
    const key = `${kind}-${b.id}`
    return {
      key,
      label,
      isLead: kind === 'explain',
      isBusy: isBusy(view.asking, key, now),
      // askOnce refuses a locked ask itself: a drawing can be older than the lock's timeout.
      onPress: () => askOnce($, key, askPrompt(b, ask)),
    }
  })

  const cardActions: Action[] = [
    {
      key: `copy-${b.id}`,
      label: 'Copy',
      onPress: async ({ surface }) => {
        const done = await $.ui.copy({ text: copyTextOf(b), surface })
        $.ui.toast(done.isCopied ? show(fun, '📋', 'Copied') : `Couldn't copy: ${done.reason}`)
      },
    },
    { key: `regroup-${b.id}`, label: 'Group', onPress: () => toggleEditing($, editorId) },
    { key: `color-${b.id}`, label: 'Color', onPress: () => changeBookmarks($, [b.id], withNextColor) },
  ]

  // One labelled row of actions, the card's bar running down beside it, the actions set to the right edge.
  const actionRow = (key: string, label: string, actions: readonly Action[]) => (
    <Box key={key} flexDirection="row">
      <Text color={color}>▎</Text>
      <Box width={5} flexShrink={0}>
        <Text dimColor>{label}</Text>
      </Box>
      <Box flexDirection="row" flexWrap="wrap" flexGrow={1} justifyContent="flex-end" columnGap={1}>
        {actions.flatMap((action, i) => [
          ...(i > 0 ? [<Text key={`${action.key}-sep`} dimColor>·</Text>] : []),
          <Button key={action.key} plain onPress={action.onPress}>
            {action.isBusy ? (
              <Text dimColor italic>
                {action.label}…
              </Text>
            ) : (
              <Text bold={action.isLead ?? false} color={action.isLead ? color : undefined}>
                {action.label}
              </Text>
            )}
          </Button>,
        ])}
      </Box>
    </Box>
  )

  return (
    <Box flexDirection="column">
      {actionRow(`ask-${b.id}`, 'Ask', asks)}
      {actionRow(`card-${b.id}`, 'Card', cardActions)}
      {isEditing(view.naming, editorId) &&
        groupEditor($, view, {
          what: editorId,
          key: `edit-${b.id}`,
          mode: 'pick',
          current: b.group ?? '',
          canUngroup: b.group !== undefined,
          apply: name => moveToGroup($, [b.id], name),
        })}
    </Box>
  )
}

/** Asked before leaving this conversation for the one a card was saved in. */
const resumePrompt = ($: EngineInterface, view: View, b: Bookmark) => {
  const { Box, Text, Button } = view.elements
  const isHere = projectOf(b) === view.here
  const copyCommand = async ({ surface }: { surface: RenderSurface }) => {
    const done = await $.ui.copy({ text: resumeCommand(projectOf(b), b.sessionId ?? ''), surface })
    $.ui.toast(done.isCopied ? 'Copied. Run it in another terminal to resume that session' : `Couldn't copy: ${done.reason}`)
  }
  return (
    <Box flexDirection="column" paddingLeft={1}>
      <Text dimColor>{isHere ? 'Saved in another session.' : 'Saved in another project.'}</Text>
      <Box flexDirection="row" columnGap={2}>
        {isHere && (
          <Button key={`resume-${b.id}`} plain onPress={() => view.resume(b)}>
            <Text color="cyan">Resume and jump</Text>
          </Button>
        )}
        <Button key={`resume-command-${b.id}`} plain onPress={copyCommand}>
          <Text color="cyan">Copy command</Text>
        </Button>
        <Button key={`resume-cancel-${b.id}`} plain onPress={() => stopEditing($)}>
          <Text dimColor>Cancel</Text>
        </Button>
      </Box>
    </Box>
  )
}

/** One bookmark: its text jumps to the message, × removes it, … opens the menu, a checkbox stands in for both while selecting. */
const card = ($: EngineInterface, view: View, b: Bookmark, width: number) => {
  const { Box, Text, Button } = view.elements
  const { fun, here, now, isSelecting } = view
  const color = colorOf(b)
  const isPicked = view.picked.includes(b.id)
  const isOpen = !isSelecting && b.id === view.openId
  const resumeId = `resume:${b.id}`
  const jump = () => (view.isElsewhere(b) ? toggleEditing($, resumeId) : view.jump(b))
  const toggleMenu = async () => {
    await update($, expanded, id => (id === b.id ? '' : b.id))
    await stopEditing($)
  }
  const meta = [
    ago(now, b.savedAt),
    ...(projectOf(b) !== here ? [projectOf(b).split('/').pop() ?? ''] : []),
  ].join(' · ')
  const bar = (key: string, body: RenderElement) => (
    <Box key={key} flexDirection="row">
      <Text color={color}>▎</Text>
      {body}
    </Box>
  )

  return (
    <Box key={b.id} flexDirection="column">
      <Box flexDirection="row" justifyContent="space-between">
        <Box flexDirection="row">
          <Text color={color}>▎</Text>
          <Button key={`jump-${b.id}`} plain onPress={jump}>
            <Text bold color={color}>
              {labelOf(b, fun)}
            </Text>
            <Text dimColor> {meta}</Text>
          </Button>
        </Box>
        {isSelecting ? (
          <Button key={`pick-${b.id}`} plain onPress={() => update($, selected, ids => toggled(ids, b.id))}>
            <Text color={isPicked ? 'cyan' : undefined} dimColor={!isPicked}>
              {isPicked ? '☑' : '☐'}
            </Text>
          </Button>
        ) : (
          <Box flexDirection="row" columnGap={2} flexShrink={0}>
            <Button key={`menu-${b.id}`} plain onPress={toggleMenu}>
              <Text color={isOpen ? color : undefined}>…</Text>
            </Button>
            <Button key={`remove-${b.id}`} plain onPress={() => removeBookmark($, b, view.naming)}>
              <Text color="red">×</Text>
            </Button>
          </Box>
        )}
      </Box>
      {wrapLines(b.text, width, PREVIEW_LINES).map((line, i) =>
        bar(
          `line-${b.id}-${i}`,
          <Button key={`jump-${b.id}-${i}`} plain onPress={jump}>
            <Text wrap="truncate-end">{line}</Text>
          </Button>,
        ),
      )}
      {b.note !== '' &&
        bar(
          `note-${b.id}`,
          <Button key={`jump-${b.id}-note`} plain onPress={jump}>
            <Text dimColor italic wrap="truncate-end">
              {tagsOf(b).reduce((text, t) => text.replace(t, tagLabel(fun, t)), b.note)}
            </Text>
          </Button>,
        )}
      {isEditing(view.naming, resumeId) && resumePrompt($, view, b)}
      {isOpen && cardMenu($, view, b)}
    </Box>
  )
}

/** Cards, newest first, and a button for more while there are any. */
const cardList = ($: EngineInterface, view: View, members: readonly Bookmark[], group: string, width: number) => {
  const { Text, Button } = view.elements
  const drawn = view.drawnOf(members, group)
  return [
    ...drawn.map(b => card($, view, b, width)),
    ...(members.length > drawn.length
      ? [
          <Button key={`older-${group}`} plain onPress={() => update($, older, names => [...names, group])}>
            <Text color="cyan">+{members.length - drawn.length} older</Text>
          </Button>,
        ]
      : []),
  ]
}

/** One group's heading and, unless folded, its cards indented beneath it. */
const section = ($: EngineInterface, view: View, name: string, members: readonly Bookmark[], width: number) => {
  const { Box, Text, Button } = view.elements
  const isFolded = view.folded.includes(name)
  const isNamed = name !== UNGROUPED
  const editorId = `rename:${name}`
  return (
    <Box key={`section-${name}`} flexDirection="column" rowGap={1}>
      <Box flexDirection="row" justifyContent="space-between">
        <Button key={`fold-${name}`} plain onPress={() => update($, collapsed, names => toggled(names, name))}>
          <Text dimColor>{isFolded ? '▸ ' : '▾ '}</Text>
          <Text bold dimColor={!isNamed}>
            {isNamed ? name : 'Ungrouped'}
          </Text>
          <Text dimColor>  {members.length}</Text>
        </Button>
        {isNamed && (
          <Button key={`rename-${name}`} plain onPress={() => toggleEditing($, editorId)}>
            <Text dimColor>Rename</Text>
          </Button>
        )}
      </Box>
      {isEditing(view.naming, editorId) &&
        groupEditor($, view, {
          what: editorId,
          key: `rename-${name}-editor`,
          mode: 'rename',
          current: name,
          canUngroup: false,
          // By name, not by `members`: a tag may be hiding some, and every card of the group in this tab moves.
          apply: renamed => save($, all => all.map(b => (b.group === name && view.isListed(b) ? withGroup(b, renamed) : b))),
        })}
      {!isFolded && (
        <Box flexDirection="column" rowGap={1} paddingLeft={2}>
          {cardList($, view, members, name, width - 2)}
        </Box>
      )}
    </Box>
  )
}

/** The line that acts on every ticked card. */
const selectionBar = ($: EngineInterface, view: View, chosen: readonly Bookmark[]) => {
  const { Box, Text, Button } = view.elements
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
        <Text bold color="cyan">
          {chosen.length} selected
        </Text>
        {Object.entries(GROUP_ASKS).map(([kind, { label, ask }]) => {
          const key = `group-${kind}`
          const isLocked = isBusy(view.asking, key, view.now)
          return (
            <Button
              key={key}
              plain
              onPress={async () => {
                // Its last ask is still being answered: this one would not be sent, so the ticks stay.
                if (isBusy(await readBusy($), key, await $.clock.now())) return
                // Clear first, so a second click finds nothing selected.
                await clearSelected($)
                await askOnce($, key, groupPrompt(chosen, ask))
              }}
            >
              <Text color={isLocked ? undefined : 'cyan'} dimColor={isLocked} italic={isLocked}>
                {isLocked ? `${label}…` : label}
              </Text>
            </Button>
          )
        })}
        <Button key="group-move" plain onPress={() => toggleEditing($, 'selection')}>
          <Text color="cyan">Group</Text>
        </Button>
        <Button key="group-clear" plain onPress={() => clearSelected($)}>
          <Text dimColor>Clear</Text>
        </Button>
      </Box>
      {isEditing(view.naming, 'selection') &&
        groupEditor($, view, {
          what: 'selection',
          key: 'selection-editor',
          mode: 'pick',
          current: '',
          canUngroup: chosen.some(b => b.group !== undefined),
          apply: async name => {
            await moveToGroup($, chosen.map(b => b.id), name)
            await clearSelected($)
          },
        })}
    </Box>
  )
}

const emptyPane = ({ Box, Text }: Elements[RenderSurface], title: string) => (
  <Box flexDirection="column" rowGap={1}>
    <Text bold>{title}</Text>
    <Box flexDirection="column">
      <Text dimColor>Select text in a message and click Save,</Text>
      <Text dimColor>or hover a message and click ☆.</Text>
    </Box>
    <Box flexDirection="column">
      <Text dimColor>/bm          selection or last reply</Text>
      <Text dimColor>/bm me       your last message</Text>
      <Text dimColor>/bm -- #tag  with a tag or note</Text>
      <Text dimColor>/bm-tag tag  tag the newest</Text>
      <Text dimColor>/bm-group x  put it in group x</Text>
    </Box>
  </Box>
)

export function registerPane(on: On, transcript: Transcript, preview: SelectionPreview, fun: boolean) {
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const elements = $.ui.resolve(e)
    const { Box, Text, Button } = elements
    const all = await readBookmarks($)
    if (all.length === 0) return emptyPane(elements, show(fun, '✨', 'No bookmarks yet'))

    const here = await $.session.root()
    const sessionId = await $.session.id()
    const openTab = await read($, tab)
    const isOwn = (b: Bookmark) => b.sessionId === sessionId
    const isListed = (b: Bookmark) => openTab === 'all' || isOwn(b)
    const listed = all.filter(isListed)
    const active = await read($, filter)
    const counts = new Map<string, number>()
    for (const t of listed.flatMap(tagsOf)) counts.set(t, (counts.get(t) ?? 0) + 1)
    const tags = [...counts.keys()].sort()
    const current = tags.includes(active) ? active : ''
    const matching = (current === '' ? listed : listed.filter(b => tagsOf(b).includes(current))).toReversed()
    const newest = new Set(matching.slice(0, SHOWN))
    const more = await read($, older)
    const view: View = {
      elements,
      here,
      isListed,
      now: await $.clock.now(),
      groups: groupsOf(listed),
      picked: await readSelected($),
      isSelecting: await read($, selecting),
      openId: await read($, expanded),
      asking: await readBusy($),
      folded: await read($, collapsed),
      drawnOf: (members, group) =>
        members.slice(0, members.filter(b => newest.has(b)).length + SHOWN * more.filter(name => name === group).length),
      naming: await read($, editing),
      // One without a recorded session predates that; its message may still be here.
      isElsewhere: b => b.sessionId !== undefined && !isOwn(b),
      jump: b => jumpTo($, transcript.rowOf(b, sessionId)),
      resume: async b => {
        const target = b.sessionId ?? sessionId
        if (!(await resumeSession($, target))) return
        // The mod's own `session.load` hook does not hear a swap the mod makes, so what it does is done here.
        await showSwapped($, transcript, preview)
        await jumpOnceDrawn($, transcript, b, target)
      },
      fun,
    }
    const { groups, isSelecting } = view
    const width = Math.max(20, (e.props.bodyColumns ?? e.viewport?.columns ?? 40) - 3)

    const chosen = listed.filter(b => view.picked.includes(b.id))
    const summary = groups.length > 0 ? `${groups.length} group${groups.length === 1 ? '' : 's'}` : ''

    const toggleSelecting = async () => {
      await update($, selecting, isOn => !isOn)
      await clearSelected($)
      await update($, expanded, () => '')
      await stopEditing($)
    }
    const openTabOf = (which: typeof openTab, label: string, count: number) => (
      <Button
        key={`tab-${which}`}
        plain
        onPress={async () => {
          await update($, tab, () => which)
          // What the other tab had ticked or open is out of sight now.
          await clearSelected($)
          await stopEditing($)
        }}
      >
        <Text bold={openTab === which} underline={openTab === which} dimColor={openTab !== which}>
          {label} {count}
        </Text>
      </Button>
    )
    const chip = (key: string, tag: string, label: string) => (
      <Button
        key={key}
        plain
        onPress={async () => {
          await update($, filter, () => tag)
          // A ticked card may be out of sight now.
          await clearSelected($)
          await stopEditing($)
        }}
      >
        <Text bold={current === tag} underline={current === tag} dimColor={current !== tag}>
          {label}
        </Text>
      </Button>
    )

    // Until the first group is made, the pane is a plain list with no headings.
    const cards =
      groups.length === 0
        ? cardList($, view, matching, UNGROUPED, width)
        : [...groups, UNGROUPED].flatMap(name => {
            const members = matching.filter(b => (b.group ?? UNGROUPED) === name)
            return members.length > 0 ? [section($, view, name, members, width)] : []
          })

    return (
      <Box flexDirection="column" rowGap={1}>
        <Box flexDirection="column">
          <Box flexDirection="row" flexWrap="wrap" justifyContent="space-between">
            <Box flexDirection="row" columnGap={2}>
              {openTabOf('session', 'This session', all.filter(isOwn).length)}
              {openTabOf('all', 'All', all.length)}
            </Box>
            <Button key="toggle-multi-select" plain onPress={toggleSelecting}>
              <Text color="cyan">{isSelecting ? 'Done' : 'Select multiple'}</Text>
            </Button>
          </Box>
          {summary !== '' && <Text dimColor>{summary}</Text>}
          {tags.length > 0 && (
            <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
              {chip('filter-all', '', 'All tags')}
              {tags.map(t => chip(`filter-${t}`, t, `${tagLabel(fun, t)} ${counts.get(t) ?? 0}`))}
            </Box>
          )}
        </Box>

        {isSelecting && chosen.length > 0 && selectionBar($, view, chosen)}
        {listed.length === 0 ? emptyPane(elements, 'No bookmarks in this session yet') : cards}
      </Box>
    )
  })
}
