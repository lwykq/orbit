// The small buttons under a message box: folder, model, effort, mode and files.
import { post } from './api.js'
import { askWords, openMenu } from './menu.js'
import { h, icon } from './ui.js'

const CHOICES = {
  model: [['', 'Usual model', 'The one set in Claude Code'], ['fable', 'Fable'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']],
  effort: [['', 'Usual effort', 'How long Claude thinks'], ['low', 'Low effort'], ['medium', 'Medium effort'], ['high', 'High effort'], ['xhigh', 'Extra high effort'], ['max', 'Max effort']],
  mode: [
    ['', 'Usual mode', 'The one set in Claude Code'],
    ['manual', 'Ask first', 'Before edits and commands'],
    ['acceptEdits', 'Edit without asking', 'Still asks before commands'],
    ['plan', 'Only plan', 'Changes nothing'],
    ['auto', 'Auto', 'Claude checks itself and asks less'],
  ],
}

/** What the next message is sent with. The server remembers it for next time. */
export const how = { model: '', effort: '', mode: '', folder: '' }
const drawers = new Set()
export function setHow(change) {
  Object.assign(how, change)
  drawers.forEach(draw => draw())
}

const lastPart = folder => folder.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) || folder

/** The app's own window can open the folder window of Windows. In a browser you type it in. */
async function pickFolder() {
  const host = window.chrome?.webview
  if (host === undefined) return askWords({ title: 'Which folder?', hint: 'C:\\Users\\you\\my-project', yes: 'Use it', value: how.folder })
  return new Promise(resolve => {
    host.addEventListener('message', event => resolve(event.data || null), { once: true })
    host.postMessage('folder')
  })
}

export function knobs({ folders, isNew, onFiles }) {
  const under = (button, items) => {
    const { left, top } = button.getBoundingClientRect()
    openMenu(items, { x: left, y: top - 6, isAbove: true })
  }
  const knob = (name, words, items) => h('button', { type: 'button', class: 'knob', 'data-knob': name, title: words, onclick: event => under(event.currentTarget, items()) }, words)
  const pick = name => () => CHOICES[name].map(([value, label, about]) => ({ name: label, about, isOn: how[name] === value, act: () => setHow({ [name]: value }) }))
  const pickPlace = () => [
    { name: 'Usual folder', about: 'Where most of your chats are', isOn: how.folder === '', act: () => setHow({ folder: '' }) },
    ...folders().slice(0, 9).map(folder => ({ name: lastPart(folder), about: folder, isOn: how.folder === folder, act: () => setHow({ folder }) })),
    null,
    { name: 'Another folder…', icon: 'folder', act: async () => ((folder) => folder && setHow({ folder }))(await pickFolder()) },
  ]
  const files = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => (onFiles([...files.files]), (files.value = '')) })
  const row = h('div', { class: 'knobs' })
  const draw = () => {
    if (!row.isConnected && row.childElementCount > 0) return drawers.delete(draw)
    row.replaceChildren(
      files,
      h('button', { type: 'button', class: 'knob', title: 'Add files or pictures', 'aria-label': 'Add files or pictures', onclick: () => files.click() }, icon('in')),
      ...(isNew ? [knob('folder', how.folder === '' ? 'Usual folder' : lastPart(how.folder), pickPlace)] : []),
      ...Object.entries(CHOICES).map(([name, all]) => knob(name, all.find(([value]) => value === how[name])?.[1] ?? how[name], pick(name))),
    )
  }
  drawers.add(draw)
  draw()
  return row
}

/** Puts a file where Claude can read it, and says where that is. */
export const sendFile = (name, data) => post('/file', { name, data }).then(({ file }) => ({ name, file }))
