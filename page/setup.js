// The card for somebody who has no Claude Code yet, or is not signed in there.
import { post } from './api.js'
import { h, PC } from './ui.js'

const openSetup = say => post('/setup', {}).then(({ ok }) => say(ok ? 'Look for the small window' : 'Get it at claude.com/claude-code'), error => say(error.message))

export const setupButton = (isMissing, say) => h('button', { type: 'button', class: 'pill main', onclick: () => openSetup(say) }, isMissing ? 'Get Claude Code' : 'Sign in')

export const setupCard = (isMissing, say) =>
  h(
    'div',
    { class: 'card setup' },
    h('p', {}, isMissing ? `To talk to Claude you need Claude Code, a program from Anthropic. It is not on this ${PC} yet.` : `Claude Code is on this ${PC}, but nobody is signed in.`),
    h('p', { class: 'quiet' }, isMissing ? 'A small window opens, gets it and lets you sign in. You need a paid Claude plan or API credit.' : 'A small window opens and lets you sign in with Anthropic. Then send your message again.'),
    h('div', { class: 'row' }, setupButton(isMissing, say)),
  )
