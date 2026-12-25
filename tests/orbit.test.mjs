// Runs the real server on a made-up home folder with a fake claude. Uses no tokens and no real chats.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { Schedule, nextRun } from '../schedule.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const home = mkdtempSync(path.join(os.tmpdir(), 'orbit-'))
const dataFolder = path.join(home, 'data')
const bin = path.join(home, 'bin')
const chats = path.join(home, 'local', 'Claude-Data', 'claude_x', 'claude-code-sessions', 'account', 'team')
const APP_CHAT = 'local_11111111-1111-4111-8111-111111111111'
const SESSION = '22222222-2222-4222-8222-222222222222'
const OPEN_SESSION = '33333333-3333-4333-8333-333333333333'

let server
let fresh
let base
let key
const events = []
const waiters = new Set()

const call = (route, body, headers = { 'x-key': key }) =>
  fetch(base + route, body === undefined ? { headers } : { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) })
const json = async (route, body) => (await call(route, body)).json()

/** Waits for the first event that fits, also one that already came. */
const heard = fits =>
  new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error(`Not heard. Got: ${JSON.stringify(events.slice(-8))}`)), 8000)
    const look = () => {
      const found = events.find(fits)
      if (found === undefined) return
      clearTimeout(late)
      waiters.delete(look)
      resolve(found)
    }
    waiters.add(look)
    look()
  })

const line = entry => `${JSON.stringify({ timestamp: '2026-12-25T07:00:00Z', ...entry })}\n`
const typed = text => line({ type: 'user', message: { role: 'user', content: text } })
const answer = (text, timestamp = '2026-12-25T07:00:00Z') => line({ timestamp, type: 'assistant', message: { stop_reason: 'end_turn', content: [{ type: 'text', text }] } })

before(async () => {
  const logs = path.join(home, '.claude', 'projects', 'C--work')
  for (const folder of [chats, path.join(logs, 'memory'), path.join(home, '.claude', 'sessions'), path.join(home, 'roaming')]) mkdirSync(folder, { recursive: true })
  const chat = (id, session, title, more) => writeFileSync(path.join(chats, `${id}.json`), JSON.stringify({ sessionId: id, cliSessionId: session, title, cwd: home, createdAt: 1000, lastActivityAt: 2000, ...more }))
  chat(APP_CHAT, SESSION, 'First chat', { postTurnSummary: { status_category: 'blocked', needs_action: 'Say **yes** to `x`' } })
  chat('local_44444444-4444-4444-8444-444444444444', OPEN_SESSION, 'Open chat')
  chat('local_55555555-5555-4555-8555-555555555555', 'x', 'Old chat', { isArchived: true })
  writeFileSync(path.join(logs, `${SESSION}.jsonl`), typed('make a game') + answer('Done, see `game.js`.') + typed('<system-reminder>not typed</system-reminder>'))
  writeFileSync(path.join(logs, `${OPEN_SESSION}.jsonl`), typed('hello'))
  writeFileSync(path.join(logs, 'memory', 'MEMORY.md'), '- [My game](game.md) hook\n')
  writeFileSync(path.join(logs, 'memory', 'game.md'), '---\nname: game\ndescription: About the game\n---\n\nIt is about a storm.\n')
  // This test's own process plays the other Claude window.
  writeFileSync(path.join(home, '.claude', 'sessions', '1.json'), JSON.stringify({ pid: process.pid, sessionId: OPEN_SESSION }))

  mkdirSync(bin)

  // Somebody new: no chats yet, and no Claude Code.
  const empty = path.join(home, 'empty')
  mkdirSync(empty)
  const { ORBIT_CLAUDE: _, CLAUDE_CONFIG_DIR: __, ...clean } = process.env
  fresh = spawn(process.execPath, [path.join(HERE, '..', 'server.mjs'), '--tell'], {
    env: { ...clean, PATH: empty, Path: empty, USERPROFILE: empty, HOME: empty, LOCALAPPDATA: empty, APPDATA: empty, ORBIT_DATA: path.join(empty, 'data'), ORBIT_EDITION: path.join(empty, 'none.json'), ORBIT_PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  server = spawn(process.execPath, [path.join(HERE, '..', 'server.mjs'), '--stay'], {
    env: {
      ...process.env,
      ORBIT_EDITION: path.join(home, 'none.json'), CLAUDECODE: '1', CLAUDE_CODE_OAUTH_TOKEN: 'from outside',
      USERPROFILE: home, HOME: home, LOCALAPPDATA: path.join(home, 'local'), APPDATA: path.join(home, 'roaming'),
      ORBIT_DATA: dataFolder, ORBIT_PORT: '0', ORBIT_BIN: bin, CLAUDE_CODE_SESSION_ID: 'from outside',
      ORBIT_CLAUDE: JSON.stringify([process.execPath, path.join(HERE, 'fake-claude.mjs')]), FAKE_CALLED: path.join(home, 'called.json'),
    },
    stdio: 'inherit',
  })
  for (let i = 0; i < 100 && base === undefined; i += 1) {
    await new Promise(resolve => setTimeout(resolve, 50))
    try {
      const known = JSON.parse(readFileSync(path.join(dataFolder, 'server.json'), 'utf8'))
      key = known.key
      base = `http://127.0.0.1:${known.port}`
    } catch {}
  }
  const live = await call('/live')
  const reader = live.body.pipeThrough(new TextDecoderStream()).getReader()
  ;(async () => {
    let rest = ''
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ done: true }))
      if (done) return
      const parts = (rest + value).split('\n\n')
      rest = parts.pop()
      for (const part of parts) if (part.startsWith('data: ')) events.push(JSON.parse(part.slice(6)))
      waiters.forEach(look => look())
    }
  })()
})

