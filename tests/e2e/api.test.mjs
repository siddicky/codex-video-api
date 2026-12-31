import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { startServer } from '../helpers/server.mjs'

const TEXT_BODY = JSON.stringify({
  model: 'gpt-6.2-sol',
  input: [{ role: 'user', content: [{ type: 'input_text', text: 'hi' }] }],
})

async function withServer(options, body) {
  const server = await startServer({}, options)
  try {
    assert.equal(server.outcome, 'listening', server.stderr)
    await body(server)
  } finally {
    await server.stop()
  }
}

async function withTempDir(body) {
  const dir = mkdtempSync(join(tmpdir(), 'codex-video-test-'))
  try {
    await body(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function call(server, path, { headers = {}, body } = {}) {
  const response = await fetch(server.url + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(30_000),
  })
  const text = await response.text()
  return { status: response.status, json: JSON.parse(text), text }
}

function apiKey(dataDir) {
  return readFileSync(join(dataDir, 'api_key'), 'utf8').trim()
}

function writeOldLogin(dataDir) {
  mkdirSync(dataDir, { recursive: true })
  const key = 'a1'.repeat(32)
  const files = {
    api_key: `${key}\n`,
    'chatgpt.json': JSON.stringify({
      access_token: 'test-access-token',
      refresh_token: 'test-refresh-token',
      account_id: 'test-account',
      expires_at: Date.now() + 30 * 24 * 60 * 60 * 1000,
    }),
  }
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dataDir, name), text)
  return { key, files }
}

async function assertOldLoginServed(server, dataDir, { key, files }) {
  const models = await call(server, '/v1/models', { headers: { 'x-api-key': key } })
  assert.equal(models.status, 200)
  const health = await call(server, '/health')
  assert.ok(health.json.chatgpt.expires_in_s > 0)
  for (const [name, text] of Object.entries(files)) {
    assert.deepEqual(readFileSync(join(dataDir, name)), Buffer.from(text), `${name} changed`)
  }
}

test('P-2.1 health, models, auth and error replies', async () => {
  await withServer({}, async (server) => {
    const key = apiKey(server.dataDir)

    const health = await call(server, '/health')
    assert.equal(health.status, 200)
    assert.equal(health.json.status, 'ok')

    const models = await call(server, '/v1/models', { headers: { 'x-api-key': key } })
    assert.equal(models.status, 200)
    assert.ok(models.json.data.some((model) => model.id === 'gpt-6.2-sol'))

    for (const headers of [{}, { 'x-api-key': 'nope' }, { authorization: 'Bearer nope' }]) {
      for (const [path, body] of [['/v1/responses', '{}'], ['/v1/models']]) {
        const refused = await call(server, path, { headers, body })
        assert.equal(refused.status, 401, `${path} ${JSON.stringify(headers)}`)
        assert.equal(refused.json.error.message, 'invalid x-api-key')
      }
    }

    const broken = await call(server, '/v1/responses', { headers: { 'x-api-key': key }, body: '{broken' })
    assert.equal(broken.status, 400)
    assert.equal(broken.json.error.type, 'invalid_request_error')

    const missing = await call(server, '/nope', { headers: { 'x-api-key': key } })
    assert.equal(missing.status, 404)
    assert.equal(missing.json.error.message, 'no such route')
  })
})

test('P-2.2 a text request without a saved login is 503 for either way of sending the key', async () => {
  await withServer({}, async (server) => {
    const key = apiKey(server.dataDir)
    for (const headers of [{ 'x-api-key': key }, { authorization: `Bearer ${key}` }]) {
      const reply = await call(server, '/v1/responses', { headers, body: TEXT_BODY })
      assert.equal(reply.status, 503, Object.keys(headers)[0])
      assert.deepEqual(Object.keys(reply.json), ['error'])
      assert.deepEqual(Object.keys(reply.json.error).sort(), ['code', 'message', 'type'])
      assert.equal(typeof reply.json.error.message, 'string')
      assert.equal(typeof reply.json.error.type, 'string')
      assert.equal(reply.json.error.code, null)
    }
  })
})

test('P-2.3 an existing key and login are served and left as they were', async () => {
  await withTempDir(async (dataDir) => {
    const login = writeOldLogin(dataDir)
    await withServer({ dataDir }, (server) => assertOldLoginServed(server, dataDir, login))
  })
})

test('P-2.4 a new api_key file has mode 0600', async () => {
  await withServer({}, async (server) => {
    assert.equal(statSync(join(server.dataDir, 'api_key')).mode & 0o777, 0o600)
  })
})

