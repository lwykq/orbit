import { get, listen, post } from './api.js'
import { composer, createPanel } from './chat.js'
import { COLORS, createGalaxy } from './galaxy.js'
import { createHistory } from './history.js'
import { how, projectNames, projectOf, setHow, usualHow } from './knobs.js'
import { askSure, askWords, openMenu } from './menu.js'
import { createProject, newProject } from './project.js'
import { createSide } from './side.js'
import { sound } from './sound.js'
import { calendar, lastDays, nice } from './tokens.js'
import { setupButton } from './setup.js'
import { createTools } from './tools.js'
import { ago, BIN, copyWords, h, icon, keys, many, markdown, PC, short } from './ui.js'

const DAY = 86_400_000
const REFRESH = 15_000
const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches

const $ = id => document.getElementById(id)
const canvas = $('sky')
const labels = $('labels')
const tip = $('tip')
const hello = $('hello')
const board = $('board')

let data = { pages: [], links: [], tokens: {}, brief: null, name: '', title: '' }
/** What is open: a group, a page by id, or neither. `found` holds the ids a search leaves lit. */
let view = { group: null, page: null, found: null }
let isPaused = isStill
let listOpen = false
const since = Number(localStorage.getItem('lastVisit') ?? 0)

/** A short line at the bottom, with something to click if there is one. */
const say = (words, act, label = 'Undo') => {
  $('note').replaceChildren(words, act ? h('button', { onclick: () => ($('note').classList.remove('on'), act()) }, label) : '')
  $('note').classList.add('on')
  clearTimeout(say.timer)
  say.timer = setTimeout(() => $('note').classList.remove('on'), act ? 7000 : 3200)
}

/** Chats where Claude finished something you have not seen yet. */
const unread = new Set(JSON.parse(localStorage.getItem('unread') ?? '[]'))
function setUnread(id, isNew) {
  if (unread.has(id) === isNew) return
  unread[isNew ? 'add' : 'delete'](id)
  localStorage.setItem('unread', JSON.stringify([...unread].slice(-200)))
}

const pageOf = id => data.pages.findIndex(page => page.id === id || (page.session !== undefined && page.session === id))

const galaxy = createGalaxy(canvas, { isStill, onPick: pick, onHover: showTip, onFrame: placeLabels })
const panel = createPanel($('panel'), { state: () => data, onClose: goBack, onOpenPage: openPage, onChange: () => refresh(), onMenu: (page, button) => openMenu(pageMenu(data.pages[pageOf(page.id)] ?? page), { x: button.getBoundingClientRect().left, y: button.getBoundingClientRect().bottom + 4 }), say })

const colorOf = name => galaxy.groups().find(group => group.name === name)?.color ?? 0
const at = button => ({ x: button.getBoundingClientRect().left, y: button.getBoundingClientRect().bottom + 4 })
const project = createProject($('panel'), {
  state: () => data, colorOf, onClose: goBack, onOpenPage: openPage, onChange: () => refresh(), say,
  onSend: (name, text, pictures) => newChat(text, pictures, name),
  onAsk: async (name, text) => (await newChat(undefined, [], name), panel.write(text)),
  onMenu: (name, button) => openMenu(groupMenu(name), at(button)),
})
const tools = createTools(board, { state: () => data, onClose: closeBoard, onOpenPage: id => openPage(id), onUse: async text => (await newChat(), panel.write(text)), say })
const side = createSide($('side'), {
  state: () => data, isNew: id => unread.has(id), onTools: () => openTools(), groups: () => galaxy.groups(), onOpenGroup: name => openGroup(name), onOpenPage: id => openPage(id), onNew: () => newChat(), onNewProject: makeProject, onList: openList,
  onMove: (id, name) => ((page) => page && page.group !== name && moveTo(page, name))(data.pages[pageOf(id)]),
})

const past = createHistory($('time'), { galaxy, state: () => data, onClose: () => document.body.classList.remove('in-past') })

// ---------------------------------------------------------------- moving around

/** Room for what covers the galaxy, so the open star is never under a panel. */
function shift() {
  if (innerWidth < 900) return [0, 0.1]
  const left = side.isOpen() ? 0.12 : 0
  if (panel.isOpen() || project.isOpen() || listOpen) return [(document.body.classList.contains('wide') ? -0.5 : -0.24) + left, 0.03]
  return [left, 0.1]
}

function look(isSame = false) {
  const page = view.page === null ? -1 : pageOf(view.page)
  const found = view.found && new Set(view.found.map(pageOf))
  galaxy.show({ group: view.group, page: page === -1 ? null : page, found }, { isSame })
  galaxy.slide(shift())
  document.body.classList.toggle('away', view.group !== null || view.page !== null)
  $('back').hidden = view.group === null && view.page === null
  const from = view.page !== null ? (data.pages[page]?.group ?? 'Galaxy') : 'Galaxy'
  $('back').textContent = `← ${from}`
  drawLabels()
  side.draw(view)
}

/** Closes what is open on the right: a chat, a project or the list. */
function closeRight() {
  panel.close()
  project.close()
  listOpen = false
  $('panel').hidden = true
}

/** The model a project starts with counts as long as you are in it. After that, yours is back. */
let mine = null
function useModelOf(name) {
  const own = name === null ? {} : usualHow(data, name)
  if (Object.keys(own).length > 0) {
    mine ??= { model: how.model, effort: how.effort, mode: how.mode }
    setHow(own)
  } else if (mine !== null) {
    setHow(mine)
    mine = null
  }
}