after(() => {
  server.kill()
  fresh.kill()
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

test('nothing private without the key, and no other host name', async () => {
  for (const route of ['/data', `/chat?id=${APP_CHAT}`, '/live', '/tools?what=about', `/changes?id=${APP_CHAT}`]) assert.equal((await call(route, undefined, {})).status, 403)
  for (const route of ['/say', '/stop', '/answer', '/change', '/group', '/delete', '/folder', '/file', '/project', '/project-file', '/project-delete', '/open', '/terminal', '/tools', '/setup', '/mcp']) assert.equal((await call(route, {}, {})).status, 403)
  assert.equal((await call('/data', undefined, { 'x-key': 'a'.repeat(key.length) })).status, 403)
  const status = await new Promise(resolve => http.get(`${base}/`, { agent: false, headers: { host: 'evil.test' } }, res => (res.resume(), resolve(res.statusCode))))
  assert.equal(status, 403)
})

test('somebody new sees made-up chats, and is told what is missing', async () => {
  const address = await new Promise(resolve => fresh.stdout.once('data', resolve))
  const [, where, code] = /^(http:\/\/127\.0\.0\.1:\d+)\/#k=([0-9a-f]{48})\n$/.exec(String(address))
  const ask = async (route, body) => (await fetch(where + route, { headers: { 'x-key': code }, ...(body && { method: 'POST', body: JSON.stringify(body) }) })).json()
  const found = await ask('/data')
  assert.equal(found.title, 'Orbit')
  assert.equal(found.isExample, true)
  assert.equal(found.hasClaude, false)
  assert.equal(found.limits, null)
  assert.ok(found.pages.length > 30)
  for (const page of found.pages.filter(one => one.kind === 'chat')) assert.equal((await ask(`/chat?id=${page.id}`)).messages.filter(one => one.role === 'user').length, page.asked)
  assert.deepEqual(await ask('/say', { id: null, text: 'hello' }), { isMissing: true })

  // winget puts the program here, and the app finds it without a restart.
  const folder = path.join(home, 'empty', 'Microsoft', 'WinGet', 'Packages', 'Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe')
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(folder, process.platform === 'win32' ? 'claude.exe' : 'claude'), 'not a program')
  if (process.platform === 'win32') assert.equal((await ask('/data')).hasClaude, true)
  if (process.platform === 'win32') assert.notEqual((await ask('/say', { id: null, text: 'hello' })).isMissing, true)
})

test('only the page folder is served, with a strict policy', async () => {
  const page = await call('/', undefined, {})
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/)
  assert.ok(!(await page.text()).includes(key))
  for (const route of ['/server.mjs', '/..%2fserver.mjs', '/.data/server.json', '/server.json']) assert.equal((await call(route, undefined, {})).status, 404)
})

