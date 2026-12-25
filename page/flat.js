// The galaxy without a graphics chip: the same stars and lines, drawn flat with a simple pen.
// Some old and some virtual computers have no WebGL 2, and the chats should open there too.
import { BUSY, CALLS, END, makeComets, makeDust, PLANET, SHADOW, STAR } from './scene.js'

/** Pictures taken out of the real sky. How much of the galaxy each one shows from edge to edge: the hole's in lengths, a cloud's in its own widths. */
const HOLE_WIDE = 0.883
const CLOUD_WIDE = 4.02
const CLOUDS = 4
/** The cloud pictures are stored bright, so they get darker again here. */
const CLOUD_LIGHT = 0.5
/** A light trail is drawn with this many short lines. */
const TRAIL = 40

const COLD = [150, 185, 255]
const PALE = [235, 240, 255]
const GOLD = [255, 205, 135]
const WAITS = [255, 140, 56]
const WORKS = [115, 255, 199]

const mix = (a, b, t) => a.map((n, k) => Math.round(n + (b[k] - n) * t))
const tint = (color, light) => `rgba(${color.join()},${light.toFixed(3)})`
const colorOf = warm => (warm < 0 ? mix(PALE, GOLD, Math.min(1, -warm)) : mix(PALE, COLD, Math.min(1, warm)))

const dustInks = [PALE, COLD, GOLD].map(color => tint(color, 1))

