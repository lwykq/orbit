// The Tools window: connectors, plugins, skills, the schedule, what Claude knows about you, and your account.
import { get, post } from './api.js'
import { projectNames } from './knobs.js'
import { ask, askSure } from './menu.js'
import { setupCard } from './setup.js'
import { ago, BIN, h, icon, PC } from './ui.js'

const TABS = { connectors: 'Connectors', plugins: 'Plugins', skills: 'Skills', schedule: 'Schedule', about: 'About you', account: 'Account and limits' }
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const EVERY = { day: 'Every day', weekdays: 'Monday to Friday', week: 'Every week', hour: 'Every hour', once: 'Only once' }
const MOST = 80

const until = time => {
  const date = new Date(time)
  const clock = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return date.toDateString() === new Date().toDateString() ? clock : `${date.toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' })}, ${clock}`
}

/** How much of the plan is used, as two thin bars. Null as long as nothing is known. */
export function limitBars(limits) {
  const rows = [['5 hours', limits?.short], ['Week', limits?.week]].filter(([, one]) => one && one.until > Date.now())
  if (rows.length === 0) return null
  return h('div', { class: 'limits' }, rows.map(([name, { used, until: time }]) => h('div', { title: `Starts over ${until(time)}`, class: used >= 0.9 ? 'high' : '', style: { '--part': `${Math.min(100, Math.round(used * 100))}%` } }, h('span', {}, name), h('b', {}, `${Math.round(used * 100)}%`))))
}