test('P-2.5 server output and error replies never carry the API key or a token', async () => {
  await withTempDir(async (loggedInDir) => {
    await withTempDir(async (loggedOutDir) => {
      const { key, files } = writeOldLogin(loggedInDir)
      const { access_token, refresh_token } = JSON.parse(files['chatgpt.json'])
      writeFileSync(join(loggedOutDir, 'api_key'), files.api_key)
      const secrets = { key, access_token, refresh_token }
      const withKey = { 'x-api-key': key }
      const wrongKey = { 'x-api-key': 'nope' }

      async function assertNoLeak(label, dataDir, requests) {
        const captured = []
        let server
        await withServer({ dataDir }, async (started) => {
          server = started
          for (const [name, status, path, options] of requests) {
            const place = `reply to ${name}`
            const reply = await call(server, path, options)
            assert.equal(reply.status, status, `${label}: ${place}`)
            captured.push([place, reply.text])
            if (path === '/health' && dataDir === loggedInDir) {
              assert.ok(reply.json.chatgpt.expires_in_s > 0, 'the saved login was not loaded')
            }
          }
        })
        captured.push(['stdout', server.stdout], ['stderr', server.stderr])
        for (const [secretName, secret] of Object.entries(secrets)) {
          assert.ok(secret, `no ${secretName} to scan for`)
          for (const [place, text] of captured) {
            assert.ok(!text.includes(secret), `${label}: ${place} contains the ${secretName}`)
          }
        }
      }

      await assertNoLeak('server with a login', loggedInDir, [
        ['health', 200, '/health'],
        ['an unknown route', 404, '/nope', { headers: withKey }],
        ['models with no key', 401, '/v1/models'],
        ['models with a wrong key', 401, '/v1/models', { headers: wrongKey }],
      ])
      await assertNoLeak('server without a login', loggedOutDir, [
        ['responses with no key', 401, '/v1/responses', { body: TEXT_BODY }],
        ['responses with a wrong key', 401, '/v1/responses', { headers: wrongKey, body: TEXT_BODY }],
        ['a malformed body', 400, '/v1/responses', { headers: withKey, body: '{broken' }],
        ['a text request without a login', 503, '/v1/responses', { headers: withKey, body: TEXT_BODY }],
      ])
    })
  })
})

test('P-2.6 an unreadable video is 400 with the reason from ffmpeg', async () => {
  await withServer({}, async (server) => {
    const body = JSON.stringify({
      model: 'gpt-6.2-sol',
      input: [{ role: 'user', content: [{ type: 'input_file', file_data: 'data:video/mp4;base64,AAAA' }] }],
    })
    const reply = await call(server, '/v1/responses', { headers: { 'x-api-key': apiKey(server.dataDir) }, body })
    const message = reply.json.error.message
    const reason = message.split('ffmpeg failed: ')[1] ?? ''
    const file = reason
      .split(/\s+/)
      .map((word) => word.replace(/^['"]+|['":.,]+$/g, ''))
      .find((word) => /^(\/private)?\/tmp\/codex-video-[^/]+\/[^/]+$/.test(word))
    const folder = file && dirname(file)
    try {
      assert.equal(reply.status, 400)
      assert.ok(folder, `no file in a /tmp/codex-video- folder in: ${message}`)
    } finally {
      if (/^(\/private)?\/tmp\/codex-video-[0-9a-f-]{36}$/.test(folder ?? '')) {
        rmSync(folder, { recursive: true, force: true })
      }
    }
  })
})

test('P-2.7 without a named data folder an old key and login are served from the home folder', async () => {
  await withTempDir(async (home) => {
    const dataDir = join(home, '.codex-video-api')
    const login = writeOldLogin(dataDir)
    await withServer({ home, dataDir: null }, (server) => assertOldLoginServed(server, dataDir, login))
  })
})

test('a new default data folder and its key belong to their owner only', async () => {
  await withServer({ dataDir: null }, async (server) => {
    assert.ok(server.dataDir.endsWith('/.codex-video-api'), server.dataDir)
    assert.equal(statSync(server.dataDir).mode & 0o777, 0o700)
    assert.equal(statSync(join(server.dataDir, 'api_key')).mode & 0o777, 0o600)
  })
})

test('without a home folder and a named data folder the server does not start', async () => {
  const server = await startServer({}, { home: '', dataDir: null })
  try {
    assert.equal(server.outcome, 'exited', server.stderr)
    assert.equal(server.code, 1)
    assert.equal(server.stderr, 'no data folder: set HOME or CODEX_VIDEO_DATA_DIR\n')
  } finally {
    await server.stop()
  }
})
