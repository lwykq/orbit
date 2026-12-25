// Plays the galaxy from the first chat ever to now.
import { h, icon, many, short } from './ui.js'

const LENGTH = 18_000

export function createHistory(bar, { galaxy, state, onClose }) {
  let events = []
  let place = 0
  let isPlaying = false
  let last = 0

  const slider = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Go to a day', oninput: () => ((isPlaying = false), set(slider.value / 1000)) })
  const date = h('strong')
  const counts = h('span')
  const button = h('button', { class: 'round', onclick: () => (isPlaying ? pause() : play()) })
  bar.append(button, h('div', { class: 'when' }, date, counts), slider, h('button', { class: 'round', title: 'Back to now', 'aria-label': 'Back to now', onclick: () => close() }, icon('close')))

  function drawButton() {
    button.replaceChildren(icon(isPlaying ? 'pause' : 'play'))
    button.title = isPlaying ? 'Pause' : 'Play'
    button.setAttribute('aria-label', button.title)
  }

  function set(next) {
    place = Math.min(1, Math.max(0, next))
    slider.value = place * 1000
    // Goes from one thing that happened to the next, so quiet weeks do not take long.
    const moment = place >= 1 ? Date.now() : (events[Math.floor(place * (events.length - 1))] ?? Date.now())
    galaxy.setMoment(moment)
    const { pages, tokens } = state()
    const chats = pages.filter(page => page.kind === 'chat' && page.made <= moment).length
    const asked = pages.flatMap(page => (page.kind === 'chat' ? page.ideas : [])).filter(idea => idea.at <= moment).length
    const day = new Date(moment - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
    const used = Object.entries(tokens.days ?? {}).reduce((sum, [on, count]) => sum + (on <= day ? count : 0), 0)
    date.textContent = new Date(moment).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' })
    counts.textContent = [many(chats, 'chat'), `${asked} asked`, used > 0 && `${short(used)} tokens`].filter(Boolean).join(' · ')
  }

  function step(now) {
    if (!isPlaying) return
    set(place + Math.min(now - last, 100) / LENGTH)
    last = now
    if (place >= 1) return pause()
    requestAnimationFrame(step)
  }

  function play() {
    if (place >= 1) set(0)
    isPlaying = true
    last = performance.now()
    drawButton()
    requestAnimationFrame(step)
  }

  function pause() {
    isPlaying = false
    drawButton()
  }

  function close() {
    if (bar.hidden) return
    pause()
    bar.hidden = true
    galaxy.setMoment(null)
    onClose()
  }

  return {
    open() {
      if (!bar.hidden) return close()
      events = state().pages.flatMap(page => [page.made, ...page.ideas.map(idea => Math.max(idea.at, page.made))]).filter(at => at > 0).sort((a, b) => a - b)
      bar.hidden = false
      set(0)
      play()
    },
    close,
    isOpen: () => !bar.hidden,
    toggle: () => (isPlaying ? pause() : play()),
  }
}
