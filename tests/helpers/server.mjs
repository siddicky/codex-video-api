import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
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

function childEnv(port, dataDir, values) {
  const env = { ...process.env }
  for (const name of Object.keys(env)) {
    if (name.startsWith('CODEX_') || name === 'VIDEO') delete env[name]
  }
  env.CODEX_VIDEO_PORT = String(port)
  if (dataDir !== null) env.CODEX_VIDEO_DATA_DIR = dataDir
  return { ...env, ...values }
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
  for (const stream of ['stdout', 'stderr']) {
    child[stream].setEncoding('utf8')
    child[stream].on('data', (text) => (run[stream] += text))
  }
  run.closed = new Promise((done) => child.once('close', done))
  child.once('exit', (code) => {
    run.exited = true
    run.code = code
  })
  child.once('error', (error) => {
    run.exited = true
    run.stderr += error.message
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

export async function startServer(env = {}, { dataDir, args = ['serve'], probeHost = '127.0.0.1', root = REPO } = {}) {
  if (dataDir === null && resolve(root) === REPO) {
    throw new Error('a server without CODEX_VIDEO_DATA_DIR must run in a copy of the project')
  }
  const port = Number(env.CODEX_VIDEO_PORT ?? (await freePort()))
  const given = dataDir === undefined ? env.CODEX_VIDEO_DATA_DIR : dataDir
  const folder = given === undefined ? temporaryDataDir() : given
  const run = launch(root, args, childEnv(port, folder, env))
  const stop = async () => {
    await stopGroup(run, probeHost, port)
    if (given === undefined) rmSync(folder, { recursive: true, force: true })
  }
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
    dataDir: folder,
    url: `http://${probeHost}:${port}`,
    stop,
  }
}

export async function runCli(args, env = {}) {
  const port = Number(env.CODEX_VIDEO_PORT ?? (await freePort()))
  const folder = env.CODEX_VIDEO_DATA_DIR ?? temporaryDataDir()
  const run = launch(REPO, args, childEnv(port, folder, env))
  try {
    const outcome = await outcomeOf(run, () => canConnect('127.0.0.1', port))
    await stopGroup(run, '127.0.0.1', port)
    return { outcome, code: run.code, stdout: run.stdout, stderr: run.stderr }
  } finally {
    await stopGroup(run, '127.0.0.1', port)
    if (env.CODEX_VIDEO_DATA_DIR === undefined) rmSync(folder, { recursive: true, force: true })
  }
}