/** Takes the same orders as createScene in scene.js. `why` is what went wrong there. */
export function createFlat(canvas, why) {
  let sheet = canvas
  // There is no chip that could help, so the pen stays on the processor. That is about three times as fast.
  let pen = canvas.getContext('2d', { willReadFrequently: true })
  if (pen === null) {
    // The canvas already belongs to WebGL, so the pen gets one of its own above it.
    sheet = document.createElement('canvas')
    sheet.style.cssText = 'position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none'
    canvas.after(sheet)
    pen = sheet.getContext('2d', { willReadFrequently: true })
  }

  const picture = name => Object.assign(new Image(), { src: `sky-${name}.webp` })
  const isReady = image => image.complete && image.naturalWidth > 0
  const far = picture('far')
  const ring = picture('hole')
  const puffs = Array.from({ length: CLOUDS }, (_, n) => picture(`cloud${n}`))
  const comets = makeComets()
  const dust = makeDust()

  /** Every cloud picture once in every color it is needed in. */
  const dyed = new Map()
  function dye(n, gas) {
    const name = `${n % CLOUDS} ${gas}`
    if (dyed.has(name)) return dyed.get(name)
    const from = puffs[n % CLOUDS]
    if (!isReady(from)) return null
    const cloud = document.createElement('canvas')
    cloud.width = from.naturalWidth
    cloud.height = from.naturalHeight
    const brush = cloud.getContext('2d')
    brush.drawImage(from, 0, 0)
    brush.globalCompositeOperation = 'multiply'
    const top = Math.max(...gas)
    brush.fillStyle = `rgb(${gas.map(part => Math.round(255 * (0.12 + 0.88 * (part / top)))).join()})`
    brush.fillRect(0, 0, cloud.width, cloud.height)
    dyed.set(name, cloud)
    return cloud
  }

  let quality = 1
  function draw({ camera, time, born, calm, clouds = [], points, pointCount, edges, edgeCount }) {
    const dense = Math.min(window.devicePixelRatio || 1, 2) * quality
    const [wide, high] = [Math.max(2, Math.round(canvas.clientWidth * dense)), Math.max(2, Math.round(canvas.clientHeight * dense))]
    if (sheet.width !== wide || sheet.height !== high) [sheet.width, sheet.height] = [wide, high]
    const { eye, ahead, right, up, lens, shift } = camera
    /** Where a place is on the sheet, how far away, and how many pixels a length of 1 has there. */
    const place = (list, at) => {
      const [x, y, z] = [list[at] - eye[0], list[at + 1] - eye[1], list[at + 2] - eye[2]]
      const deep = x * ahead[0] + y * ahead[1] + z * ahead[2]
      if (deep < 0.05) return null
      return {
        x: (((x * right[0] + y * right[1] + z * right[2]) / (deep * lens[0]) + shift[0] + 1) / 2) * wide,
        y: ((1 - (x * up[0] + y * up[1] + z * up[2]) / (deep * lens[1]) - shift[1]) / 2) * high,
        deep, size: high / 2 / lens[1] / deep,
      }
    }
    const circle = (x, y, r, fill) => {
      pen.fillStyle = fill
      pen.beginPath()
      pen.arc(x, y, r, 0, 7)
      pen.fill()
    }
    const arc = (spot, r, from, to, color) => {
      pen.strokeStyle = color
      pen.lineWidth = 1.4 * dense
      pen.beginPath()
      pen.arc(spot.x, spot.y, r, from, to)
      pen.stroke()
    }
    const glow = (x, y, r, stops) => {
      const paint = pen.createRadialGradient(x, y, 0, x, y, r)
      stops.forEach(([at, color]) => paint.addColorStop(at, color))
      circle(x, y, r, paint)
    }

    pen.globalCompositeOperation = 'source-over'
    pen.fillStyle = '#000'
    pen.fillRect(0, 0, wide, high)
    pen.globalCompositeOperation = 'lighter'

    // The far sky drifts a little when you turn. Twice, because it is brighter in 3D.
    if (isReady(far)) {
      const zoom = Math.max(wide / far.naturalWidth, high / far.naturalHeight) * 1.16
      const [w, h] = [far.naturalWidth * zoom, far.naturalHeight * zoom]
      for (let n = 0; n < 2; n += 1) pen.drawImage(far, (wide - w) / 2 + ahead[0] * (w - wide) * 0.45, (high - h) / 2 - ahead[1] * (h - high) * 0.45, w, h)
    }

    const hole = place([0, 0, 0], 0)
    const shadow = hole === null ? 0 : hole.size * SHADOW * born
    const isHidden = at => hole !== null && at.deep > hole.deep && Math.hypot(at.x - hole.x, at.y - hole.y) < shadow

    clouds.forEach((cloud, n) => {
      const at = place(cloud.at, 0)
      const image = at && dye(n, cloud.gas)
      if (!image) return
      const size = at.size * cloud.wide * CLOUD_WIDE
      const light = Math.min(1, (Math.max(...cloud.tint) / Math.max(...cloud.gas)) * born * CLOUD_LIGHT)
      const stamp = (x, y, turn, w, h, alpha) => {
        pen.globalAlpha = alpha
        pen.save()
        pen.translate(x, y)
        pen.rotate(turn)
        pen.drawImage(image, -w / 2, -h / 2, w, h)
        pen.restore()
      }
      stamp(at.x, at.y, n * 1.9, size, size, light)
      // The hole bends the light: every cloud shows up once more, small, on its other side.
      if (hole !== null) {
        const turn = Math.atan2(hole.y - at.y, hole.x - at.x)
        stamp(hole.x + Math.cos(turn) * shadow * 2.5, hole.y + Math.sin(turn) * shadow * 2.5, turn, shadow * 2, shadow * 3.6, Math.min(1, light * 1.7))
      }
    })
    pen.globalAlpha = 1

    dust.stir(time, born)
    for (let i = 0; i < dust.count; i += 1) {
      const at = i * STAR
      const spot = place(dust.data, at)
      if (spot === null || spot.x < 0 || spot.y < 0 || spot.x > wide || spot.y > high || isHidden(spot)) continue
      const size = spot.size * dust.data[at + 3]
      pen.globalAlpha = Math.min(1, dust.data[at + 4] * Math.min(1, 0.35 + size * 0.12))
      pen.fillStyle = dustInks[dust.data[at + 6] > 0.3 ? 2 : dust.data[at + 7] > 0.25 ? 1 : 0]
      const dot = Math.min(2.4, Math.max(1, size * 0.16)) * dense
      pen.fillRect(spot.x, spot.y, dot, dot)
    }
    pen.globalAlpha = 1

    pen.lineWidth = dense
    for (let i = 0; i + 1 < edgeCount; i += 2) {
      const light = (edges[i * END + 3] + edges[(i + 1) * END + 3]) * 0.62
      if (light < 0.012) continue
      const [a, b] = [place(edges, i * END), place(edges, (i + 1) * END)]
      if (a === null || b === null || isHidden(a) || isHidden(b)) continue
      pen.strokeStyle = tint([190, 208, 255], Math.min(1, light))
      pen.beginPath()
      pen.moveTo(a.x, a.y)
      pen.lineTo(b.x, b.y)
      pen.stroke()
    }

    // Light trails: bright at the head, fading behind it.
    pen.lineWidth = 1.5 * dense
    for (const { side, front, far: out, speed, start, tail } of comets) {
      const now = start + time * speed
      let last = null
      for (let n = 0; n <= TRAIL; n += 1) {
        const angle = now - Math.sign(speed) * tail * (n / TRAIL)
        const [c, d] = [Math.cos(angle) * out, Math.sin(angle) * out]
        const spot = place([side[0] * c + front[0] * d, side[1] * c + front[1] * d, side[2] * c + front[2] * d], 0)
        if (spot !== null && last !== null && !isHidden(spot)) {
          pen.strokeStyle = tint([214, 224, 255], 0.85 * (1 - n / TRAIL) ** 1.3 * born)
          pen.beginPath()
          pen.moveTo(last.x, last.y)
          pen.lineTo(spot.x, spot.y)
          pen.stroke()
        }
        last = spot
      }
    }

    if (shadow > 0.5) {
      pen.globalCompositeOperation = 'source-over'
      circle(hole.x, hole.y, shadow * 0.98, '#000')
      pen.globalCompositeOperation = 'lighter'
      if (isReady(ring)) {
        const size = hole.size * HOLE_WIDE * born
        pen.globalAlpha = 0.35 + 0.65 * calm
        pen.drawImage(ring, hole.x - size / 2, hole.y - size / 2, size, size)
        pen.globalAlpha = 1
      }
    }

    for (let i = 0; i < pointCount; i += 1) {
      const at = i * STAR
      const light = points[at + 4]
      const spot = light < 0.02 ? null : place(points, at)
      if (spot === null || isHidden(spot)) continue
      const size = spot.size * points[at + 3]
      const color = points[at + 6] > 0 ? GOLD : colorOf(points[at + 7])
      if (points[at + 8] === PLANET) circle(spot.x, spot.y, Math.max(1, size * 0.4), tint(color, Math.min(1, light)))
      else {
        if (size > 5) glow(spot.x, spot.y, size * 0.5, [[0, tint(color, Math.min(0.55, light * 0.5))], [0.3, tint(color, Math.min(0.14, light * 0.12))], [1, tint(color, 0)]])
        circle(spot.x, spot.y, Math.max(0.7 * dense, size * 0.07), tint(color, Math.min(1, light)))
        const mark = points[at + 8]
        if (mark === CALLS) {
          // A ring that runs outward, again and again: this one waits for an answer.
          const wave = (time * 0.28 + i * 0.137) % 1
          arc(spot, size * (0.125 + wave * 0.35), 0, 7, tint(WAITS, Math.min(1, (1 - wave) ** 1.5 * light)))
        } else if (mark === BUSY) {
          // Claude is working on this one now.
          arc(spot, size * 0.33, time * 3.5, time * 3.5 + 4.4, tint(WORKS, Math.min(1, light)))
        }
      }
    }
  }

  return { why, draw, heads: () => [], setQuality: next => (quality = next) }
}
