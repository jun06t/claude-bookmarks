# Claude Bookmarks

A [Claude Code](https://claude.com/claude-code) mod for keeping the parts of a conversation you will want again. Select a passage of a reply, save it, and later jump from the list back to the message it came from.

This is an unofficial, community-made mod. It is not made, endorsed or supported by Anthropic.

## Install

Tested with Claude Code 2.1.353 and 2.1.358 on macOS. Check yours with `claude --version`; older versions may not load it.

```sh
claude plugin install bookmarks --marketplace jun06t/claude-bookmarks
```

This adds the repository as a plugin marketplace and installs the mod for all your projects. Sessions you start from then on load it. To remove it, run `claude plugin uninstall bookmarks@claude-bookmarks`.

To try it without installing, clone the repository and run `claude --plugin-dir /path/to/claude-bookmarks`. That loads the mod for that session only.

Then type `/tui fullscreen`: selecting with the mouse and clicking need fullscreen mode.

If you have the original [claude-mod-bookmarks](https://github.com/thrishma/claude-mod-bookmarks) installed, turn it off first. Both are named `bookmarks` and answer the same commands. See also [Bringing bookmarks over](#bringing-bookmarks-over).

```sh
claude plugin disable bookmarks@claude-mod-bookmarks
```

## Save a passage and return to it

1. Select text in the conversation with the mouse. A preview appears above the prompt and stays until you click **Save** or **Cancel**, or select something else. Clicking elsewhere does not close it, because Claude Code does not tell mods about that click.
2. Click **Save** to keep exactly that passage, or **Cancel** to drop it. Typing `/bm` saves it too, until you send another prompt or command.
3. Open the list with `/bookmarks`.
4. Click a card's text to jump to the original message.

A card from another session, under **All**, first asks whether to resume that session:

- **Resume and jump** swaps the conversation in this terminal for that session, then goes to the message. The one you leave is saved, as with `/resume`. This does not work while Claude is answering.
- **Copy command** copies a command that resumes the session in another terminal, so this one stays as it is. Click the card again there to jump. This needs the mod [installed](#install): if you load it with `--plugin-dir`, add that to the command.

A session started in another folder offers only **Copy command**, because Claude Code can swap only between sessions started in the same folder.

If Claude Code no longer has the session or the message, the mod says so.

## Commands

| Command | What it does |
| --- | --- |
| `/bm` | Saves the text Claude Code reports as selected or, with none, Claude's last reply |
| `/bm me` | Saves your last message |
| `/bm <words>` | Saves the latest message containing those words |
| `/bm … -- <note>` | Adds a note. `#words` in it become tags |
| `/bookmarks` | Opens the list |
| `/bm-tag <tag> [tag…]` | Tags this session's newest bookmark |
| `/bm-group [name]` | Moves the ticked bookmarks, or this session's newest, to a group. Without a name, takes them out |

You can also hover a message or a tool call and click **☆** to save all of it; click **★** to remove that. Passages you saved from a message frame it but leave its star alone: remove those with **×** in the list. A tool call is saved with its result, up to 8,000 characters.

## The list

- **This session** lists what you saved in the current session, and **All** lists every session and project. Resuming a session with `claude --resume` brings its list back; `/clear` starts an empty one.
- **×** at a card's upper right removes the bookmark.
- **…** opens its menu:
  - **Explain**, **TL;DR**, **In code** and **Verify** each send Claude a prompt about the bookmark.
  - **Copy**, **Group** and **Color** act on the card.
- **Select multiple** shows checkboxes. Tick cards to group them together, or to ask Claude to connect them, make a checklist, or write a design note. **Done** hides the checkboxes.
- Tag chips at the top filter the list, and untick what you had ticked. Click a group's heading to fold it.
- The newest 50 cards are shown. **+N older** at the end of the list, or of a group, brings in 50 more.

To replace emoji with plain symbols, turn off **Emoji** for this mod in `/config`.

## Where bookmarks are stored

Bookmarks stay on your machine, in an unencrypted JSON file under `~/.claude/plugins/store/`. Each holds the saved text and the path of the project it was saved in, so don't bookmark secrets. Their text reaches Claude only when you press a button that asks Claude. One file covers all your sessions and projects: under **All**, a card from another project shows that project's folder name. It holds up to 500; after that, the oldest is dropped. Sessions open at the same time share one list, and each shows the others' changes the next time it saves or starts.

Claude Code deletes a mod's stored data when no session has used it for [`cleanupPeriodDays`](https://code.claude.com/docs/en/settings-reference#cleanupperioddays).

### Bringing bookmarks over

The saved format is the original mod's plus the session a bookmark was saved in and the folder that was started in, and either mod can read the other's. Bookmarks made with the original have no session recorded: they appear only under **All**. Pins made there have no effect here, but stay in the file. Also, Claude Code keeps a separate file for each way a mod is loaded. The names below were observed with Claude Code 2.1.358 and are not documented:

| Loaded as | File in `~/.claude/plugins/store/` |
| --- | --- |
| The original, from its marketplace | `bookmarks_claude-mod-bookmarks-9c098777a17b.json` |
| This mod, installed | `bookmarks_claude-bookmarks-15ad022cc50d.json` |
| Either mod, with `--plugin-dir` | `bookmarks_inline-2b3395bbdcfb.json` |

Bookmarks made one way therefore do not appear when the mod is loaded another way. To bring them over, quit every Claude Code session, back up the folder and copy the file. From the original's marketplace install:

```sh
cp -R ~/.claude/plugins/store ~/bookmarks-backup &&
cd ~/.claude/plugins/store &&
cp -n bookmarks_claude-mod-bookmarks-9c098777a17b.json bookmarks_claude-bookmarks-15ad022cc50d.json
```

If yours were made with `--plugin-dir`, copy `bookmarks_inline-2b3395bbdcfb.json` instead.

The backup covers every mod's data. If you set `CLAUDE_CONFIG_DIR`, use that folder in place of `~/.claude`.

`-n` keeps a destination file that already exists, so nothing is copied then. Look inside it first: if its `list` is empty, rename that file and run the command again. If it holds bookmarks, copying would replace them, as there is no merge.

## Development

You need Node.js at the version in `.node-version`. The Claude Code CLI and TypeScript are development dependencies, pinned in `package-lock.json`; the mod itself has none.

```sh
npm ci
npm run check
```

`npm run check` runs the same four checks as CI. None needs a Claude login or an API key.

| Command | What it checks |
| --- | --- |
| `npm run validate` | The manifest and hooks, with `claude plugin validate .` |
| `npm run typecheck` | Types, against a pinned copy of Anthropic's published declarations, downloaded on first use |
| `npm test` | Behavior, with `claude plugin test .` and an empty, temporary Claude configuration, so your own bookmarks are never touched |
| `npm run whitespace` | Whitespace errors in tracked files, with `git diff --check` |

Start reading at `hooks/register.tsx`, which connects each event to the file that handles it:

| File in `hooks/` | What it holds |
| --- | --- |
| `selection.ts` | Reading the selection, the preview, Save and Cancel |
| `store.ts` | Loading and saving bookmarks |
| `pane.tsx` | The list, its cards and their actions |
| `jump.ts` | Finding the original message and scrolling to it |
| `star.tsx` | The ☆ on messages and tool calls |
| `asks.ts` | The prompts sent to Claude |
| `bookmark.ts` | Plain functions on a bookmark: tags, groups, colors, text |

Claude Code reads the source of a mod before loading it, which limits how files can share code. A function that receives `$` or `on` from another file must be a `function` declaration, and an `atom` can be read only in the file that declares it. `npm run validate` reports violations.

## Credits

Derived from [thrishma/claude-mod-bookmarks](https://github.com/thrishma/claude-mod-bookmarks) at commit [`219c49c`](https://github.com/thrishma/claude-mod-bookmarks/commit/219c49ce05aa93d53640da21c0adccc46cb8c489), by thrishma.

## License

MIT, with the original copyright notice. See [LICENSE](LICENSE).
