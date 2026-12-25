// Made-up chats, for a first look before you have your own, and for pictures.
// Nothing in here comes from a real person.

import { nextRun } from './schedule.mjs'

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** Folder, then its chats: title, how many days ago it began, what it waits for, and what was asked. */
const CHATS = {
  'Block Server': [
    ['Lobby with a parkour course', 21, '', ['make a lobby where players can parkour while they wait', 'the jumps are too hard, my sister cant do any', 'add checkpoints', 'can it save your best time', 'show the top 10 on a sign', 'the sign is empty after a restart', 'make the last jump scary', 'add particles when you finish', 'ok now a hard mode', 'why does it lag with 20 players']],
    ['Coins and a small shop', 17, '', ['add coins you get for playing', 'a shop where you can buy hats', 'hats dont show for other players', 'make a rare one', 'someone found a way to get infinite coins', 'log every purchase']],
    ['Server crashes at night', 9, 'Restart the server once so the new backup time counts', ['it crashes every night at 3', 'here is the log', 'so its the backup?', 'move it to 5 in the morning', 'and tell me on Discord when it fails']],
    ['Anti-spam for the chat', 6, '', ['people spam the chat', 'mute them for a minute', 'not me though', 'let mods undo it']],
    ['Halloween map', 33, '', ['i want a halloween map', 'foggy and dark', 'add a pumpkin that follows you', 'too scary, make it slower', 'where do i put the music', 'can we keep it after halloween']],
    ['Move to a faster host', 3, 'Pick one of the two hosts, both are listed with prices', ['whats a good host for 40 players', 'compare the cheapest three', 'what do i have to copy over']],
  ],
  'Weather Lamp': [
    ['A lamp that glows like the sky', 26, '', ['i have an old lamp and a small board, make it show the weather', 'which cable goes where', 'it only glows red', 'blue for rain, yellow for sun', 'make it fade not jump', 'it forgets the wifi', 'can it do thunder', 'thats so cool', 'dim it at night']],
    ['Phone page for the lamp', 14, '', ['make a page to change the colors from my phone', 'bigger buttons', 'add a slider', 'it doesnt work when im not at home', 'ok thats fine']],
    ['3D printed case', 8, 'Measure the plug, the hole may be 2 mm too small', ['design a case for it', 'with a hole for the cable', 'rounder', 'how long will it print']],
    ['Lamp turns off by itself', 1, '', ['it turns off after an hour', 'no its not the power', 'what does this error mean', 'fixed!!']],
  ],
  'Song Finder': [
    ['Hum a song, get its name', 30, '', ['i want an app where you hum and it tells you the song', 'start with 50 songs', 'it finds the wrong one every time', 'can it ignore the background', 'show the three best guesses', 'add a wave that moves when you hum', 'the wave is behind the button', 'make it dark', 'now 500 songs', 'its slow now', 'how does it even compare them', 'write that down so i remember']],
    ['Tests with my friends humming', 19, '', ['i recorded 12 friends', 'run all of them', 'why is Mia always wrong', 'oh she hums really low', 'fix it for low voices']],
    ['App icon ideas', 12, '', ['give me 5 icon ideas', 'the second one', 'less purple']],
    ['Put it in the store', 5, 'Write the two sentences for the store page', ['what do i need for the store', 'make the screenshots', 'what does age rating mean']],
    ['Lyrics next to the song', 2, '', ['can it show the lyrics', 'ok then just a link', 'open it in a new tab']],
  ],
  School: [
    ['Volcano presentation', 24, '', ['i need 8 slides about volcanoes', 'explain magma like im 10', 'quiz me', 'harder', 'what if they ask about Pompeii']],
    ['Quadratic equations', 16, '', ['i dont get quadratic equations', 'why is there a plus and minus', 'give me one to try', 'x = 3 and x = -5?', 'another one', 'one with a fraction', 'ok i think i get it']],
    ['Biology flash cards', 7, '', ['make flash cards from these notes', 'only the bold words', 'test me on ten', 'again but only the wrong ones']],
    ['Essay about the moon landing', 4, 'Read the ending again, it is your opinion that counts there', ['help me plan an essay', 'why did they go at all', 'is my intro boring', 'dont write it for me just say whats wrong']],
  ],
  'Robot Arm': [
    ['Arm that waves', 28, '', ['i got a robot arm kit', 'make it wave', 'it shakes', 'slower at the end', 'can it wave when i come in']],
    ['Pick up a sugar cube', 13, '', ['pick up a sugar cube', 'it crushed it', 'gentler', 'it misses by a cm', 'show me where it thinks the cube is', 'it works!!', 'now stack three', 'four?', 'film mode with slow moves']],
    ['Chess with the arm', 0.3, '', ['can it play chess against me', 'the pieces are too close', 'let it say check']],
  ],
  'Quick chats': [
    ['Name for a band', 22, '', ['name for a band with two drummers', 'funnier']],
    ['Why is the sky dark at night', 20, '', ['why is the sky dark if there are stars everywhere', 'wait what', 'so space is too young?']],
    ['Pancakes without eggs', 15, '', ['pancakes without eggs', 'for 5 people']],
    ['Train or bus to the coast', 11, '', ['train or bus to the coast on saturday', 'with a surfboard']],
    ['Fix my keyboard', 10, '', ['my e key is stuck', 'its a laptop', 'ok it was a crumb']],
    ['Birthday gift for grandpa', 6.5, 'Say which of the three you want', ['gift for my grandpa, he likes birds', 'under 30']],
    ['What is a black hole made of', 2.5, '', ['what is a black hole made of', 'can we see one', 'would i feel anything', 'make a picture of it']],
    ['Regex for phone numbers', 1.5, '', ['regex for phone numbers', 'also with spaces']],
  ],
}
const NOTES = [
  ['How they like answers', ['Short answers first, the reason after', 'No long lists', 'Plain words'], []],
  ['Block Server', ['Backups run at 5:00', 'Mods can undo a mute', 'Holds about 40 players'], [0, 3]],
  ['Weather Lamp', ['Blue is rain, yellow is sun', 'It forgets the Wi-Fi after a power cut'], [0, 5]],
  ['Song Finder', ['Compares the shape of the tune, not the pitch', '500 songs so far', 'Low voices need a second pass'], [0]],
  ['Computer', ['Windows laptop, two screens', 'Python and Node are installed'], [1, 2, 3, 6]],
  ['School', ['Wants to be quizzed, not told', 'Exams start in March'], [0]],
  ['Robot Arm', ['Grips with 20 % force', 'The camera sits 4 cm to the left'], [4, 2]],
  ['Things to ask before', ['Ask before anything is posted', 'Ask before deleting files'], [0]],
]
const REPLIES = [
  'Done. I changed **one file** and tried it right away, it works.',
  'Found it. The value was read before it was saved, so it was always empty. Now it waits.',
  'Here is the short version:\n\n- it keeps what worked before\n- the new part can be switched off\n- nothing else changed',
  'Good idea. I made a small version first, so you can see if it feels right.',
  'That one was my mistake. Fixed, and I added a test so it stays fixed.',
]
const TOOLS = [['Read', 'the settings'], ['Edit', 'the main file'], ['Bash', 'Run the tests'], ['Grep', 'where it is used']]

