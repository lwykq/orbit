// Serves the page folder plus one page that draws pictures of the black hole, for the icon.
//   node tools/shoot.mjs <folder for the pictures>     then open http://127.0.0.1:47822/shoot
import { promises as fs } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'page')
const out = process.argv[2]
const SHOOT = `<!doctype html><body style="margin:0;background:#000"><canvas id="c" style="width:1024px;height:1024px"></canvas><script type="module">
import { createScene } from '/scene.js'
const canvas = document.getElementById('c'), scene = createScene(canvas)
const pitch = 0.085, dist = 0.74, eye = [0, Math.sin(pitch) * dist, Math.cos(pitch) * dist]
const camera = { eye, ahead: eye.map(n => -n / dist), right: [1, 0, 0], up: [0, Math.cos(pitch), -Math.sin(pitch)], lens: [0.384, 0.384], shift: [0, 0] }
const none = new Float32Array(0)
scene.draw({ camera, time: 61, born: 1, calm: 1, points: none, pointCount: 0, edges: none, edgeCount: 0 })
canvas.toBlob(blob => fetch('/save', { method: 'POST', body: blob }).then(() => { document.title = 'saved' }), 'image/png')
</script>`

http
  .createServer(async (req, res) => {
    if (req.url === '/save') {
      const parts = []
      for await (const part of req) parts.push(part)
      await fs.writeFile(path.join(out, 'hole.png'), Buffer.concat(parts))
      return res.end()
    }
    if (req.url === '/shoot') return res.writeHead(200, { 'Content-Type': 'text/html' }).end(SHOOT)
    const file = /^\/(\w+\.js)$/.exec(req.url)?.[1]
    if (file === undefined) return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(await fs.readFile(path.join(PAGE, file)))
  })
  .listen(47822, '127.0.0.1')
