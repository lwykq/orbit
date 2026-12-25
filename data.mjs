// Collects everything the galaxy shows: chats, notes and tokens.
// Reads local files only: no network and no model, so running it costs no tokens.
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const HERE = path.dirname(fileURLToPath(import.meta.url))
const HOME = os.homedir()
const CONFIG = process.env.CLAUDE_CONFIG_DIR ?? path.join(HOME, '.claude')
const LOGS = path.join(CONFIG, 'projects')
const LOCAL = process.env.LOCALAPPDATA ?? path.join(HOME, 'AppData', 'Local')
const APP_ROOTS = [
  path.join(LOCAL, 'Claude-Data'),
  path.join(process.env.APPDATA ?? path.join(HOME, 'AppData', 'Roaming'), 'Claude'),
  path.join(HOME, 'Library', 'Application Support', 'Claude'),
]

export const CHAT_ID = /^local_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const MEMORY = "Claude's memory"
const MAX_IDEAS = 40
const IDEA_LENGTH = 260
const ANSWER_LENGTH = 6000
/** A line longer than this is a pasted picture or file, never something typed. */
const MAX_LINE = 400_000

const RUNNING = path.join(CONFIG, 'sessions')

/** The chats some Claude window has open right now: session, program and if it is working. */
export async function runningChats() {
  const files = (await list(RUNNING)).map(file => file.name).filter(name => name.endsWith('.json'))
  const found = []
  for (const file of files) {
    try {
      const { pid, sessionId, status } = JSON.parse(await fs.readFile(path.join(RUNNING, file), 'utf8'))
      process.kill(pid, 0)
      found.push({ pid, session: sessionId, isBusy: status === 'busy' })
    } catch {
      // Gone since.
    }
  }
  return found
}

const list = folder => fs.readdir(folder, { withFileTypes: true }).catch(() => [])
const clip = (text, length) => (text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text)
const oneLine = text => text.replace(/\s+/g, ' ').trim()

