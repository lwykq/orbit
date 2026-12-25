// Adds up the tokens in Claude Code's own log files.
// Reads local files only: no network and no model, so running it costs no tokens.
//
//   node count.mjs            prints { name, days, total, peak, current, longest, since }
//
// The first run reads every log. Later runs read only what was added since,
// and days already counted stay counted after Claude deletes old logs.
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { fileURLToPath } from 'node:url'

const CHUNK = 8 * 1024 * 1024
const PARALLEL_FROM = 32 * 1024 * 1024
const MAX_WORKERS = 4
const NEEDLE = Buffer.from('"usage":{')
const NEWLINE = 10

const pad = n => String(n).padStart(2, '0')
const dayOf = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

/** One log line's tokens, or null when the line is not a reply from Claude. */
function readLine(text) {
  let row
  try {
    row = JSON.parse(text)
  } catch {
    return null
  }
  const usage = row?.type === 'assistant' ? row.message?.usage : undefined
  const at = new Date(row?.timestamp)
  if (!usage || Number.isNaN(at.getTime())) return null

  const tokens =
    (usage.input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0) +
    (usage.output_tokens ?? 0)
  if (tokens === 0) return null

  // One reply is logged once per block, and again in resumed chats.
  const id = row.message.id ? `${row.message.id}:${row.requestId ?? ''}` : row.uuid
  return [id, dayOf(at), tokens]
}

/** Reads one log from `start`; `offset` is the end of its last whole line. */
async function scan({ file, start }) {
  const rows = []
  const handle = await fs.open(file, 'r')
  let offset = start
  let rest = Buffer.alloc(0)
  try {
    for (let at = start; ; ) {
      const chunk = Buffer.allocUnsafe(CHUNK)
      const { bytesRead } = await handle.read(chunk, 0, CHUNK, at)
      if (bytesRead === 0) break
      at += bytesRead

      const data = Buffer.concat([rest, chunk.subarray(0, bytesRead)])
      const end = data.lastIndexOf(NEWLINE) + 1
      for (let hit = data.indexOf(NEEDLE); hit !== -1 && hit < end; ) {
        const from = data.lastIndexOf(NEWLINE, hit) + 1
        const to = data.indexOf(NEWLINE, hit)
        const row = readLine(data.toString('utf8', from, to))
        if (row) rows.push(row)
        hit = data.indexOf(NEEDLE, to)
      }
      offset += end
      rest = Buffer.from(data.subarray(end))
    }
  } finally {
    await handle.close()
  }
  return { file, offset, rows }
}

async function scanAll(jobs, onDone) {
  const bytes = jobs.reduce((sum, job) => sum + job.size - job.start, 0)
  const scanOne = async job => {
    try {
      onDone(await scan(job))
    } catch {
      // Deleted or locked while reading: the next run picks it up.
    }
  }
  if (bytes < PARALLEL_FROM) {
    for (const job of jobs) await scanOne(job)
    return
  }

  // Biggest first, so no worker is left alone with a huge file at the end.
  const queue = [...jobs].sort((a, b) => b.size - b.start - (a.size - a.start))
  const count = Math.min(MAX_WORKERS, os.availableParallelism(), queue.length)
  await Promise.all(
    Array.from({ length: count }, () =>
      new Promise((resolve, reject) => {
        const worker = new Worker(fileURLToPath(import.meta.url))
        const feed = () => {
          const job = queue.shift()
          if (job) worker.postMessage(job)
          else worker.terminate().then(resolve, reject)
        }
        worker.on('message', result => {
          if (result) onDone(result)
          feed()
        })
        worker.on('error', reject)
        feed()
      }),
    ),
  )
}

async function listLogs(folder) {
  const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true })
  return entries
    .filter(entry => entry.isFile() && entry.name.endsWith('.jsonl'))
    .map(entry => path.join(entry.parentPath, entry.name))
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch {
    return fallback
  }
}

/** Whole days from one `YYYY-MM-DD` to another, whatever the clocks did. */
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

export function summarize(days, today) {
  const dates = Object.keys(days).sort()
  let longest = 0
  let run = 0
  dates.forEach((date, i) => {
    run = i > 0 && daysBetween(dates[i - 1], date) === 1 ? run + 1 : 1
    longest = Math.max(longest, run)
  })
  // A streak still stands on a day that has no tokens yet.
  const last = dates.at(-1)
  const current = last !== undefined && daysBetween(last, today) <= 1 ? run : 0

  return {
    total: Object.values(days).reduce((sum, n) => sum + n, 0),
    peak: Math.max(0, ...Object.values(days)),
    current,
    longest,
    since: dates[0] ?? null,
    today,
  }
}

async function main() {
  const home = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude')
  const store = process.env.GALAXY_DATA ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '.data')
  const cacheFile = path.join(store, 'count.json')

  const cache = await readJson(cacheFile, { version: 1, files: {}, replies: {} })
  const jobs = []
  const logs = await listLogs(path.join(home, 'projects'))
  await Promise.all(
    logs.map(async file => {
      const size = (await fs.stat(file).catch(() => null))?.size ?? 0
      const read = cache.files[file] ?? 0
      if (size !== read) jobs.push({ file, size, start: size < read ? 0 : read })
    }),
  )

  let isChanged = false
  await scanAll(jobs, ({ file, offset, rows }) => {
    if (cache.files[file] !== offset) {
      cache.files[file] = offset
      isChanged = true
    }
    for (const [id, day, tokens] of rows) {
      const known = cache.replies[id]
      // Later copies of a reply can carry its final, larger count.
      if (!known || tokens > known[1]) cache.replies[id] = [known?.[0] ?? day, tokens]
    }
  })

  if (isChanged) {
    await fs.mkdir(store, { recursive: true })
    const temporary = `${cacheFile}.${process.pid}.tmp`
    await fs.writeFile(temporary, JSON.stringify(cache))
    await fs.rename(temporary, cacheFile)
  }

  const days = {}
  for (const [day, tokens] of Object.values(cache.replies)) days[day] = (days[day] ?? 0) + tokens

  const account = (await readJson(path.join(process.env.CLAUDE_CONFIG_DIR ?? os.homedir(), '.claude.json'), {})).oauthAccount
  const user = os.userInfo().username
  const name = account?.displayName || user.charAt(0).toUpperCase() + user.slice(1)
  process.stdout.write(JSON.stringify({ name, days, ...summarize(days, dayOf(new Date())) }))
}

if (!isMainThread) {
  parentPort.on('message', async job => {
    parentPort.postMessage(await scan(job).catch(() => null))
  })
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main()
}
