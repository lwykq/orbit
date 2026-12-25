// Small helpers for building the page. Text always goes in as text, never as HTML,
// so nothing written in a chat can run here.

const isMac = /Mac/.test(navigator.platform)
/** What things are called on this computer. */
export const PC = isMac ? 'Mac' : 'PC'
export const BIN = isMac ? 'Trash' : 'Recycle Bin'
export const keys = key => (isMac ? `⌘ ${key}` : `Ctrl ${key}`)

/** Puts words on the clipboard. The second way is for a window where the first is locked. */
export async function copyWords(words) {
  try {
    await navigator.clipboard.writeText(words)
  } catch {
    const box = Object.assign(document.createElement('textarea'), { value: words })
    ;(document.querySelector('dialog[open]') ?? document.body).append(box)
    box.select()
    const isDone = document.execCommand('copy')
    box.remove()
    if (!isDone) throw new Error('That could not be copied.')
  }
}

/** Makes an element: `h('button', { class: 'pill', onclick }, 'Go')`. */
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue
    if (name.startsWith('on')) element.addEventListener(name.slice(2), value)
    else if (name === 'style') Object.entries(value).forEach(([key, to]) => element.style.setProperty(key, to))
    else element.setAttribute(name, value === true ? '' : value)
  }
  element.append(...children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false))
  return element
}

const PATHS = {
  out: 'M4 10h12',
  in: 'M4 10h12M10 4v12',
  reset: 'M5.2 6.6A6.4 6.4 0 1 1 3.8 11M5 3v4h4',
  pause: 'M7 4.5v11M13 4.5v11',
  play: 'M6.5 4.5l9 5.5-9 5.5z',
  full: 'M4 8V4h4M12 4h4v4M16 12v4h-4M8 16H4v-4',
  history: 'M10 4a6 6 0 1 1-5.6 3.9M4 4v4h4M10 7v3.4l2.4 1.4',
  sound: 'M4 8v4h2.6L10 15V5L6.600 8zM12.600 7.500a3.500 3.500 0 0 1 0 5M14.600 5.500a6.300 6.300 0 0 1 0 9',
  close: 'M5 5l10 10M15 5L5 15',
  send: 'M10 16V4M4.8 9.2L10 4l5.2 5.2',
  stop: 'M6 6h8v8H6z',
  wide: 'M12 4h4v4M16 4l-5 5M8 16H4v-4M4 16l5-5',
  go: 'M7 13l6-6M8 7h5v5',
  more: 'M4 10a.8.8 0 1 0 1.600 0 .8.8 0 1 0-1.600 0M9.200 10a.8.8 0 1 0 1.600 0 .8.8 0 1 0-1.600 0M14.400 10a.8.8 0 1 0 1.600 0 .8.8 0 1 0-1.600 0',
  pin: 'M10 3l2.100 4.300 4.700.700-3.400 3.300.800 4.700-4.200-2.200L5.800 16l.800-4.700L3.200 8l4.700-.700z',
  edit: 'M4 16l.800-3.400L13.200 4.200l2.600 2.600L7.400 15.200z',
  move: 'M3 6h5l1.500 2H17v8H3zM8 12h5M11 10l2 2-2 2',
  folder: 'M3 5h5l1.500 2H17v8.500H3z',
  archive: 'M3 4.500h14v3.500H3zM4.500 8v7.500h11V8M8 11h4',
  trash: 'M4 6h12M8 6V4h4v2M5.500 6l.800 10h7.400l.800-10M8.500 9v4M11.500 9v4',
  copy: 'M7 7h9v9H7zM4 13V4h9',
  branch: 'M6 4v12M6 11c0-3 8-1 8-5M14 4.500a1.500 1.500 0 1 0 .01 0M6 16h.01',
  search: 'M9 4a5 5 0 1 0 .01 0M12.800 12.800L16.500 16.500',
  side: 'M3.500 4.500h13v11h-13zM8 4.500v11',
  file: 'M5.500 3h6l3.500 3.500V17h-9.500zM11.500 3v3.500H15',
  save: 'M10 4v8M6.500 9l3.500 3.500L13.500 9M4 16h12',
  tools: 'M4 6h7M15 6h1M4 14h1M9 14h7M13 4v4M7 12v4',
  screen: 'M3 4.500h14v11H3zM6 8l2.500 2L6 12M10.500 12.500H14',
  diff: 'M10 4v7M6.500 7.500h7M6.500 15h7',
  check: 'M4.500 10.500l3.500 3.500 7.500-8',
}

export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 20 20')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', PATHS[name])
  svg.append(path)
  return svg
}

/** 1790415922 as 1.79B. */
export function short(count) {
  for (const [size, unit] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) {
    if (count >= size) return `${(count / size).toFixed(count >= 100 * size ? 0 : size === 1e9 ? 2 : 1)}${unit}`
  }
  return String(count)
}

