// The panel on the right: a chat you can read and go on with, or one of Claude's notes.
import { get, post } from './api.js'
import { how, knobs, projectOf, sendFile, setHow } from './knobs.js'
import { calendar } from './tokens.js'
import { limitBars } from './tools.js'
import { ago, h, icon, markdown, PC, short } from './ui.js'

const MAX_PICTURE = 5_000_000

export const readFile = file =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ name: file.name, type: file.type, data: String(reader.result).split(',')[1], url: reader.result })
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })

const MAX_FILE = 16_000_000
/** Files travel as a line of their own under the message, and are drawn as what they are. */
const FILE_LINE = /^Attached file: (.+)$/gm

/**
 * A text box that grows, sends on Enter, and takes pictures and files. The row under it picks folder, model and so on.
 * `/` at the start offers the commands Claude Code has.
 */
export function composer({ form, box, button, onSend, onStop, isNew = false, state, say }) {
  const strip = h('div', { class: 'pictures' })
  const hints = h('div', { class: 'hints', role: 'listbox', hidden: true })
  form.prepend(hints, strip)
  let added = []
  let isBusy = false
  const without = one => {
    added = added.filter(other => other !== one)
    drawAdded()
    drawButton()
  }
  const drawAdded = () =>
    strip.replaceChildren(
      ...added.map(one => h('button', { type: 'button', title: `Remove ${one.name}`, onclick: () => without(one) }, one.url ? h('img', { src: one.url, alt: one.name }) : h('span', { class: 'file' }, one.name))),
    )
  const grow = () => {
    box.style.height = 'auto'
    box.style.height = `${Math.min(box.scrollHeight, 180)}px`
    form.classList.toggle('full', box.value !== '' || added.length > 0)
  }
  const add = async files => {
    for (const file of files) {
      const isPicture = /^image\/(png|jpeg|gif|webp)$/.test(file.type) && file.size < MAX_PICTURE
      try {
        if (file.size > MAX_FILE) throw new Error(`${file.name} is too big. Up to 16 MB works.`)
        const read = await readFile(file)
        added.push(isPicture ? read : await sendFile(read.name, read.data))
      } catch (error) {
        say(error.message)
      }
    }
    drawAdded()
    grow()
    drawButton()
  }
  const drawButton = () => {
    const isStop = isBusy && box.value.trim() === '' && onStop !== undefined
    button.replaceChildren(icon(isStop ? 'stop' : 'send'))
    button.title = isStop ? 'Stop' : 'Send'
    button.setAttribute('aria-label', button.title)
    button.classList.toggle('ready', isStop || box.value.trim() !== '' || added.length > 0)
  }
  const fill = (text, next) => {
    box.value = text
    added = next
    drawAdded()
    grow()
    drawButton()
    drawHints()
  }
  const send = async () => {
    const text = box.value.trim()
    if (text === '' && added.length === 0) return isBusy ? onStop?.() : undefined
    const sent = added
    fill('', [])
    const words = [text, ...sent.filter(one => one.file).map(one => `Attached file: ${one.file}`)].filter(Boolean).join('\n')
    if ((await onSend(words, sent.filter(one => one.url))) === false) fill(text, sent)
  }

  // ---- commands
  const drawHints = () => {
    const typed = /^\/([\w:-]*)$/.exec(box.value)?.[1]
    const all = state().commands ?? []
    const found = typed === undefined ? [] : [...all.filter(name => name.startsWith(typed)), ...all.filter(name => !name.startsWith(typed) && name.includes(typed))].filter(name => name !== typed).slice(0, 30)
    hints.hidden = found.length === 0
    hints.replaceChildren(...found.map((name, i) => h('button', { type: 'button', role: 'option', class: i === 0 ? 'on' : '', onclick: () => take(name) }, `/${name}`)))
  }
  const take = name => {
    fill(`/${name} `, added)
    box.focus()
  }
  const moveHint = by => {
    const rows = [...hints.children]
    const at = rows.findIndex(row => row.classList.contains('on'))
    const next = rows[(at + by + rows.length) % rows.length]
    rows[at]?.classList.remove('on')
    next.classList.add('on')
    next.scrollIntoView({ block: 'nearest' })
  }

  form.addEventListener('submit', event => (event.preventDefault(), send()))
  box.addEventListener('keydown', event => {
    if (event.isComposing) return
    if (!hints.hidden && ['ArrowDown', 'ArrowUp', 'Tab', 'Enter', 'Escape'].includes(event.key)) {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') hints.hidden = true
      else if (event.key.startsWith('Arrow')) moveHint(event.key === 'ArrowDown' ? 1 : -1)
      else hints.querySelector('.on').click()
      return
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      send()
    }
  })
  box.addEventListener('input', () => (grow(), drawButton(), drawHints()))
  box.addEventListener('paste', event => {
    const files = [...event.clipboardData.files]
    if (files.length > 0) (event.preventDefault(), add(files))
  })
  form.addEventListener('dragover', event => event.preventDefault())
  form.addEventListener('drop', event => (event.preventDefault(), add([...event.dataTransfer.files])))
  // Newest folder first, each one once.
  const folders = () => [...new Set(state().pages.filter(page => page.folder).sort((a, b) => b.at - a.at).map(page => page.folder))]
  form.append(knobs({ folders, isNew, onFiles: add, state }))
  drawButton()
  return { setBusy: next => ((isBusy = next), drawButton()), focus: () => box.focus(), fill }
}