test('collects chats and notes, not archived ones', async () => {
  const { pages, links } = await json('/data')
  assert.deepEqual(pages.map(page => page.title), ['First chat', 'Open chat', 'My game'])
  assert.equal(pages[0].waits, 'Say yes to x')
  assert.deepEqual(pages[0].ideas.map(idea => idea.text), ['make a game'])
  assert.ok(Array.isArray(links))
})

test('sections of the Claude app are projects here, and a chat moved to claude.ai keeps its star', async () => {
  const ids = ['local_66666666-6666-4666-8666-666666666666', 'local_77777777-7777-4777-8777-777777777777']
  const files = ids.map(id => path.join(chats, `${id}.json`))
  files.forEach((file, i) => writeFileSync(file, JSON.stringify({ sessionId: ids[i], cliSessionId: `moved${i}`, title: `Moved ${i}`, cwd: home, createdAt: 1000, lastActivityAt: 2000, isArchived: true })))
  const settings = path.join(chats, '..', '..', '..', 'claude_desktop_config.json')
  const sort = prefs => writeFileSync(settings, JSON.stringify({ preferences: { epitaxyPrefs: prefs } }))
  sort({ 'dframe-group-scopes': { account: { groups: [{ id: 'cg-1', name: 'Games' }], assignments: { [`code:${ids[0]}`]: 'cg-1', [`code:${ids[1]}`]: 'cg-1' } } }, 'until-signout.projects.movedLocalSessions.account': [[ids[0], 'chan_1']] })
  const found = await json('/data')
  assert.equal(found.pages.find(page => page.id === ids[0])?.group, 'Games')
  assert.equal(found.archived.find(chat => chat.id === ids[1])?.group, 'Games')
  sort({ 'dframe-group-scopes': 'something else' })
  assert.equal((await json('/data')).archived.find(chat => chat.id === ids[0])?.group, 'Quick chats')
  for (const file of [...files, settings]) rmSync(file)
})

test('knows terminal chats, leaves script ones out, and sees who is working', async () => {
  const logs = path.join(home, '.claude', 'projects', 'C--work')
  const terminal = '66666666-6666-4666-8666-666666666666'
  writeFileSync(path.join(logs, `${terminal}.jsonl`), typed('fix my site').replace('{', '{"entrypoint":"cli","cwd":"C:/site",'))
  writeFileSync(path.join(logs, '88888888-8888-4888-8888-888888888888.jsonl'), typed('fix my lamp').replace('{', '{"entrypoint":"claude-vscode","cwd":"C:/lamp",'))
  writeFileSync(path.join(logs, '77777777-7777-4777-8777-777777777777.jsonl'), typed('robot').replace('{', '{"entrypoint":"sdk-py",'))
  writeFileSync(path.join(home, '.claude', 'sessions', '2.json'), JSON.stringify({ pid: process.pid, sessionId: SESSION, status: 'busy' }))
  const { pages, hours } = await json('/data')
  rmSync(path.join(home, '.claude', 'sessions', '2.json'))
  assert.deepEqual(pages.filter(page => page.kind === 'chat').map(page => page.title).sort(), ['First chat', 'Open chat', 'fix my lamp', 'fix my site'])
  assert.deepEqual(pages.filter(page => page.isBusy).map(page => page.title), ['First chat'])
  assert.equal(pages.find(page => page.session === terminal).group, 'Site')
  assert.equal(hours.flat().reduce((sum, n) => sum + n, 0), 4)
})

test('shows the messages of a chat', async () => {
  const past = await json(`/chat?id=${APP_CHAT}`)
  assert.deepEqual(past.messages, [{ role: 'user', at: Date.parse('2026-12-25T07:00:00Z'), text: 'make a game' }, { role: 'assistant', text: 'Done, see `game.js`.' }])
  assert.equal(past.isElsewhere, false)
})