/** Flies to a project and opens its page. Claude's notes are only stars. */
function openGroup(name, part) {
  past.close()
  sound.fly()
  closeBoard()
  closeRight()
  view = { group: name, page: null, found: null }
  useModelOf(name)
  if (name !== null && data.pages.every(page => page.group !== name || page.kind === 'chat')) project.show(name, part)
  if (innerWidth < 900 && side.isOpen()) side.toggle(view)
  look()
}

async function makeProject() {
  const name = await newProject(say)
  if (name === null) return null
  await refresh()
  openGroup(name, 'words')
  return name
}

/** Opens a chat or note, at a certain message if `idea` is given. */
function openPage(id, idea) {
  const page = data.pages[pageOf(id)]
  if (page === undefined) return
  past.close()
  sound.fly()
  closeBoard()
  project.close()
  listOpen = false
  setUnread(page.id, false)
  view = { group: page.group, page: page.id, found: null }
  useModelOf(page.group)
  if (innerWidth < 900 && side.isOpen()) side.toggle(view)
  const shown = panel.show(page, idea)
  look()
  return shown
}

function goBack() {
  if (!board.hidden) return closeBoard()
  if (past.isOpen()) return past.close()
  sound.back()
  // From a chat you come back to its project.
  const from = panel.isOpen() ? view.group : null
  closeRight()
  if (from !== null) return openGroup(from)
  view = { group: null, page: null, found: null }
  useModelOf(null)
  look()
}

function pick(what) {
  if (!galaxy.isOut()) return skipHello()
  if (what.kind === 'page') openPage(data.pages[what.page].id, what.idea === null ? undefined : data.pages[what.page].ideas[what.idea])
  else if (what.kind === 'hole') openBoard()
  else if (view.group !== null || panel.isOpen() || project.isOpen() || listOpen) goBack()
}

async function newChat(text, pictures, name = how.project) {
  past.close()
  closeBoard()
  project.close()
  listOpen = false
  // A made-up project has no place for a real chat.
  const inside = name && !(data.isExample && !data.projects?.[name]?.isOwn) ? name : ''
  view = { group: inside || null, page: null, found: null }
  useModelOf(inside || null)
  setHow({ project: inside })
  const sent = panel.start(text, pictures)
  document.body.classList.add('wide')
  look()
  return sent
}

// ---------------------------------------------------------------- right-click

/** Changes something on the PC, then shows it. */
async function change(route, body, words, undo) {
  try {
    const done = await post(route, body)
    if (done.isElsewhere) return say('That chat is open in another Claude window. Close it there first.')
    await refresh()
    if (words) say(words, undo)
    return done
  } catch (error) {
    say(error.message)
  }
}
const set = (page, what, words, undo) => change('/change', { id: page.id, change: what }, words, undo)

const leave = page => {
  if (view.page !== page.id) return
  panel.close()
  view = { group: view.group, page: null, found: null }
  look()
}

async function rename(page) {
  const title = await askWords({ title: 'Rename this chat', value: page.title })
  if (title !== null) await set(page, { title })
}

async function moveTo(page, group) {
  if (view.group === page.group && view.page === page.id) view.group = group || page.home
  await set(page, { group }, `Moved to ${group || page.home}`, () => set(page, { group: page.group === page.home ? '' : page.group }))
  look()
}

async function archive(page) {
  leave(page)
  await set(page, { isArchived: true }, 'Archived. You find it under Chats.', () => set(page, { isArchived: false }))
}

async function remove(page) {
  const isInApp = page.id.startsWith('local_')
  const text = `“${page.title}” goes to the ${BIN} of your ${PC}, so you can still get it back there.${isInApp ? ' Its name stays in the list of the Claude app until you delete it there too.' : ''}`
  if (!(await askSure({ title: 'Delete this chat?', text, yes: 'Delete', isBad: true }))) return
  const done = await change('/delete', { id: page.id }, 'Deleted')
  if (done?.ok) leave(page)
}

const copy = (text, words = 'Copied') => copyWords(text).then(() => say(words), error => say(error.message))

async function copyChat(page) {
  const { messages } = await get(`/chat?id=${encodeURIComponent(page.id)}&whole=1`)
  await copy(messages.filter(one => one.text).map(one => `${one.role === 'user' ? 'Me' : 'Claude'}:\n${one.text}`).join('\n\n'), 'The whole chat is copied')
}

async function saveChat(page) {
  const { messages } = await get(`/chat?id=${encodeURIComponent(page.id)}&whole=1`)
  const text = [`# ${page.title}`, ...messages.filter(one => one.text).map(one => `**${one.role === 'user' ? 'Me' : 'Claude'}:**\n\n${one.text}`)].join('\n\n')
  const link = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/markdown' })), download: `${page.title.replace(/[<>:"/\\|?*]/g, ' ').trim() || 'Chat'}.md` })
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
  say('Saved in your downloads')
}

const chatGroups = () => projectNames(data).sort()

const groupChoices = page => [
  ...(page.group === page.home ? [] : [{ name: page.home, about: 'Where it was first', icon: 'folder', act: () => moveTo(page, '') }]),
  ...chatGroups().filter(group => group !== page.group && group !== page.home).map(group => ({ name: group, dot: COLORS[colorOf(group)].css, act: () => moveTo(page, group) })),
  { name: 'New project…', icon: 'in', act: async () => ((name) => name && moveTo(page, name))(await newProject(say)) },
]

