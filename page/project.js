// A project: its chats, what Claude should know, its files, and what is left to do.
import { post } from './api.js'
import { composer, readFile } from './chat.js'
import { COLORS } from './galaxy.js'
import { CHOICES, pickFolder, projectOf } from './knobs.js'
import { ask, openMenu } from './menu.js'
import { ago, h, icon } from './ui.js'

const MAX_FILE = 16_000_000

/** Dots to pick a color from. */
export function colorDots(chosen, onPick) {
  const row = h('div', { class: 'colors', role: 'group', 'aria-label': 'Color' })
  const draw = now => row.replaceChildren(...COLORS.map(({ name, css }, i) => h('button', { type: 'button', class: i === now ? 'on' : '', title: name, 'aria-label': name, 'aria-pressed': String(i === now), style: { '--tint': css }, onclick: () => (draw(i), onPick(i)) })))
  draw(chosen)
  return row
}

/** Asks for a new project and makes it. Gives its name, or null. */
export async function newProject(say) {
  let color = Math.floor(Math.random() * COLORS.length)
  let folder = ''
  const name = h('input', { placeholder: 'Name', 'aria-label': 'Name', maxlength: 60, required: true })
  const about = h('input', { placeholder: 'What is it about?', 'aria-label': 'What is it about?', maxlength: 200 })
  const place = h('button', { type: 'button', class: 'place', onclick: async () => {
    const picked = await pickFolder()
    if (picked) (folder = picked), (place.lastChild.textContent = picked)
  } }, icon('folder'), h('span', {}, 'It gets a new folder. Click to use one you have.'))
  const made = await ask('New project', h('div', { class: 'fields' }, name, about, colorDots(color, i => (color = i)), place), 'Make it', false, () => ({ name: name.value.replace(/\s+/g, ' ').trim(), change: { isNew: true, about: about.value, color, folder } }))
  if (made === null || made.name === '') return null
  try {
    await post('/project', made)
    return made.name
  } catch (error) {
    say(error.message)
    return null
  }
}