test('shows the newest part of a long chat, or all of it', async () => {
  const session = '88888888-8888-4888-8888-888888888888'
  const lines = Array.from({ length: 200 }, (_, n) => typed(`message ${n}`).replace('{', '{"entrypoint":"cli","cwd":"C:/site",'))
  writeFileSync(path.join(home, '.claude', 'projects', 'C--work', `${session}.jsonl`), lines.join(''))
  await json('/data')
  const part = await json(`/chat?id=${session}`)
  assert.deepEqual([part.messages.length, part.messages[0].text, part.isCut], [160, 'message 40', true])
  const whole = await json(`/chat?id=${session}&whole=1`)
  assert.deepEqual([whole.messages.length, whole.isCut], [200, false])
})

test('starts a new chat, streams the answer, goes on in the same program', async () => {
  const { chat } = await json('/say', { id: null, text: 'hello there' })
  assert.equal((await heard(event => event.chat === chat && event.type === 'said')).text, 'You said: hello there')
  assert.equal(events.filter(event => event.chat === chat && event.type === 'text').map(event => event.text).join(''), 'You said: hello there')
  await heard(event => event.chat === chat && event.type === 'done')
  assert.equal((await json('/say', { id: chat, text: 'again' })).chat, chat)
  await heard(event => event.chat === chat && event.text === 'You said: again')
  const page = (await json('/data')).pages.find(one => one.session === chat)
  assert.equal(page.title, 'hello there')
})

