// The token calendar: one square per day, brighter for more.
import { h, short } from './ui.js'

const DAY = 86_400_000
// One hue, from dark to light, each step clear on black.
const STEPS = ['#5a3413', '#96521a', '#d97a2b', '#ffc48a']

const iso = time => new Date(time).toISOString().slice(0, 10)
export const nice = day => new Date(`${day}T00:00:00Z`).toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export function lastDays(tokens, count) {
  const today = Date.parse(`${tokens.today}T00:00:00Z`)
  return Array.from({ length: count }, (_, i) => {
    const day = iso(today - (count - 1 - i) * DAY)
    return { day, tokens: tokens.days[day] ?? 0 }
  })
}

/** The calendar as a grid of `weeks` columns. */
export function calendar(tokens, weeks) {
  const today = Date.parse(`${tokens.today}T00:00:00Z`)
  const start = today - new Date(today).getUTCDay() * DAY - (weeks - 1) * 7 * DAY
  const squares = []
  for (let time = start; time <= today; time += DAY) {
    const day = iso(time)
    const used = tokens.days[day] ?? 0
    const share = used / tokens.peak
    const color = used === 0 ? undefined : STEPS[share > 0.6 ? 3 : share > 0.3 ? 2 : share > 0.08 ? 1 : 0]
    squares.push(h('i', { title: `${nice(day)}: ${used === 0 ? 'no' : short(used)} tokens`, class: time === today && 'today', style: color && { background: color } }))
  }
  return h('div', { class: 'calendar', style: { '--weeks': weeks }, role: 'img', 'aria-label': `Tokens per day for the last ${weeks} weeks` }, squares)
}
