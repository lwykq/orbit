// Talks to Claude through the claude program on this PC, signed in the way it already is.
// The program is started unchanged. This file never sees or stores a login.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, promises as fs, readFileSync, readdirSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'

import { chatSource } from './data.mjs'
import { clip, describeTool, openElsewhere } from './log.mjs'
import { PC } from './system.mjs'

/** A quiet chat's program is closed after this long. The chat itself stays. */
const IDLE = 10 * 60_000
const MODEL = /^[\w.[\]-]{1,60}$/
const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max'])
const MODES = new Set(['manual', 'acceptEdits', 'plan', 'auto'])
const IMAGE = /^image\/(png|jpeg|gif|webp)$/

/**
 * Settings that another Claude window passed down to us would confuse the one we start.
 * Started any other way, everything you set yourself stays, sign-in settings too.
 */
export const cleanEnv = () =>
  process.env.CLAUDECODE === undefined
    ? process.env
    : Object.fromEntries(
        Object.entries(process.env).filter(
          ([name]) => !/^(CLAUDECODE$|CLAUDE_(PID|EFFORT|AGENT_SDK|PREVIEW|PLUGIN)|CLAUDE_CODE_(?!GIT_BASH_PATH|USE_)|ANTHROPIC_BASE_URL$)/.test(name),
        ),
      )

export const isFolder = folder => path.isAbsolute(folder) && (statSync(folder, { throwIfNoEntry: false })?.isDirectory() ?? false)

/** Where winget puts it. A program that is already running does not see the new PATH, so these are looked up. */
function wingetFolders() {
  const winget = path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet')
  const packages = path.join(winget, 'Packages')
  const own = existsSync(packages) ? readdirSync(packages).filter(name => name.startsWith('Anthropic.ClaudeCode_')) : []
  return [path.join(winget, 'Links'), ...own.map(name => path.join(packages, name))]
}

/** The claude program as Anthropic installed it, with what goes in front of its arguments. Null when it is missing. */
export function findClaude() {
  if (process.env.ORBIT_CLAUDE) return JSON.parse(process.env.ORBIT_CLAUDE)
  const isWindows = process.platform === 'win32'
  const folders = [path.join(os.homedir(), '.local', 'bin'), ...(process.env.PATH ?? '').split(path.delimiter), ...(isWindows ? wingetFolders() : [path.join(os.homedir(), '.claude', 'local')])].filter(Boolean)
  for (const folder of folders) {
    const program = path.join(folder, isWindows ? 'claude.exe' : 'claude')
    if (existsSync(program)) return [program]
    // npm puts a small script there that says where the real program is.
    const script = path.join(folder, 'claude.cmd')
    const target = isWindows && existsSync(script) && /"%dp0%\\([^"%]*claude-code[^"%]*\.(?:exe|m?js|cjs))"/.exec(readFileSync(script, 'utf8'))
    if (target) return target[1].endsWith('.exe') ? [path.join(folder, target[1])] : [process.execPath, path.join(folder, target[1])]
  }
  return null
}

/** What Claude Code says when nobody is signed in. */
const NEEDS_LOGIN = /\/login|not logged in|invalid api key|oauth token/i

/** The two limits of a plan: how much is used, from 0 to 1, and when it starts over. */
function limitsOf({ unifiedWindows, rateLimitType, utilization, resetsAt } = {}) {
  const all = unifiedWindows ?? (rateLimitType ? { [rateLimitType]: { utilization, resetsAt } } : {})
  const one = ({ utilization: used, resetsAt: until } = {}) => (typeof used === 'number' ? { used, until: (until ?? 0) * 1000 } : undefined)
  return { short: one(all.five_hour), week: one(all.seven_day), at: Date.now() }
}

/** A yes for the rest of the chat covers one tool. For commands it covers only the very same command. */
const kindOf = (tool, input) => (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool) ? 'edits' : /^(Bash|PowerShell)$/.test(tool) ? `${tool} ${input.command}` : tool)
const ASKS_ONLY = new Set(['AskUserQuestion', 'ExitPlanMode'])

export class Chats {
  #programs = new Map()
  #asks = new Map()
  /** What got a yes for the rest of a chat. Forgotten when the app closes. */
  #always = new Map()
  #set

  constructor(settings) {
    this.#set = settings
  }