function pageMenu(page) {
  if (page.kind === 'note') return [{ name: 'Open', icon: 'go', act: () => openPage(page.id) }, { name: 'Copy the text', icon: 'copy', act: () => copy(page.body) }]
  return [
    ...(view.page === page.id ? [] : [{ name: 'Open', icon: 'go', act: () => openPage(page.id) }]),
    { name: page.isPinned ? 'Unpin' : 'Pin', icon: 'pin', act: () => set(page, { isPinned: !page.isPinned }) },
    { name: 'Rename', icon: 'edit', key: PC === 'Mac' ? undefined : 'F2', act: () => rename(page) },
    { name: 'Move to', icon: 'move', more: () => groupChoices(page) },
    null,
    { name: 'What changed', icon: 'diff', act: () => openChanges(page) },
    ...(page.isExample ? [] : [
      { name: 'Go on in a copy', icon: 'branch', act: async () => (view.page !== page.id && (await openPage(page.id)), panel.copyNext()) },
      { name: 'Open its folder', icon: 'folder', act: () => change('/folder', { id: page.id }) },
      { name: 'Go on in a terminal', icon: 'screen', act: () => change('/terminal', { id: page.id }) },
    ]),
    { name: 'Copy the whole chat', icon: 'copy', act: () => copyChat(page) },
    { name: 'Save it as a file', icon: 'save', act: () => saveChat(page).catch(error => say(error.message)) },
    null,
    { name: 'Archive', icon: 'archive', act: () => archive(page) },
    { name: 'Delete', icon: 'trash', key: PC === 'Mac' ? '⌘⌫' : 'Del', isBad: true, act: () => remove(page) },
  ]
}

async function dropProject(name, count) {
  const text = `${count === 0 ? 'It has no chats.' : `Its ${many(count, 'chat')} stay${count === 1 ? 's' : ''}, only the project goes.`} Its instructions and to-dos are gone for good, its files go to the ${BIN}. The folder on your ${PC} stays.`
  if (!(await askSure({ title: `Delete “${name}”?`, text, yes: 'Delete', isBad: true }))) return
  if (view.group === name) (closeRight(), (view = { group: null, page: null, found: null }))
  await change('/project-delete', { name }, 'Deleted')
  look()
}

function groupMenu(name) {
  const chats = data.pages.filter(page => page.group === name && page.kind === 'chat')
  const open = { name: 'Fly there', icon: 'go', act: () => openGroup(name) }
  if (chats.length === 0 && data.pages.some(page => page.group === name)) return [open]
  const { isOwn } = projectOf(data, name)
  return [
    ...(view.group === name && project.isOpen() ? [] : [{ ...open, name: 'Open' }]),
    { name: 'New chat here', icon: 'in', act: () => newChat(undefined, [], name) },
    { name: 'Instructions', icon: 'edit', act: () => openGroup(name, 'words') },
    { name: 'Files', icon: 'file', act: () => openGroup(name, 'files') },
    { name: 'To-do', icon: 'check', act: () => openGroup(name, 'todos') },
    null,
    { name: 'Color', dot: COLORS[colorOf(name)].css, more: () => COLORS.map((color, i) => ({ name: color.name, dot: color.css, isOn: i === colorOf(name), act: () => change('/project', { name, change: { color: i } }) })) },
    {
      name: 'Rename', icon: 'edit', act: async () => {
        const to = await askWords({ title: 'Rename this project', value: name })
        if (!to || to === name) return
        if (projectNames(data).includes(to)) return say('There is already a project with that name.')
        if (view.group === name) view.group = to
        project.renamed(project.name() === name ? to : project.name())
        await change('/group', { from: name, to })
        look()
      },
    },
    ...(isOwn ? [null, { name: 'Delete the project', icon: 'trash', isBad: true, act: () => dropProject(name, chats.length) }] : []),
  ]
}

const skyMenu = () => [
  { name: 'New chat', icon: 'edit', key: keys('N'), act: () => newChat() },
  { name: 'New project', icon: 'in', act: makeProject },
  { name: 'Search', icon: 'search', key: keys('K'), act: () => openList() },
  { name: 'Archived chats', icon: 'archive', act: () => openList('archived') },
  { name: 'Tools', icon: 'tools', key: keys(','), act: () => openTools() },
  null,
  { name: 'Back to the start view', icon: 'reset', act: () => deeds.reset() },
  { name: 'Play how it grew', icon: 'history', key: 'T', act: () => deeds.history() },
  { name: isPaused ? 'Go on turning' : 'Stop turning', icon: isPaused ? 'play' : 'pause', act: () => deeds.pause() },
  { name: 'Full screen', icon: 'full', key: 'F', act: () => deeds.full() },
]

/** What a right-click on something offers. */
function menuFor(target, x, y) {
  const picked = String(getSelection())
  const line = target.closest('.mine, .theirs')
  const id = target.closest('[data-page]')?.dataset.page
  const group = target.closest('[data-group]')?.dataset.group
  if (picked !== '' && target.closest('#panel, #board')) return [{ name: 'Copy', icon: 'copy', act: () => copy(picked) }]
  if (line?.words) return [{ name: 'Copy this message', icon: 'copy', act: () => copy(line.words) }, ...(line.matches('.mine') && !panel.current().isExample ? [{ name: 'Change it and send it again', icon: 'edit', act: () => panel.write(line.words) }] : []), null, ...pageMenu(panel.current()).filter(item => item !== null && /copy|chat|file/.test(item.name))]
  if (id !== undefined && pageOf(id) !== -1) return pageMenu(data.pages[pageOf(id)])
  if (group !== undefined) return groupMenu(group)
  if (target === canvas) {
    const what = galaxy.under(x, y)
    return what.kind === 'page' ? pageMenu(data.pages[what.page]) : skyMenu()
  }
  if (target.closest('#panel .head') && project.isOpen()) return groupMenu(project.name())
  if (target.closest('#panel .head') && panel.isOpen() && !panel.current().isNew) return pageMenu(panel.current())
  return null
}

