// Serves the galaxy to its own window on this PC, and nobody else.
// Only 127.0.0.1 is listened on, and every private answer needs a key made at start.
import { spawn } from 'node:child_process'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, promises as fs } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { Chats, findClaude, isFolder } from './chat.mjs'
import { Choices, toBin } from './choices.mjs'
import { chatSource, collect } from './data.mjs'
import { demoChat, demoData } from './demo.mjs'
import { openElsewhere, readChat } from './log.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PAGE = path.join(HERE, 'page')
/** Shows made-up chats, for a first look or a picture. */
const IS_DEMO = process.argv.includes('--demo')
/** What this copy is called, and where it keeps its own files. */
const EDITION = { title: 'Galaxy Brain', ...JSON.parse(await fs.readFile(process.env.GALAXY_EDITION ?? path.join(HERE, 'edition.json'), 'utf8').catch(() => '{}')) }
const DATA = process.env.GALAXY_DATA ?? EDITION.data ?? path.join(HERE, '.data')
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
  if (event.commands) choices.remember({ commands: event.commands }).catch(() => {})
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
  const found = await collect(DATA)
  return found.pages.length > 0 ? found : { ...(await demoData()), name: found.name, isExample: true }
}

let reading = null
const data = () => {
  reading ??= read().finally(() => {
    reading = null
  })
  return reading
}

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
    const { model = '', effort = '', mode = '' } = body
    await choices.remember({ last: { model, effort, mode } })
    reply(res, await chats.say(body))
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
    const { source } = await find(body.id)
    if (source === null || !isFolder(source.cwd)) throw new Error('That folder is not on this PC any more.')
    spawn(process.platform === 'win32' ? 'explorer.exe' : 'open', [path.normalize(source.cwd)], { detached: true, stdio: 'ignore' }).unref()
    reply(res, { ok: true })
  },
  'POST /file': async (_, res, body) => {
    const name = path.basename(String(body.name)).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-120)
    const file = path.join(DATA, 'files', randomBytes(4).toString('hex'), name || 'file')
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, Buffer.from(String(body.data), 'base64'))
    reply(res, { file })
  },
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

server.listen(Number(process.env.GALAXY_PORT ?? 0), '127.0.0.1', async () => {
  await fs.mkdir(DATA, { recursive: true })
  await fs.writeFile(path.join(DATA, 'server.json'), JSON.stringify({ port: server.address().port, key, pid: process.pid }))
  // The window that started us reads the address from here.
  if (process.argv.includes('--tell')) process.stdout.write(`http://127.0.0.1:${server.address().port}/#k=${key}\n`)
  leaveSoon()
  // Read once now, so the window finds everything ready.
  data().catch(() => {})
})
