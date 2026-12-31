import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { startServer } from '../helpers/server.mjs'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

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
  return { status: response.status, json: await response.json() }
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
  await withTempDir(async (dataDir) => {
    const { key, files } = writeOldLogin(dataDir)
    const { access_token, refresh_token } = JSON.parse(files['chatgpt.json'])
    const replies = []
    let server
    await withServer({ dataDir }, async (started) => {
      server = started
      const expect = async (status, path, options) => {
        const reply = await call(server, path, options)
        assert.equal(reply.status, status, `${path} -> ${status}`)
        replies.push(reply)
        return reply
      }
      const health = await expect(200, '/health')
      assert.ok(health.json.chatgpt.expires_in_s > 0, 'the saved login was not loaded')
      await expect(404, '/nope', { headers: { 'x-api-key': key } })
      await expect(401, '/v1/models')
      await expect(401, '/v1/responses', { headers: { 'x-api-key': 'nope' }, body: '{broken' })
      await expect(400, '/v1/responses', { headers: { 'x-api-key': key }, body: '{broken' })
    })

    const captured = {
      stdout: server.stdout,
      stderr: server.stderr,
      'a reply body': replies.map((reply) => JSON.stringify(reply.json)).join('\n'),
    }
    for (const [secretName, secret] of Object.entries({ key, access_token, refresh_token })) {
      assert.ok(secret, `no ${secretName} to scan for`)
      for (const [place, text] of Object.entries(captured)) {
        assert.ok(!text.includes(secret), `${place} contains the ${secretName}`)
      }
    }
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

test('P-2.7 the default data folder keeps serving an old key and login', async () => {
  const leftOut = new Set(['.git', '.claude', '.spec-ralph', 'review-run', 'node_modules', 'bin', 'clips', 'data'])
  await withTempDir(async (copy) => {
    cpSync(REPO, copy, {
      recursive: true,
      filter: (source) => !leftOut.has(relative(REPO, source).split(sep)[0]),
    })
    const dataDir = join(copy, 'data', 'api')
    const login = writeOldLogin(dataDir)
    await withServer({ root: copy, dataDir: null }, (server) => assertOldLoginServed(server, dataDir, login))
  })
})