const isChange = name => /^(Edit|Write|MultiEdit)$/.test(name)
const colored = text => text.split('\n').flatMap(line => [h('span', { class: line.startsWith('+ ') ? 'plus' : line.startsWith('- ') ? 'minus' : '' }, line), '\n'])

export function createPanel(panel, { state, onClose, onOpenPage, onChange, onMenu, say }) {
  let isCopying = false
  let open = null
  let thread = null
  let status = null
  let input = null
  let live = null
  let model = ''

  const isAtEnd = () => thread.scrollHeight - thread.scrollTop - thread.clientHeight < 90
  function add(...elements) {
    const stay = isAtEnd()
    status.before(...elements)
    if (stay) thread.scrollTop = thread.scrollHeight
  }

  const userMessage = (text, pictures = []) => {
    const files = [...text.matchAll(FILE_LINE)].map(match => match[1].split(/[\\/]/).at(-1))
    const bubble = h('div', { class: 'mine' }, pictures.map(picture => h('img', { src: picture.url, alt: 'Your picture' })), text.replace(FILE_LINE, '').trim(), files.map(name => h('span', { class: 'file' }, name)))
    return Object.assign(bubble, { words: text })
  }
  /** What Claude did. A click shows all of it, for a changed file the lines. */
  const toolRow = ({ id, name, label, detail }, isDone) => {
    const kind = `tool${isDone ? ' done' : ''}`
    const words = [h('b', {}, name), label && h('span', {}, label)]
    if (!detail) return h('div', { class: kind, 'data-tool': id }, words)
    return h('details', { class: kind, 'data-tool': id }, h('summary', {}, words), h('pre', {}, h('code', {}, isChange(name) ? colored(detail) : detail)))
  }

  function message(one) {
    if (one.role === 'user') return Object.assign(userMessage(one.text), { at: one.at })
    if (one.role === 'tool') return toolRow(one, true)
    return Object.assign(h('div', { class: 'theirs' }, markdown(one.text)), { words: one.text })
  }

  function setBusy(isBusy, words = 'Thinking') {
    status.textContent = isBusy ? words : ''
    status.classList.toggle('on', isBusy)
    input?.setBusy(isBusy)
  }

  function questionCard(ask) {
    const picked = {}
    const send = h('button', { class: 'pill main', disabled: true, onclick: () => answer(ask, true, picked) }, 'Send answer')
    const choose = (question, button, value) => {
      const isMany = question.multiSelect
      const group = button.parentElement
      if (isMany) button.classList.toggle('on')
      else [...group.children].forEach(other => other.classList.toggle('on', other === button))
      const chosen = [...group.children].filter(other => other.classList.contains('on')).map(other => other.dataset.value)
      picked[question.question] = isMany ? chosen.join(', ') : value
      send.disabled = ask.questions.some(one => !picked[one.question])
    }
    return h(
      'div',
      { class: 'card', 'data-ask': ask.id },
      ask.questions.map(question => [
        h('p', {}, h('strong', {}, question.question)),
        h('div', { class: 'choices' }, question.options.map(option => h('button', { class: 'choice', 'data-value': option.label, onclick: event => choose(question, event.currentTarget, option.label) }, h('b', {}, option.label), option.description && h('span', {}, option.description)))),
        h('input', { placeholder: 'Or type your own answer', 'aria-label': 'Your own answer', oninput: event => ((picked[question.question] = event.target.value.trim()), (send.disabled = ask.questions.some(one => !picked[one.question]))) }),
      ]),
      h('div', { class: 'row' }, send, h('button', { class: 'pill', onclick: () => answer(ask, false) }, 'Skip')),
    )
  }

  const answer = (ask, isAllowed, answers, more = {}) => post('/answer', { id: ask.id, isAllowed, answers, ...more }).catch(error => say(error.message))

  /** The yes and no under a question. A no can say what to do instead. */
  function yesOrNo(ask, yes, no, isRepeatable) {
    const words = h('input', { placeholder: 'What should Claude do instead?', 'aria-label': 'What should Claude do instead?' })
    const form = h('form', { class: 'add', hidden: true, onsubmit: event => (event.preventDefault(), answer(ask, false, undefined, { words: words.value })) }, words, h('button', { class: 'pill' }, 'Send'))
    return [
      h(
        'div',
        { class: 'row wrap' },
        h('button', { class: 'pill main', onclick: () => answer(ask, true) }, yes),
        isRepeatable && h('button', { class: 'pill', title: /^(Bash|PowerShell)$/.test(ask.tool) ? 'Only this very same command' : 'The same tool, in this chat only', onclick: () => answer(ask, true, undefined, { isAlways: true }) }, 'Always in this chat'),
        h('button', { class: 'pill', onclick: () => answer(ask, false) }, no),
        h('button', { class: 'pill', onclick: () => ((form.hidden = !form.hidden), words.focus()) }, 'Something else…'),
      ),
      form,
    ]
  }

  /** Claude thought something out and wants to start. */
  const planCard = ask =>
    h(
      'div',
      { class: 'card', 'data-ask': ask.id },
      h('p', {}, h('strong', {}, 'Claude has a plan')),
      h('div', { class: 'theirs plan' }, markdown(ask.detail)),
      yesOrNo(ask, 'Do it', 'Not yet', false),
    )

  const askCard = ask =>
    Array.isArray(ask.questions)
      ? questionCard(ask)
      : ask.tool === 'ExitPlanMode'
        ? planCard(ask)
      : h(
          'div',
          { class: 'card', 'data-ask': ask.id },
          h('p', {}, 'Claude wants to use ', h('strong', {}, ask.name), ask.label && `: ${ask.label}`),
          h('pre', {}, h('code', {}, ask.detail)),
          yesOrNo(ask, 'Allow', 'Don’t allow', true),
        )

  async function send(text, pictures, isCopy = isCopying) {
    const page = open
    const bubble = userMessage(text, pictures)
    add(bubble)
    thread.scrollTop = thread.scrollHeight
    setBusy(true, 'Starting')
    try {
      const project = page.isNew ? how.project : state().projects?.[page.group] ? page.group : ''
      const folder = !page.isNew ? '' : project ? projectOf(state(), project).folder : how.folder
      const sent = await post('/say', { id: page.isNew ? null : page.session, text, images: pictures.map(({ type, data }) => ({ type, data })), isCopy, ...how, folder, project })
      if (sent.isMissing) {
        bubble.remove()
        setBusy(false)
        add(setupCard(true))
        return false
      }
      if (sent.isElsewhere) {
        bubble.remove()
        setBusy(false)
        add(elsewhereCard(() => send(text, pictures, true)))
        return false
      }
      if (open !== page) return true
      isCopying = false
      if (page.isNew) setHow({ project: '' })
      if (page.isNew || isCopy) Object.assign(open = { ...page }, { id: sent.chat, session: sent.chat, isNew: false, title: isCopy ? `${page.title} (copy)` : text.slice(0, 60) || 'Picture' })
      drawTitle()
      return true
    } catch (error) {
      bubble.remove()
      setBusy(false)
      add(h('div', { class: 'trouble' }, error.message))
      return false
    }
  }

  /** Claude Code is missing on this PC, or nobody is signed in there. */
  const setupCard = isMissing =>
    h(
      'div',
      { class: 'card' },
      h('p', {}, isMissing ? `To talk to Claude you need Claude Code, a program from Anthropic. It is not on this ${PC} yet.` : `Claude Code is on this ${PC}, but nobody is signed in.`),
      h('p', { class: 'quiet' }, isMissing ? 'A small window opens, gets it and lets you sign in. You need a paid Claude plan or API credit.' : 'A small window opens and lets you sign in with Anthropic. Then send your message again.'),
      h('div', { class: 'row' }, h('button', { class: 'pill main', onclick: () => post('/setup', {}).then(({ ok }) => say(ok ? 'Look for the small window' : 'Get it at claude.com/claude-code'), error => say(error.message)) }, isMissing ? 'Get Claude Code' : 'Sign in')),
    )

  const elsewhereCard = onCopy =>
    h(
      'div',
      { class: 'card' },
      h('p', {}, 'This chat is open in another window right now. Two windows writing at once would mix it up.'),
      onCopy === undefined
        ? h('p', { class: 'quiet' }, 'Close it there, or write here to go on in a copy.')
        : h('div', { class: 'row' }, h('button', { class: 'pill main', onclick: event => (event.target.closest('.card').remove(), onCopy()) }, 'Send in a copy')),
    )

  function hear(event) {
    if (event.type === 'done') onChange()
    if (open === null || event.chat !== open.session) {
      return
    }
    if (event.commands) state().commands = event.commands
    if (event.type === 'start') model = event.model.replace(/^claude-/, '').replaceAll('-', ' ')
    if (event.type === 'think') setBusy(true)
    if (event.type === 'text') {
      if (live === null) add((live = h('div', { class: 'theirs live' })))
      live.text = (live.text ?? '') + event.text
      const stay = isAtEnd()
      live.replaceChildren(...markdown(live.text))
      if (stay) thread.scrollTop = thread.scrollHeight
      setBusy(true, 'Writing')
    }
    if (event.type === 'said') {
      const block = Object.assign(h('div', { class: 'theirs' }, markdown(event.text)), { words: event.text })
      if (live === null) add(block)
      else live.replaceWith(block)
      live = null
    }
    if (event.type === 'tool') {
      add(toolRow(event, false))
      setBusy(true, 'Working')
    }
    if (event.type === 'toolDone') thread.querySelector(`[data-tool="${CSS.escape(event.id)}"]`)?.classList.add(event.isError ? 'failed' : 'done')
    if (event.type === 'ask') {
      add(askCard(event.ask))
      setBusy(true, 'Waiting for you')
    }
    if (event.type === 'answered') thread.querySelector(`[data-ask="${CSS.escape(event.id)}"]`)?.remove()
    if (event.type === 'limits') drawUsage()
    if (event.type === 'done') {
      live = null
      setBusy(false)
      if (event.full !== undefined) drawFull(event.full)
      if (event.needsLogin) add(setupCard(false))
      else if (event.error) add(h('div', { class: 'trouble' }, event.error))
      if (event.isStopped) add(h('div', { class: 'quiet' }, 'Stopped.'))
    }
  }

  function drawTitle() {
    panel.querySelector('h2').textContent = open.title
  }

  function drawForm(isNew) {
    const box = h('textarea', { rows: 1, placeholder: isNew ? 'Message Claude' : 'Reply', 'aria-label': 'Your message' })
    const button = h('button', { class: 'send' })
    const form = h('form', { class: 'composer' }, box, button)
    input = composer({ form, box, button, onSend: send, onStop: () => post('/stop', { chat: open.session }), isNew, state, say })
    panel.querySelector('.thread').after(form)
  }

  const head = page =>
    h(
      'div',
      { class: 'head' },
      h('small', { class: 'tag' }, page.kind === 'note' ? 'Claude’s note' : `${page.isPinned ? '★ ' : ''}${page.group}`),
      h('div', { class: 'row end' }, !page.isNew && h('button', { class: 'round', title: 'More', 'aria-label': 'More', onclick: event => onMenu(open, event.currentTarget) }, icon('more')), h('button', { class: 'round', title: 'Wider', 'aria-label': 'Wider', onclick: () => document.body.classList.toggle('wide') }, icon('wide')), h('button', { class: 'round', title: 'Close', 'aria-label': 'Close', onclick: onClose }, icon('close'))),
      h('h2', {}, page.title),
      h('p', { class: 'quiet' }, page.isNew ? 'A new chat' : `Last used ${ago(page.at)}`),
      page.waits && h('p', { class: 'waits' }, page.waits),
    )

  function relatives(page) {
    const { pages, links } = state()
    const me = pages.findIndex(one => one.id === page.id)
    const others = links.filter(pair => pair.includes(me)).map(([a, b]) => pages[a === me ? b : a])
    return others.length === 0 ? null : h('div', { class: 'near' }, h('small', { class: 'tag' }, 'Linked'), others.map(other => h('button', { class: 'choice', onclick: () => onOpenPage(other.id) }, other.title)))
  }

  /** How full this chat is. When it gets full, Claude Code sums it up. You can also do that yourself. */
  function drawFull(full) {
    const percent = Math.min(100, Math.max(1, Math.round(full * 100)))
    const button = h('button', { type: 'button', class: `knob full${percent >= 80 ? ' high' : ''}`, title: 'How full this chat is. Click to make room.', onclick: () => input.fill('/compact', []) }, `${percent}% full`)
    panel.querySelector('.knob.full')?.remove()
    panel.querySelector('.composer .knobs')?.append(button)
  }

  const drawUsage = () => panel.querySelector('.usage')?.replaceWith(tokenLine() ?? '')

  function tokenLine() {
    const { tokens, limits } = state()
    const bars = limitBars(limits)
    if (tokens.error || !tokens.peak) return bars && h('div', { class: 'usage' }, bars)
    return h(
      'div',
      { class: 'usage' },
      calendar(tokens, 26),
      h('div', {}, h('b', {}, short(tokens.days[tokens.today] ?? 0)), ' today'),
      h('div', {}, h('b', {}, short(tokens.total)), ' lifetime'),
      h('div', {}, h('b', {}, String(tokens.current)), ' day streak'),
      bars,
    )
  }

  /** Loads the whole chat and stays at the message that was on top. */
  async function showOlder() {
    const below = thread.scrollHeight - thread.scrollTop
    const page = open
    await show(page, undefined, true)
    if (open === page) thread.scrollTop = thread.scrollHeight - below
  }

  function drawChat(page) {
    status = h('div', { class: 'status', role: 'status' })
    thread = h('div', { class: 'thread' }, status)
    panel.replaceChildren(head(page), thread, tokenLine() ?? '')
    if (!page.isExample) drawForm(page.isNew)
    if (!page.isNew) panel.querySelector('.head').append(relatives(page) ?? '')
  }

  /** Opens a chat, or a note. With `idea`, at the message that says it. A long chat starts with its newest part. */
  async function show(page, idea, isWhole = false) {
    open = page
    live = null
    isCopying = false
    panel.hidden = false
    if (page.kind === 'note') {
      thread = null
      panel.replaceChildren(head(page), h('div', { class: 'thread' }, h('p', { class: 'about' }, page.about), h('div', { class: 'theirs' }, markdown(page.body)), relatives(page)))
      return
    }
    drawChat(page)
    if (page.isNew) return input.focus()
    status.textContent = 'Reading the chat'
    try {
      const past = await get(`/chat?id=${encodeURIComponent(page.id)}${idea ? `&find=${idea.at}` : ''}${isWhole ? '&whole=1' : ''}`)
      if (open !== page) return
      setBusy(past.isBusy, 'Working')
      add(past.isCut ? h('button', { class: 'quiet older', onclick: showOlder }, 'Show older messages') : '', ...past.messages.map(message))
      add(...past.asks.map(askCard), past.isElsewhere ? elsewhereCard() : '')
      thread.scrollTop = thread.scrollHeight
      const wanted = idea && [...thread.querySelectorAll('.mine')].find(one => one.at === idea.at)
      if (wanted) {
        wanted.classList.add('found')
        wanted.scrollIntoView({ block: 'center' })
      }
    } catch (error) {
      setBusy(false)
      add(h('div', { class: 'trouble' }, error.message))
    }
  }

  return {
    show,
    hear,
    start: async (text, pictures) => {
      const page = { kind: 'chat', isNew: true, id: null, session: null, group: how.project || 'New chat', title: 'New chat', at: Date.now(), waits: '' }
      await show(page)
      if (text === undefined || (await send(text, pictures))) return true
      // The words wait in the box of this chat, not in the one below the galaxy.
      input.fill(text, pictures)
      return true
    },
    model: () => model,
    close: () => {
      open = null
      panel.hidden = true
      document.body.classList.remove('wide')
    },
    isOpen: () => open !== null,
    /** The next message starts a copy, and this chat stays as it is. */
    copyNext: () => {
      isCopying = true
      add(h('div', { class: 'quiet' }, 'Your next message goes on in a copy. This chat stays as it is.'))
      input?.focus()
    },
    /** Puts words into the message box, to change them and send them again. */
    write: text => (input?.fill(text, []), input?.focus()),
    /** Shows a new name or group without loading the chat again. */
    sync: page => {
      if (open === null || page === undefined || open.id !== page.id) return
      open = page
      drawTitle()
      if (page.kind === 'chat') panel.querySelector('.tag').textContent = `${page.isPinned ? '★ ' : ''}${page.group}`
    },
    current: () => open,
  }
}