test('goes on with an old chat by resuming it', async () => {
  const { chat } = await json('/say', { id: APP_CHAT, text: 'args' })
  assert.equal(chat, SESSION)
  const { text } = await heard(event => event.chat === chat && event.type === 'said')
  assert.match(text, /"--resume","22222222/)
  assert.doesNotMatch(text, /skip-permissions|bypass/i)
})

test('does not write into a chat another window has open, but can use a copy', async () => {
  assert.deepEqual(await json('/say', { id: OPEN_SESSION, text: 'args' }), { isElsewhere: true })
  assert.equal(events.some(event => event.chat === OPEN_SESSION), false)
  const { chat } = await json('/say', { id: OPEN_SESSION, text: 'args', isCopy: true })
  assert.notEqual(chat, OPEN_SESSION)
  assert.match((await heard(event => event.chat === chat && event.type === 'said')).text, /"--resume","33333333.*"--fork-session","--session-id"/)
})

test('asks before a tool runs, and passes on yes, no and answers', async () => {
  const yes = await json('/say', { id: null, text: 'run' })
  const { ask } = await heard(event => event.chat === yes.chat && event.type === 'ask')
  assert.deepEqual([ask.name, ask.label, ask.detail], ['Bash', 'Say hi', 'echo hi'])
  assert.equal(events.some(event => event.chat === yes.chat && event.type === 'toolDone'), false)
  assert.equal((await json(`/chat?id=${yes.chat}`)).asks.length, 1)
  await json('/answer', { id: ask.id, isAllowed: true })
  assert.equal(JSON.parse((await heard(event => event.chat === yes.chat && event.type === 'said')).text).behavior, 'allow')

  const no = await json('/say', { id: null, text: 'run' })
  await json('/answer', { id: (await heard(event => event.chat === no.chat && event.type === 'ask')).ask.id, isAllowed: 'true' })
  assert.equal(JSON.parse((await heard(event => event.chat === no.chat && event.type === 'said')).text).behavior, 'deny')

  const which = await json('/say', { id: null, text: 'question' })
  const asked = await heard(event => event.chat === which.chat && event.type === 'ask')
  await json('/answer', { id: asked.ask.id, isAllowed: true, answers: { 'Tea?': 'Yes' } })
  assert.deepEqual(JSON.parse((await heard(event => event.chat === which.chat && event.type === 'said')).text).updatedInput.answers, { 'Tea?': 'Yes' })
})

test('stops, tells about a crash, and leaves no key file behind', async () => {
  const slow = await json('/say', { id: null, text: 'wait' })
  await heard(event => event.chat === slow.chat && event.type === 'think')
  await json('/stop', { chat: slow.chat })
  assert.equal((await heard(event => event.chat === slow.chat && event.type === 'done')).isStopped, true)
  const bad = await json('/say', { id: null, text: 'crash' })
  assert.ok((await heard(event => event.chat === bad.chat && event.type === 'done')).error)
  const left = () => readdirSync(dataFolder).filter(name => name.includes(slow.chat) || name.includes(bad.chat))
  for (let i = 0; i < 20 && left().length > 0; i += 1) await new Promise(resolve => setTimeout(resolve, 50))
  assert.deepEqual(left(), [])
})

test('settings of the Claude window around it do not leak in', async () => {
  const { chat } = await json('/say', { id: null, text: 'env' })
  assert.doesNotMatch((await heard(event => event.chat === chat && event.type === 'said')).text, /SESSION_ID|CLAUDECODE|TOKEN/)
})

test('names, groups, pins and the archive stay in our own file', async () => {
  const chatFile = path.join(chats, `${APP_CHAT}.json`)
  const before = readFileSync(chatFile, 'utf8')
  const first = async () => (await json('/data')).pages.find(page => page.id === APP_CHAT)
  const { title, group } = await first()
  await json('/change', { id: APP_CHAT, change: { title: '  My   storm ', group: 'Games', isPinned: true } })
  const changed = await first()
  assert.deepEqual([changed.title, changed.group, changed.home, changed.isPinned], ['My storm', 'Games', group, true])
  await json('/group', { from: 'Games', to: 'Fun' })
  assert.equal((await first()).group, 'Fun')
  await json('/change', { id: APP_CHAT, change: { isArchived: true } })
  const { pages, archived, links } = await json('/data')
  assert.equal(pages.some(page => page.id === APP_CHAT), false)
  assert.ok(archived.some(page => page.title === 'My storm'))
  assert.ok(links.flat().every(i => i < pages.length))
  await json('/change', { id: APP_CHAT, change: { isArchived: false, isPinned: false, title: '', group: '' } })
  const last = await first()
  assert.deepEqual([last.title, last.group, last.isPinned], [title, group, false])
  assert.equal(readFileSync(chatFile, 'utf8'), before)
  assert.equal((await call('/change', { id: 'nobody', change: { title: 'x' } })).status, 500)
  assert.equal((await call('/group', { from: 'Claude\'s memory', to: 'x' })).status, 500)
})

test('a new model or mode starts the program again, and a new chat can get its own folder', async () => {
  /** Sends `args` and gives the arguments the program was started with, for the n-th answer in a chat. */
  const argsOf = async (body, n) => {
    const { chat } = await json('/say', { text: 'args', ...body })
    const nth = type => events.filter(event => event.chat === chat && event.type === type)[n]
    await heard(() => nth('done') !== undefined)
    return { chat, args: JSON.parse(nth('said').text) }
  }
  const one = await argsOf({ id: null, model: 'opus', effort: 'high', mode: 'plan', folder: home }, 0)
  const has = (args, name, value) => assert.equal(args[args.indexOf(name) + 1], value)
  has(one.args, '--model', 'opus')
  has(one.args, '--effort', 'high')
  has(one.args, '--permission-mode', 'plan')
  has(one.args, '--session-id', one.chat)
  const { pages, last } = await json('/data')
  assert.equal(pages.find(page => page.session === one.chat).folder, home)
  assert.deepEqual(last, { model: 'opus', effort: 'high', mode: 'plan' })

  const two = await argsOf({ id: one.chat, model: 'opus; rm', mode: 'bypassPermissions' }, 1)
  has(two.args, '--resume', one.chat)
  for (const name of ['--model', '--effort', '--permission-mode', '--session-id']) assert.equal(two.args.includes(name), false)
  assert.equal((await call('/say', { id: null, text: 'x', folder: path.join(home, 'nowhere') })).status, 500)
})

test('a project has words, files and to-dos, and Claude is told about them', async () => {
  const folder = path.join(home, 'comic')
  mkdirSync(folder)
  await json('/project', { name: 'Comic', change: { isNew: true, about: 'A comic about a cat', color: 3, folder } })
  assert.equal((await call('/project', { name: 'Comic', change: { isNew: true, folder } })).status, 500)
  assert.equal((await call('/project', { name: 'Other', change: { folder: path.join(home, 'nowhere') } })).status, 500)
  const project = async name => (await json('/data')).projects[name]
  assert.deepEqual([(await project('Comic')).color, (await project('Comic')).isOwn], [3, true])

  await json('/project', { name: 'Comic', change: { words: 'Only jokes about cats', color: 99, files: [{ name: 'x', file: 'C:/secret.txt' }], todos: [{ text: 'Draw page 1' }, { text: ' ' }] } })
  await json('/project-file', { name: 'Comic', add: { name: 'cat.txt', data: Buffer.from('meow').toString('base64') } })
  const known = await project('Comic')
  assert.deepEqual([known.color, known.todos, known.files.map(file => file.name)], [null, [{ text: 'Draw page 1', isDone: false }], ['cat.txt']])
  assert.ok(path.resolve(known.files[0].file).startsWith(path.resolve(dataFolder, 'files')))

  const { chat } = await json('/say', { id: null, text: 'args', project: 'Comic', folder })
  await heard(event => event.chat === chat && event.type === 'done')
  const args = JSON.parse(events.find(event => event.chat === chat && event.type === 'said').text)
  const told = readFileSync(args[args.indexOf('--append-system-prompt-file') + 1], 'utf8')
  for (const words of ['Comic', 'A comic about a cat', 'Only jokes about cats', known.files[0].file]) assert.ok(told.includes(words))
  assert.equal((await json('/data')).pages.find(page => page.session === chat).group, 'Comic')

  await json('/group', { from: 'Comic', to: 'Cat comic' })
  assert.equal(await project('Comic'), undefined)
  assert.equal((await project('Cat comic')).words, 'Only jokes about cats')
  await json('/project-file', { name: 'Cat comic', remove: known.files[0].file })
  assert.equal(existsSync(known.files[0].file), false)
  assert.deepEqual((await project('Cat comic')).files, [])
  await json('/project-delete', { name: 'Cat comic' })
  assert.equal(await project('Cat comic'), undefined)
  // Back where it was first: the name of its folder.
  assert.equal((await json('/data')).pages.find(page => page.session === chat).group, 'Comic')
  assert.ok(existsSync(folder))
})

test('a chat without a project gets no extra words', async () => {
  const { chat } = await json('/say', { id: null, text: 'args' })
  await heard(event => event.chat === chat && event.type === 'done')
  assert.equal(events.find(event => event.chat === chat && event.type === 'said').text.includes('--append-system-prompt'), false)
})

test('a yes for the whole chat covers only the very same command, and a no can say more', async () => {
  const { chat } = await json('/say', { id: null, text: 'run' })
  const asks = () => events.filter(event => event.chat === chat && event.type === 'ask')
  const ends = () => events.filter(event => event.chat === chat && event.type === 'done').length
  const upTo = async count => {
    for (let i = 0; i < 100 && ends() < count; i += 1) await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal(ends(), count)
  }
  await heard(event => event.chat === chat && event.type === 'ask')
  await json('/answer', { id: asks()[0].ask.id, isAllowed: false, words: 'use Python' })
  await upTo(1)
  assert.match(events.findLast(event => event.chat === chat && event.type === 'said').text, /says: use Python/)
  await json('/say', { id: chat, text: 'run' })
  for (let i = 0; i < 100 && asks().length < 2; i += 1) await new Promise(resolve => setTimeout(resolve, 50))
  await json('/answer', { id: asks()[1].ask.id, isAllowed: true, isAlways: true })
  await upTo(2)
  await json('/say', { id: chat, text: 'run' })
  await upTo(3)
  assert.equal(asks().length, 2)
  await json('/say', { id: chat, text: 'run other' })
  for (let i = 0; i < 100 && asks().length < 3; i += 1) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(asks().length, 3)
  await json('/answer', { id: asks()[2].ask.id, isAllowed: false })
  await upTo(4)
})

test('limits and how full a chat is come along with an answer', async () => {
  const { chat } = await json('/say', { id: null, text: 'limits' })
  const done = await heard(event => event.chat === chat && event.type === 'done')
  assert.equal(done.full, 0.25)
  const { limits } = await json('/data')
  assert.deepEqual([limits.short.used, limits.week.used, limits.week.until], [0.2, 0.81, 1798635600000])
})

test('shows what a chat changed, and opens nothing else', async () => {
  const logs = path.join(home, '.claude', 'projects', 'C--work')
  const id = '88888888-8888-4888-8888-888888888888'
  const write = (name, input) => line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name, input }] } })
  writeFileSync(path.join(logs, `${id}.jsonl`), typed('change it').replace('{', '{"entrypoint":"cli","cwd":"C:/site",') + write('Write', { file_path: path.join(home, 'gone.js'), content: 'a' }) + write('Edit', { file_path: path.join(home, 'x.js'), old_string: 'a', new_string: 'b' }) + write('Read', { file_path: path.join(home, 'secret.txt') }))
  const { files } = await json(`/changes?id=${id}`)
  assert.deepEqual(files.map(one => [one.name, one.isThere, one.edits.map(edit => edit.detail)]), [['x.js', false, ['- a\n+ b']], ['gone.js', false, ['+ a']]])
  writeFileSync(path.join(home, 'secret.txt'), 'x')
  assert.equal((await call('/open', { id, file: path.join(home, 'secret.txt') })).status, 500)
  rmSync(path.join(logs, `${id}.jsonl`))
})

