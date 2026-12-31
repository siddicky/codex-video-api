import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const START_TIMEOUT_MS = 90_000

const liveGroups = new Set()
process.on('exit', () => {
  for (const pid of liveGroups) signalGroup(pid, 'SIGKILL')
})

export async function freePort() {
  const server = createServer()
  server.listen(0, '0.0.0.0')
  await once(server, 'listening')
  const { port } = server.address()
  server.close()
  await once(server, 'close')
  return port
}

export function lanAddress() {
  return Object.values(networkInterfaces())
    .flat()
    .find((address) => address.family === 'IPv4' && !address.internal)?.address
}

export function canConnect(host, port) {
  return new Promise((done) => {
    const socket = connect({ host, port: Number(port) || 0 })
    const finish = (connected) => {
      socket.destroy()
      done(connected)
    }
    socket.setTimeout(1000, () => finish(false))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

function childEnv(values, port, dataDir) {
  const env = { ...process.env }
  for (const name of Object.keys(env)) {
    if (name.startsWith('CODEX_') || name === 'VIDEO') delete env[name]
  }
  Object.assign(env, values, { CODEX_VIDEO_PORT: String(port) })
  if (dataDir === null) delete env.CODEX_VIDEO_DATA_DIR
  else env.CODEX_VIDEO_DATA_DIR = dataDir
  return env
}

function signalGroup(pid, signal) {
  try {
    process.kill(-pid, signal)
  } catch (error) {
    if (error.code !== 'ESRCH' && error.code !== 'EPERM') throw error
  }
}

function launch(root, args, env) {
  const child = spawn(join(root, 'run.sh'), args, { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  const run = { pid: child.pid, stdout: '', stderr: '', exited: false, code: null }
  if (run.pid) liveGroups.add(run.pid)
  child.once('error', (error) => {
    run.exited = true
    run.stderr += error.message
  })
  for (const stream of ['stdout', 'stderr']) {
    child[stream]?.setEncoding('utf8')
    child[stream]?.on('data', (text) => (run[stream] += text))
  }
  run.closed = new Promise((done) => child.once('close', done))
  child.once('exit', (code) => {
    run.exited = true
    run.code = code
  })
  return run
}

function within(promise, ms) {
  return Promise.race([promise, sleep(ms, undefined, { ref: false })])
}

async function stopGroup(run, host, port) {
  if (!liveGroups.has(run.pid)) return
  signalGroup(run.pid, 'SIGTERM')
  await within(run.closed, 2000)
  signalGroup(run.pid, 'SIGKILL')
  await within(run.closed, 5000)
  for (let tries = 0; tries < 50 && (await canConnect(host, port)); tries++) await sleep(100)
  liveGroups.delete(run.pid)
}

async function outcomeOf(run, isListening) {
  const deadline = Date.now() + START_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (run.exited) {
      await within(run.closed, 5000)
      return 'exited'
    }
    if (await isListening()) return 'listening'
    await sleep(100)
  }
  return 'timeout'
}

async function healthy(host, port) {
  try {
    const response = await fetch(`http://${host}:${port}/health`, { signal: AbortSignal.timeout(2000) })
    await response.arrayBuffer()
    return response.status === 200
  } catch {
    return false
  }
}

function temporaryDataDir() {
  return mkdtempSync(join(tmpdir(), 'codex-video-data-'))
}

function realPath(path) {
  return existsSync(path) ? realpathSync.native(path) : join(realPath(dirname(path)), basename(path))
}

function isolatedDataDir(root, dataDir) {
  const folder = resolve(root, dataDir ?? join('data', 'api'))
  const inside = (path) => `${realPath(path)}${sep}`.toLowerCase()
  if (dataDir === '' || inside(folder).startsWith(inside(join(REPO, 'data', 'api')))) {
    throw new Error(`a test server must not use the project's data/api: ${JSON.stringify(dataDir)}`)
  }
  return dataDir === null ? null : folder
}

async function begin(env, { root, dataDir, args }) {
  const session = { run: { stdout: '', stderr: '', exited: true, code: null } }
  try {
    session.port = await freePort()
    if (dataDir === undefined) session.temporary = temporaryDataDir()
    session.dataDir = isolatedDataDir(root, dataDir === undefined ? session.temporary : dataDir)
    session.run = launch(root, args, childEnv(env, session.port, session.dataDir))
  } catch (error) {
    session.run.stderr = error.message
  }
  return session
}

async function end({ run, port, temporary }, host) {
  await stopGroup(run, host, port)
  if (temporary) rmSync(temporary, { recursive: true, force: true })
}

export async function startServer(env = {}, { dataDir, args = ['serve'], probeHost = '127.0.0.1', root = REPO } = {}) {
  const session = await begin(env, { root, dataDir, args })
  const { run, port } = session
  const outcome = await outcomeOf(run, () => healthy(probeHost, port))
  if (outcome !== 'listening') await stopGroup(run, probeHost, port)
  return {
    outcome,
    code: run.code,
    get stdout() {
      return run.stdout
    },
    get stderr() {
      return run.stderr
    },
    port,
    dataDir: session.dataDir,
    url: `http://${probeHost}:${port}`,
    stop: () => end(session, probeHost),
  }
}

export async function runCli(args, env = {}) {
  const session = await begin(env, { root: REPO, args })
  const { run, port } = session
  try {
    const outcome = await outcomeOf(run, () => canConnect('127.0.0.1', port))
    await stopGroup(run, '127.0.0.1', port)
    return { outcome, code: run.code, stdout: run.stdout, stderr: run.stderr }
  } finally {
    await end(session, '127.0.0.1')
  }
}
