// Stands in for the claude program in the tests: same lines in and out, no model, no tokens.
import { readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const args = process.argv.slice(2)
const after = name => args[args.indexOf(name) + 1]
const plugin = name => ({ pluginId: `${name}@shop`, id: `${name}@shop`, name, description: `About ${name}`, version: '1.0.0', enabled: true })
const COMMANDS = {
  'mcp list': 'Checking…\n\nclaude.ai Gmail: https://mail.example/mcp - ✔ Connected\nsentry: https://sentry.example/mcp (HTTP) - ! Needs authentication\n',
  'plugin list --json': JSON.stringify([plugin('helper')]),
  'plugin list --available --json': JSON.stringify({ installed: [], available: [plugin('chess'), plugin('music')] }),
  'auth status': JSON.stringify({ loggedIn: true, subscriptionType: 'pro', email: 'somebody@example.com' }),
}
if (/^(mcp|plugin|auth|--resume)$/.test(args[0]) && !args.includes('--print')) {
  writeFileSync(process.env.FAKE_CALLED, JSON.stringify(args))
  process.stdout.write(COMMANDS[args.join(' ')] ?? 'ok')
  process.exit(0)
}
const say = line => process.stdout.write(`${JSON.stringify(line)}\n`)
const { url, headers } = JSON.parse(readFileSync(after('--mcp-config'), 'utf8')).mcpServers.orbit

async function askFirst(tool_name, input) {
  const answer = await fetch(url, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ask', arguments: { tool_name, input } } }),
  })
  const line = (await answer.text()).split('\n').find(one => one.startsWith('data: '))
  return JSON.parse(JSON.parse(line.slice(6)).result.content[0].text)
}

const speak = text => {
  for (const part of text.match(/.{1,5}/gs)) say({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: part } } })
  say({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
}

for await (const line of createInterface({ input: process.stdin })) {
  const text = JSON.parse(line).message.content.map(part => part.text ?? `[${part.type}]`).join(' ')
  say({ type: 'system', subtype: 'init', model: 'claude-fake-1' })
  say({ type: 'stream_event', event: { type: 'message_start' } })
  if (text === 'crash') process.exit(3)
  if (text === 'wait') continue
  if (text === 'args') speak(JSON.stringify(args.filter((_, i) => args[i - 1] !== '--mcp-config')))
  else if (text === 'login') {
    say({ type: 'assistant', message: { model: '<synthetic>', content: [{ type: 'text', text: 'Not logged in · Please run /login' }] } })
    say({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' })
    continue
  } else if (text === 'env') speak(JSON.stringify(Object.keys(process.env).filter(name => name.startsWith('CLAUDE'))))
  else if (text === 'limits') {
    say({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 0.2, resetsAt: 1798249200 }, seven_day: { utilization: 0.81, resetsAt: 1798635600 } } } })
    say({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: 40 }, content: [{ type: 'text', text: 'ok' }] } })
    say({ type: 'result', subtype: 'success', is_error: false, result: '', modelUsage: { fake: { contextWindow: 200 } } })
    continue
  } else if (text.startsWith('run') || text === 'question') {
    const [name, input] = text.startsWith('run') ? ['Bash', { command: text === 'run' ? 'echo hi' : 'echo other', description: 'Say hi' }] : ['AskUserQuestion', { questions: [{ question: 'Tea?', options: [{ label: 'Yes' }, { label: 'No' }] }] }]
    say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tool1', name, input }] } })
    const decision = await askFirst(name, input)
    say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tool1', is_error: decision.behavior === 'deny' }] } })
    speak(JSON.stringify(decision))
  } else speak(`You said: ${text}`)
  say({ type: 'result', subtype: 'success', is_error: false, result: '' })
}