export function createProject(panel, { state, colorOf, onClose, onOpenPage, onSend, onAsk, onMenu, onChange, say }) {
  let name = null
  let tab = 'chats'
  let body = null
  let printed = ''

  const project = () => projectOf(state(), name)
  const save = async change => {
    const mine = name
    try {
      await post('/project', { name: mine, change })
      await onChange()
      return true
    } catch (error) {
      say(error.message)
      return false
    }
  }

  // ---- the four parts
  const chats = () => {
    const { chats } = project()
    if (chats.length === 0) return [h('p', { class: 'quiet' }, 'No chats in here yet. Write something below, or drag a chat onto this project.')]
    return [...chats].sort((a, b) => (b.isPinned === true) - (a.isPinned === true) || b.at - a.at).map(page =>
      h('button', { class: `item${page.isBusy ? ' busy' : ''}`, 'data-page': page.id, onclick: () => onOpenPage(page.id) }, h('b', {}, `${page.isPinned ? '★ ' : ''}${page.title}`), h('span', { class: page.waits ? 'waits' : '' }, page.waits || page.about), h('small', {}, ago(page.at))),
    )
  }

  const words = () => {
    const { words, how } = project()
    const saved = h('small', { class: 'tag', role: 'status' })
    let last = words
    let timer = null
    const keep = async () => {
      clearTimeout(timer)
      if (box.value === last) return
      last = box.value
      if (await save({ words: last })) saved.textContent = 'Saved'
    }
    const box = h('textarea', { class: 'words', placeholder: 'How should Claude help you here?\n\nFor example: explain new words, write the code in Python, ask before you change the design.', 'aria-label': 'What Claude should know', maxlength: 8000, oninput: () => ((saved.textContent = ''), clearTimeout(timer), (timer = setTimeout(keep, 900))), onblur: keep })
    box.value = words
    const usual = Object.entries(CHOICES).map(([key, all]) => {
      const button = h('button', { type: 'button', class: 'pill', onclick: () => {
        const { left, bottom } = button.getBoundingClientRect()
        openMenu(all.map(([value, label, about]) => ({ name: label, about, isOn: (project().how[key] ?? '') === value, act: async () => (await save({ how: { ...project().how, [key]: value } })) && (button.textContent = label) })), { x: left, y: bottom + 4 })
      } }, all.find(([value]) => value === (how[key] ?? ''))?.[1] ?? all[0][1])
      return button
    })
    return [box, h('div', { class: 'row between' }, h('small', { class: 'tag' }, 'Claude reads this in every chat of this project, so keep it short.'), saved), h('p', { class: 'part' }, 'New chats here start with'), h('div', { class: 'row wrap' }, usual)]
  }

  const add = async list => {
    for (const file of list) {
      if (file.size > MAX_FILE) say(`${file.name} is too big. Up to 16 MB works.`)
      else {
        try {
          const { data } = await readFile(file)
          await post('/project-file', { name, add: { name: file.name, data } })
        } catch (error) {
          say(error.message)
        }
      }
    }
    await onChange()
  }

  const files = () => {
    const { files, folder } = project()
    const picker = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => (add([...picker.files]), (picker.value = '')) })
    return [
      picker,
      ...files.map(({ name: label, file }) => h('div', { class: 'line-row' }, icon('file'), h('span', {}, label), h('button', { class: 'round', title: 'Remove', 'aria-label': `Remove ${label}`, onclick: () => post('/project-file', { name, remove: file }).then(onChange, error => say(error.message)) }, icon('close')))),
      h('button', { class: 'drop', onclick: () => picker.click() }, files.length === 0 ? 'Drop files here, or click to pick some' : 'Add more files'),
      h('small', { class: 'tag' }, 'Claude gets the list and opens a file when it needs it.'),
      h('p', { class: 'part' }, 'Folder'),
      h('div', { class: 'line-row' }, icon('folder'), h('span', { title: folder }, folder || 'Your usual folder'), folder && h('button', { class: 'pill', onclick: () => post('/folder', state().projects?.[name]?.folder ? { project: name } : { id: project().chats[0]?.id }).catch(error => say(error.message)) }, 'Open'), h('button', { class: 'pill', onclick: async () => ((picked) => picked && save({ folder: picked }))(await pickFolder()) }, 'Change')),
    ]
  }

  const todos = () => {
    const list = project().todos
    const keep = next => save({ todos: next })
    const box = h('input', { placeholder: 'Something to do', 'aria-label': 'Something to do', maxlength: 300 })
    const row = todo =>
      h(
        'div',
        { class: `line-row todo${todo.isDone ? ' done' : ''}` },
        h('button', { class: 'check', role: 'checkbox', 'aria-checked': String(todo.isDone), 'aria-label': todo.text, onclick: () => keep(list.map(one => (one === todo ? { ...one, isDone: !one.isDone } : one))) }, todo.isDone && icon('check')),
        h('span', {}, todo.text),
        !todo.isDone && h('button', { class: 'pill', title: 'Puts it into a new chat', onclick: () => onAsk(name, todo.text) }, 'Ask Claude'),
        h('button', { class: 'round', title: 'Remove', 'aria-label': `Remove ${todo.text}`, onclick: () => keep(list.filter(one => one !== todo)) }, icon('close')),
      )
    const form = h('form', { class: 'add', onsubmit: async event => {
      event.preventDefault()
      const text = box.value.trim()
      if (text === '') return
      box.value = ''
      if (await keep([...list, { text, isDone: false }])) body.querySelector('.add input')?.focus()
    } }, box, h('button', { class: 'pill' }, 'Add'))
    return [form, ...list.filter(todo => !todo.isDone).map(row), ...list.filter(todo => todo.isDone).map(row)]
  }

  const PARTS = { chats: ['Chats', chats], words: ['Instructions', words], files: ['Files', files], todos: ['To-do', todos] }
  const counts = () => {
    const now = project()
    return { chats: now.chats.length, words: 0, files: now.files.length, todos: now.todos.filter(todo => !todo.isDone).length }
  }

  const drawBody = () => body.replaceChildren(...PARTS[tab][1]().filter(Boolean))
  function drawHead() {
    const { about } = project()
    const count = counts()
    panel.style.setProperty('--tint', COLORS[colorOf(name)].css)
    panel.querySelector('h2').textContent = name
    panel.querySelector('.about').textContent = about || 'What is it about?'
    panel.querySelector('.tabs').replaceChildren(...Object.entries(PARTS).map(([key, [label]]) => h('button', { class: `pill${key === tab ? ' main' : ''}`, onclick: () => ((tab = key), drawHead(), drawBody()) }, count[key] > 0 ? `${label} ${count[key]}` : label)))
  }

  const editAbout = async () => {
    const box = h('input', { value: project().about, maxlength: 200, 'aria-label': 'What is it about?' })
    const about = await ask('What is it about?', box, 'Save', false, () => box.value)
    if (about !== null) await save({ about })
  }

  return {
    show(next, part = next === name ? tab : 'chats') {
      name = next
      tab = part
      body = h('div', { class: 'thread' })
      const box = h('textarea', { rows: 1, placeholder: 'New chat in this project', 'aria-label': 'New chat in this project' })
      const button = h('button', { class: 'send' })
      const form = h('form', { class: 'composer' }, box, button)
      panel.replaceChildren(
        h(
          'div',
          { class: 'head project' },
          h('small', { class: 'tag' }, h('i', { class: 'dot' }), 'Project'),
          h('div', { class: 'row end' }, h('button', { class: 'round', title: 'More', 'aria-label': 'More', onclick: event => onMenu(name, event.currentTarget) }, icon('more')), h('button', { class: 'round', title: 'Close', 'aria-label': 'Close', onclick: onClose }, icon('close'))),
          h('h2'),
          h('button', { class: 'about quiet', title: 'Change', onclick: editAbout }),
          h('div', { class: 'row wrap tabs' }),
        ),
        body,
        form,
      )
      composer({ form, box, button, onSend: (text, pictures) => onSend(name, text, pictures), state, say })
      panel.hidden = false
      panel.ondragover = event => name !== null && event.dataTransfer.types.includes('Files') && (event.preventDefault(), panel.classList.add('dragging'))
      panel.ondragleave = event => event.target === panel && panel.classList.remove('dragging')
      panel.ondrop = event => {
        panel.classList.remove('dragging')
        // Dropped on the message box, a file goes into the message.
        if (name === null || event.target.closest('.composer') || event.dataTransfer.files.length === 0) return
        event.preventDefault()
        tab = 'files'
        drawHead()
        drawBody()
        add([...event.dataTransfer.files])
      }
      printed = JSON.stringify(project())
      drawHead()
      drawBody()
    },
    /** Shows what changed, but never while you are typing in it. */
    sync() {
      if (name === null || printed === JSON.stringify(project())) return
      printed = JSON.stringify(project())
      drawHead()
      const isTyping = body.contains(document.activeElement) && document.activeElement.matches('textarea, input') && document.activeElement.value !== ''
      if (!isTyping && tab !== 'words') drawBody()
    },
    renamed: next => (name = next),
    close: () => {
      if (name !== null) panel.hidden = true
      name = null
    },
    isOpen: () => name !== null,
    name: () => name,
  }
}
