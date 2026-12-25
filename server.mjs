// Serves the galaxy to its own window on this PC, and nobody else.
// Only 127.0.0.1 is listened on, and every private answer needs a key made at start.
import { spawn } from 'node:child_process'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, promises as fs } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { Chats, cleanEnv, findClaude, isFolder } from './chat.mjs'
import { Choices, toBin } from './choices.mjs'
import { chatSource, collect } from './data.mjs'
import { demoChanges, demoChat, demoData, demoTools } from './demo.mjs'
import { openElsewhere, readChanges, readChat } from './log.mjs'
import { Schedule } from './schedule.mjs'
import { changeTools, readTools } from './tools.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PAGE = path.join(HERE, 'page')
/** Shows made-up chats, for a first look or a picture. */
const IS_DEMO = process.argv.includes('--demo')
/** What this copy is called, and where it keeps its own files. */
const EDITION = { title: 'Orbit', ...JSON.parse(await fs.readFile(process.env.ORBIT_EDITION ?? path.join(HERE, 'edition.json'), 'utf8').catch(() => '{}')) }
const DATA = process.env.ORBIT_DATA ?? EDITION.data ?? path.join(HERE, '.data')
const MAX_BODY = 24_000_000
/** The server leaves this long after its last window closed. */
const LINGER = 12_000
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }
const SAFE = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
}

const key = randomBytes(24).toString('hex')
const isKey = given => typeof given === 'string' && given.length === key.length && timingSafeEqual(Buffer.from(given), Buffer.from(key))

const windows = new Set()
const choices = new Choices(DATA)
const emit = event => {
  const { commands, limits } = event
  if (commands || limits) choices.remember(commands ? { commands } : { limits }).catch(() => {})
  windows.forEach(res => res.write(`data: ${JSON.stringify(event)}\n\n`))
}
const chats = new Chats({ key, emit, dataFolder: DATA, port: () => server.address().port })

let leaving = null
function leaveSoon() {
  clearTimeout(leaving)
  if (process.argv.includes('--stay')) return
  leaving = setTimeout(() => {
    // An answer still being written gets to finish first, but nobody is left to say yes or no.
    if (chats.isWorking() && !chats.isAsking()) return leaveSoon()
    chats.stopAll()
    process.exit(0)
  }, LINGER)
}