/** Color, what it is about, what Claude should know, files and to-dos of the made-up projects. */
const PROJECTS = {
  'Robot Arm': [6, 'A small arm that grabs things and plays chess', 'I am in 9th grade, so explain new words.\nWrite the code in Python.\nNever move faster than 40 %, the arm is made of cardboard.', ['arm-plan.pdf', 'motor-table.csv'], [['Grab a pawn', true], ['Say check out loud', true], ['Let my sister win sometimes', false], ['Paint it orange', false]]],
  'Block Server': [2, 'Our server with 12 people on it', 'Everything has to work on version 1.21.\nAsk me before you restart the server.', ['rules.md'], [['Backups at 5:00', true], ['Faster host', false], ['Snow on the Halloween map', false]]],
  School: [4, 'Homework, quizzes and essays', 'Quiz me first, do not just give me the answer.\nKeep it short.', ['timetable.png', 'history-notes.docx'], [['Moon landing essay', false], ['Fractions test', true]]],
  'Weather Lamp': [5, 'A lamp that glows in the color of the weather', '', ['wiring.png'], [['Turns off by itself', true], ['Make a box for it', false]]],
}

const slugOf = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '-')
/** A number from 0 to 1 that is always the same for the same words. */
function luck(text) {
  let sum = 2_166_136_261
  for (const letter of text) sum = Math.imul(sum ^ letter.charCodeAt(0), 16_777_619)
  return ((sum ^ (sum >>> 13)) >>> 0) / 4_294_967_296
}