export const many = (count, word) => `${count.toLocaleString('en')} ${word}${count === 1 ? '' : 's'}`

export function ago(time, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - time) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${many(minutes, 'minute')} ago`
  if (minutes < 60 * 24) return `${many(Math.round(minutes / 60), 'hour')} ago`
  if (minutes < 60 * 24 * 14) return `${many(Math.round(minutes / 1440), 'day')} ago`
  return new Date(time).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })
}

// ---------------------------------------------------------------- Markdown

const INLINE = /(`+)([\s\S]+?)\1|\*\*([\s\S]+?)\*\*|(?<![\w*])\*([^*\n]+)\*(?!\w)|(?<!\w)_([^_\n]+)_(?!\w)|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>)]+[^\s<>).,;:!?'"])/g

function inline(text) {
  const parts = []
  let last = 0
  for (const match of text.matchAll(INLINE)) {
    parts.push(text.slice(last, match.index))
    last = match.index + match[0].length
    const [, , code, strong, slant, under, name, href, bare] = match
    if (code !== undefined) parts.push(h('code', {}, code))
    else if (strong !== undefined) parts.push(h('strong', {}, inline(strong)))
    else if (slant ?? under) parts.push(h('em', {}, inline(slant ?? under)))
    else {
      const to = href ?? bare
      // Only web links work. A path or anything else stays plain words.
      parts.push(/^https?:\/\//.test(to) ? h('a', { href: to, target: '_blank', rel: 'noopener noreferrer' }, name ?? bare) : h('span', { class: 'path' }, name))
    }
  }
  return [...parts, text.slice(last)].filter(part => part !== '')
}

const cells = line => line.replace(/^\s*\||\|\s*$/g, '').split('|').map(cell => cell.trim())

/** Draws the Markdown Claude writes: headings, lists, tables, quotes and code. */
export function markdown(text) {
  const lines = text.replace(/\r/g, '').split('\n')
  const out = []
  let i = 0
  const take = test => {
    const taken = []
    while (i < lines.length && test(lines[i])) taken.push(lines[i++])
    return taken
  }
  while (i < lines.length) {
    const line = lines[i]
    const fence = /^\s*(```+|~~~+)\s*(\S*)/.exec(line)
    const heading = /^(#{1,6})\s+(.*)/.exec(line)
    if (fence !== null) {
      i += 1
      const code = take(next => !next.trim().startsWith(fence[1]))
      i += 1
      const words = code.join('\n')
      const button = h('button', { type: 'button', class: 'copy', onclick: () => copyWords(words).then(() => ((button.textContent = 'Copied'), setTimeout(() => (button.textContent = 'Copy'), 1500))) }, 'Copy')
      out.push(h('div', { class: 'code' }, h('small', {}, fence[2]), button, h('pre', {}, h('code', {}, words))))
    } else if (line.trim() === '') i += 1
    else if (heading !== null) {
      i += 1
      out.push(h(`h${Math.min(heading[1].length + 2, 6)}`, {}, inline(heading[2])))
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      i += 1
      out.push(h('hr'))
    } else if (/^\s*>/.test(line)) {
      out.push(h('blockquote', {}, markdown(take(next => /^\s*>/.test(next)).map(next => next.replace(/^\s*> ?/, '')).join('\n'))))
    } else if (line.includes('|') && /^\s*\|?[\s:|-]+-[\s:|-]*$/.test(lines[i + 1] ?? '')) {
      const [head, , ...rows] = take(next => next.includes('|'))
      out.push(
        h('div', { class: 'table' }, h('table', {}, h('tr', {}, cells(head).map(cell => h('th', {}, inline(cell)))), rows.map(row => h('tr', {}, cells(row).map(cell => h('td', {}, inline(cell))))))),
      )
    } else if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const isCounted = /^\s*\d/.test(line)
      const items = []
      for (const next of take(one => one.trim() !== '' && (/^\s*([-*+]|\d+[.)])\s+/.test(one) || /^\s{2,}/.test(one)))) {
        const item = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)/.exec(next)
        if (item === null) items.at(-1).text += ` ${next.trim()}`
        else items.push({ deep: Math.min(Math.floor(item[1].length / 2), 3), text: item[2] })
      }
      out.push(h(isCounted ? 'ol' : 'ul', isCounted ? { start: /\d+/.exec(line)[0] } : {}, items.map(item => h('li', { class: item.deep > 0 && `deep-${item.deep}` }, inline(item.text)))))
    } else {
      const words = [lines[i++], ...take(next => next.trim() !== '' && !/^(\s*([-*+]|\d+[.)])\s|#{1,6}\s|\s*>|\s*```)/.test(next))]
      out.push(h('p', {}, words.flatMap((word, n) => (n === 0 ? inline(word) : [h('br'), ...inline(word)]))))
    }
  }
  return out
}
