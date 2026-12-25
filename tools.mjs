// What Claude Code has on this PC besides chats: connectors, plugins, skills, and what it knows about you.
// Everything goes through Claude Code's own commands or its own files. None of it sends a message, so it costs no tokens.
import { execFile } from 'node:child_process'
import { existsSync, promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { cleanEnv, findClaude } from './chat.mjs'
import { toBin } from './choices.mjs'
import { PC } from './system.mjs'

const CONFIG = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude')
const ABOUT = path.join(CONFIG, 'CLAUDE.md')
const SKILLS = path.join(CONFIG, 'skills')
const PLUGIN = /^\w[\w.-]*@\w[\w.-]*$/
/** Time to sign in to a connector in the browser. */
const SIGN_IN = 4 * 60_000

/** Runs a command of Claude Code and gives what it says. No shell is in between. */
function claude(args, wait = 60_000) {
  const found = findClaude()
  if (found === null) throw new Error(`Claude Code is not on this ${PC} yet.`)
  const [program, ...before] = found
  return new Promise((resolve, reject) =>
    execFile(program, [...before, ...args], { cwd: os.homedir(), env: cleanEnv(), windowsHide: true, timeout: wait, maxBuffer: 64_000_000 }, (error, out, trouble) => {
      if (error === null) return resolve(out)
      const last = `${out}\n${trouble}`.trim().split('\n').at(-1)
      reject(new Error(error.killed ? 'That took too long.' : last || 'Claude Code did not do that.'))
    }),
  )
}

// ---------------------------------------------------------------- connectors

let connectorNames = new Set()

export function parseConnectors(text) {
  return text.split('\n').flatMap(line => {
    const [, name, where, status] = /^(.+?): (.+) - (.+)$/.exec(line.trim()) ?? []
    if (name === undefined) return []
    const [, from] = /^plugin:([^:]+):/.exec(name) ?? []
    const isAccount = name.startsWith('claude.ai ')
    return [{
      name,
      label: name.replace(/^claude\.ai |^plugin:[^:]+:/, ''),
      from: isAccount ? 'From your Claude account' : from ? `From the plugin ${from}` : where.replace(/ -$/, ''),
      status: status.replace(/^[^\p{L}]+/u, '').replace(/ [(—].*/, ''),
      isOn: /connected/i.test(status) && !/not connected|fail/i.test(status),
      needsLogin: /authenticat|log ?in/i.test(status),
      canRemove: !isAccount && !from,
    }]
  })
}

async function connectors() {
  const list = parseConnectors(await claude(['mcp', 'list'], 90_000))
  connectorNames = new Set(list.map(one => one.name))
  return { list }
}

async function addConnector({ name, url }) {
  if (!/^\w[\w-]{0,59}$/.test(name)) throw new Error('Use only letters, numbers and - in the name.')
  const { protocol, hostname, href } = URL.canParse(url) ? new URL(url) : {}
  if (protocol !== 'https:' && !(protocol === 'http:' && ['localhost', '127.0.0.1'].includes(hostname))) throw new Error('The address has to start with https://')
  await claude(['mcp', 'add', '--scope', 'user', '--transport', 'http', name, href])
}

/** Only names from the list, so nothing typed can become an option of the command. */
const knownConnector = name => {
  if (!connectorNames.has(name) || name.startsWith('-')) throw new Error('That connector is not there any more.')
  return name
}

// ---------------------------------------------------------------- plugins

const plugins = async () => ({ list: JSON.parse(await claude(['plugin', 'list', '--json'])).map(({ id, version, enabled }) => ({ id, name: id.split('@')[0], from: id.split('@')[1], version, isOn: enabled, canRemove: !id.endsWith('@builtin') })) })

let shop = null
async function findPlugins(words) {
  shop ??= claude(['plugin', 'list', '--available', '--json']).then(text => JSON.parse(text).available ?? [])
  const all = await shop.catch(error => {
    shop = null
    throw error
  })
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean)
  const fits = wanted.length === 0 ? [] : all.filter(one => wanted.every(word => `${one.name} ${one.description}`.toLowerCase().includes(word)))
  // A word in the name counts more than one in the description.
  const rank = one => (one.name.toLowerCase() === words.toLowerCase() ? 0 : wanted.every(word => one.name.toLowerCase().includes(word)) ? 1 : 2)
  return { count: all.length, list: fits.sort((a, b) => rank(a) - rank(b)).slice(0, 30).map(one => ({ id: one.pluginId, name: one.name, from: one.pluginId.split('@')[1], about: String(one.description ?? '').slice(0, 300) })) }
}

const knownPlugin = id => {
  if (!PLUGIN.test(id)) throw new Error('That is not a plugin.')
  return id
}

// ---------------------------------------------------------------- skills

async function skillsIn(folder, before = '') {
  const names = await fs.readdir(folder).catch(() => [])
  const all = await Promise.all(
    names.map(async name => {
      const words = await fs.readFile(path.join(folder, name, 'SKILL.md'), 'utf8').catch(() => null)
      if (words === null) return null
      const top = /^---\r?\n([\s\S]*?)\r?\n---/.exec(words)?.[1] ?? ''
      const about = /^description:[ \t]*(?:[>|][-+]?[ \t]*\r?\n\s+)?(.*)$/m.exec(top)?.[1] ?? ''
      return { name: before + name, about: about.replace(/^(["'])(.*)\1$/, '$2').replaceAll('\\"', '"').slice(0, 300), isOwn: before === '' }
    }),
  )
  return all.filter(Boolean)
}

/** Skills from your own folder and from plugins, and the commands Claude Code named when it started last. */
async function skills(commands) {
  const installed = await claude(['plugin', 'list', '--json']).then(JSON.parse).catch(() => [])
  const folders = installed.filter(one => one.enabled && one.installPath).map(one => skillsIn(path.join(one.installPath, 'skills'), `${one.id.split('@')[0]}:`))
  const list = [await skillsIn(SKILLS), ...(await Promise.all(folders))].flat()
  const known = new Set(list.map(one => one.name))
  return { list: [...list, ...commands.filter(name => !known.has(name)).map(name => ({ name, about: '', isOwn: false }))] }
}

async function addSkill({ name, about, words }) {
  const slug = String(name).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
  if (slug === '' || !String(about).trim() || !String(words).trim()) throw new Error('A skill needs a name, when to use it, and what to do.')
  const folder = path.join(SKILLS, slug)
  if (existsSync(folder)) throw new Error('There is already a skill with that name.')
  await fs.mkdir(folder, { recursive: true })
  await fs.writeFile(path.join(folder, 'SKILL.md'), `---\nname: ${slug}\ndescription: ${JSON.stringify(String(about).replace(/\s+/g, ' ').trim())}\n---\n\n${String(words).trim()}\n`)
}

async function removeSkill({ name }) {
  if (!(await fs.readdir(SKILLS).catch(() => [])).includes(name)) throw new Error('That skill is not there any more.')
  await toBin([path.join(SKILLS, name)])
}

// ---------------------------------------------------------------- about you

const about = async () => ({ words: await fs.readFile(ABOUT, 'utf8').catch(() => '') })

/** `was` is what the page showed. If something else wrote the file since then, that stays. */
async function saveAbout({ words, was }, dataFolder) {
  const now = (await about()).words
  if (now !== was) throw new Error('This changed somewhere else. Open it again to see the new words.')
  if (now !== '') await fs.writeFile(path.join(dataFolder, 'CLAUDE.md.before'), now)
  await fs.mkdir(CONFIG, { recursive: true })
  await fs.writeFile(ABOUT, String(words).slice(0, 40_000))
}

/** Is somebody signed in, and with which plan. Name and address stay out of it. */
async function account() {
  const { loggedIn = false, subscriptionType = '' } = JSON.parse(await claude(['auth', 'status']).catch(() => '{}'))
  return { isSignedIn: loggedIn, plan: subscriptionType ?? '' }
}

export const readTools = (what, { words, commands }) =>
  ({ connectors, plugins, account, about, skills: () => skills(commands), shop: () => findPlugins(words) })[what]?.() ?? Promise.reject(new Error('Not here.'))

export const changeTools = {
  'connector-add': addConnector,
  'connector-remove': ({ name }) => claude(['mcp', 'remove', knownConnector(name)]),
  'connector-login': ({ name }) => claude(['mcp', 'login', knownConnector(name)], SIGN_IN),
  'plugin-on': ({ id }) => claude(['plugin', 'enable', knownPlugin(id)]),
  'plugin-off': ({ id }) => claude(['plugin', 'disable', knownPlugin(id)]),
  'plugin-add': ({ id }) => claude(['plugin', 'install', knownPlugin(id)], 3 * 60_000),
  'plugin-remove': ({ id }) => claude(['plugin', 'uninstall', '--yes', knownPlugin(id)]),
  'skill-add': addSkill,
  'skill-remove': removeSkill,
  'about-save': saveAbout,
}
