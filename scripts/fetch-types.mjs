// Fetches the type declarations of Claude Code's mods API for `npm run typecheck`.
//
// The claude CLI writes them only in a signed-in interactive session, so CI takes the copy Anthropic
// publishes on GitHub. It names no version: COMMIT is the first update after 2.1.353, the CLI pinned in
// package.json, was released. Move both together.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'

const COMMIT = 'b8451f6802d909388562865b750d0fc6f01fa72e'
const SHA256 = '413069104bdec3c820bb3bb1e034549c00b23e60cee3c2b2ac9947eeaf514285'
const SOURCE = `https://raw.githubusercontent.com/anthropics/claude-code/${COMMIT}/mods/types/claude-code.d.ts`
const FOLDER = new URL('../.types/', import.meta.url)
const FILE = new URL('claude-code.d.ts', FOLDER)

const isExpected = content => createHash('sha256').update(content).digest('hex') === SHA256

// GitHub now and then answers 503 for a moment.
const download = async () => {
  for (const wait of [1_000, 3_000, 9_000]) {
    const response = await fetch(SOURCE).catch(() => undefined)
    if (response && response.status < 500) return response
    await sleep(wait)
  }
  return fetch(SOURCE)
}

const held = await readFile(FILE).catch(() => undefined)
if (!held || !isExpected(held)) {
  const response = await download()
  if (!response.ok) throw new Error(`${SOURCE}: HTTP ${response.status}`)
  const content = Buffer.from(await response.arrayBuffer())
  if (!isExpected(content)) throw new Error(`${SOURCE}: the content does not match SHA256`)
  await mkdir(FOLDER, { recursive: true })
  await writeFile(FILE, content)
}
