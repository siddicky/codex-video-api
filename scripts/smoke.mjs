// Live check for the video API. Start it first, then: node scripts/smoke.mjs
// Uses CODEX_VIDEO_URL and CODEX_VIDEO_KEY when set, otherwise 127.0.0.1:54650
// and the api_key file in CODEX_VIDEO_DATA_DIR or ~/.codex-video-api.
//
// The video case needs a real clip: set VIDEO to a path under 100 MB (default clips/sample.mp4).
// It spends one ChatGPT turn, so it is skipped when the file is missing.

import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const base = process.env.CODEX_VIDEO_URL ?? 'http://127.0.0.1:54650'
const keyFile = join(process.env.CODEX_VIDEO_DATA_DIR || join(homedir(), '.codex-video-api'), 'api_key')
let key = process.env.CODEX_VIDEO_KEY ?? ''
if (!key) {
  try {
    key = readFileSync(keyFile, 'utf8').trim()
  } catch {
    console.error(`no CODEX_VIDEO_KEY and no ${keyFile}; is the server started?`)
    process.exit(1)
  }
}

let failed = 0
async function call(name, path, options, wantStatus, checkBody) {
  const response = await fetch(base + path, options)
  const text = await response.text()
  const okStatus = response.status === wantStatus
  const okBody = checkBody ? checkBody(text) : true
  if (okStatus && okBody) {
    console.log(`ok ${name}`)
  } else {
    failed++
    console.error(`FAIL ${name}: status ${response.status} (want ${wantStatus})`)
    console.error(text.slice(0, 300))
  }
}

const auth = { 'x-api-key': key, 'content-type': 'application/json' }

await call('health', '/health', {}, 200, (t) => t.includes('"status":"ok"'))
await call('models', '/v1/models', { headers: { 'x-api-key': key } }, 200, (t) => t.includes('gpt-6.2-sol'))
await call('no key', '/v1/responses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }, 401, (t) => t.includes('invalid x-api-key'))
await call('bad key', '/v1/responses', { method: 'POST', headers: { ...auth, 'x-api-key': 'nope' }, body: '{}' }, 401, (t) => t.includes('invalid x-api-key'))
await call('bad bearer', '/v1/responses', { method: 'POST', headers: { authorization: 'Bearer nope' }, body: '{}' }, 401, (t) => t.includes('invalid'))
await call('bad body', '/v1/responses', { method: 'POST', headers: auth, body: '{broken' }, 400, (t) => t.includes('invalid_request_error'))
await call('no such route', '/nope', { headers: { 'x-api-key': key } }, 404, (t) => t.includes('no such route'))

const video = process.env.VIDEO ?? join(root, 'clips', 'sample.mp4')
if (!existsSync(video)) {
  console.log('skip video: no clip at ' + video)
} else {
  const clip = readFileSync(video).toString('base64')
  const body = JSON.stringify({
    model: 'gpt-6.2-sol',
    store: false,
    input: [
      {
        role: 'user',
        content: [
          { type: 'input_file', file_data: 'data:video/mp4;base64,' + clip, filename: 'clip.mp4' },
          { type: 'input_text', text: 'Describe what happens in this video in one sentence.' },
        ],
      },
    ],
  })
  await call('video', '/v1/responses', { method: 'POST', headers: auth, body }, 200, (t) => t.includes('"status":"completed"'))
}

process.exit(failed ? 1 : 0)