addEventListener('contextmenu', event => {
  // In a text box, the menu of Windows with cut and paste is the right one.
  if (event.target.closest('input, textarea')) return
  event.preventDefault()
  if ((event.target === canvas && !galaxy.isOut()) || event.target.closest('.menu, dialog')) return
  const items = menuFor(event.target, event.clientX, event.clientY)
  if (items !== null) openMenu(items, { x: event.clientX, y: event.clientY })
})

// ---------------------------------------------------------------- labels and the tip

let tags = []

const wordFor = group => (data.pages[group.members[0]]?.kind === 'note' ? 'note' : 'chat')

function drawLabels() {
  const isInside = view.group !== null
  const groupTags = isInside ? [] : galaxy.groups().map(group => ({
    at: () => group.at.map(n => n * 1.02),
    element: h('button', { class: 'group', 'data-group': group.name, tabindex: -1, onclick: () => openGroup(group.name) }, h('b', {}, group.name), h('small', {}, group.members.length === 0 ? 'New project' : many(group.members.length, wordFor(group)))),
    rank: 0,
    group,
  }))
  const pageTags = data.pages.flatMap((page, i) =>
    isInside && page.group === view.group
      ? [{ at: () => galaxy.pageAt(i), below: () => galaxy.below(i), element: h('button', { class: `page${page.id === view.page ? ' open' : ''}${page.isBusy ? ' busy' : ''}`, 'data-page': page.id, tabindex: -1, onclick: () => openPage(page.id) }, `${page.isPinned ? '★ ' : ''}${page.title}`), rank: page.id === view.page ? 0 : 1 + i / 1000 }]
      : [],
  )
  const home = { at: null, element: h('button', { class: 'pill hole', tabindex: -1, onclick: openBoard }, 'Home'), rank: -1 }
  tags = [home, ...groupTags, ...pageTags].sort((a, b) => a.rank - b.rank)
  labels.replaceChildren(...tags.map(tag => tag.element))
  tags.forEach(tag => {
    tag.wide = tag.element.offsetWidth
    tag.high = tag.element.offsetHeight
  })
}

let frames = 0
let counted = performance.now()

/** Keeps every label on its star. One that would cover another is left out. */
function placeLabels(now) {
  frames += 1
  if (now - counted > 1000) {
    const why = galaxy.trouble()
    $('speed').textContent = why === undefined ? `${data.name} · ${Math.round((frames * 1000) / (now - counted))} fps` : `simple sky: ${why.slice(0, 90)}`
    frames = 0
    counted = now
  }
  // Nothing may shine through the open panel.
  const taken = [$('panel'), $('side')].filter(one => !one.hidden).map(one => one.getBoundingClientRect())
  for (const { element, at, below, wide, high, group } of tags) {
    const down = at === null ? 0 : (below?.() ?? 9)
    let isThere = galaxy.isOut()
    if (group !== undefined && group.members.length > 0) {
      const count = galaxy.grown(group)
      if (element.count !== count) element.lastChild.textContent = many((element.count = count), wordFor(group))
      isThere &&= count > 0
    }
    const spot = !isThere ? null : at === null ? galaxy.holeAt() : galaxy.project([...at()])
    const box = spot && { left: spot.x - wide / 2 - 4, right: spot.x + wide / 2 + 4, top: spot.y + down, bottom: spot.y + down + high }
    const isFree = box !== null && !taken.some(other => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top)
    element.classList.toggle('on', isFree)
    if (!isFree) continue
    taken.push(box)
    element.style.transform = `translate(${(spot.x - wide / 2).toFixed(1)}px, ${(spot.y + down).toFixed(1)}px)`
  }
}

function showTip(spot) {
  tip.hidden = spot === null
  if (spot === null) return
  const page = data.pages[spot.page]
  const idea = spot.idea === null ? undefined : page.ideas[spot.idea]
  tip.replaceChildren(h('b', {}, page.title), h('span', {}, idea?.text ?? (page.waits || page.about)), h('small', {}, page.isBusy ? 'Being written right now' : `${page.group} · ${ago(idea?.at || page.at)}`))
  const wide = Math.min(300, tip.offsetWidth)
  tip.style.transform = `translate(${Math.min(spot.x + 16, innerWidth - wide - 12)}px, ${Math.min(spot.y + 16, innerHeight - tip.offsetHeight - 12)}px)`
}

// ---------------------------------------------------------------- the question, and the brief in Home

const isToday = time => new Date(time).toDateString() === new Date().toDateString()
const clock = time => new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

let typing = null

/** Types words one letter at a time. A click anywhere shows the rest at once. */
async function type(element, text, perLetter) {
  if (isStill) return void (element.textContent = text)
  const caret = h('i', { class: 'caret' })
  element.classList.add('typing')
  for (let i = 1; i <= text.length && !typing.isSkipped; i += 1) {
    element.replaceChildren(text.slice(0, i), caret)
    if (i % 2 === 0) await new Promise(resolve => setTimeout(resolve, perLetter * 2))
  }
  element.textContent = text
}