test('connectors, plugins and skills go through Claude Code, and nothing typed becomes an option', async () => {
  const last = () => JSON.parse(readFileSync(path.join(home, 'called.json'), 'utf8'))
  const list = async what => (await json(`/tools?what=${what}`)).list
  assert.deepEqual((await list('connectors')).map(one => [one.label, one.isOn, one.needsLogin, one.canRemove]), [['Gmail', true, false, false], ['sentry', false, true, true]])
  await json('/tools', { do: 'connector-add', name: 'my-app', url: 'https://example.com/mcp' })
  assert.deepEqual(last(), ['mcp', 'add', '--scope', 'user', '--transport', 'http', 'my-app', 'https://example.com/mcp'])
  await json('/tools', { do: 'connector-remove', name: 'sentry' })
  assert.deepEqual(last(), ['mcp', 'remove', 'sentry'])
  for (const bad of [{ do: 'connector-add', name: '--env', url: 'https://x.y' }, { do: 'connector-add', name: 'x', url: 'http://x.y' }, { do: 'connector-remove', name: '--all' }, { do: 'plugin-add', id: '--yes' }, { do: 'skill-remove', name: '..' }]) assert.equal((await call('/tools', bad)).status, 500)
  assert.equal((await call('/tools', { do: 'constructor' })).status, 404)
  assert.deepEqual((await list('plugins')).map(one => [one.name, one.from, one.isOn]), [['helper', 'shop', true]])
  assert.deepEqual((await list('shop&find=chess')).map(one => one.id), ['chess@shop'])
  await json('/tools', { do: 'plugin-off', id: 'helper@shop' })
  assert.deepEqual(last(), ['plugin', 'disable', 'helper@shop'])

  await json('/tools', { do: 'skill-add', name: 'Quiz me!', about: 'Asks "ten" questions', words: 'Ask ten questions.' })
  assert.deepEqual((await list('skills')).filter(one => one.isOwn), [{ name: 'quiz-me', about: 'Asks "ten" questions', isOwn: true }])
  await json('/tools', { do: 'skill-remove', name: 'quiz-me' })
  assert.deepEqual((await list('skills')).filter(one => one.isOwn), [])
  assert.ok(readdirSync(bin).includes('quiz-me'))
})

