// The page's line to the small server on this PC. The key came with the window's address.
const fromAddress = new URLSearchParams(location.hash.slice(1)).get('k')
if (fromAddress !== null) {
  sessionStorage.setItem('key', fromAddress)
  history.replaceState(null, '', location.pathname)
}
const headers = { 'x-key': sessionStorage.getItem('key') ?? '' }

async function read(answer) {
  const body = await answer.json()
  if (!answer.ok) throw new Error(body.error ?? 'That did not work.')
  return body
}

export const get = path => fetch(path, { headers }).then(read)
export const post = (path, body) => fetch(path, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(read)

/** Hears what Claude says as it says it. Comes back by itself when the line drops. */
export async function listen(hear) {
  for (let wait = 500; ; wait = Math.min(wait * 2, 8000)) {
    try {
      const answer = await fetch('/live', { headers })
      const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader()
      let rest = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        wait = 500
        const parts = (rest + value).split('\n\n')
        rest = parts.pop()
        for (const part of parts) if (part.startsWith('data: ')) hear(JSON.parse(part.slice(6)))
      }
    } catch {
      // The server is gone or busy. Try again below.
    }
    await new Promise(resolve => setTimeout(resolve, wait))
  }
}
