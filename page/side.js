// The bar on the left: projects, pinned chats and the latest ones.
import { COLORS } from './galaxy.js'
import { limitBars } from './tools.js'
import { h, icon, keys } from './ui.js'

const LATEST = 14

export function createSide(side, { state, groups, isNew, onTools, onOpenGroup, onOpenPage, onNew, onNewProject, onList, onMove }) {
  let isOpen = localStorage.getItem('side') === null ? innerWidth >= 1300 : localStorage.getItem('side') === 'open'
  let printed = ''

  const chat = (page, view) =>
    h(
      'button',
      {
        class: `row-chat${page.id === view.page ? ' on' : ''}${page.isBusy ? ' busy' : isNew(page.id) ? ' fresh' : page.waits ? ' asks' : ''}`, 'data-page': page.id, title: page.waits || page.title, draggable: 'true',
        ondragstart: event => event.dataTransfer.setData('text/x-chat', page.id),
        onclick: () => onOpenPage(page.id),
      },
      page.title,
    )

  const project = (group, view) =>
    h(
      'button',
      {
        class: `row-project${group.name === view.group ? ' on' : ''}`, 'data-group': group.name, style: { '--tint': COLORS[group.color].css },
        onclick: () => onOpenGroup(group.name),
        ondragover: event => event.dataTransfer.types.includes('text/x-chat') && (event.preventDefault(), event.currentTarget.classList.add('over')),
        ondragleave: event => event.currentTarget.classList.remove('over'),
        ondrop: event => {
          event.preventDefault()
          event.currentTarget.classList.remove('over')
          onMove(event.dataTransfer.getData('text/x-chat'), group.name)
        },
      },
      h('i', { class: 'dot' }),
      h('span', {}, group.name),
      h('em', {}, group.members.length > 0 && String(group.members.length)),
    )

  const part = (title, rows, extra) => (rows.length === 0 && !extra ? '' : h('section', {}, h('h3', {}, title, extra), rows))

  function draw(view) {
    document.body.classList.toggle('with-side', isOpen)
    side.hidden = !isOpen
    if (!isOpen) return
    const { pages, archived } = state()
    const chats = pages.filter(page => page.kind === 'chat').sort((a, b) => b.at - a.at)
    const all = groups().filter(group => group.members.length === 0 || pages[group.members[0]].kind === 'chat')
    const newest = group => Math.max(0, ...group.members.map(i => pages[i].at))
    all.sort((a, b) => (a.members.length === 0 ? -1 : 0) - (b.members.length === 0 ? -1 : 0) || newest(b) - newest(a))
    const print = JSON.stringify([view.group, view.page, archived?.length, all.map(group => [group.name, group.color, group.members.length]), chats.map(page => [page.id, page.title, page.isPinned, page.isBusy, page.waits, isNew(page.id)]), state().limits])
    if (print === printed) return
    printed = print
    const top = side.querySelector('.rows')?.scrollTop ?? 0
    const rows = h(
      'div',
      { class: 'rows' },
      h('button', { class: 'row-do', onclick: onNew }, icon('edit'), h('span', {}, 'New chat'), h('em', {}, keys('N'))),
      h('button', { class: 'row-do', onclick: () => onList() }, icon('search'), h('span', {}, 'Search'), h('em', {}, keys('K'))),
      part('Projects', all.map(group => project(group, view)), h('button', { class: 'round', title: 'New project', 'aria-label': 'New project', onclick: onNewProject }, icon('in'))),
      part('Pinned', chats.filter(page => page.isPinned).map(page => chat(page, view))),
      part('Latest', chats.filter(page => !page.isPinned).slice(0, LATEST).map(page => chat(page, view))),
      archived?.length > 0 ? h('button', { class: 'row-do', onclick: () => onList('archived') }, icon('archive'), h('span', {}, 'Archived'), h('em', {}, String(archived.length))) : '',
    )
    side.replaceChildren(rows, h('div', { class: 'foot' }, h('button', { class: 'row-do', onclick: onTools }, icon('tools'), h('span', {}, 'Tools'), h('em', {}, keys(','))), limitBars(state().limits)))
    rows.scrollTop = top
  }

  return {
    draw,
    isOpen: () => isOpen,
    toggle(view) {
      isOpen = !isOpen
      printed = ''
      localStorage.setItem('side', isOpen ? 'open' : 'closed')
      draw(view)
    },
  }
}
