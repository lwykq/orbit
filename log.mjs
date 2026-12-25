// Reads the messages of one chat from the log Claude Code keeps on this PC. Reading only, nothing is changed.
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { chatSource, runningChats } from './data.mjs'
import { PC } from './system.mjs'

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const MAX_LINE = 400_000
const MAX_MESSAGES = 160

export const clip = (text, length) => (text.length > length ? `${text.slice(0, length - 1)}…` : text)

const marked = (mark, text) => String(text).split('\n').map(line => `${mark} ${line}`).join('\n')

/** All of what a tool call does. A change to a file shows the lines that go and the ones that come. */
function detailOf(input) {
  if (input.old_string !== undefined) return `${marked('-', input.old_string)}\n${marked('+', input.new_string ?? '')}`
  if (Array.isArray(input.edits)) return input.edits.map(detailOf).join('\n\n')
  if (typeof input.content === 'string') return marked('+', input.content)
  return String(input.command ?? input.plan ?? input.prompt ?? JSON.stringify(input, null, 2))
}

/** What a tool call does, in a few words. */
export function describeTool(name, input = {}) {
  const file = input.file_path ?? input.notebook_path ?? input.path
  const text = input.description ?? (file === undefined ? undefined : path.basename(String(file))) ?? input.query ?? input.url ?? input.pattern ?? input.command ?? input.prompt ?? input.skill
  return { name: name.replace(/^mcp__(.+?)__/, '$1: ').replaceAll('_', ' '), label: clip(String(text ?? '').replace(/\s+/g, ' '), 140), detail: clip(detailOf(input), 3000) }
}

const textOf = content => (typeof content === 'string' ? content : (content ?? []).filter(part => part.type === 'text').map(part => part.text).join('\n\n')).trim()

/** What was said and done, one by one. What Claude's helpers did is left out. */
function* entriesOf(log) {
  for (const line of log.split('\n')) {
    if (line === '' || line.length > MAX_LINE || !/"type":"(user|assistant)"/.test(line)) continue
    let entry
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    if (!entry.isSidechain) yield entry
  }
}

function readMessages(log, isTyped) {
  const messages = []
  for (const entry of entriesOf(log)) {
    if (entry.type === 'user') {
      if (!isTyped(entry)) continue
      const text = textOf(entry.message.content)
      messages.push({ role: 'user', at: Date.parse(entry.timestamp) || 0, text: clip(text.replace(/<\/?pasted_content[^>]*>/g, ''), 8000) })
    } else if (entry.type === 'assistant') {
      for (const part of entry.message?.content ?? []) {
        if (part.type === 'text' && part.text.trim() !== '') messages.push({ role: 'assistant', text: part.text })
        if (part.type === 'tool_use') messages.push({ role: 'tool', ...describeTool(part.name, part.input) })
      }
    }
  }
  return messages
}

/** The files Claude wrote or changed in a chat, the last one first, with the lines that went and came. */
export async function readChanges(dataFolder, id) {
  const source = await chatSource(dataFolder, id)
  if (source === null) throw new Error(`That chat is not on this ${PC} any more.`)
  const files = new Map()
  for (const entry of entriesOf(await fs.readFile(source.log, 'utf8').catch(() => ''))) {
    if (entry.type !== 'assistant') continue
    for (const part of entry.message?.content ?? []) {
      const file = part.type === 'tool_use' && /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(part.name) ? (part.input.file_path ?? part.input.notebook_path) : undefined
      if (file === undefined) continue
      const known = files.get(file) ?? { file, name: path.basename(file), folder: path.dirname(file), edits: [] }
      files.delete(file)
      files.set(file, known)
      known.edits.push({ at: Date.parse(entry.timestamp) || 0, detail: clip(detailOf(part.input), 20_000) })
    }
  }
  const isThere = file => fs.access(file).then(() => true, () => false)
  return Promise.all([...files.values()].reverse().map(async one => ({ ...one, edits: one.edits.slice(-30), isThere: await isThere(one.file) })))
}

/** Chats that some other Claude window has open right now. */
export async function openElsewhere(ours) {
  return new Set((await runningChats()).filter(one => !ours.has(one.pid)).map(one => one.session))
}

/**
 * The newest messages of a chat, back to the one written at `find` if that is older, or all with `isWhole`.
 * `ours` are programs that do not count as another window.
 */
export async function readChat(dataFolder, id, { find = 0, isWhole = false, ours = new Set() } = {}) {
  const source = await chatSource(dataFolder, id)
  if (source === null) throw new Error(`That chat is not on this ${PC} any more.`)
  const log = await fs.readFile(source.log, 'utf8').catch(() => '')
  const messages = readMessages(log, source.isTyped)
  const wanted = messages.findIndex(one => find > 0 && one.at === find)
  const latest = isWhole ? 0 : Math.max(0, messages.length - MAX_MESSAGES)
  const start = wanted === -1 ? latest : Math.max(0, Math.min(latest, wanted - 6))
  return {
    chat: source.session,
    messages: messages.slice(start),
    isCut: start > 0,
    isElsewhere: (await openElsewhere(ours)).has(source.session),
    isBusy: false,
    asks: [],
  }
}
