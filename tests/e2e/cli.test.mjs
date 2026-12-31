import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { test } from 'node:test'
import { runCli, startServer } from '../helpers/server.mjs'

const COMMANDS = ['serve', 'login', 'status']
const VARIABLES = {
  CODEX_VIDEO_PORT: '54650',
  CODEX_VIDEO_HOST: 'localhost',
  CODEX_VIDEO_DATA_DIR: '~/.codex-video-api',
  CODEX_VERSION: '0.180.0',
  CODEX_UPSTREAM: 'https://chatgpt.com',
}

async function withRun(args, body) {
  const run = await startServer({}, { args })
  try {
    await body(run)
  } finally {
    await run.stop()
  }
}

function assertUsage(text) {
  for (const command of COMMANDS) assert.match(text, new RegExp(`^\\s+${command}\\s`, 'm'))
  for (const [name, fallback] of Object.entries(VARIABLES)) {
    const line = text.split('\n').find((candidate) => candidate.trim().startsWith(`${name} `))
    assert.ok(line?.includes(`(${fallback})`), `${name} with default ${fallback} in:\n${text}`)
  }
}

// runCli watches the port while the command runs; only startServer exposes the data folder.
async function assertExitsWithoutStarting(arg, code) {
  const cli = await runCli([arg])
  assert.equal(cli.outcome, 'exited', `${arg} ${cli.stderr}`)
  assert.equal(cli.code, code, `${arg} ${cli.stderr}`)
  await withRun([arg], (run) => {
    assert.equal(run.outcome, 'exited', `${arg} ${run.stderr}`)
    assert.equal(run.code, code, `${arg} ${run.stderr}`)
    assert.deepEqual(readdirSync(run.dataDir), [])
  })
  return cli
}

test('P-7.1 help, --help and -h print the usage text and start nothing', async () => {
  for (const arg of ['help', '--help', '-h']) {
    const { stdout } = await assertExitsWithoutStarting(arg, 0)
    assertUsage(stdout)
  }
})

test('P-7.2 an unknown command exits 2 with the usage text and starts nothing', async () => {
  const { stderr } = await assertExitsWithoutStarting('stauts', 2)
  assert.ok(stderr.includes('unknown command: stauts'), stderr)
  assertUsage(stderr)
})

test('P-7.3 no argument and serve each answer on /health', async () => {
  for (const args of [[], ['serve']]) {
    await withRun(args, async (run) => {
      assert.equal(run.outcome, 'listening', `${JSON.stringify(args)} ${run.stderr}`)
      const response = await fetch(`${run.url}/health`, { signal: AbortSignal.timeout(5000) })
      await response.arrayBuffer()
      assert.equal(response.status, 200)
    })
  }
})