function skipHello() {
  if (typing !== null) typing.isSkipped = true
  galaxy.bloom()
}

/** The chats that wait for an answer. */
function waitRows() {
  const rows = waiting().slice(0, 5)
  if (rows.length === 0) return null
  return h('div', { class: 'plan' }, h('small', { class: 'tag' }, 'Waiting for you'), rows.map(page => h('button', { class: 'wait', onclick: () => openPage(page.id) }, page.title, h('small', {}, page.waits))))
}

/** The first words: what goes out next, and how the newest finished chat ended. */
function briefWords() {
  const words = []
  const done = data.pages.find(page => page.kind === 'chat' && page.waits === '' && page.about !== '' && page.at > Date.now() - DAY)
  const news = done === undefined ? '' : `Latest: ${done.about.replace(/[.\s]+$/, '')}.`
  return [...words, news].filter(Boolean).join(' ') || 'Nothing new today. Pick a star, or start something below.'
}

const waiting = () => data.pages.filter(page => page.waits !== '')

function briefLinks() {
  const fresh = data.pages.filter(page => page.at > since)
  return h(
    'div',
    { class: 'links' },
    waiting().length > 0 && h('button', { onclick: () => openList('waiting') }, `${many(waiting().length, 'chat')} waiting for you →`),
    since > 0 && fresh.length > 0 && h('button', { onclick: () => openList('new') }, `${fresh.length} new since last time →`),
  )
}

/** What went on and what is planned, at the top of Home. */
function briefBox() {
  const words = h('div', {}, h('p', { class: 'lead' }, briefWords()), briefLinks())
  const when = new Date().toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })
  return box('Today', when, h('div', { class: 'brief' }, words, waitRows()))
}

const QUESTIONS = {
  night: ['Still up, NAME? What are we making?', 'What’s keeping you up, NAME?', 'One more thing tonight, NAME?'],
  morning: ['What are we making today, NAME?', 'What should we start with, NAME?', 'What’s the plan today, NAME?'],
  day: ['What are you working on, NAME?', 'What should we do next, NAME?', 'What can I help you with, NAME?'],
  evening: ['What’s on your mind tonight, NAME?', 'What should we finish tonight, NAME?', 'Got an idea for tonight, NAME?'],
}

/** A question to open with, never the same one twice in a row. Picked from the list above, so it costs nothing. */
function nextQuestion() {
  const hour = new Date().getHours()
  const last = localStorage.getItem('question')
  const fresh = QUESTIONS[hour < 5 ? 'night' : hour < 12 ? 'morning' : hour < 18 ? 'day' : 'evening'].filter(one => one !== last)
  const question = fresh[Math.floor(Math.random() * fresh.length)]
  localStorage.setItem('question', question)
  return data.name === 'you' ? question.replace(', NAME', '') : question.replace('NAME', data.name)
}

async function playHello() {
  typing = { isSkipped: false }
  document.body.classList.add('reading')
  look()
  const title = h('h1')
  hello.replaceChildren(title, data.isExample ? h('p', { class: 'quiet' }, 'These chats are made up. Yours show up here as soon as you have some in Claude Code.') : '', data.hasClaude === false ? h('div', { class: 'row' }, setupButton(true, say)) : '')
  await type(title, nextQuestion(), 32)
  if (!typing.isSkipped && !isStill) await new Promise(resolve => setTimeout(resolve, 500))
  document.body.classList.remove('reading')
  sound.birth()
  galaxy.bloom()
  typing = null
}

// ---------------------------------------------------------------- the list of chats

/** Draws the open list again after a change. */
let redrawList = () => {}

