// The galaxy without a graphics chip: the same stars and lines, drawn flat with a simple pen.
// Some old and some virtual computers have no WebGL 2, and the chats should open there too.
import { END, PLANET, SHADOW, STAR } from './scene.js'

const COLD = [150, 185, 255]
const PALE = [235, 240, 255]
const GOLD = [255, 205, 135]

const mix = (a, b, t) => a.map((n, k) => Math.round(n + (b[k] - n) * t))
const tint = (color, light) => `rgba(${color.join()},${light.toFixed(3)})`
const colorOf = warm => (warm < 0 ? mix(PALE, GOLD, Math.min(1, -warm)) : mix(PALE, COLD, Math.min(1, warm)))

/** Takes the same orders as createScene in scene.js. `why` is what went wrong there. */
export function createFlat(canvas, why) {
  let sheet = canvas
  let pen = canvas.getContext('2d')
  if (pen === null) {
    // The canvas already belongs to WebGL, so the pen gets one of its own above it.
    sheet = document.createElement('canvas')
    sheet.style.cssText = 'position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none'
    canvas.after(sheet)
    pen = sheet.getContext('2d')
  }

  function draw({ camera, born, calm, clouds = [], points, pointCount, edges, edgeCount }) {
    const dense = Math.min(window.devicePixelRatio || 1, 2)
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
    const glow = (x, y, r, stops) => {
      const paint = pen.createRadialGradient(x, y, 0, x, y, r)
      stops.forEach(([at, color]) => paint.addColorStop(at, color))
      circle(x, y, r, paint)
    }

    pen.globalCompositeOperation = 'source-over'
    pen.fillStyle = '#000'
    pen.fillRect(0, 0, wide, high)
    pen.globalCompositeOperation = 'lighter'

    for (const cloud of clouds) {
      const at = cloud.at && place(cloud.at, 0)
      if (!at) continue
      const color = cloud.tint.map(part => Math.min(255, Math.round(part * 900)))
      glow(at.x, at.y, Math.max(8, at.size * 0.42), [[0, tint(color, 0.42 * born)], [0.5, tint(color, 0.14 * born)], [1, tint(color, 0)]])
    }

    const hole = place([0, 0, 0], 0)
    const shadow = hole === null ? 0 : hole.size * SHADOW * born
    const isHidden = at => hole !== null && at.deep > hole.deep && Math.hypot(at.x - hole.x, at.y - hole.y) < shadow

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

    if (shadow > 0.5) {
      const bright = 0.45 + 0.55 * calm
      glow(hole.x, hole.y, shadow * 3.2, [[0, tint(GOLD, 0)], [0.29, tint([255, 170, 90], 0.75 * bright)], [0.42, tint([255, 130, 50], 0.22 * bright)], [1, tint([255, 110, 40], 0)]])
      pen.globalCompositeOperation = 'source-over'
      circle(hole.x, hole.y, shadow, '#000')
      pen.globalCompositeOperation = 'lighter'
      pen.lineWidth = Math.max(dense, shadow * 0.09)
      pen.strokeStyle = tint([255, 236, 205], 0.95 * bright)
      pen.beginPath()
      pen.arc(hole.x, hole.y, shadow, 0, 7)
      pen.stroke()
      // The disc in front of it, thinner toward its ends.
      const disc = pen.createLinearGradient(hole.x - shadow * 2.6, 0, hole.x + shadow * 2.6, 0)
      for (const [at, light] of [[0, 0], [0.3, 0.75], [0.5, 1], [0.7, 0.75], [1, 0]]) disc.addColorStop(at, tint([255, 226, 180], light * bright))
      pen.fillStyle = disc
      pen.beginPath()
      pen.ellipse(hole.x, hole.y + shadow * 0.12, shadow * 2.6, shadow * 0.13, 0.04, 0, 7)
      pen.fill()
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
      }
    }
  }

  return { why, draw, heads: () => [], setQuality: () => {} }
}
