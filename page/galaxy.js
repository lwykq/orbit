// Places chats as stars around the black hole, moves the camera, and finds what the pointer is on.
import { createFlat } from './flat.js'
import { BUSY, CALLS, END, HOLE, PLANET, SHADOW, STAR, chance, createScene } from './scene.js'
import { PC } from './ui.js'

const HOME = { yaw: 0, pitch: 0.05, dist: 3.3, target: [0, 0, 0] }
const LENS = 0.384
const NEAREST = 0.3
const FARTHEST = 6
const FULL_TURN = Math.PI * 2
/** Room behind the stars for the heads of the comets. */
const SPARE = 16
/** Rocks that circle the open star outside its planets, and small stars around every chat. */
const ROCKS = 420
const CLUSTER = 9
/** A link is a bow made of this many short lines. */
const BOW = 16
/** An open chat shows the paths its thoughts fly on, each drawn with this many short lines. */
const RING = 72
const MAX_RINGS = 40
/** The faint color of each group's gas, biggest group first. */
const GAS = [[0.045, 0.085, 0.19], [0.17, 0.083, 0.035], [0.105, 0.05, 0.175], [0.026, 0.125, 0.115], [0.16, 0.043, 0.08], [0.075, 0.115, 0.04], [0.14, 0.11, 0.035], [0.05, 0.06, 0.16]]
/** The same colors for dots and buttons. */
export const COLORS = [['Blue', '#5b95ff'], ['Orange', '#ff9a52'], ['Purple', '#a975ff'], ['Teal', '#2fd0b8'], ['Pink', '#ff6b9b'], ['Green', '#82d95a'], ['Yellow', '#f0c541'], ['Violet', '#7f86ff']].map(([name, css]) => ({ name, css }))
/** Slower than this for a while, in seconds per frame, and the picture gets fewer pixels. */
const TOO_SLOW = 1 / 26
const QUALITIES = [1, 0.75, 0.55]

const mix = (a, b, t) => a + (b - a) * t
const clamp = (n, low, high) => Math.min(high, Math.max(low, n))
const smooth = t => t * t * (3 - 2 * t)

const seedOf = text => [...text].reduce((sum, char) => Math.imul(sum ^ char.charCodeAt(0), 16777619), 2166136261)

/** Gives every group a slice of the cloud, as wide as it needs, and its pages room inside. */
function layOut(pages, names) {
  // A new project has its place before it has a chat.
  const groups = new Map(names.map(name => [name, []]))
  pages.forEach((page, i) => groups.set(page.group, [...(groups.get(page.group) ?? []), i]))
  // Oldest first, so using a chat never moves the stars around.
  const oldest = (a, b) => pages[a].made - pages[b].made || (pages[a].id < pages[b].id ? -1 : 1)
  const ordered = [...groups].map(([name, members]) => [name, members.sort(oldest)]).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  const share = members => Math.sqrt(members.length) + 0.9
  const total = ordered.reduce((sum, [, members]) => sum + share(members), 0)

  const at = pages.map(() => [0, 0, 0])
  const middles = []
  let from = -0.55
  for (const [, members] of ordered) {
    const wide = (share(members) / total) * FULL_TURN
    members.forEach((i, n) => {
      const next = chance(seedOf(pages[i].id))
      const angle = from + wide * (0.08 + 0.84 * ((n * 0.618 + 0.31) % 1))
      const far = 0.42 + 0.58 * Math.sqrt((n * 0.7548 + 0.2) % 1)
      at[i] = [Math.cos(angle) * far, Math.sin(angle) * far, (next() - 0.5) * 0.95 * Math.sqrt(1 - far * far * 0.62)]
    })
    middles.push([Math.cos(from + wide / 2) * 0.74, Math.sin(from + wide / 2) * 0.74, 0])
    from += wide
  }
  // Push stars that sit too close apart.
  for (let round = 0; round < 80; round += 1) {
    for (let i = 0; i < at.length; i += 1) {
      for (let j = i + 1; j < at.length; j += 1) {
        const gap = at[i].map((n, k) => n - at[j][k])
        const near = Math.hypot(...gap) || 0.001
        if (near > 0.19) continue
        const push = ((0.19 - near) / near) * 0.3
        gap.forEach((n, k) => {
          at[i][k] += n * push
          at[j][k] -= n * push
        })
      }
    }
  }
  return { at, groups: ordered.map(([name, members], n) => ({ name, members, middle: middles[n] })) }
}