function openList(filter = 'all') {
  closeBoard()
  panel.close()
  project.close()
  listOpen = true
  view = { group: null, page: null, found: null }
  const filters = {
    all: ['All', () => true],
    waiting: ['Waiting for you', page => page.waits !== ''],
    new: ['New', page => page.at > since],
    pinned: ['Pinned', page => page.isPinned],
    notes: ['Claude’s notes', page => page.kind === 'note'],
    archived: ['Archived', () => false],
  }
  let chosen = filter
  const box = h('input', { type: 'search', placeholder: 'Search chats and notes', 'aria-label': 'Search chats and notes' })
  const rows = h('div', { class: 'thread' })
  const tabs = h('div', { class: 'row wrap' })
  const archivedRow = page =>
    h(
      'div',
      { class: 'item' },
      h('b', {}, page.title),
      h('small', {}, `${page.group} · ${ago(page.at)}`),
      h('div', { class: 'row' }, h('button', { class: 'pill', onclick: () => set(page, { isArchived: false }, 'It is back in the galaxy') }, 'Bring back'), h('button', { class: 'pill', onclick: () => remove(page) }, 'Delete')),
    )
  const draw = () => {
    if (!tabs.isConnected && tabs.childElementCount > 0) return
    const words = box.value.toLowerCase().split(/\s+/).filter(Boolean)
    const holds = page => {
      const text = `${page.title} ${page.about} ${page.group} ${page.ideas.map(idea => idea.text).join(' ')}`.toLowerCase()
      return words.every(word => text.includes(word))
    }
    const found = data.pages.filter(page => filters[chosen][1](page) && holds(page)).sort((a, b) => (b.isPinned === true) - (a.isPinned === true) || b.at - a.at)
    const old = chosen === 'archived' ? (data.archived ?? []).filter(page => words.every(word => `${page.title} ${page.group}`.toLowerCase().includes(word))).sort((a, b) => b.at - a.at) : []
    tabs.replaceChildren(...Object.entries(filters).map(([name, [label]]) => h('button', { class: `pill${name === chosen ? ' main' : ''}`, onclick: () => ((chosen = name), draw()) }, label)))
    rows.replaceChildren(
      ...(old.length > 0
        ? old.map(archivedRow)
        : found.length === 0
        ? [h('p', { class: 'quiet' }, words.length > 0 ? 'Nothing here with those words.' : 'Nothing here yet.')]
        : found.map(page => h('button', { class: 'item', 'data-page': page.id, onclick: () => openPage(page.id) }, h('b', {}, `${page.isPinned ? '★ ' : ''}${page.title}`), h('span', {}, page.waits || page.about), h('small', {}, `${page.group} · ${ago(page.at)}`)))),
    )
    const isAll = words.length === 0 && chosen === 'all'
    view.found = isAll || chosen === 'archived' ? null : found.map(page => page.id)
    look(true)
  }
  box.addEventListener('input', draw)
  box.addEventListener('keydown', event => event.key === 'Enter' && rows.querySelector('.item')?.click())
  $('panel').replaceChildren(
    h('div', { class: 'head' }, h('small', { class: 'tag' }, many(data.pages.length, 'star')), h('div', { class: 'row end' }, h('button', { class: 'round', 'aria-label': 'Close', title: 'Close', onclick: goBack }, icon('close'))), h('h2', {}, 'Chats'), box, tabs),
    rows,
  )
  $('panel').hidden = false
  look()
  draw()
  redrawList = draw
  box.focus()
}

// ---------------------------------------------------------------- Home

const bars = (values, titles) => {
  const most = Math.max(...values, 1)
  return h('div', { class: 'bars' }, values.map((value, i) => h('i', { title: titles[i], style: { height: `${value === 0 ? 2 : Math.max(5, (value / most) * 100)}%` } })))
}

const countDays = (times, days) => {
  const start = new Date().setHours(0, 0, 0, 0) - (days - 1) * DAY
  const counts = Array.from({ length: days }, () => 0)
  times.forEach(time => {
    const at = Math.floor((time - start) / DAY)
    if (at >= 0 && at < days) counts[at] += 1
  })
  return { counts, titles: counts.map((count, i) => `${new Date(start + i * DAY + DAY / 2).toLocaleDateString('en', { day: 'numeric', month: 'short' })}: ${count}`) }
}

const tile = (color, value, label, more, extra, week) =>
  h('div', { class: 'tile', style: { '--tint': color } }, h('strong', {}, value), extra && h('em', {}, extra), h('span', {}, label), h('small', {}, more), bars(week.counts, week.titles))

const ranked = (rows, color) => {
  const most = Math.max(...rows.map(row => row.value), 1)
  return rows.map(row => h('button', { class: 'rank', onclick: row.go, style: { '--tint': color, '--part': `${(row.value / most) * 100}%` } }, h('span', {}, row.label), h('b', {}, String(row.value))))
}

const NOTHING = 'Nothing here yet.'
const box = (title, more, ...children) => h('section', { class: 'box' }, h('h3', {}, title), h('p', {}, more), ...(children.flat().some(Boolean) ? children : [h('span', { class: 'quiet' }, NOTHING)]))

/** A dot for every hour of the week, bigger for more. */
function punchCard(hours) {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const most = Math.max(...hours.flat(), 1)
  const day = d => [
    h('span', {}, names[d]),
    hours[d].map((count, hour) => h('i', { title: `${names[d]} ${String(hour).padStart(2, '0')}:00, asked ${count} times`, style: { '--big': count === 0 ? 0 : 0.3 + 0.7 * Math.sqrt(count / most) } })),
  ]
  return h('div', { class: 'punch' }, [1, 2, 3, 4, 5, 6, 0].map(day), h('span'), [0, 6, 12, 18].map(hour => h('span', { class: 'hour' }, `${String(hour).padStart(2, '0')}:00`)))
}

/** What the big window in the middle shows: 'home', 'tools', 'changes', or nothing. */
let onBoard = null

function showBoard(what) {
  past.close()
  sound.fly()
  if (what !== 'changes') {
    closeRight()
    view = { group: null, page: null, found: null }
  }
  onBoard = what
  board.setAttribute('aria-label', { home: 'Home', tools: 'Tools', changes: 'What changed' }[what])
  board.hidden = false
  document.body.classList.add('at-home')
  look()
  board.scrollTop = 0
}

function openTools(tab) {
  if (onBoard === 'tools' && tab === undefined) return closeBoard()
  tools.show(tab)
  showBoard('tools')
}

function openChanges(page) {
  tools.showChanges(page).catch(error => say(error.message))
  showBoard('changes')
}