test('what Claude knows about you is saved, but never over something newer', async () => {
  const file = path.join(home, '.claude', 'CLAUDE.md')
  writeFileSync(file, 'old')
  assert.equal((await json('/tools?what=about')).words, 'old')
  assert.equal((await call('/tools', { do: 'about-save', words: 'new', was: 'older' })).status, 500)
  assert.equal((await call('/tools', { do: 'about-save', words: 'new', was: 'old' })).status, 200)
  assert.deepEqual([readFileSync(file, 'utf8'), readFileSync(path.join(dataFolder, 'CLAUDE.md.before'), 'utf8')], ['new', 'old'])
  assert.deepEqual(await json('/tools?what=account'), { isSignedIn: true, plan: 'pro' })
})

// This one opens a window for a moment, so it only runs on GitHub's computers.
test('a chat goes on in a terminal', { skip: process.platform !== 'win32' || !process.env.CI }, async () => {
  const { chat } = await json('/say', { id: null, text: 'hello' })
  await heard(event => event.chat === chat && event.type === 'done')
  assert.deepEqual(await json('/terminal', { id: chat }), { ok: true })
  const file = path.join(home, 'called.json')
  for (let i = 0; i < 100 && !readFileSync(file, 'utf8').includes(chat); i += 1) await new Promise(resolve => setTimeout(resolve, 100))
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), ['--resume', chat])
})

