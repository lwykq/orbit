// The right-click menu and the two small questions it can ask.
import { h, icon } from './ui.js'

let menu = null

export function closeMenu() {
  menu?.remove()
  menu = null
}
export const isMenuOpen = () => menu !== null

/**
 * Opens a menu at a point. An item has a name, and `act` or `more` (the items of a second menu).
 * `null` draws a line between two parts.
 */
export function openMenu(items, { x, y, isAbove = false }) {
  closeMenu()
  const back = document.activeElement
  menu = h('div', { class: 'menu', role: 'menu', tabindex: -1 })
  const mine = menu
  const draw = (list, title) => {
    mine.replaceChildren(
      ...(title === undefined ? [] : [h('button', { class: 'quiet', role: 'menuitem', onclick: () => draw(items) }, `← ${title}`), h('hr')]),
      ...list.map(item =>
        item === null
          ? h('hr')
          : h(
              'button',
              {
                role: 'menuitem',
                class: `${item.isBad ? 'bad' : ''}${item.isOn ? ' on' : ''}`,
                onclick: () => {
                  if (item.more !== undefined) return draw(item.more(), item.name)
                  closeMenu()
                  back?.focus?.({ preventScroll: true })
                  item.act()
                },
              },
              item.icon ? icon(item.icon) : h('i', item.dot ? { class: 'dot', style: { '--tint': item.dot } } : {}),
              h('span', {}, item.name, item.about && h('small', {}, item.about)),
              item.isOn ? icon('check') : item.more !== undefined ? h('em', {}, '›') : item.key && h('em', {}, item.key),
            ),
      ),
    )
    const { offsetWidth: wide, offsetHeight: high } = mine
    mine.style.left = `${Math.max(8, Math.min(x, innerWidth - wide - 8))}px`
    mine.style.top = `${Math.max(8, Math.min(isAbove ? y - high : y, innerHeight - high - 8))}px`
    mine.focus({ preventScroll: true })
  }
  document.body.append(mine)
  draw(items)
}

addEventListener('pointerdown', event => menu !== null && !menu.contains(event.target) && closeMenu(), true)
addEventListener('blur', closeMenu)
addEventListener('resize', closeMenu)
addEventListener(
  'keydown',
  event => {
    if (menu === null) return
    const rows = [...menu.querySelectorAll('button')]
    const at = rows.indexOf(document.activeElement)
    if (event.key === 'Escape') closeMenu()
    else if (event.key === 'ArrowDown') rows[(at + 1) % rows.length].focus()
    else if (event.key === 'ArrowUp') rows[(at <= 0 ? rows.length : at) - 1].focus()
    else if (event.key === 'Enter' || event.key === ' ' || event.key === 'Tab') return event.stopPropagation()
    event.preventDefault()
    event.stopPropagation()
  },
  true,
)

/** A small window with something to fill in. `read` gives the answer after a yes. */
export function ask(title, inside, yes, isBad, read) {
  return new Promise(resolve => {
    const box = h(
      'dialog',
      { class: 'sure', 'aria-label': title },
      h(
        'form',
        { method: 'dialog', onsubmit: event => (event.preventDefault(), box.close('yes')) },
        h('h2', {}, title),
        inside,
        h('div', { class: 'row' }, h('button', { class: `pill main${isBad ? ' bad' : ''}` }, yes), h('button', { class: 'pill', type: 'button', onclick: () => box.close() }, 'Cancel')),
      ),
    )
    box.addEventListener('keydown', event => event.stopPropagation())
    box.addEventListener('close', () => {
      box.remove()
      resolve(box.returnValue === 'yes' ? read() : null)
    })
    document.body.append(box)
    box.showModal()
  })
}

/** Asks for a yes. Gives true, or null for no. */
export const askSure = ({ title, text, yes, isBad = false }) => ask(title, h('p', {}, text), yes, isBad, () => true)

/** Asks for some words. Gives them, or null. */
export function askWords({ title, value = '', hint = '', yes = 'Save' }) {
  const box = h('input', { value, placeholder: hint, 'aria-label': title, maxlength: 400 })
  const answer = ask(title, box, yes, false, () => box.value.trim())
  box.select()
  return answer
}