const normal = v => {
  const long = Math.hypot(...v) || 1
  return v.map(n => n / long)
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

const makePole = next => normal([(next() - 0.5) * 1.1, 1, 0.3 + next() * 0.55])

/**
 * A path around its chat's star, the first thing you asked nearest and the last one farthest.
 * Near ones go around faster, as planets do.
 */
function makeOrbit(n, count, pole, next) {
  const lean = normal(pole.map(part => part + (next() - 0.5) * 0.3))
  const side = normal(cross(lean, [0.31, 0.1, 0.9]))
  const far = 0.044 + (0.03 + 0.125 * Math.min(1, count / 24)) * ((n + 0.6) / count) ** 0.85
  return { side, front: cross(lean, side), far, speed: 0.0011 * far ** -1.5, start: next() * FULL_TURN }
}

function openScene(canvas) {
  try {
    return createScene(canvas)
  } catch (error) {
    return createFlat(canvas, error.message)
  }
}

export function createGalaxy(canvas, { isStill = false, onPick, onHover, onFrame }) {
  let scene = openScene(canvas)
  // A driver update or a long sleep can take the picture away. Then everything is painted again.
  canvas.addEventListener('webglcontextlost', event => event.preventDefault())
  canvas.addEventListener('webglcontextrestored', () => {
    scene = openScene(canvas)
    scene.setQuality(QUALITIES[quality])
  })
  let pages = []
  let groups = []
  let stars = []
  let edges = []
  // The comets fly before the first chats are read, so there is room for them from the start.
  let points = new Float32Array(SPARE * STAR)
  let ends = new Float32Array(0)
  let view = { group: null, page: null, found: null }
  let hover = -1
  let calm = 1
  let clouds = []
  let ringLight = 0
  /** The time on show while the history plays. `null` is now. */
  let moment = null
  let slowFor = 0
  let quality = 0
  let isPaused = isStill
  let born = 0
  let isBorn = false
  let time = 40
  let last = performance.now()

  const camera = { ...HOME, target: [...HOME.target], shift: [0, 0] }
  const goal = { ...HOME, target: [...HOME.target], shift: [0, 0] }
  const push = { yaw: 0, pitch: 0 }
  let lens = [LENS, LENS]
  let frame = null

  /** `names` are projects that may still be empty, `colors` the ones somebody picked a color for. */
  function setData(nextPages, links, { names = [], colors = {} } = {}) {
    const known = new Map(stars.filter(star => star.kind === 'page').map(star => [pages[star.page].id, star]))
    const placed = layOut(nextPages, names)
    pages = nextPages
    groups = placed.groups.map((group, n) => ({
      ...group,
      color: colors[group.name] ?? n % GAS.length,
      at: group.members.length === 0 ? group.middle : [0, 1, 2].map(k => group.members.reduce((sum, i) => sum + placed.at[i][k], 0) / group.members.length),
    }))
    clouds = groups.slice(0, 12).map(group => ({
      at: group.at,
      wide: group.members.length === 0 ? 0.3 : 0.17 + Math.sqrt(group.members.reduce((sum, i) => sum + Math.hypot(...placed.at[i].map((x, k) => x - group.at[k])) ** 2, 0) / group.members.length) * 0.95,
      gas: GAS[group.color],
      tint: [0, 0, 0],
    }))
    const newest = Math.max(...pages.map(page => page.at), 1)
    stars = pages.map((page, i) => {
      const next = chance(seedOf(page.id) + 9)
      const days = (newest - page.at) / 86_400_000
      return {
        kind: 'page',
        page: i,
        // A new chat makes room for itself, and the others glide over.
        at: [...(known.get(page.id)?.at ?? placed.at[i])],
        to: placed.at[i],
        size: 0.03 + 0.0042 * Math.min(Math.sqrt(page.asked), 7),
        light: 0.85 + 0.95 * Math.exp(-days / 6),
        spark: 0.55 + 0.45 * Math.exp(-days / 3),
        warm: page.waits === '' ? 0 : 0.8,
        late: 0.15 + next() * 0.5,
        sway: next() * FULL_TURN,
        shown: known.get(page.id)?.shown ?? 1,
        grown: known.get(page.id)?.grown ?? 1,
        from: page.made,
        // Young stars burn blue, old ones gold.
        color: clamp(0.95 - 1.75 * (1 - Math.exp(-days / 6)) + (next() - 0.5) * 0.3, -1, 1),
        mark: page.isBusy ? BUSY : page.waits === '' ? 0 : CALLS,
      }
    })
    edges = links.map(([from, to], n) => ({ from, to, kind: 'link', along: (n * 0.618) % 1 }))
    pages.forEach((page, i) => {
      const next = chance(seedOf(page.id) + 21)
      const pole = makePole(next)
      stars[i].pole = pole
      for (let n = 0; n < CLUSTER; n += 1) {
        const side = normal([next() - 0.5, next() - 0.5, next() - 0.5])
        stars.push({
          kind: 'cluster', page: i, orbit: { side, front: side, far: 0.05 + 0.2 * next(), speed: 0, start: 0 }, size: next() > 0.9 ? 0.011 : 0.0045 + next() * 0.003,
          light: 0.2 + next() * 0.45, spark: 0, warm: 0, late: 0.2 + next() * 0.6, sway: 0, shown: 1, grown: 1, from: page.made, color: next() * 1.8 - 0.9, mark: 0,
        })
      }
      page.ideas.forEach((idea, n) => {
        stars.push({
          kind: 'idea',
          page: i,
          idea: n,
          orbit: makeOrbit(n, page.ideas.length, pole, next),
          // The more you wrote, the bigger the planet.
          size: 0.0085 + 0.009 * Math.min(1, idea.text.length / 200),
          light: 0.55 + next() * 0.7,
          spark: 0,
          warm: 0,
          late: 0.25 + next() * 0.6,
          sway: next() * FULL_TURN,
          shown: 1,
          grown: 1,
          from: Math.max(idea.at, page.made),
          color: next() * 1.4 - 0.7,
          mark: 0,
        })
        if (n % 2 === 0) edges.push({ from: i, to: stars.length - 1, kind: 'idea', along: -1 })
      })
    })
    // Each star also reaches for its nearest neighbor, the way constellations are drawn.
    for (const { members } of placed.groups) {
      for (const i of members) {
        const near = members.filter(j => j !== i).sort((a, b) => distance(i, a) - distance(i, b))[0]
        if (near !== undefined) edges.push({ from: i, to: near, kind: 'near', along: -1 })
      }
    }
    points = new Float32Array((stars.length + SPARE + ROCKS) * STAR)
    ends = new Float32Array((edges.length + links.length * BOW + RING * MAX_RINGS) * END * 2)
  }

  const distance = (a, b) => Math.hypot(...stars[a].to.map((n, k) => n - stars[b].to[k]))

  const linked = page => new Set(edges.filter(edge => edge.kind === 'link' && (edge.from === page || edge.to === page)).flatMap(edge => [edge.from, edge.to]))

  /** How strongly a star should show for what is open now. */
  function showing(star, near) {
    if (view.page !== null) {
      if (star.page === view.page) return 1.35
      return near.has(star.page) ? 0.8 : 0.1
    }
    if (view.found !== null) return view.found.has(star.page) ? 1.3 : 0.07
    if (view.group !== null) return pages[star.page].group === view.group ? 1.15 : 0.1
    return 1
  }

  function moveCamera(step) {
    const ease = 1 - Math.exp(-3.1 * step)
    goal.yaw += push.yaw * step
    goal.pitch = clamp(goal.pitch + push.pitch * step, -1.35, 1.35)
    const slow = Math.exp(-3.4 * step)
    push.yaw *= slow
    push.pitch *= slow
    if (moment !== null && !isHeld) goal.yaw += 0.075 * step
    if (!isPaused && !isHeld) goal.yaw += 0.016 * step * Math.cos(time * 0.045)
    for (const key of ['yaw', 'pitch']) camera[key] = mix(camera[key], goal[key], isHeld ? 1 - Math.exp(-18 * step) : ease * 1.5 > 1 ? 1 : ease * 1.5)
    camera.dist = mix(camera.dist, goal.dist, ease)
    for (let k = 0; k < 3; k += 1) camera.target[k] = mix(camera.target[k], goal.target[k], ease)
    for (let k = 0; k < 2; k += 1) camera.shift[k] = mix(camera.shift[k], goal.shift[k], ease)

    const [sy, cy, sp, cp] = [Math.sin(camera.yaw), Math.cos(camera.yaw), Math.sin(camera.pitch), Math.cos(camera.pitch)]
    const out = [sy * cp, sp, cy * cp]
    const shape = canvas.clientWidth / Math.max(canvas.clientHeight, 1)
    const tall = LENS * Math.max(1, 1.2 / shape)
    lens = [tall * shape, tall]
    frame = {
      eye: camera.target.map((n, k) => n + out[k] * camera.dist),
      ahead: out.map(n => -n),
      right: [cy, 0, -sy],
      up: [-sy * sp, cp, -cy * sp],
      lens,
      shift: camera.shift,
    }
  }

  /** Where a place in the galaxy is on the page: x, y and how far away. */
  function project(at) {
    const to = at.map((n, k) => n - frame.eye[k])
    const dot = axis => to[0] * axis[0] + to[1] * axis[1] + to[2] * axis[2]
    const deep = dot(frame.ahead)
    if (deep < 0.05) return null
    const x = dot(frame.right) / (deep * lens[0]) + camera.shift[0]
    const y = dot(frame.up) / (deep * lens[1]) + camera.shift[1]
    return { x: ((x + 1) / 2) * canvas.clientWidth, y: ((1 - y) / 2) * canvas.clientHeight, deep }
  }

  function writeStars(step) {
    const near = view.page === null ? new Set() : linked(view.page)
    const ease = 1 - Math.exp(-5 * step)
    const grow = 1 - Math.exp(-4.5 * step)
    stars.forEach((star, i) => {
      star.shown = mix(star.shown, showing(star, near), ease)
      star.grown = mix(star.grown, moment === null || star.from <= moment ? 1 : 0, grow)
      const flash = 4 * star.grown * (1 - star.grown)
      // Everything is thrown out of the hole and settles in a turn.
      const t = clamp((born - star.late * 0.55) / 0.45, 0, 1)
      const out = 1 - (1 - t) ** 3
      const turn = (1 - out) * 2.4
      const [c, s] = [Math.cos(turn) * out, Math.sin(turn) * out]
      const wave = Math.sin(time * 0.32 + star.sway) * 0.0045
      const at = i * STAR
      if (star.kind === 'page') {
        for (let k = 0; k < 3; k += 1) star.at[k] = mix(star.at[k], star.to[k], ease * 0.4)
        points[at] = star.at[0] * c - star.at[1] * s + wave
        points[at + 1] = star.at[0] * s + star.at[1] * c + wave * 0.7
        points[at + 2] = star.at[2] * out
      } else {
        // Chats come first in the list, so the star this one circles is already placed.
        const { side, front, far, speed, start } = star.orbit
        const angle = start + time * speed
        for (let k = 0; k < 3; k += 1) points[at + k] = points[star.page * STAR + k] + (side[k] * Math.cos(angle) + front[k] * Math.sin(angle)) * far * out
      }
      const isHot = star.kind === 'page' && star.page === hover
      const blink = star.kind === 'page' ? 1 + (star.warm > 0 ? 0.3 : 0.12) * Math.sin(time * (star.warm > 0 ? 2.1 : 1.1) + star.sway * 3) : 1
      points[at + 3] = star.size * (isHot || (star.kind === 'page' && star.page === view.page) ? 1.7 + ringLight * 0.9 : 1) * (star.kind === 'idea' && star.page === view.page ? 1 + 1.7 * ringLight : 1) * (star.mark === BUSY || star.mark === CALLS ? 1.8 : 1) * star.grown * (1 + flash * 1.2)
      points[at + 4] = star.light * star.shown * blink * Math.min(1, t * 4) * (isHot ? 1.5 : 1) * star.grown * (1 + flash * 2.4)
      points[at + 5] = star.spark
      points[at + 6] = star.warm
      points[at + 7] = star.color
      points[at + 8] = star.kind === 'idea' && star.page === view.page ? PLANET : star.mark
    })
    const tips = scene.heads(time).slice(0, SPARE)
    tips.forEach((tip, i) => points.set([...tip, 0.03, 1.5 * born, 0.25, 0, 0, 0], (stars.length + i) * STAR))
    return stars.length + tips.length + writeRocks(stars.length + tips.length)
  }

  /** A belt of rocks around the open star. */
  function writeRocks(first) {
    if (view.page === null || ringLight < 0.02) return 0
    const { pole } = stars[view.page]
    const side = normal(cross(pole, [0.31, 0.1, 0.9]))
    const front = cross(pole, side)
    const middle = pointAt(view.page)
    const inner = Math.max(0.07, ...stars.filter(star => star.kind === 'idea' && star.page === view.page).map(star => star.orbit.far)) * 1.13
    const next = chance(view.page + 5)
    for (let i = 0; i < ROCKS; i += 1) {
      const far = inner * (1 + 0.2 * (next() + next()) * 0.5 + (next() > 0.93 ? 0.16 * next() : 0))
      const angle = next() * FULL_TURN + time * 0.0011 * far ** -1.5
      const high = (next() - 0.5) * 0.012
      const at = (first + i) * STAR
      for (let k = 0; k < 3; k += 1) points[at + k] = middle[k] + (side[k] * Math.cos(angle) + front[k] * Math.sin(angle)) * far + pole[k] * high
      points[at + 3] = 0.0022 + next() * next() * 0.0045
      points[at + 4] = (0.25 + next() * 0.6) * ringLight
      points[at + 5] = 0
      points[at + 6] = 0.35 + next() * 0.3
      points[at + 7] = -0.5
      points[at + 8] = 0
    }
    return ROCKS
  }

  /** Adds one end of a line and says where the next one goes. */
  function putEnd(at, x, y, z, glow, along) {
    ends[at] = x
    ends[at + 1] = y
    ends[at + 2] = z
    ends[at + 3] = glow
    ends[at + 4] = along
    return at + END
  }

  /** A link bows outward, around the hole and not across it. */
  function writeBow(at, a, b, glow, along) {
    const middle = [0, 1, 2].map(k => (a[k] + b[k]) / 2)
    const long = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    const out = normal([middle[0], middle[1], middle[2] + 0.12])
    const top = middle.map((n, k) => n + out[k] * long * 0.34)
    let next = at
    for (let n = 0; n < BOW * 2; n += 1) {
      const t = Math.ceil(n / 2) / BOW
      const [p, q, r] = [(1 - t) ** 2, 2 * t * (1 - t), t * t]
      next = putEnd(next, a[0] * p + top[0] * q + b[0] * r, a[1] * p + top[1] * q + b[1] * r, a[2] * p + top[2] * q + b[2] * r, glow * (0.45 + 0.55 * Math.abs(2 * t - 1)), along + t)
    }
    return next
  }

  function writeEdges(step) {
    const strength = { link: 0.24, idea: 0.085, near: 0.06 }
    const isOpen = (page, a, b) => page !== null && page !== -1 && (a.page === page || b.page === page)
    const lit = smooth(clamp((born - 0.75) / 0.25, 0, 1))
    let at = 0
    for (const edge of edges) {
      const [a, b] = [stars[edge.from], stars[edge.to]]
      const grown = Math.min(a.grown, b.grown)
      let glow = strength[edge.kind] * Math.min(a.shown, b.shown)
      if (isOpen(view.page, a, b)) glow = edge.kind === 'link' ? 0.5 : 0
      else if (isOpen(hover, a, b)) glow = edge.kind === 'near' ? 0.1 : 0.42
      glow *= lit * grown * grown
      const [from, to] = [pointAt(edge.from), pointAt(edge.to)]
      if (edge.kind === 'link') at = writeBow(at, from, to, glow, edge.along)
      else {
        at = putEnd(at, from[0], from[1], from[2], glow, -1)
        at = putEnd(at, to[0], to[1], to[2], glow * 0.35, -1)
      }
    }
    return writeRings(step, at) / END
  }

  /** The paths around the open star, each brightest right behind its planet. */
  function writeRings(step, first) {
    ringLight = mix(ringLight, view.page === null ? 0 : 1, 1 - Math.exp(-2.2 * step))
    if (view.page === null || ringLight < 0.02) return first
    const middle = pointAt(view.page)
    let at = first
    let count = 0
    for (const { kind, orbit, page } of stars) {
      if (kind !== 'idea' || page !== view.page || count === MAX_RINGS) continue
      count += 1
      const { side, front, far, speed, start } = orbit
      const now = start + time * speed
      for (let n = 0; n < RING * 2; n += 1) {
        const back = Math.ceil(n / 2) / RING
        const [c, s] = [Math.cos(now - back * FULL_TURN) * far, Math.sin(now - back * FULL_TURN) * far]
        at = putEnd(at, middle[0] + side[0] * c + front[0] * s, middle[1] + side[1] * c + front[1] * s, middle[2] + side[2] * c + front[2] * s, (0.05 + 0.42 * (1 - back) ** 5) * ringLight, -1)
      }
    }
    return at
  }

  /** A PC that cannot keep up draws fewer pixels. A window in the back says nothing about speed. */
  function watchSpeed(step) {
    if (step > 0.2 || !document.hasFocus()) return
    slowFor = step > TOO_SLOW ? slowFor + 1 : Math.max(0, slowFor - 2)
    if (slowFor < 70 || quality === QUALITIES.length - 1) return
    quality += 1
    slowFor = 0
    scene.setQuality(QUALITIES[quality])
  }

  function tick(now) {
    requestAnimationFrame(tick)
    // Behind another window, half the frames are enough and leave the PC to the game.
    if (!document.hasFocus() && now - last < 30) return
    watchSpeed((now - last) / 1000)
    const step = Math.min((now - last) / 1000, 0.05)
    last = now
    if (!isPaused) time += step
    if (isBorn) born = isStill ? 1 : Math.min(1, born + step / 3.2)
    moveCamera(step)
    const pointCount = writeStars(step)
    const edgeCount = writeEdges(step)
    lightClouds()
    calm = mix(calm, view.group === null && view.page === null ? 1 : 0, 1 - Math.exp(-3 * step))
    scene.draw({ camera: frame, time, born: smooth(born), calm, sun: view.page === null ? [0, 0, 0] : [...pointAt(view.page)], clouds, points, pointCount, edges: ends, edgeCount })
    onFrame?.(now)
  }

  /** A group's gas is as bright as its stars are, so it dims and is born with them. */
  function lightClouds() {
    groups.slice(0, clouds.length).forEach(({ name, members }, n) => {
      const light = members.length === 0 ? (view.page === null && (view.group ?? name) === name ? 0.9 : 0.1) : members.reduce((sum, i) => sum + Math.min(stars[i].shown, 1.2) * stars[i].grown, 0) / members.length
      clouds[n].tint = clouds[n].gas.map(part => part * light * (view.page === null ? 1 : 0.55))
    })
  }

  // ---- pointer
  let isHeld = false
  let press = null

  const pointAt = i => points.subarray(i * STAR, i * STAR + 3)

  function starAt(x, y) {
    if (born < 0.9) return -1
    let best = -1
    let reach = 20
    stars.forEach((star, i) => {
      if (star.shown < 0.35 || star.grown < 0.5 || star.kind === 'cluster') return
      const spot = project([...pointAt(i)])
      if (spot === null) return
      // A chat's own star is easier to hit than the small dots around it.
      const far = Math.hypot(spot.x - x, spot.y - y) + (star.kind === 'idea' ? 7 : 0)
      if (far < reach) [reach, best] = [far, i]
    })
    return best
  }

  canvas.addEventListener('pointerdown', event => {
    // On a Mac, a click with Ctrl is the right click.
    if (event.button !== 0 || (event.ctrlKey && PC === 'Mac')) return
    canvas.setPointerCapture(event.pointerId)
    isHeld = true
    press = { x: event.clientX, y: event.clientY, far: 0, at: event.timeStamp }
    push.yaw = 0
    push.pitch = 0
  })
  canvas.addEventListener('pointermove', event => {
    if (press === null) {
      const found = starAt(event.offsetX, event.offsetY)
      const page = found === -1 ? -1 : stars[found].page
      hover = page
      canvas.classList.toggle('on-star', page !== -1)
      onHover?.(found === -1 ? null : { page, idea: stars[found].idea ?? null, x: event.clientX, y: event.clientY })
      return
    }
    const [dx, dy] = [event.clientX - press.x, event.clientY - press.y]
    const wait = Math.max(event.timeStamp - press.at, 1) / 1000
    press = { x: event.clientX, y: event.clientY, far: press.far + Math.abs(dx) + Math.abs(dy), at: event.timeStamp }
    const turn = 4.6 / canvas.clientHeight
    goal.yaw -= dx * turn
    goal.pitch = clamp(goal.pitch + dy * turn, -1.35, 1.35)
    push.yaw = clamp((-dx * turn) / wait, -3, 3) * 0.55
    push.pitch = clamp((dy * turn) / wait, -3, 3) * 0.55
  })
  const lift = event => {
    if (press === null) return
    const wasClick = press.far < 5
    press = null
    isHeld = false
    if (!wasClick || event.type === 'pointercancel') return
    push.yaw = 0
    push.pitch = 0
    onPick?.(under(event.offsetX, event.offsetY))
  }

  /** What is at a point: a page (maybe at one of its thoughts), the hole, or nothing. */
  function under(x, y) {
    const found = starAt(x, y)
    if (found !== -1) return { kind: 'page', page: stars[found].page, idea: stars[found].idea ?? null }
    const hole = project([0, 0, 0])
    const wide = hole === null ? 0 : ((SHADOW * 1.5) / hole.deep / lens[1]) * (canvas.clientHeight / 2)
    return { kind: hole !== null && Math.hypot(hole.x - x, hole.y - y) < wide ? 'hole' : 'nothing' }
  }
  canvas.addEventListener('pointerup', lift)
  canvas.addEventListener('pointercancel', lift)
  canvas.addEventListener('pointerleave', () => {
    hover = -1
    onHover?.(null)
  })
  canvas.addEventListener(
    'wheel',
    event => {
      event.preventDefault()
      zoom(Math.exp(clamp(event.deltaY, -120, 120) * 0.0016))
    },
    { passive: false },
  )

  // Two fingers on the trackpad of a Mac. Other browsers send the wheel for that.
  let spread = 1
  canvas.addEventListener('gesturestart', event => {
    event.preventDefault()
    spread = 1
  })
  canvas.addEventListener('gesturechange', event => {
    event.preventDefault()
    if (event.scale > 0) zoom(spread / event.scale)
    spread = event.scale || spread
  })

  function zoom(by) {
    goal.dist = clamp(goal.dist * by, NEAREST, FARTHEST)
  }

  /** Dims what is not open and flies there. `isSame` keeps the camera where you left it. */
  function show(next, { isSame = false } = {}) {
    view = { group: null, page: null, found: null, ...next }
    if (isSame) return
    if (view.page !== null) {
      goal.target = stars[view.page].to.map(n => n * 0.985)
      goal.dist = 0.66
    } else if (view.group !== null) {
      goal.target = (groups.find(group => group.name === view.group)?.at ?? [0, 0, 0]).map(n => n * 0.7)
      goal.dist = 1.75
    } else {
      goal.target = [...HOME.target]
      goal.dist = HOME.dist
    }
  }

  return {
    setData,
    under,
    show,
    slide: shift => {
      goal.shift = shift
    },
    zoom,
    project,
    start: () => requestAnimationFrame(tick),
    /** Why the sky is the simple one, or undefined. */
    trouble: () => scene.why,
    bloom: () => {
      isBorn = true
    },
    isOut: () => born >= 1,
    reset: () => {
      // The shortest way back to facing front.
      goal.yaw = Math.round(camera.yaw / FULL_TURN) * FULL_TURN
      goal.pitch = HOME.pitch
      push.yaw = 0
      push.pitch = 0
    },
    turn: (yaw, pitch) => {
      push.yaw += yaw
      push.pitch += pitch
    },
    pause: next => {
      isPaused = next
    },
    groups: () => groups,
    pageAt: pointAt,
    /** How far below the middle of a star its name goes, in pixels. */
    below: i => {
      const spot = project([...pointAt(i)])
      const wide = spot === null ? 0 : (points[i * STAR + 3] / spot.deep / lens[1]) * (canvas.clientHeight / 2)
      return Math.max(9, wide * 0.17)
    },
    /** How many of a group's chats exist at the time on show. */
    grown: group => group.members.filter(i => stars[i].grown > 0.5).length,
    /** Shows the galaxy as it was at a time, or as it is with `null`. */
    setMoment: next => {
      moment = next
    },
    holeAt: () => project([0, -HOLE * 4.2, 0]),
    distance: () => camera.dist,
  }
}