export function createTools(board, { state, onClose, onUse, onOpenPage, say }) {
  let tab = 'connectors'
  let body = null
  let turn = 0

  /** Does something, then shows the tab again. The button waits in the meantime. */
  const act = async (button, what, words) => {
    if (button) button.disabled = true
    try {
      await post('/tools', what)
      if (words) say(words)
      await load()
    } catch (error) {
      say(error.message)
      if (button) button.disabled = false
    }
  }
  const pill = (label, run, more = {}) => h('button', { type: 'button', class: 'pill', ...more, onclick: event => run(event.currentTarget) }, label)
  const gone = (label, run) => h('button', { type: 'button', class: 'round', title: 'Remove', 'aria-label': `Remove ${label}`, onclick: event => run(event.currentTarget) }, icon('trash'))
  const onOff = (label, isOn, run) => h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(isOn), 'aria-label': label, onclick: event => run(event.currentTarget) })
  const row = (title, about, ...buttons) => h('div', { class: 'tool-row' }, h('div', {}, h('b', {}, title), h('small', {}, about)), ...buttons)
  const info = (...words) => h('p', { class: 'quiet' }, ...words)
  const link = (label, href) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label)
  const searchBox = (hint, onInput) => h('input', { type: 'search', placeholder: hint, 'aria-label': hint, oninput: event => onInput(event.target.value) })

  // ---- the tabs
  const draw = {
    connectors({ list }) {
      const name = h('input', { placeholder: 'Name', 'aria-label': 'Name', maxlength: 60, required: true })
      const url = h('input', { placeholder: 'Address, https://…', 'aria-label': 'Address', type: 'url', required: true })
      const button = h('button', { class: 'pill' }, 'Add')
      return [
        info('With connectors Claude can use other apps, like mail or a calendar.'),
        ...list.map(one =>
          row(
            [h('i', { class: 'dot', style: { '--tint': one.isOn ? '#45d6a0' : one.needsLogin ? '#ff9a52' : '#6a6a6e' } }), one.label],
            `${one.from} · ${one.status}`,
            one.needsLogin && pill('Sign in', button => (say('Your browser opens. Sign in there.'), act(button, { do: 'connector-login', name: one.name }, 'Signed in'))),
            one.canRemove && gone(one.label, async button => (await askSure({ title: `Remove “${one.label}”?`, text: 'Claude can not use it any more. You can add it again later.', yes: 'Remove', isBad: true })) && act(button, { do: 'connector-remove', name: one.name }, 'Removed')),
          ),
        ),
        h('form', { class: 'add wide', onsubmit: event => (event.preventDefault(), act(button, { do: 'connector-add', name: name.value.trim(), url: url.value.trim() }, 'Added')) }, name, url, button),
        info('The ones from your Claude account are set up on ', link('claude.ai', 'https://claude.ai/settings/connectors'), '.'),
      ]
    },

    plugins({ list }) {
      const found = h('div', { class: 'found' })
      let timer = null
      let last = 0
      const has = new Set(list.map(one => one.id))
      const add = async (button, one) => {
        const isSure = await askSure({ title: `Add “${one.name}”?`, text: `It comes from ${one.from}. A plugin can run programs on this ${PC}, so only add it if you trust who made it.`, yes: 'Add it' })
        if (isSure) await act(button, { do: 'plugin-add', id: one.id }, `${one.name} is there from the next chat on`)
      }
      const search = async words => {
        const mine = (last += 1)
        if (words.trim() === '') return found.replaceChildren()
        found.replaceChildren(info('Looking…'))
        try {
          const { list: all } = await get(`/tools?what=shop&find=${encodeURIComponent(words)}`)
          if (mine === last) found.replaceChildren(...(all.length === 0 ? [info('Nothing with those words.')] : all.map(one => row(one.name, one.about || one.from, has.has(one.id) ? h('small', {}, 'Added') : pill('Add', button => add(button, one))))))
        } catch (error) {
          if (mine === last) found.replaceChildren(info(error.message))
        }
      }
      return [
        info('Plugins bring new skills and tools. Changes count from the next chat on.'),
        ...list.map(one =>
          row(
            one.name,
            `${one.version} · from ${one.from}`,
            onOff(one.name, one.isOn, button => act(button, { do: one.isOn ? 'plugin-off' : 'plugin-on', id: one.id })),
            one.canRemove !== false && gone(one.name, async button => (await askSure({ title: `Remove “${one.name}”?`, text: 'You can add it again later.', yes: 'Remove', isBad: true })) && act(button, { do: 'plugin-remove', id: one.id }, 'Removed')),
          ),
        ),
        h('p', { class: 'part' }, 'Find more'),
        searchBox('Search for plugins', words => (clearTimeout(timer), (timer = setTimeout(() => search(words), 350)))),
        found,
      ]
    },

    skills({ list }) {
      const rows = h('div', { class: 'found' })
      const show = words => {
        const wanted = words.toLowerCase().split(/\s+/).filter(Boolean)
        const fits = list.filter(one => wanted.every(word => `${one.name} ${one.about}`.toLowerCase().includes(word)))
        rows.replaceChildren(
          ...fits.slice(0, MOST).map(one =>
            row(
              `/${one.name}`,
              one.about,
              pill('Use', () => onUse(`/${one.name} `)),
              one.isOwn && gone(one.name, async button => (await askSure({ title: `Remove “${one.name}”?`, text: `It goes to the ${BIN}.`, yes: 'Remove', isBad: true })) && act(button, { do: 'skill-remove', name: one.name }, 'Removed')),
            ),
          ),
          fits.length > MOST ? info(`${fits.length - MOST} more. Search to find them.`) : fits.length === 0 ? info('Nothing here with those words.') : '',
        )
      }
      show('')
      const make = async () => {
        const name = h('input', { placeholder: 'Name', 'aria-label': 'Name', maxlength: 60, required: true })
        const about = h('input', { placeholder: 'When should Claude use it?', 'aria-label': 'When should Claude use it?', maxlength: 300, required: true })
        const words = h('textarea', { class: 'words small', placeholder: 'What should Claude do?', 'aria-label': 'What should Claude do?', required: true })
        const made = await ask('New skill', h('div', { class: 'fields' }, name, about, words), 'Make it', false, () => ({ do: 'skill-add', name: name.value, about: about.value, words: words.value }))
        if (made !== null) await act(null, made, 'Made. It is there from the next chat on.')
      }
      return [info('A skill is something Claude knows how to do your way. Type / in a chat to use one.'), h('div', { class: 'row' }, searchBox(`Search ${list.length} skills`, show), pill('New skill', make)), rows]
    },

    schedule({ list }) {
      const when = task => (task.every === 'hour' ? `Every hour at :${task.at.slice(3)}` : task.every === 'week' ? `Every ${DAYS[task.day]}, ${task.at}` : `${EVERY[task.every]}, ${task.at}`)
      const edit = async (task = { every: 'day', at: '08:00', day: 1, project: '', isOn: true }) => {
        const pick = (label, value, all) => h('select', { 'aria-label': label }, all.map(([key, name]) => h('option', { value: key, selected: String(key) === String(value) }, name)))
        const name = h('input', { value: task.name ?? '', placeholder: 'Name', 'aria-label': 'Name', maxlength: 60, required: true })
        const words = Object.assign(h('textarea', { class: 'words small', placeholder: 'What should Claude do?', 'aria-label': 'What should Claude do?', maxlength: 8000, required: true }), { value: task.words ?? '' })
        const every = pick('How often', task.every, Object.entries(EVERY))
        const at = h('input', { type: 'time', value: task.at, 'aria-label': 'Time', required: true })
        const day = pick('Day', task.day, DAYS.map((label, i) => [i, label]))
        const project = pick('Project', task.project, [['', 'No project'], ...projectNames(state()).map(one => [one, one])])
        const fit = () => (day.hidden = every.value !== 'week')
        every.addEventListener('change', fit)
        fit()
        const made = await ask(task.id ? 'Change it' : 'New task', h('div', { class: 'fields' }, name, words, h('div', { class: 'row' }, every, day, at), project, h('p', { class: 'quiet' }, 'Each run is a normal message, so it counts toward your limit.')), 'Save', false, () => ({ do: 'task-save', id: task.id, isOn: task.isOn, name: name.value, words: words.value, every: every.value, at: at.value, day: day.value, project: project.value }))
        if (made !== null) await act(null, made, 'Saved')
      }
      const run = async (button, task) => {
        button.disabled = true
        try {
          const { chat } = await post('/tools', { do: 'task-run', id: task.id })
          say(`${task.name} is running`, () => onOpenPage(chat), 'Open')
          await load()
        } catch (error) {
          say(error.message)
          button.disabled = false
        }
      }
      return [
        info('Claude does these by itself, as long as this app is open. A time you missed is left out.'),
        ...list.map(task =>
          row(
            h('button', { onclick: () => edit(task) }, task.name),
            [when(task), task.project, task.isOn && `next ${until(task.next)}`, task.missed > 0 && `missed ${until(task.missed)}`, task.trouble].filter(Boolean).join(' · '),
            task.chat && pill(`Last ${ago(task.last)}`, () => onOpenPage(task.chat)),
            pill('Run now', button => run(button, task)),
            onOff(task.name, task.isOn, button => act(button, { ...task, do: 'task-save', isOn: !task.isOn })),
            gone(task.name, async button => (await askSure({ title: `Delete “${task.name}”?`, text: 'Its chats stay.', yes: 'Delete', isBad: true })) && act(button, { do: 'task-remove', id: task.id }, 'Deleted')),
          ),
        ),
        h('div', { class: 'row' }, pill('New task', () => edit())),
      ]
    },

    about({ words }) {
      const box = Object.assign(h('textarea', { class: 'words tall', 'aria-label': 'What Claude should know about you', placeholder: 'Who are you, and how should Claude talk to you?\n\nFor example: I am in 9th grade. Explain new words. Keep answers short.' }), { value: words })
      const button = h('button', { class: 'pill main' }, 'Save')
      return [info('Claude reads this at the start of every chat, here and in Claude Code. Keep it short.'), h('form', { class: 'fields', onsubmit: event => (event.preventDefault(), act(button, { do: 'about-save', words: box.value, was: words }, 'Saved')) }, box, h('div', { class: 'row' }, button))]
    },

    account({ isSignedIn, plan }) {
      return [
        row(isSignedIn ? 'Signed in' : 'Not signed in', isSignedIn ? (plan ? `${plan[0].toUpperCase()}${plan.slice(1)} plan` : 'With an API key or a cloud account') : 'You sign in with Anthropic in a small window. This app never sees your password.', pill(isSignedIn ? 'Sign in again' : 'Sign in', () => post('/setup', {}).then(() => say('Look for the small window'), error => say(error.message)))),
        h('p', { class: 'part' }, 'Your limits'),
        limitBars(state().limits) ?? info('These show up after your next message.'),
        state().limits && info(`As of ${ago(state().limits.at)}. They come along with every answer, so looking here costs nothing.`),
        h('p', { class: 'part' }, 'On the web'),
        info(link('Chats on claude.ai', 'https://claude.ai'), ' · ', link('Usage', 'https://claude.ai/settings/usage'), ' · ', link('Your plan', 'https://claude.ai/settings/billing')),
        info(`Chats you had on claude.ai or on your phone stay there. This app shows the ones on this ${PC}.`),
      ]
    },
  }

  async function load() {
    const mine = (turn += 1)
    const what = tab
    if (body.childElementCount === 0) body.replaceChildren(info(what === 'connectors' ? 'Asking each connector. This takes a few seconds…' : 'Looking…'))
    try {
      const got = await get(`/tools?what=${what}`)
      if (mine === turn) body.replaceChildren(...draw[what](got).filter(Boolean))
    } catch (error) {
      if (mine === turn) body.replaceChildren(state().hasClaude === false ? setupCard(true, say) : info(error.message))
    }
  }

  return {
    show(next = tab) {
      tab = next
      body = h('div', { class: 'tools-body' })
      board.replaceChildren(
        h('div', { class: 'head' }, h('h2', {}, 'Tools'), h('div', { class: 'row end' }, h('button', { class: 'round', title: 'Close', 'aria-label': 'Close', onclick: onClose }, icon('close')))),
        h('div', { class: 'row wrap tabs' }, Object.entries(TABS).map(([key, label]) => h('button', { class: `pill${key === tab ? ' main' : ''}`, onclick: () => this.show(key) }, label))),
        body,
      )
      load()
    },
    /** All files a chat changed, with the lines that went and came. */
    async showChanges(page) {
      const mine = (turn += 1)
      board.replaceChildren(h('div', { class: 'head' }, h('h2', {}, 'What changed'), h('small', { class: 'tag' }, page.title), h('div', { class: 'row end' }, h('button', { class: 'round', title: 'Close', 'aria-label': 'Close', onclick: onClose }, icon('close')))), (body = h('div', { class: 'tools-body' }, info('Looking…'))))
      const { files } = await get(`/changes?id=${encodeURIComponent(page.id)}`)
      if (mine !== turn) return
      const open = (file, isPlace) => post('/open', { id: page.id, file, isPlace }).catch(error => say(error.message))
      const lines = text => text.split('\n').flatMap(line => [h('span', { class: line.startsWith('+ ') ? 'plus' : line.startsWith('- ') ? 'minus' : '' }, line), '\n'])
      const count = (edits, mark) => edits.reduce((sum, { detail }) => sum + detail.split('\n').filter(line => line.startsWith(mark)).length, 0)
      body.replaceChildren(
        ...(files.length === 0 ? [info('Claude changed no files in this chat.')] : files).map(one =>
          one instanceof Node
            ? one
            : h(
                'details',
                { class: 'changed', open: files.indexOf(one) < 3 },
                h('summary', {}, h('b', {}, one.name), h('small', {}, one.folder), h('em', {}, h('span', { class: 'plus' }, `+${count(one.edits, '+ ')}`), ' ', h('span', { class: 'minus' }, `−${count(one.edits, '- ')}`))),
                one.isThere && h('div', { class: 'row' }, pill('Open', () => open(one.file, false)), pill('Show in folder', () => open(one.file, true))),
                one.edits.map(({ detail }) => h('pre', {}, h('code', {}, lines(detail)))),
              ),
        ),
      )
    },
  }
}
