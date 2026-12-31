import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { test } from 'node:test'
import { canConnect, startServer } from '../helpers/server.mjs'

const COMMANDS = ['serve', 'login', 'status']
const VARIABLES = {
  CODEX_VIDEO_PORT: '54650',
  CODEX_VIDEO_HOST: 'localhost',
  CODEX_VIDEO_DATA_DIR: 'data/api',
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

async function assertNothingStarted(run) {
  assert.equal(await canConnect('127.0.0.1', run.port), false)
  assert.deepEqual(readdirSync(run.dataDir), [])
}

test('P-7.1 help, --help and -h print the usage text and start nothing', async () => {
  for (const arg of ['help', '--help', '-h']) {
    await withRun([arg], async (run) => {
      assert.equal(run.outcome, 'exited', `${arg} ${run.stderr}`)
      assert.equal(run.code, 0, `${arg} ${run.stderr}`)
      assertUsage(run.stdout)
      await assertNothingStarted(run)
    })
  }
})

test('P-7.2 an unknown command exits 2 with the usage text and starts nothing', async () => {
  await withRun(['stauts'], async (run) => {
    assert.equal(run.outcome, 'exited', run.stderr)
    assert.equal(run.code, 2, run.stderr)
    assert.ok(run.stderr.includes('unknown command: stauts'), run.stderr)
    assertUsage(run.stderr)
    await assertNothingStarted(run)
  })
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