async function readBody(req) {
  const parts = []
  let size = 0
  for await (const part of req) {
    size += part.length
    if (size > MAX_BODY) throw new Error('Too big.')
    parts.push(part)
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')
}

const reply = (res, body, status = 200) => {
  res.writeHead(status, { ...SAFE, 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

/** Opens a window that gets Claude Code from Anthropic if it is missing, and lets you sign in there. */
function openSetup() {
  if (process.platform !== 'win32') return false
  spawn('cmd.exe', ['/d', '/c', 'start', 'Claude Code', path.join(HERE, 'setup-claude.cmd')], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
  return true
}

/** Your chats, or made-up ones as long as there are none. */
async function read() {
  if (IS_DEMO) return demoData()
  const found = await collect(DATA, EDITION.projects)
  return found.pages.length > 0 || (await choices.hasOwnProjects()) ? found : { ...(await demoData()), name: found.name, isExample: true }
}

let reading = null
const data = () => {
  reading ??= read().finally(() => {
    reading = null
  })
  return reading
}

/** A made-up project as it was before anything changed in it. */
const firstOf = async name => ((await choices.project(name)) === null ? (await data()).projects?.[name] : undefined)

/** Keeps a file in our own folder, where Claude may read it. Gives its place. */
async function keepFile({ name, data: bytes }) {
  const safe = path.basename(String(name)).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-120)
  const file = path.join(DATA, 'files', randomBytes(4).toString('hex'), safe || 'file')
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, Buffer.from(String(bytes), 'base64'))
  return file
}

/** These open with the program you use for them. Everything else is only shown in its folder, never started. */
const OPENS = /\.(html?|pdf|png|jpe?g|gif|webp|svg|mp4|webm|mp3|wav|txt|md|csv|docx|xlsx|pptx)$/i

function openFile(file, isPlace) {
  if (process.platform !== 'win32') throw new Error('Opening files only works on Windows.')
  const target = path.normalize(file)
  spawn('explorer.exe', [isPlace || !OPENS.test(target) ? `/select,"${target}"` : `"${target}"`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref()
}

/** Goes on with a chat in a black window, where Claude Code can do everything it can. */
function openTerminal({ session, cwd }) {
  const found = findClaude()
  if (process.platform !== 'win32' || found === null) throw new Error('That needs Windows and Claude Code.')
  spawn('cmd.exe', ['/d', '/c', 'start', 'Claude Code', ...found, '--resume', session], { cwd, env: cleanEnv(), detached: true, stdio: 'ignore', windowsHide: true }).unref()
}

const schedule = new Schedule(choices, async ({ name, words, project }) => {
  const known = project === '' ? null : await choices.project(project)
  const { model = '', effort = '', mode = '' } = known !== null && Object.values(known.how).some(Boolean) ? known.how : (await choices.read()).last
  const { chat } = await chats.say({ text: words, folder: known?.folder && isFolder(known.folder) ? known.folder : '', model, effort, mode, words: known === null ? '' : await choices.wordsFor(project) })
  await choices.change(chat, { group: project || 'Scheduled', title: `${name}, ${new Date().toLocaleDateString('en', { day: 'numeric', month: 'short' })}` })
  return chat
})

/** A chat by its id, with the name its changes are kept under. Made-up chats have no source. */
async function find(id) {
  if (demoChat(String(id)) !== null) return { key: String(id), source: null }
  const source = await chatSource(DATA, String(id))
  if (source === null || source.session === undefined) throw new Error('That chat is not on this PC any more.')
  return { key: source.session, source }
}

const answers = {
  'GET /data': async (_, res) => reply(res, { ...(await choices.arrange(await data())), title: EDITION.title }),
  'GET /chat': async (url, res) => {
    const id = url.searchParams.get('id') ?? ''
    const part = { find: Number(url.searchParams.get('find') ?? 0), isWhole: url.searchParams.has('whole') }
    const example = demoChat(id)
    if (example !== null) return reply(res, example)
    const found = await readChat(DATA, id, { ...part, ours: chats.pids() })
    reply(res, { ...found, ...chats.live(found.chat) })
  },
  'POST /say': async (_, res, body) => {
    if (findClaude() === null) return reply(res, { isMissing: true })
    const { model = '', effort = '', mode = '', project = '' } = body
    // A project can have its own usual model. That one is not remembered for the other chats.
    const own = (await choices.project(project))?.how ?? {}
    if (!Object.values(own).some(Boolean)) await choices.remember({ last: { model, effort, mode } })
    const sent = await chats.say({ ...body, words: project === '' ? '' : await choices.wordsFor(project) })
    if (project !== '' && sent.chat && (!body.id || body.isCopy)) await choices.change(sent.chat, { group: project })
    reply(res, sent)
  },
  'POST /stop': async (_, res, body) => reply(res, { ok: chats.stop(body.chat) }),
  'POST /answer': async (_, res, body) => reply(res, { ok: chats.answer(body) }),
  'POST /change': async (_, res, body) => {
    await choices.change((await find(body.id)).key, body.change)
    reply(res, { ok: true })
  },
  'POST /group': async (_, res, body) => {
    await choices.renameGroup(String(body.from), body.to)
    reply(res, { ok: true })
  },
  'POST /project': async (_, res, body) => {
    const { name, change } = body
    const next = { ...change }
    // Files come in one by one below, so a path from somewhere else never gets in here.
    delete next.files
    if (next.folder && !isFolder(next.folder)) throw new Error('That folder is not there.')
    if (next.isNew && !next.folder) {
      next.folder = path.join(os.homedir(), EDITION.title, String(name).replace(/[<>:"/\\|?*\x00-\x1f]|[. ]+$/g, '_'))
      await choices.changeProject(name, next)
      await fs.mkdir(next.folder, { recursive: true })
    } else await choices.changeProject(name, next, await firstOf(name))
    reply(res, { ok: true })
  },
  'POST /project-file': async (_, res, body) => {
    const first = await firstOf(body.name)
    const files = (await choices.project(body.name))?.files ?? first?.files ?? []
    if (body.add) await choices.changeProject(body.name, { files: [...files, { name: path.basename(String(body.add.name)), file: await keepFile(body.add) }] }, first)
    else {
      const gone = files.find(file => file.file === body.remove)
      if (gone !== undefined) await toBin([gone.file])
      await choices.changeProject(body.name, { files: files.filter(file => file !== gone) }, first)
    }
    reply(res, { ok: true })
  },
  'POST /project-delete': async (_, res, body) => {
    const project = await choices.project(body.name)
    if (project !== null) await toBin(project.files.map(file => file.file))
    await choices.dropProject(body.name)
    reply(res, { ok: true })
  },
  'POST /delete': async (_, res, body) => {
    const { key: chat, source } = await find(body.id)
    if (source !== null) {
      if ((await openElsewhere(chats.pids())).has(source.session)) return reply(res, { isElsewhere: true })
      await chats.close(source.session)
      // Next to the log, a folder of the same name holds what Claude's helpers wrote.
      if (source.log !== '') await toBin([source.log, source.log.replace(/\.jsonl$/, '')])
    }
    await choices.change(chat, { isDeleted: true })
    reply(res, { ok: true })
  },
  'POST /folder': async (_, res, body) => {
    const folder = body.project ? (await choices.project(body.project))?.folder : (await find(body.id)).source?.cwd
    if (!folder || !isFolder(folder)) throw new Error('That folder is not on this PC any more.')
    spawn(process.platform === 'win32' ? 'explorer.exe' : 'open', [path.normalize(folder)], { detached: true, stdio: 'ignore' }).unref()
    reply(res, { ok: true })
  },
  'GET /changes': async (url, res) => {
    const id = url.searchParams.get('id') ?? ''
    reply(res, { files: demoChat(id) !== null ? demoChanges(id) : await readChanges(DATA, id) })
  },
  'POST /open': async (_, res, body) => {
    // Only what Claude wrote in that chat, so no other file can be opened from here.
    const one = (await readChanges(DATA, body.id)).find(({ file }) => file === body.file)
    if (one === undefined || !one.isThere) throw new Error('That file is not there any more.')
    openFile(one.file, body.isPlace === true)
    reply(res, { ok: true })
  },
  'POST /terminal': async (_, res, body) => {
    const { source } = await find(body.id)
    if (source === null) throw new Error('This chat is made up.')
    if ((await openElsewhere(chats.pids())).has(source.session)) return reply(res, { isElsewhere: true })
    // Two programs must not write into the same chat.
    await chats.close(source.session)
    openTerminal({ session: source.session, cwd: isFolder(source.cwd) ? source.cwd : os.homedir() })
    reply(res, { ok: true })
  },
  'GET /tools': async (url, res) => {
    const what = url.searchParams.get('what') ?? ''
    if (IS_DEMO) return reply(res, demoTools(what))
    if (what === 'schedule') return reply(res, { list: await schedule.list() })
    reply(res, await readTools(what, { words: url.searchParams.get('find') ?? '', commands: (await choices.read()).commands }))
  },
  'POST /tools': async (_, res, body) => {
    if (IS_DEMO) throw new Error('This one is only for show.')
    const acts = { ...changeTools, 'task-save': task => schedule.save(task), 'task-remove': schedule.remove, 'task-run': task => schedule.run(task) }
    const act = Object.hasOwn(acts, body.do) ? acts[body.do] : undefined
    if (act === undefined) return reply(res, { error: 'Not here.' }, 404)
    reply(res, { ok: true, ...(body.do === 'task-run' ? await act(body) : (await act(body, DATA), {})) })
  },
  'POST /file': async (_, res, body) => reply(res, { file: await keepFile(body) }),
  'POST /setup': async (_, res) => reply(res, { ok: openSetup() }),
  'GET /live': async (_, res, __, req) => {
    res.writeHead(200, { ...SAFE, 'Content-Type': 'text/event-stream' })
    res.write(': hello\n\n')
    windows.add(res)
    clearTimeout(leaving)
    const beat = setInterval(() => res.write(': still here\n\n'), 20_000)
    req.on('close', () => {
      clearInterval(beat)
      windows.delete(res)
      if (windows.size === 0) leaveSoon()
    })
  },
}

async function sendFile(name, res) {
  const file = name === '/' ? 'index.html' : name.slice(1)
  if (!/^[\w-]+\.[a-z]+$/.test(file) || !existsSync(path.join(PAGE, file))) return reply(res, { error: 'Not here.' }, 404)
  res.writeHead(200, { ...SAFE, 'Content-Type': `${TYPES[path.extname(file)] ?? 'application/octet-stream'}; charset=utf-8` })
  res.end(await fs.readFile(path.join(PAGE, file)))
}

const server = http.createServer(async (req, res) => {
  try {
    const { port } = server.address()
    // A web page that points its own name at this PC still sends that name as Host.
    if (req.headers.host !== `127.0.0.1:${port}`) return reply(res, { error: 'No.' }, 403)
    const url = new URL(req.url, `http://127.0.0.1:${port}`)
    if (url.pathname === '/mcp') return isKey(req.headers['x-key']) ? chats.ask(req, res, req.method === 'POST' ? await readBody(req) : null) : reply(res, { error: 'No.' }, 403)
    const answer = answers[`${req.method} ${url.pathname}`]
    if (answer === undefined) return req.method === 'GET' ? await sendFile(url.pathname, res) : reply(res, { error: 'Not here.' }, 404)
    if (!isKey(req.headers['x-key'])) return reply(res, { error: 'No.' }, 403)
    await answer(url, res, req.method === 'POST' ? await readBody(req) : null, req)
  } catch (error) {
    if (res.headersSent) return res.end()
    reply(res, { error: error instanceof Error ? error.message : String(error) }, 500)
  }
})

server.listen(Number(process.env.ORBIT_PORT ?? 0), '127.0.0.1', async () => {
  await fs.mkdir(DATA, { recursive: true })
  await fs.writeFile(path.join(DATA, 'server.json'), JSON.stringify({ port: server.address().port, key, pid: process.pid }))
  // Left over when the PC went off in the middle of a chat.
  for (const name of await fs.readdir(DATA)) if (/^ask-[\w-]+\.(json|md)$/.test(name)) await fs.rm(path.join(DATA, name), { force: true })
  // The window that started us reads the address from here.
  if (process.argv.includes('--tell')) process.stdout.write(`http://127.0.0.1:${server.address().port}/#k=${key}\n`)
  leaveSoon()
  if (!IS_DEMO) schedule.start()
  // Read once now, so the window finds everything ready.
  data().catch(() => {})
})