test('a planned task runs when it is due, once, and a missed one is left out', async () => {
  const friday = new Date(2026, 11, 25, 20, 30).getTime()
  const at = task => new Date(nextRun(task, friday))
  assert.deepEqual([at({ every: 'day', at: '08:00' }).getDate(), at({ every: 'weekdays', at: '08:00' }).getDay(), at({ every: 'week', at: '20:30', day: 5 }).getDate(), at({ every: 'hour', at: '00:15' }).getHours()], [26, 1, 1, 21])

  let tasks = []
  const sent = []
  const schedule = new Schedule({ read: async () => ({ tasks }), remember: async change => ({ tasks } = change) }, async task => (sent.push(task.name), 'chat'))
  await schedule.save({ name: 'Quiz', words: 'Ask me', every: 'once', at: '08:00' })
  await schedule.tick(tasks[0].next - 1)
  assert.deepEqual(sent, [])
  await schedule.tick(tasks[0].next + 1000)
  await schedule.tick(tasks[0].next + 1000)
  assert.deepEqual([sent, tasks[0].isOn, tasks[0].chat], [['Quiz'], false, 'chat'])
  await schedule.save({ ...tasks[0], every: 'day', isOn: true })
  await schedule.tick(tasks[0].next + 3_600_000)
  assert.equal(sent.length, 1)
  assert.ok(tasks[0].missed > 0)

  await json('/tools', { do: 'task-save', name: 'Morning', words: 'hello', every: 'day', at: '08:00' })
  const [{ id }] = (await json('/tools?what=schedule')).list
  const { chat } = await json('/tools', { do: 'task-run', id })
  await heard(event => event.chat === chat && event.type === 'done')
  const page = (await json('/data')).pages.find(one => one.session === chat)
  assert.deepEqual([page.group, page.title.startsWith('Morning, ')], ['Scheduled', true])
})

test('a file goes where Claude can read it, and nowhere else', async () => {
  const { file } = await json('/file', { name: '..\\..\\my notes?.txt', data: Buffer.from('hi').toString('base64') })
  assert.ok(path.resolve(file).startsWith(path.resolve(dataFolder, 'files')))
  assert.equal(path.basename(file), 'my notes_.txt')
  assert.equal(readFileSync(file, 'utf8'), 'hi')
})

test('deletes a chat into the bin, but not one that is open somewhere else', async () => {
  const logs = path.join(home, '.claude', 'projects', 'C--work')
  const gone = '99999999-9999-4999-8999-999999999999'
  const log = path.join(logs, `${gone}.jsonl`)
  writeFileSync(log, typed('delete me').replace('{', '{"entrypoint":"cli","cwd":"C:/site",'))
  mkdirSync(path.join(logs, gone))
  const has = async () => (await json('/data')).pages.some(page => page.id === gone)
  assert.equal(await has(), true)
  assert.deepEqual(await json('/delete', { id: gone }), { ok: true })
  assert.equal(await has(), false)
  assert.deepEqual(readdirSync(bin).filter(name => name.startsWith(gone)).sort(), [gone, `${gone}.jsonl`])
  renameSync(path.join(bin, `${gone}.jsonl`), log)
  assert.equal(await has(), true)
  rmSync(log)
  assert.deepEqual(await json('/delete', { id: OPEN_SESSION }), { isElsewhere: true })
  assert.ok(readdirSync(logs).includes(`${OPEN_SESSION}.jsonl`))
})

test('says when nobody is signed in', async () => {
  const { chat } = await json('/say', { id: null, text: 'login' })
  assert.equal((await heard(event => event.chat === chat && event.type === 'done')).needsLogin, true)
})

