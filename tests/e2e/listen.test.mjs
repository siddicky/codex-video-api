import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { canConnect, lanAddress, runCli, startServer } from '../helpers/server.mjs'

function requireLanAddress() {
  const address = lanAddress()
  assert.ok(address, 'this test needs a network connection: no non-loopback IPv4 address found')
  return address
}

async function withServer(env, options, body) {
  const server = await startServer(env, options)
  try {
    await body(server)
  } finally {
    await server.stop()
  }
}

async function healthStatus(host, port) {
  const response = await fetch(`http://${host}:${port}/health`, { signal: AbortSignal.timeout(5000) })
  await response.arrayBuffer()
  return response.status
}

test('P-5.1 a network address is the only address the server answers on', async () => {
  const lan = requireLanAddress()
  await withServer({ CODEX_VIDEO_HOST: lan }, { probeHost: lan }, async (server) => {
    assert.equal(server.outcome, 'listening', server.stderr)
    assert.equal(await healthStatus(lan, server.port), 200)
    assert.equal(await canConnect('127.0.0.1', server.port), false)
  })
})

test('P-5.2 unset, empty and localhost listen on 127.0.0.1 only', async () => {
  const lan = requireLanAddress()
  for (const env of [{}, { CODEX_VIDEO_HOST: '' }, { CODEX_VIDEO_HOST: 'localhost' }]) {
    await withServer(env, {}, async (server) => {
      const label = JSON.stringify(env)
      assert.equal(server.outcome, 'listening', `${label} ${server.stderr}`)
      assert.equal(await healthStatus('127.0.0.1', server.port), 200, label)
      assert.equal(await canConnect(lan, server.port), false, label)
    })
  }
})

test('P-5.3 a value that is not an address stops the start', async () => {
  for (const value of ['999.1.1.1', 'example.com', '127.0.0.1\nexample.com']) {
    await withServer({ CODEX_VIDEO_HOST: value }, {}, async (server) => {
      assert.equal(server.outcome, 'exited', `${value} ${server.stderr}`)
      assert.equal(server.code, 1, server.stderr)
      const expected = `CODEX_VIDEO_HOST is not an IPv4 address or localhost: ${JSON.stringify(value)}\n`
      assert.equal(server.stderr, expected)
      assert.equal(await canConnect('127.0.0.1', server.port), false)
      assert.equal(existsSync(join(server.dataDir, 'api_key')), false)
    })
  }
})

test('P-5.3 status runs with a value that is not an address', async () => {
  const result = await runCli(['status'], { CODEX_VIDEO_HOST: '999.1.1.1' })
  assert.equal(result.outcome, 'exited', result.stderr)
  assert.equal(result.code, 0, result.stderr)
})

test('P-5.4 0.0.0.0 answers on 127.0.0.1 and on the network address', async () => {
  const lan = requireLanAddress()
  await withServer({ CODEX_VIDEO_HOST: '0.0.0.0' }, {}, async (server) => {
    assert.equal(server.outcome, 'listening', server.stderr)
    for (const host of ['127.0.0.1', lan]) {
      assert.equal(await canConnect(host, server.port), true, host)
      assert.equal(await healthStatus(host, server.port), 200, host)
    }
  })
})