function openBoard() {
  if (onBoard === 'home') return closeBoard()
  const { pages, links, tokens } = data
  const chats = pages.filter(page => page.kind === 'chat')
  const notes = pages.filter(page => page.kind === 'note')
  const asked = chats.flatMap(page => page.ideas.map(idea => idea.at))
  const askedAll = chats.reduce((sum, page) => sum + page.asked, 0)
  const madeWeek = chats.filter(page => page.made > Date.now() - 7 * DAY).length
  const linkCount = pages.map((page, i) => ({ page, value: links.filter(pair => pair.includes(i)).length }))
  const groups = galaxy.groups().filter(group => group.members.length > 0).map(group => ({ label: group.name, value: group.members.reduce((sum, i) => sum + pages[i].asked, 0), go: () => openGroup(group.name) }))
  const hasTokens = !tokens.error && tokens.peak > 0
  const week = hasTokens ? lastDays(tokens, 8) : []
  const month = hasTokens ? lastDays(tokens, 30) : []
  const recent = (kind, title) =>
    box(title, '', pages.filter(page => page.kind === kind).sort((a, b) => b.at - a.at).slice(0, 6).map(page => h('button', { class: 'item', 'data-page': page.id, onclick: () => openPage(page.id) }, h('b', {}, page.title), h('small', {}, `${page.group} · ${ago(page.at)}`))))

  board.replaceChildren(
    h('div', { class: 'head' }, h('h2', {}, 'Home'), h('small', { class: 'tag' }, data.isExample ? 'A made-up example. Your own numbers come with your first chat.' : new Date().toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })), h('div', { class: 'row end' }, h('button', { class: 'round', 'aria-label': 'Close', title: 'Close', onclick: closeBoard }, icon('close')))),
    briefBox(),
    h(
      'div',
      { class: 'tiles' },
      tile('#f97316', String(chats.length), 'Chats', `in ${many(groups.length - (notes.length > 0 ? 1 : 0), 'project')}`, madeWeek > 0 && `+${madeWeek} this week`, countDays(chats.map(page => page.made), 8)),
      tile('#22c58b', String(askedAll), 'Things you asked', 'across all chats', `${(askedAll / Math.max(chats.length, 1)).toFixed(1)} / chat`, countDays(asked, 8)),
      tile('#3b82f6', String(notes.length), 'Notes', 'what Claude remembers', many(links.length, 'link'), countDays(notes.map(page => page.at), 8)),
      tile('#a855f7', hasTokens ? short(tokens.total) : tokens.error ? '?' : '0', 'Lifetime tokens', hasTokens ? `peak day ${short(tokens.peak)}` : String(tokens.error ?? 'none yet'), hasTokens && `${short(tokens.days[tokens.today] ?? 0)} today`, { counts: week.map(day => day.tokens), titles: week.map(day => `${nice(day.day)}: ${short(day.tokens)}`) }),
    ),
    h(
      'div',
      { class: 'boxes' },
      box('Tokens per day', 'Last 30 days', hasTokens && h('div', { class: 'tall', style: { '--tint': '#a855f7' } }, bars(month.map(day => day.tokens), month.map(day => `${nice(day.day)}: ${short(day.tokens)} tokens`))), month.length > 0 && h('div', { class: 'ends' }, h('span', {}, nice(month[0].day)), h('span', {}, nice(month.at(-1).day)))),
      box('By project', 'Things asked and facts · click to fly there', ranked(groups, '#22c58b')),
      box('Most linked', 'Click to open', ranked(linkCount.sort((a, b) => b.value - a.value).slice(0, 6).filter(one => one.value > 0).map(({ page, value }) => ({ label: page.title, value, go: () => openPage(page.id) })), '#3b82f6')),
    ),
    box(
      'Token calendar',
      'One square per day, the last 26 weeks',
      hasTokens && h(
        'div',
        { class: 'year' },
        calendar(tokens, 26),
        h(
          'dl',
          {},
          [
            ['Lifetime', short(tokens.total)],
            ['Peak day', short(tokens.peak)],
            ['Current streak', many(tokens.current, 'day')],
            ['Longest streak', many(tokens.longest, 'day')],
          ].map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value))),
        ),
      ),
    ),
    h(
      'div',
      { class: 'boxes two' },
      box('When you ask', 'By weekday and hour, all chats', punchCard(data.hours)),
      box('Biggest chats', 'By how much you asked', ranked([...chats].sort((a, b) => b.asked - a.asked).slice(0, 7).map(page => ({ label: page.title, value: page.asked, go: () => openPage(page.id) })), '#f97316')),
    ),
    h('div', { class: 'boxes two' }, recent('chat', 'Latest chats'), recent('note', 'Newest notes')),
  )
  showBoard('home')
}

function closeBoard() {
  onBoard = null
  board.hidden = true
  document.body.classList.remove('at-home')
}

// ---------------------------------------------------------------- buttons and keys

const deeds = {
  history: () => {
    if (past.isOpen()) return past.close()
    if (!galaxy.isOut()) return
    openGroup(null)
    document.body.classList.add('in-past')
    past.open()
  },
  sound: () => {
    const isOn = sound.toggle()
    document.querySelector('[data-do=sound]').setAttribute('aria-pressed', isOn)
    say(isOn ? 'Sound on' : 'Sound off')
  },
  out: () => galaxy.zoom(1.25),
  in: () => galaxy.zoom(0.8),
  reset: () => {
    galaxy.reset()
    openGroup(null)
  },
  pause: () => {
    isPaused = !isPaused
    galaxy.pause(isPaused)
    const button = document.querySelector('[data-do=pause]')
    button.replaceChildren(icon(isPaused ? 'play' : 'pause'))
    button.title = isPaused ? 'Play' : 'Pause'
    button.setAttribute('aria-label', button.title)
  },
  full: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()),
}
document.querySelectorAll('[data-do]').forEach(button => {
  button.append(icon(button.dataset.do))
  button.addEventListener('click', deeds[button.dataset.do])
})
document.querySelector('[data-do=sound]').setAttribute('aria-pressed', sound.isOn())
addEventListener('pointerdown', () => sound.wake(), { once: true })
$('home').addEventListener('click', openBoard)
$('back').addEventListener('click', goBack)
$('list').addEventListener('click', () => (listOpen ? goBack() : openList()))
$('side-toggle').append(icon('side'))
$('side-toggle').addEventListener('click', toggleSide)
$('fresh').addEventListener('click', () => newChat())
$('more').addEventListener('click', () => openTools())
composer({ form: $('ask'), box: $('ask-text'), button: $('ask').querySelector('.send'), onSend: newChat, isNew: true, state: () => data, say })