  isWorking() {
    return [...this.#programs.values()].some(one => one.isBusy)
  }

  isAsking() {
    return this.#asks.size > 0
  }

  /** What this window knows about a chat that is not in its log: is it being written, does it ask for something. */
  live(session) {
    return {
      isBusy: this.#programs.get(session)?.isBusy ?? false,
      asks: [...this.#asks.values()].filter(ask => ask.chat === session).map(ask => ask.shown),
    }
  }

  /** The programs started from here, so they do not count as another window. */
  pids() {
    return new Set([...this.#programs.values()].map(one => one.child.pid))
  }

  /**
   * Sends a message. Without `id` it starts a new chat, in `folder` if given. With `isCopy` it goes on in a copy.
   * `model`, `effort` and `mode` are for Claude Code. Left empty, it uses what is set up there.
   * `words` is what Claude should know about the chat's project.
   */
  async say({ id, text = '', images = [], isCopy = false, folder = '', model = '', effort = '', mode = '', words: about = '' }) {
    const how = { about, model: MODEL.test(model) ? model : '', effort: EFFORTS.has(effort) ? effort : '', mode: MODES.has(mode) ? mode : '' }
    const words = String(text).trim()
    if (words === '' && images.length === 0) throw new Error('Nothing to send.')
    const source = id === undefined || id === null ? null : await chatSource(this.#set.dataFolder, id)
    if (id && source === null) throw new Error(`That chat is not on this ${PC} any more.`)

    let session = source?.session ?? randomUUID()
    let program = isCopy ? undefined : this.#programs.get(session)
    // Another model or mode needs a new start of the program. The chat goes on where it was.
    if (program !== undefined && !program.isBusy && Object.keys(how).some(name => how[name] !== program.how[name])) {
      await this.close(session)
      program = undefined
    }
    if (program === undefined) {
      if (source !== null && !isCopy && (await openElsewhere(new Set())).has(session)) return { isElsewhere: true }
      const args = source === null ? ['--session-id', session] : ['--resume', session]
      if (isCopy) {
        session = randomUUID()
        args.push('--fork-session', '--session-id', session)
      }
      if (how.model) args.push('--model', how.model)
      if (how.effort) args.push('--effort', how.effort)
      if (how.mode) args.push('--permission-mode', how.mode)
      if (source === null && folder !== '' && !isFolder(folder)) throw new Error('That folder is not there.')
      const cwd = source?.cwd ?? (folder || (await chatSource(this.#set.dataFolder, 'new')).cwd)
      program = await this.#start(session, cwd, args, how)
      if (source === null || isCopy) await this.#remember({ session, cwd, title: clip(words.replace(/\s+/g, ' ') || 'Picture', 60), made: Date.now() })
    }
    const pictures = images
      .filter(image => IMAGE.test(image.type) && /^[A-Za-z0-9+/=]+$/.test(image.data))
      .map(image => ({ type: 'image', source: { type: 'base64', media_type: image.type, data: image.data } }))
    const content = [...pictures, ...(words === '' ? [] : [{ type: 'text', text: words }])]
    program.isBusy = true
    clearTimeout(program.rest)
    program.child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null })}\n`)
    return { chat: session }
  }

  stop(session) {
    const program = this.#programs.get(session)
    if (program === undefined) return false
    program.isStopped = true
    program.child.kill()
    return true
  }

  /** Ends the program of a quiet chat and waits until it is gone. */
  async close(session) {
    const program = this.#programs.get(session)
    if (program === undefined) return
    if (program.isBusy) throw new Error('Claude is still working in this chat. Stop it first.')
    const gone = new Promise(resolve => program.child.once('close', resolve))
    program.child.kill()
    await gone
  }

  stopAll() {
    this.#programs.forEach(program => program.child.kill())
  }

  async #remember(chat) {
    const file = path.join(this.#set.dataFolder, 'chats.json')
    const known = await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => [])
    await fs.writeFile(file, JSON.stringify([...known, chat]))
  }

  async #start(session, cwd, args, how) {
    const { dataFolder, key, port, emit } = this.#set
    const config = path.join(dataFolder, `ask-${session}.json`)
    const url = `http://127.0.0.1:${port()}/mcp`
    await fs.mkdir(path.join(dataFolder, 'files'), { recursive: true })
    const about = path.join(dataFolder, `ask-${session}.md`)
    if (how.about) await fs.writeFile(about, how.about)
    await fs.writeFile(config, JSON.stringify({ mcpServers: { orbit: { type: 'http', url, headers: { 'x-key': key, 'x-chat': session } } } }))

    const [program, ...before] = findClaude()
    const child = spawn(
      program,
      [
        ...before,
        '--print',
        '--input-format', 'stream-json',
        '--output-format', 'stream-json',
        '--include-partial-messages',
        '--verbose',
        '--mcp-config', config,
        '--add-dir', path.join(dataFolder, 'files'),
        '--permission-prompt-tool', 'mcp__orbit__ask',
        ...(how.about ? ['--append-system-prompt-file', about] : []),
        ...args,
      ],
      { cwd: existsSync(cwd) ? cwd : os.homedir(), env: cleanEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    )
    const one = { child, how, isBusy: true, isStopped: false, rest: null }
    this.#programs.set(session, one)
    let trouble = ''
    child.stderr.on('data', part => {
      trouble = (trouble + part).slice(-2000)
    })
    child.stdin.on('error', () => {})
    createInterface({ input: child.stdout }).on('line', line => this.#hear(session, one, line))
    const end = why => {
      if (this.#programs.get(session) !== one) return
      this.#programs.delete(session)
      clearTimeout(one.rest)
      this.#asks.forEach((ask, id) => ask.chat === session && this.answer({ id, isAllowed: false }))
      for (const file of [config, about]) fs.rm(file, { force: true }).catch(() => {})
      if (one.isStopped) emit({ chat: session, type: 'done', isStopped: true })
      else if (one.isBusy) emit({ chat: session, type: 'done', error: why || trouble.trim().split('\n').at(-1) || 'Claude stopped without a word.' })
    }
    child.on('error', error => end(`The claude program did not start: ${error.message}`))
    child.on('close', () => end(''))
    return one
  }

  #hear(session, one, line) {
    let event
    try {
      event = JSON.parse(line)
    } catch {
      return
    }
    const { emit } = this.#set
    // What a helper of Claude's says stays with the helper.
    if (event.parent_tool_use_id) return
    if (event.type === 'system' && event.subtype === 'init') emit({ chat: session, type: 'start', model: event.model, commands: event.slash_commands })
    if (event.type === 'stream_event') {
      const { delta, type } = event.event
      if (type === 'message_start') emit({ chat: session, type: 'think' })
      if (type === 'content_block_delta' && delta.type === 'text_delta') emit({ chat: session, type: 'text', text: delta.text })
    }
    // Trouble comes as a made-up answer too, and once more at the end. The end is enough.
    if (event.type === 'assistant' && event.message.model !== '<synthetic>') {
      const { usage } = event.message
      if (usage) one.read = (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.output_tokens ?? 0)
      for (const part of event.message.content) {
        if (part.type === 'text' && part.text.trim() !== '') emit({ chat: session, type: 'said', text: part.text })
        if (part.type === 'tool_use') emit({ chat: session, type: 'tool', id: part.id, ...describeTool(part.name, part.input) })
      }
    }
    if (event.type === 'user') {
      for (const part of Array.isArray(event.message.content) ? event.message.content : []) {
        if (part.type === 'tool_result') emit({ chat: session, type: 'toolDone', id: part.tool_use_id, isError: part.is_error === true })
      }
    }
    // How much of the plan is used comes along with every answer.
    if (event.type === 'rate_limit_event') emit({ chat: session, type: 'limits', limits: limitsOf(event.rate_limit_info) })
    if (event.type === 'result') {
      one.isBusy = false
      const room = Math.max(0, ...Object.values(event.modelUsage ?? {}).map(used => used.contextWindow ?? 0))
      const error = event.is_error ? String(event.result ?? event.errors?.join(' ') ?? event.subtype) : undefined
      emit({ chat: session, type: 'done', error, full: room > 0 && one.read > 0 ? one.read / room : undefined, needsLogin: error !== undefined && NEEDS_LOGIN.test(error) })
      one.rest = setTimeout(() => one.child.kill(), IDLE)
    }
  }

  /** The claude program asks here before it does something that needs a yes. */
  ask(req, res, body) {
    const say = result => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }))
    }
    if (body === null) return res.writeHead(req.method === 'DELETE' ? 200 : 405).end()
    if (body.id === undefined) return res.writeHead(202).end()
    if (body.method === 'initialize') {
      return say({ protocolVersion: body.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'orbit', version: '1.0.0' } })
    }
    if (body.method === 'tools/list') {
      const inputSchema = {
        type: 'object',
        properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } },
        required: ['tool_name', 'input'],
      }
      return say({ tools: [{ name: 'ask', description: `Asks the person at this ${PC} for a yes or no.`, inputSchema }] })
    }
    if (body.method !== 'tools/call') return say({})

    const { tool_name: tool, input } = body.params.arguments
    const id = randomUUID()
    const chat = String(req.headers['x-chat'])
    const shown = { id, tool, ...describeTool(tool, input), questions: input.questions }
    if (this.#always.get(chat)?.has(kindOf(tool, input))) return say({ content: [{ type: 'text', text: JSON.stringify({ behavior: 'allow', updatedInput: input }) }] })
    // The answer may take a while, so the line is kept open with small signs of life.
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
    res.write(': waiting\n\n')
    const beat = setInterval(() => res.write(': waiting\n\n'), 15_000)
    const finish = decision => {
      clearInterval(beat)
      this.#asks.delete(id)
      const result = { content: [{ type: 'text', text: JSON.stringify(decision) }] }
      res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result })}\n\n`)
      this.#set.emit({ chat, type: 'answered', id })
    }
    this.#asks.set(id, { chat, input, shown, finish })
    res.on('close', () => {
      clearInterval(beat)
      this.#asks.delete(id)
    })
    this.#set.emit({ chat, type: 'ask', ask: shown })
  }

  /** `isAlways` allows the same for the rest of the chat. With a no, `words` tell Claude what to do instead. */
  answer({ id, isAllowed, answers, isAlways, words }) {
    const ask = this.#asks.get(id)
    if (ask === undefined) return false
    const updatedInput = answers === undefined ? ask.input : { ...ask.input, answers }
    const { tool } = ask.shown
    if (isAllowed === true && isAlways === true && !ASKS_ONLY.has(tool)) this.#always.set(ask.chat, (this.#always.get(ask.chat) ?? new Set()).add(kindOf(tool, ask.input)))
    const no = String(words ?? '').trim().slice(0, 2000)
    ask.finish(isAllowed === true ? { behavior: 'allow', updatedInput } : { behavior: 'deny', message: `The person said no to this${no === '' ? '.' : `, and says: ${no}`}` })
    return true
  }
}
