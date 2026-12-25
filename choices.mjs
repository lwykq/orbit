// What you change in this app: names, groups, pins and the archive.
// It is kept in a file of its own. The files of Claude and of the Claude app stay as they are.
import { execFile } from 'node:child_process'
import { existsSync, promises as fs } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const NOTES = "Claude's memory"
const EMPTY = { chats: {}, groups: {}, last: {}, commands: [] }

const text = (value, length) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, length)

export class Choices {
  #file
  #known = null
  #writing = Promise.resolve()

  constructor(dataFolder) {
    this.#file = path.join(dataFolder, 'choices.json')
  }

  async read() {
    this.#known ??= fs.readFile(this.#file, 'utf8').then(known => ({ ...EMPTY, ...JSON.parse(known) })).catch(() => structuredClone(EMPTY))
    return this.#known
  }

  /** One change after the other, and never half a file. */
  #save() {
    this.#writing = this.#writing.catch(() => {}).then(async () => {
      await fs.mkdir(path.dirname(this.#file), { recursive: true })
      await fs.writeFile(`${this.#file}.new`, JSON.stringify(await this.#known))
      await fs.rename(`${this.#file}.new`, this.#file)
    })
    return this.#writing
  }

  /** `change` can hold a title, a group, isPinned, isArchived and isDeleted. An empty title or group goes back to the first one. */
  async change(chat, change) {
    const { chats } = await this.read()
    const next = { ...chats[chat] }
    if ('title' in change) next.title = text(change.title, 120) || undefined
    if ('group' in change) next.group = text(change.group, 60) || undefined
    if (next.group === NOTES) throw new Error('That group is for Claude’s notes.')
    for (const name of ['isPinned', 'isArchived', 'isDeleted']) if (name in change) next[name] = change[name] === true
    chats[chat] = next
    await this.#save()
  }

  async renameGroup(from, to) {
    const name = text(to, 60)
    if (name === '' || name === NOTES || from === NOTES) throw new Error('That name does not work.')
    const { chats, groups } = await this.read()
    for (const chat of Object.values(chats)) if (chat.group === from) chat.group = name
    for (const folder of Object.keys(groups)) if (groups[folder] === from) groups[folder] = name
    groups[from] ??= name
    await this.#save()
  }

  /** The model, effort and mode picked last, and the commands Claude Code said it has. */
  async remember(change) {
    const known = await this.read()
    if (Object.entries(change).every(([name, value]) => JSON.stringify(known[name]) === JSON.stringify(value))) return
    Object.assign(known, change)
    await this.#save()
  }

  /** Puts all changes on top of what was found on this PC. */
  async arrange(found) {
    const { chats, groups, last, commands } = await this.read()
    const archived = []
    const kept = []
    const places = new Map()
    found.pages.forEach((page, i) => {
      if (page.kind !== 'chat') return places.set(i, kept.push(page) - 1)
      const mine = chats[page.session ?? page.id] ?? {}
      // Brought back from the Recycle Bin, a chat is there again.
      if (mine.isDeleted && page.hasLog !== true) return
      const next = { ...page, title: mine.title ?? page.title, home: groups[page.group] ?? page.group, group: mine.group ?? groups[page.group] ?? page.group, isPinned: mine.isPinned ?? page.isPinned === true }
      if (mine.isArchived ?? page.isArchived === true) archived.push({ id: next.id, session: next.session, title: next.title, group: next.group, at: next.at })
      else places.set(i, kept.push(next) - 1)
    })
    const links = found.links.filter(pair => pair.every(i => places.has(i))).map(pair => pair.map(i => places.get(i)))
    return { ...found, pages: kept, links, archived, last, commands }
  }
}

const TO_BIN = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName Microsoft.VisualBasic
foreach ($one in $env:TO_BIN -split '\\|') {
  if (Test-Path -LiteralPath $one -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($one, 'OnlyErrorDialogs', 'SendToRecycleBin') }
  elseif (Test-Path -LiteralPath $one) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($one, 'OnlyErrorDialogs', 'SendToRecycleBin') }
}`

/** Moves files to the Recycle Bin, where they can be brought back. */
export async function toBin(files) {
  const there = files.filter(file => existsSync(file))
  if (there.length === 0) return
  const folder = process.env.GALAXY_BIN
  if (folder !== undefined) for (const file of there) await fs.rename(file, path.join(folder, path.basename(file)))
  else if (process.platform === 'win32') {
    const shell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    await run(shell, ['-NoProfile', '-NonInteractive', '-Command', TO_BIN], { env: { ...process.env, TO_BIN: there.join('|') }, windowsHide: true })
  } else throw new Error('Deleting only works on Windows.')
  if (there.some(file => existsSync(file))) throw new Error('Windows did not let go of that chat. Try it again in a moment.')
}
