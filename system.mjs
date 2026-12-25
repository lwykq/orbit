// Everything that is different on Windows and on a Mac: opening files, the terminal and the trash.
import { execFile, spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const HERE = path.dirname(fileURLToPath(import.meta.url))
const IS_WINDOWS = process.platform === 'win32'
const IS_MAC = process.platform === 'darwin'
/** What this computer is called in a sentence. */
export const PC = IS_MAC ? 'Mac' : 'PC'

const start = (program, args, options = {}) => spawn(program, args, { detached: true, stdio: 'ignore', windowsHide: true, ...options }).unref()
const quote = text => `'${String(text).replaceAll("'", String.raw`'\''`)}'`

/**
 * An app on a Mac is started without the PATH of your terminal, so claude and the programs it uses would be missing.
 * Your own shell is asked for it, once.
 */
export async function loadPath() {
  if (!IS_MAC || !process.env.ORBIT_WINDOW) return
  const asking = run(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "\\n<%s>" "$PATH"'], { timeout: 5000, killSignal: 'SIGKILL' })
  asking.child.stdin?.end()
  const { stdout = '' } = await asking.catch(error => error)
  const found = /<([^<>]*)>\s*$/.exec(stdout)?.[1] ?? ''
  const all = [...found.split(':'), ...(process.env.PATH ?? '').split(':'), '/opt/homebrew/bin', '/usr/local/bin']
  process.env.PATH = [...new Set(all.filter(folder => path.isAbsolute(folder)))].join(':')
}

/** Runs a few lines in a window of the Mac's Terminal. */
async function inTerminal(lines, dataFolder) {
  const file = path.join(dataFolder, 'terminal.command')
  await fs.writeFile(file, `#!/bin/bash\n${lines}\n`)
  await fs.chmod(file, 0o700)
  start('open', ['-a', 'Terminal', file])
}

/** Opens a window that gets Claude Code from Anthropic if it is missing, and lets you sign in there. */
export async function openSetup(dataFolder) {
  if (IS_WINDOWS) start('cmd.exe', ['/d', '/c', 'start', 'Claude Code', path.join(HERE, 'setup-claude.cmd')])
  else if (IS_MAC) await inTerminal(`exec /bin/bash ${quote(path.join(HERE, 'setup-claude.command'))}`, dataFolder)
  return IS_WINDOWS || IS_MAC
}

/** Goes on with a chat in a black window, where Claude Code can do everything it can. */
export async function openTerminal({ program, session, cwd, env, dataFolder }) {
  if (IS_WINDOWS) start('cmd.exe', ['/d', '/c', 'start', 'Claude Code', ...program, '--resume', session], { cwd, env })
  else if (IS_MAC) await inTerminal(`cd ${quote(cwd)} && exec ${[...program, '--resume', session].map(quote).join(' ')}`, dataFolder)
  else throw new Error('That only works on Windows and on a Mac.')
}

/** These open with the program you use for them. Everything else is only shown in its folder, never started. */
const OPENS = /\.(html?|pdf|png|jpe?g|gif|webp|svg|mp4|webm|mp3|wav|txt|md|csv|docx|xlsx|pptx)$/i

export function openFile(file, isPlace) {
  const target = path.normalize(file)
  const isShown = isPlace || !OPENS.test(target)
  if (IS_WINDOWS) start('explorer.exe', [isShown ? `/select,"${target}"` : `"${target}"`], { windowsVerbatimArguments: true, windowsHide: false })
  else if (IS_MAC) start('open', isShown ? ['-R', target] : [target])
  else throw new Error('Opening files only works on Windows and on a Mac.')
}

/** Shows a folder. The Finder is named, or a folder that is an app would start. */
export function openFolder(folder) {
  if (IS_WINDOWS) start('explorer.exe', [path.normalize(folder)], { windowsHide: false })
  else if (IS_MAC) start('open', ['-a', 'Finder', path.normalize(folder)])
  else throw new Error('Opening folders only works on Windows and on a Mac.')
}

const TO_BIN = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName Microsoft.VisualBasic
foreach ($one in $env:TO_BIN -split '\\|') {
  if (Test-Path -LiteralPath $one -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($one, 'OnlyErrorDialogs', 'SendToRecycleBin') }
  elseif (Test-Path -LiteralPath $one) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($one, 'OnlyErrorDialogs', 'SendToRecycleBin') }
}`

/** Moves files to the Recycle Bin or the Trash, where they can be brought back. On a Mac our own window does that. */
export async function moveToBin(files) {
  if (IS_WINDOWS) {
    const shell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    await run(shell, ['-NoProfile', '-NonInteractive', '-Command', TO_BIN], { env: { ...process.env, TO_BIN: files.join('|') }, windowsHide: true })
  } else if (IS_MAC && process.env.ORBIT_WINDOW) await run(process.env.ORBIT_WINDOW, ['--trash', ...files])
  else throw new Error('Deleting only works in the app for Windows and Mac.')
}
