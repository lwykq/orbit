// Messages that go out by themselves at a set time, as long as the app is open.
import { randomUUID } from 'node:crypto'

const MINUTE = 60_000
/** Later than this, a run counts as missed. It is not made up for, so nothing is sent that you do not expect. */
const LATE = 10 * MINUTE
const EVERY = new Set(['once', 'hour', 'day', 'weekdays', 'week'])
const text = (value, length) => String(value ?? '').trim().slice(0, length)

/** The next time a task is due after `from`, in the time of this PC. */
export function nextRun({ every, at, day = 1 }, from) {
  const [hour, minute] = at.split(':').map(Number)
  const next = new Date(from)
  next.setSeconds(0, 0)
  if (every === 'hour') {
    next.setMinutes(minute)
    if (next <= from) next.setHours(next.getHours() + 1)
    return next.getTime()
  }
  next.setHours(hour, minute)
  const fits = date => date > from && (every === 'weekdays' ? date.getDay() % 6 !== 0 : every !== 'week' || date.getDay() === day)
  while (!fits(next)) next.setDate(next.getDate() + 1)
  return next.getTime()
}

export class Schedule {
  #choices
  #send

  /** `send` starts the chat of a task and gives its id. */
  constructor(choices, send) {
    this.#choices = choices
    this.#send = send
  }

  list = async () => (await this.#choices.read()).tasks

  #put = async (id, change) => {
    const tasks = (await this.list()).map(task => (task.id === id ? { ...task, ...change } : task))
    await this.#choices.remember({ tasks })
  }

  async save({ id, name, words, project, every, at, day, isOn }) {
    const task = {
      id: id ?? randomUUID(), name: text(name, 60), words: text(words, 8000), project: text(project, 60),
      every: EVERY.has(every) ? every : 'day', at: /^([01]\d|2[0-3]):[0-5]\d$/.test(at) ? at : '08:00', day: Number(day) % 7 || 0, isOn: isOn !== false,
    }
    if (task.name === '' || task.words === '') throw new Error('It needs a name and a message.')
    task.next = nextRun(task, Date.now())
    const tasks = await this.list()
    const old = tasks.find(one => one.id === task.id)
    if (old === undefined && tasks.length >= 40) throw new Error('That is a lot of tasks. Delete one first.')
    await this.#choices.remember({ tasks: old === undefined ? [...tasks, task] : tasks.map(one => (one === old ? { ...old, ...task, missed: 0 } : one)) })
  }

  remove = async ({ id }) => this.#choices.remember({ tasks: (await this.list()).filter(task => task.id !== id) })

  async run({ id }) {
    const task = (await this.list()).find(one => one.id === id)
    if (task === undefined) throw new Error('That task is not there any more.')
    const chat = await this.#send(task)
    await this.#put(id, { last: Date.now(), chat, trouble: '' })
    return { chat }
  }

  /** Sends what is due. The next time is set first, so nothing goes out twice. */
  async tick(now = Date.now()) {
    for (const task of (await this.list()).filter(one => one.isOn && one.next <= now)) {
      const isMissed = now - task.next > LATE
      await this.#put(task.id, { next: nextRun(task, now), isOn: task.every !== 'once', missed: isMissed ? task.next : 0 })
      if (!isMissed) await this.run(task).catch(error => this.#put(task.id, { trouble: error.message }))
    }
  }

  start() {
    setInterval(() => this.tick().catch(() => {}), 20_000).unref()
    this.tick().catch(() => {})
  }
}