const words = slug => {
  const text = slug.replace(/[-_]+/g, ' ').trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function folderName(cwd) {
  const name = path.posix.basename(String(cwd ?? '').replaceAll('\\', '/').replace(/\/+$/, ''))
  return name === '' || name.startsWith('scratch-') || path.resolve(String(cwd)) === HOME ? 'Quick chats' : words(name)
}

// ---------------------------------------------------------------- chats

async function sessionFolders() {
  const found = []
  // Windows can move what an app from the store writes into a folder of its own.
  const packages = path.join(LOCAL, 'Packages')
  const stores = (await list(packages)).filter(item => item.name.startsWith('Claude_')).map(item => path.join(packages, item.name, 'LocalCache', 'Roaming', 'Claude'))
  for (const root of [...APP_ROOTS, ...stores]) {
    for (const entry of (await list(root)).filter(item => item.isDirectory())) {
      const folder = path.join(root, entry.name)
      if (entry.name === 'claude-code-sessions') found.push(folder)
      else if (entry.name.startsWith('claude_')) found.push(path.join(folder, 'claude-code-sessions'))
    }
  }
  return found
}

/** The app keeps one small file per chat, by account and then by organization. */
async function readChats() {
  const files = []
  for (const root of await sessionFolders()) {
    for (const account of await list(root)) {
      for (const team of await list(path.join(root, account.name))) {
        const folder = path.join(root, account.name, team.name)
        for (const file of await list(folder)) {
          if (CHAT_ID.test(path.basename(file.name, '.json'))) files.push(path.join(folder, file.name))
        }
      }
    }
  }
  const chats = await Promise.all(
    files.map(file =>
      fs
        .readFile(file, 'utf8')
        .then(JSON.parse)
        // Half written just now: the next reading has it.
        .catch(() => null),
    ),
  )
  const seen = new Set()
  return chats.filter(chat => chat !== null && chat.title && !seen.has(chat.sessionId) && seen.add(chat.sessionId))
}

/**
 * How the Claude app sorts its chats: the sections of its side bar, and the chats you moved into a project of claude.ai.
 * The app only keeps the number of such a project, so its name can stand in edition.json.
 */
async function readPlaces(names) {
  const groups = new Map()
  const moved = new Set()
  for (const folder of await sessionFolders()) {
    try {
      const known = JSON.parse(await fs.readFile(path.join(folder, '..', 'claude_desktop_config.json'), 'utf8')).preferences?.epitaxyPrefs ?? {}
      for (const { groups: sections, assignments } of Object.values(known['dframe-group-scopes'] ?? {})) {
        const nameOf = new Map(sections.map(section => [section.id, clip(oneLine(section.name), 60)]))
        for (const [chat, section] of Object.entries(assignments)) if (nameOf.get(section)) groups.set(chat.slice(chat.indexOf(':') + 1), nameOf.get(section))
      }
      for (const [chat, project] of Object.entries(known).flatMap(([key, value]) => (key.includes('movedLocalSessions') ? value : []))) {
        moved.add(chat)
        if (names[project] !== undefined) groups.set(chat, names[project])
      }
    } catch {
      // No such file, or a newer Claude app keeps this in another way. Then the folders sort the chats.
    }
  }
  return { groups, moved }
}

/** Chats started in this window. Once the Claude app has one too, the app's own entry counts. */
async function readOwnChats(dataFolder, appChats) {
  const own = await fs.readFile(path.join(dataFolder, 'chats.json'), 'utf8').then(JSON.parse).catch(() => [])
  const known = new Set(appChats.map(chat => chat.cliSessionId))
  return own
    .filter(chat => !known.has(chat.session))
    .map(chat => ({ sessionId: chat.session, cliSessionId: chat.session, title: chat.title, cwd: chat.cwd, createdAt: chat.made, isOwn: true }))
}

/** Chats from a terminal or an editor, which the Claude app has no entry for. */
async function readTerminalChats(dataFolder, known) {
  const cacheFile = path.join(dataFolder, 'terminal.json')
  const cache = await fs.readFile(cacheFile, 'utf8').then(JSON.parse).catch(() => ({}))
  const next = {}
  for (const [session, file] of await logFiles()) {
    next[session] = cache[session] ?? (await readStart(file))
  }
  if (Object.keys(next).length !== Object.keys(cache).length) await fs.writeFile(cacheFile, JSON.stringify(next))
  return Object.entries(next)
    .filter(([session, start]) => start.isTerminal && !known.has(session))
    .map(([session, start]) => ({ sessionId: session, cliSessionId: session, title: '', cwd: start.cwd, createdAt: start.made, isOwn: true }))
}

/** Which program made a log, where and when. It is on one of the first lines. */
async function readStart(file) {
  const handle = await fs.open(file, 'r')
  const { buffer, bytesRead } = await handle.read(Buffer.alloc(65_536), 0, 65_536, 0).finally(() => handle.close())
  const entries = buffer.toString('utf8', 0, bytesRead).split('\n').map(parse)
  const first = entries.find(entry => entry.entrypoint !== undefined) ?? {}
  return { isTerminal: /^(cli|claude-(?!desktop).+)$/.test(first.entrypoint ?? ''), cwd: first.cwd, made: Date.parse(first.timestamp) || 0 }
}

async function allChats(dataFolder) {
  const chats = await readChats()
  const own = await readOwnChats(dataFolder, chats)
  const known = new Set([...chats, ...own].map(chat => chat.cliSessionId))
  return [...chats, ...own, ...(await readTerminalChats(dataFolder, known))]
}

/** The folder most chats are in, where a new one starts. */
function usualFolder(chats) {
  const counts = new Map()
  for (const { cwd } of chats) if (cwd && folderName(cwd) !== 'Quick chats') counts.set(cwd, (counts.get(cwd) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? HOME
}

/** What the chat engine needs to go on with a chat: its session, folder and log. */
export async function chatSource(dataFolder, id) {
  const chats = await allChats(dataFolder)
  if (id === 'new') return { cwd: usualFolder(chats) }
  const chat = chats.find(one => one.sessionId === id || one.cliSessionId === id)
  if (chat === undefined) return null
  return { id: chat.sessionId, session: chat.cliSessionId, cwd: chat.cwd ?? HOME, log: (await logFiles()).get(chat.cliSessionId) ?? '', isTyped: entry => typedText(entry) !== '' }
}

// ---------------------------------------------------------------- transcripts

const isTyped = text =>
  text !== '' && !/^(<|Caveat:|\[Request interrupted|This session is being continued)/.test(text)

function typedText(entry) {
  if (entry.type !== 'user' || entry.isMeta || entry.isSidechain || entry.isCompactSummary) return ''
  if (entry.origin?.kind !== undefined && entry.origin.kind !== 'human') return ''
  const { content } = entry.message ?? {}
  const text = typeof content === 'string' ? content : (content ?? []).filter(part => part.type === 'text').map(part => part.text).join(' ')
  const clean = oneLine(text.replace(/<pasted_content[\s\S]*?<\/pasted_content[^>]*>/g, ' (pasted text) '))
  return isTyped(clean) ? clean : ''
}

const parse = line => {
  try {
    return JSON.parse(line.toString())
  } catch {
    return {}
  }
}

const answerText = entry =>
  (entry.message?.content ?? []).filter(part => part.type === 'text').map(part => part.text).join('\n\n').trim()

/** Reads what a log gained since last time: what was typed, the last answer, the notes it wrote. */
async function readLog(file, before) {
  const { size } = await fs.stat(file)
  const known = before !== undefined && before.size <= size ? before : { size: 0, ideas: [], answer: null, notes: [] }
  if (known.size === size) return known

  const handle = await fs.open(file, 'r')
  const buffer = Buffer.alloc(size - known.size)
  await handle.read(buffer, 0, buffer.length, known.size).finally(() => handle.close())

  const ideas = [...known.ideas]
  const notes = new Set(known.notes)
  let answered = null
  let start = 0
  for (let end = buffer.indexOf(10); end !== -1; end = buffer.indexOf(10, start)) {
    const line = buffer.subarray(start, end)
    start = end + 1
    if (line.length > MAX_LINE) continue
    if (line.includes('"type":"user"') && !line.includes('"tool_result"')) {
      const entry = parse(line)
      const text = typedText(entry)
      if (text !== '') ideas.push({ text: clip(text, IDEA_LENGTH), at: Date.parse(entry.timestamp) || 0 })
    } else if (line.includes('"type":"assistant"') && !line.includes('"isSidechain":true')) {
      if (line.includes('"end_turn"') && line.includes('"type":"text"')) answered = line
      if (line.includes('"name":"Write"') || line.includes('"name":"Edit"')) {
        for (const match of line.toString('utf8').matchAll(/"file_path":"[^"]*memory[\\/]+([\w-]+)\.md"/g)) notes.add(match[1])
      }
    }
  }
  const answer = answered === null ? known.answer : clip(answerText(parse(answered)), ANSWER_LENGTH)
  // Only whole lines count as read, so one still being written is read next time.
  return { size: known.size + start, ideas, answer, notes: [...notes] }
}

async function logFiles() {
  const files = new Map()
  for (const folder of await list(LOGS)) {
    for (const file of await list(path.join(LOGS, folder.name))) {
      if (file.name.endsWith('.jsonl')) files.set(file.name.slice(0, -6), path.join(LOGS, folder.name, file.name))
    }
  }
  return files
}

async function readLogs(chats, cacheFile) {
  const files = await logFiles()
  const cache = await fs.readFile(cacheFile, 'utf8').then(JSON.parse).catch(() => ({}))
  const next = {}
  const queue = chats.map(chat => files.get(chat.cliSessionId)).filter(Boolean)
  const worker = async () => {
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) next[file] = await readLog(file, cache[file])
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  await fs.writeFile(cacheFile, JSON.stringify(next))

  return { files, of: chat => next[files.get(chat.cliSessionId)] ?? { ideas: [], answer: null, notes: [] } }
}

// ---------------------------------------------------------------- notes

/** Without the marks and links of Markdown. */
const plain = text =>
  oneLine(
    text
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^\s*[-•*] /, '')
      .replace(/[*`]+/g, ''),
  )

async function readNotes() {
  const notes = []
  for (const folder of await list(LOGS)) {
    const memory = path.join(LOGS, folder.name, 'memory')
    const files = (await list(memory)).map(file => file.name).filter(name => name.endsWith('.md') && name !== 'MEMORY.md')
    if (files.length === 0) continue
    const index = await fs.readFile(path.join(memory, 'MEMORY.md'), 'utf8').catch(() => '')
    const titles = new Map([...index.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)].map(match => [match[2], match[1]]))
    for (const file of files) {
      const full = path.join(memory, file)
      const [source, { mtimeMs, birthtimeMs }] = await Promise.all([fs.readFile(full, 'utf8'), fs.stat(full)])
      const [, head = '', body = source] = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(source) ?? []
      const field = name => new RegExp(`^\\s*${name}:\\s*(.+)$`, 'm').exec(head)?.[1].trim() ?? ''
      const slug = path.basename(file, '.md')
      notes.push({
        slugs: [slug, field('name')],
        title: titles.get(file) ?? words(slug),
        about: plain(field('description').replace(/^"(.*)"$/, '$1')),
        body: body.trim(),
        at: mtimeMs,
        made: birthtimeMs > 0 ? Math.min(birthtimeMs, mtimeMs) : mtimeMs,
        wants: [...body.matchAll(/\[\[([^\]|#]+)/g)].map(match => match[1].trim()),
        facts: body
          .split(/\r?\n\s*\r?\n|\r?\n(?=\s*[-*] )/)
          .map(part => plain(part.replace(/^\s*[-*] /, '')))
          .filter(part => part.length > 12),
      })
    }
  }
  return notes
}

// ---------------------------------------------------------------- all of it

async function readTokens(dataFolder) {
  const { stdout } = await run(process.execPath, [path.join(HERE, 'count.mjs')], {
    env: { ...process.env, ORBIT_DATA: dataFolder },
    maxBuffer: 8e6,
    windowsHide: true,
  })
  return JSON.parse(stdout)
}

/** How often something was asked, by weekday (Sunday first) and hour. */
function countHours(logs) {
  const week = Array.from({ length: 7 }, () => Array(24).fill(0))
  for (const { at } of logs.flatMap(log => log.ideas)) {
    const time = new Date(at)
    if (at > 0) week[time.getDay()][time.getHours()] += 1
  }
  return week
}

const WAITS = new Set(['blocked', 'review_ready', 'needs_input'])

function chatPage(chat, log, busy, hasLog) {
  const last = chat.postTurnSummary ?? {}
  return {
    id: chat.sessionId,
    session: chat.cliSessionId,
    kind: 'chat',
    group: chat.section ?? folderName(chat.cwd),
    folder: chat.cwd ?? HOME,
    isPinned: chat.isStarred === true,
    isArchived: chat.isArchived === true,
    hasLog,
    title: oneLine(chat.title) || clip(log.ideas[0]?.text ?? '', 60),
    isBusy: busy.has(chat.cliSessionId),
    at: chat.lastActivityAt ?? chat.createdAt ?? 0,
    made: chat.createdAt ?? 0,
    about: plain(last.status_detail ?? ''),
    waits: WAITS.has(last.status_category) ? plain(last.needs_action || last.status_detail || '') : '',
    body: log.answer ?? '',
    asked: log.ideas.length,
    ideas: log.ideas.slice(-MAX_IDEAS),
  }
}

const notePage = (note, i) => ({
  id: `note_${i}_${note.slugs[0]}`,
  kind: 'note',
  group: MEMORY,
  title: note.title,
  at: note.at,
  made: note.made,
  about: note.about,
  waits: '',
  body: note.body,
  asked: note.facts.length,
  ideas: note.facts.slice(0, MAX_IDEAS).map(fact => ({ text: clip(fact, IDEA_LENGTH), at: note.at })),
})

function linkPages(chats, logs, notes, pages) {
  const byId = new Map(pages.map((page, i) => [page.id, i]))
  const bySlug = new Map(notes.flatMap((note, i) => note.slugs.map(slug => [slug, chats.length + i])))
  const seen = new Set()
  const add = (from, to) => {
    if (from === undefined || to === undefined || from === to) return
    seen.add(from < to ? `${from},${to}` : `${to},${from}`)
  }
  chats.forEach((chat, i) => {
    add(byId.get(chat.displayParentSessionId), i)
    logs[i].notes.forEach(slug => add(i, bySlug.get(slug)))
  })
  notes.forEach((note, i) => note.wants.forEach(slug => add(chats.length + i, bySlug.get(slug))))
  return [...seen].map(pair => pair.split(',').map(Number))
}

export async function collect(dataFolder, names = {}, findBrief = async () => null) {
  await fs.mkdir(dataFolder, { recursive: true })
  const [all, places, notes, running, tokens] = await Promise.all([
    allChats(dataFolder),
    readPlaces(names),
    readNotes(),
    runningChats(),
    // The galaxy still opens when the count fails; the card then says why.
    readTokens(dataFolder).catch(error => ({ error: String(error.message ?? error) })),
  ])
  const { files, of } = await readLogs(all, path.join(dataFolder, 'logs.json'))
  const found = all.filter(chat => chat.title !== '' || of(chat).ideas.length > 0)
  for (const chat of found.filter(one => one.isOwn)) chat.lastActivityAt = of(chat).ideas.at(-1)?.at ?? chat.createdAt
  for (const chat of found) {
    const section = places.groups.get(chat.sessionId)
    if (section !== MEMORY) chat.section = section
    // The app puts a chat away when it moves into a project. Here it stays a star of that project.
    if (places.moved.has(chat.sessionId)) chat.isArchived = false
  }
  const chats = found.sort((a, b) => (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0))
  const logs = chats.map(of)
  const busy = new Set(running.filter(one => one.isBusy).map(one => one.session))
  const pages = [...chats.map((chat, i) => chatPage(chat, logs[i], busy, files.has(chat.cliSessionId))), ...notes.map(notePage)]

  return {
    name: tokens.name ?? 'you',
    now: Date.now(),
    pages,
    links: linkPages(chats, logs, notes, pages),
    hours: countHours(logs.filter((_, i) => !chats[i].isArchived)),
    brief: await findBrief(chats.filter(chat => !chat.isArchived), files),
    tokens,
  }
}