function makePages(now) {
  const chats = Object.entries(CHATS).flatMap(([group, list]) =>
    list.map(([title, days, waits, asked]) => {
      const made = now - days * DAY
      const last = made + Math.min(days * DAY * 0.9, (0.2 + luck(title)) * 9 * DAY)
      const ideas = asked.map((text, n) => ({ text, at: Math.round(made + ((last - made) * n) / asked.length) }))
      return { id: slugOf(title), session: slugOf(title), kind: 'chat', group, title, isBusy: days < 0.5, at: Math.round(last), made: Math.round(made), about: asked.at(-1), waits, body: '', asked: asked.length, ideas, isExample: true }
    }),
  )
  const notes = NOTES.map(([title, facts], n) => ({
    id: `note-${slugOf(title)}`, kind: 'note', group: "Claude's memory", title, at: now - (n + 1) * DAY, made: now - (30 - n * 3) * DAY, about: facts[0], waits: '', body: facts.map(fact => `- ${fact}`).join('\n'), asked: 0, ideas: facts.map(text => ({ text, at: now - n * DAY })),
  }))
  return { chats: chats.sort((a, b) => b.at - a.at), notes }
}

function makeTokens(now) {
  const days = {}
  for (let back = 0; back < 120; back += 1) {
    const day = new Date(now - back * DAY).toLocaleDateString('sv')
    const share = luck(`day ${day}`)
    if (back < 9 || share > 0.42) days[day] = Math.round((2 + 46 * share ** 3) * 1e6)
  }
  const counts = Object.values(days)
  return { name: 'Sam', days, total: counts.reduce((sum, n) => sum + n, 0), peak: Math.max(...counts), current: 9, longest: 14, since: Object.keys(days).at(-1), today: new Date(now).toLocaleDateString('sv') }
}

export async function demoData(now = Date.now()) {
  const { chats, notes } = makePages(now)
  const pages = [...chats, ...notes]
  const links = NOTES.flatMap(([, , wants], n) => wants.map(to => [chats.length + to, chats.length + n]))
  NOTES.forEach(([title], n) => chats.forEach((chat, i) => chat.group === title && luck(chat.id) > 0.45 && links.push([i, chats.length + n])))
  const hours = Array.from({ length: 7 }, (_, day) => Array.from({ length: 24 }, (__, hour) => (hour < 7 || hour > 22 ? 0 : Math.round(9 * luck(`${day} ${hour}`) ** 2 * (hour > 15 ? 1.6 : 0.7)))))
  const projects = Object.fromEntries(
    Object.entries(PROJECTS).map(([name, [color, about, words, files, todos]]) => [
      name,
      { about, words, color, folder: '', files: files.map(file => ({ name: file, file })), todos: todos.map(([text, isDone]) => ({ text, isDone })), how: {}, isOwn: false, made: 0 },
    ]),
  )
  return { name: 'Sam', now, pages, links, hours, projects, limits: { short: { used: 0.34, until: now + 2.2 * HOUR }, week: { used: 0.52, until: now + 3 * DAY }, at: now }, brief: null, tokens: makeTokens(now) }
}