function toggleSide() {
  side.toggle(view)
  galaxy.slide(shift())
}

addEventListener('keydown', event => {
  const act = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && typing === null && { k: () => openList(), n: () => newChat(), b: toggleSide, ',': () => openTools() }[event.key.toLowerCase()]
  if (act) return (event.preventDefault(), act())
  const isTyping = event.target.matches('input, textarea')
  if (event.key === 'Escape') {
    if (isTyping) event.target.blur()
    else typing === null ? goBack() : skipHello()
  }
  const open = data.pages[pageOf(view.page)]
  if (!isTyping && open?.kind === 'chat' && event.key === 'F2') return rename(open)
  if (!isTyping && open?.kind === 'chat' && (event.key === 'Delete' || (PC === 'Mac' && event.metaKey && event.key === 'Backspace'))) return remove(open)
  if (isTyping || event.ctrlKey || event.metaKey || event.altKey) return
  if (typing !== null) return skipHello()
  const letters = { t: 'history', m: 'sound', f: 'full' }
  const turns = { ArrowLeft: [0.9, 0], ArrowRight: [-0.9, 0], ArrowUp: [0, 0.7], ArrowDown: [0, -0.7] }
  if (event.key in turns) galaxy.turn(...turns[event.key])
  else if (event.key === '/') (event.preventDefault(), openList())
  else if (event.key === ' ' && !event.target.matches('button')) (event.preventDefault(), past.isOpen() ? past.toggle() : deeds.pause())
  else if (event.key in letters) deeds[letters[event.key]]()
  else if (event.key === '+' || event.key === '=') deeds.in()
  else if (event.key === '-') deeds.out()
})
// Claude asked something, so a click on the question lets you answer.
hello.addEventListener('click', () => (typing === null ? document.querySelector('#ask textarea').focus() : skipHello()))
// The panel can get wider or close by itself. The galaxy moves over to stay in view.
new MutationObserver(() => galaxy.slide(shift())).observe(document.body, { attributes: true, attributeFilter: ['class'] })
addEventListener('resize', () => (galaxy.slide(shift()), drawLabels()))

// ---------------------------------------------------------------- data

let known = ''

async function refresh() {
  try {
    const next = await get('/data')
    const print = JSON.stringify([next.pages.map(page => [page.id, page.title, page.at, page.asked, page.waits, page.isBusy, page.group, page.isPinned]), next.links, next.archived, next.projects])
    if (data.title === '') setHow(next.last ?? {})
    data = next
    if (print === known) return
    known = print
    // A chat that is open keeps its place, whatever its new star number is.
    galaxy.setData(next.pages, next.links, {
      names: Object.keys(next.projects ?? {}).filter(name => next.projects[name].isOwn),
      colors: Object.fromEntries(Object.entries(next.projects ?? {}).filter(([, { color }]) => color !== null).map(([name, { color }]) => [name, color])),
    })
    // A chat you just started has its star now.
    const fresh = view.page === null ? data.pages[pageOf(panel.current()?.id)] : undefined
    if (fresh !== undefined) view = { group: fresh.group, page: fresh.id, found: null }
    look(fresh === undefined)
    project.sync()
    panel.sync(data.pages[pageOf(view.page)])
    if (listOpen) redrawList()
  } catch (error) {
    say(error.message)
  }
}

async function start() {
  galaxy.start()
  await refresh()
  document.title = data.title
  $('who').firstChild.textContent = data.title
  await playHello()
  localStorage.setItem('lastVisit', String(Date.now()))
  setInterval(() => document.visibilityState === 'visible' && refresh(), REFRESH)
  addEventListener('focus', refresh)
}

// The open line also tells the server that this window is still there.
listen(event => {
  if (event.type === 'limits') data.limits = event.limits
  panel.hear(event)
  const isAsk = event.type === 'ask'
  if (!isAsk && (event.type !== 'done' || event.isStopped)) return
  const isOpen = panel.current()?.session === event.chat
  // The icon in the taskbar blinks when you are somewhere else.
  if (!document.hasFocus()) (window.chrome?.webview ?? window.webkit?.messageHandlers?.orbit)?.postMessage('look')
  if (!document.hasFocus() || !isOpen) sound.ring()
  if (isOpen) return
  const page = data.pages[pageOf(event.chat)]
  setUnread(page?.id ?? event.chat, true)
  side.draw(view)
  say(`${isAsk ? 'Claude has a question' : event.error ? 'Something went wrong' : 'Claude is done'}${page ? ` in “${page.title}”` : ' in another chat'}`, page && (() => openPage(page.id)), 'Open')
})
if (PC === 'Mac') document.querySelectorAll('[title*="Ctrl+"]').forEach(one => one.setAttribute('title', one.title.replace('Ctrl+', '⌘')))
start()
