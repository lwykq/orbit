// What you change in this app: names, groups, pins and the archive.
// It is kept in a file of its own. The files of Claude and of the Claude app stay as they are.
import { execFile } from 'node:child_process'
import { existsSync, promises as fs } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const NOTES = "Claude's memory"
const EMPTY = { chats: {}, groups: {}, projects: {}, last: {}, commands: [], tasks: [], limits: null }
const COLORS = 8
/** What fits into a project. Claude reads its words in every chat, so they stay short. */
const MOST = { words: 8000, about: 200, todos: 200, todo: 300, files: 40 }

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
    const { chats, groups, projects } = await this.read()
    if (projects[name] !== undefined) throw new Error('There is already a project with that name.')
    if (projects[from] !== undefined) {
      projects[name] = projects[from]
      delete projects[from]
    }
    for (const chat of Object.values(chats)) if (chat.group === from) chat.group = name
    for (const folder of Object.keys(groups)) if (groups[folder] === from) groups[folder] = name
    groups[from] ??= name
    await this.#save()
  }

  /**
   * Changes a project, or makes it. Every group of chats can be one: it then has words for Claude, files, to-dos,
   * a color, a folder, and a usual model, effort and mode.
   */
  async changeProject(name, change, first = {}) {
    const known = text(name, 60)
    if (known === '' || known !== name || known === NOTES) throw new Error('That name does not work.')
    const { projects } = await this.read()
    if (change.isNew && projects[known] !== undefined) throw new Error('There is already a project with that name.')
    const next = { about: '', words: '', color: null, folder: '', files: [], todos: [], how: {}, isOwn: change.isNew === true, made: Date.now(), ...first, ...projects[known] }
    if ('about' in change) next.about = text(change.about, MOST.about)
    if ('words' in change) next.words = String(change.words ?? '').trim().slice(0, MOST.words)
    if ('color' in change) next.color = Number.isInteger(change.color) && change.color >= 0 && change.color < COLORS ? change.color : null
    if ('folder' in change) next.folder = String(change.folder ?? '')
    if ('how' in change) next.how = Object.fromEntries(['model', 'effort', 'mode'].map(key => [key, text(change.how?.[key], 60)]))
    if ('todos' in change) next.todos = change.todos.slice(0, MOST.todos).map(todo => ({ text: text(todo.text, MOST.todo), isDone: todo.isDone === true })).filter(todo => todo.text !== '')
    if ('files' in change) next.files = change.files.slice(0, MOST.files).map(file => ({ name: text(file.name, 120), file: String(file.file) }))
    projects[known] = next
    await this.#save()
    return next
  }

  async project(name) {
    return (await this.read()).projects[name] ?? null
  }

  async hasOwnProjects() {
    return Object.values((await this.read()).projects).some(project => project.isOwn)
  }

  /** Forgets a project. Its chats stay and go back to where they were first. */
  async dropProject(name) {
    const { chats, groups, projects } = await this.read()
    delete projects[name]
    for (const chat of Object.values(chats)) if (chat.group === name) delete chat.group
    for (const folder of Object.keys(groups)) if (groups[folder] === name) delete groups[folder]
    await this.#save()
  }

  /** What Claude is told about a chat's project, or nothing. Files are only named, so Claude reads them when it needs them. */
  async wordsFor(name) {
    const project = await this.project(name)
    if (project === null || (project.words === '' && project.files.length === 0)) return ''
    return [
      `This chat belongs to the project "${name}".${project.about && ` ${project.about}`}`,
      project.words && `What the person you work with wants in this project:\n${project.words}`,
      project.files.length > 0 && `Files of this project. Read one when it helps:\n${project.files.map(file => `- ${file.file}`).join('\n')}`,
    ].filter(Boolean).join('\n\n')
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
    const { chats, groups, projects, last, commands, limits } = await this.read()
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
    return { ...found, pages: kept, links, archived, last, commands, limits: limits ?? found.limits ?? null, projects: { ...found.projects, ...projects } }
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
  const folder = process.env.ORBIT_BIN
  if (folder !== undefined) for (const file of there) await fs.rename(file, path.join(folder, path.basename(file)))
  else if (process.platform === 'win32') {
    const shell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    await run(shell, ['-NoProfile', '-NonInteractive', '-Command', TO_BIN], { env: { ...process.env, TO_BIN: there.join('|') }, windowsHide: true })
  } else throw new Error('Deleting only works on Windows.')
  if (there.some(file => existsSync(file))) throw new Error('Windows did not let go of that chat. Try it again in a moment.')
}