const CHANGES = [
  ['chess.py', 'C:\\Users\\Sam\\robot-arm', ['- def pick(moves):\n-     return moves[0]\n+ def pick(moves):\n+     best = sorted(moves, key=score, reverse=True)\n+     return best[0]', '+ def say_check(board):\n+     if board.is_check():\n+         speaker.say("check")']],
  ['grip.py', 'C:\\Users\\Sam\\robot-arm', ['- OPEN = 80\n+ OPEN = 45  # wide enough for a king, too narrow to hit the next piece']],
  ['plan.html', 'C:\\Users\\Sam\\robot-arm', ['+ <h1>Robot arm</h1>\n+ <p>Next: paint it orange.</p>']],
]

/** The files a made-up chat changed. */
export const demoChanges = (_, now = Date.now()) => CHANGES.map(([name, folder, edits], n) => ({ file: `${folder}\\${name}`, name, folder, isThere: false, edits: edits.map((detail, i) => ({ detail, at: now - (n + 1) * HOUR + i * 60_000 })) }))

const task = (name, words, project, every, at, more) => ({ id: slugOf(name), name, words, project, every, at, day: 1, isOn: true, next: nextRun({ every, at }, Date.now()), ...more })

/** Made-up connectors, plugins and so on. */
export function demoTools(what, now = Date.now()) {
  const all = {
    connectors: { list: [['Mail', 'Connected'], ['Calendar', 'Connected'], ['Drive', 'Needs authentication'], ['weather', 'Connected', 'https://weather.example/mcp']].map(([label, status, from]) => ({ name: label, label, from: from ?? 'From your Claude account', status, isOn: status === 'Connected', needsLogin: status !== 'Connected', canRemove: from !== undefined })) },
    plugins: { list: [['chess-coach', '1.4.0', true], ['school-helper', '2.0.1', true], ['pixel-art', '0.9.2', false]].map(([name, version, isOn]) => ({ id: `${name}@examples`, name, from: 'examples', version, isOn })) },
    shop: { count: 0, list: [] },
    skills: { list: [['quiz-me', 'Asks ten questions about a topic, one at a time', true], ['explain-simply', 'Explains something the way you would tell a friend', true], ['chess-coach:opening', 'Teaches one chess opening with small steps', false], ['pdf', 'Reads and makes PDF files', false], ['code-review', 'Looks for mistakes in what was changed', false]].map(([name, about, isOwn]) => ({ name, about, isOwn })) },
    schedule: { list: [task('Quiz of the day', 'Ask me five questions about what I learned this week.', 'School', 'weekdays', '16:30', { last: now - 20 * HOUR, chat: 'essay-about-the-moon-landing' }), task('Server check', 'Look at the log of the server and tell me if something is wrong.', 'Block Server', 'day', '08:00')] },
    about: { words: 'I am Sam, 15. I like robots, chess and block games.\nExplain new words. Keep answers short.\n' },
    account: { isSignedIn: true, plan: 'pro' },
  }
  return all[what] ?? { list: [] }
}

/** The messages of a made-up chat, or null when `id` is a real one. */
export function demoChat(id, now = Date.now()) {
  const chat = makePages(now).chats.find(one => one.id === id)
  if (chat === undefined) return null
  const messages = chat.ideas.flatMap(({ text, at }, n) => {
    const [name, label] = TOOLS[Math.floor(luck(text) * TOOLS.length)]
    return [{ role: 'user', at, text }, { role: 'tool', name, label }, { role: 'assistant', text: REPLIES[(n + Math.floor(luck(id) * 5)) % REPLIES.length] }]
  })
  return { chat: id, messages, isCut: false, isElsewhere: false, isBusy: chat.isBusy, asks: [] }
}
