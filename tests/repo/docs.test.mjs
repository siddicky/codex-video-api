import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const MARKDOWN_FOLDERS = ['docs', '.github', 'scripts', 'src', 'tests']
const DOCS = ['docs/api.md', 'docs/configuration.md', 'docs/architecture.md']
const VARIABLE_NAME = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g
const SSE_AT_THE_END =
  'With `"stream": true` a successful reply is SSE, and all of it arrives only once the model has finished.'
const INLINE_TARGET = /\]\(\s*(?:<([^>\n]*)>|([^)\s]+))/g
const REFERENCE_TARGET = /^ {0,3}\[[^\]]+\]:\s*(?:<([^>\n]*)>|(\S+))/gm
const MIT = `MIT License

Copyright (c) 2026 siddicky

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`

function read(path) {
  return readFileSync(join(REPO, path), 'utf8')
}

function section(path, heading) {
  const body = read(path).split(`\n## ${heading}\n`)[1]
  assert.ok(body, `${path} has no "${heading}" section`)
  return body.split('\n## ')[0]
}

function fencedBlocks(text) {
  return [...text.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)].map((match) => match[1])
}

function assertContains(text, parts, where) {
  assert.deepEqual(
    parts.filter((part) => !text.includes(part)),
    [],
    `missing from ${where}`,
  )
}

function markdownFiles(folder, recursive) {
  const path = join(REPO, folder)
  if (!existsSync(path)) return []
  return readdirSync(path, { recursive })
    .filter((name) => name.endsWith('.md'))
    .map((name) => join(folder, name))
}

async function requestsSentBy(script, clip, key) {
  const requests = []
  const server = createServer((request, response) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      const { method, url, headers } = request
      requests.push({ method, url, headers, body: Buffer.concat(chunks).toString() })
      response.end('{}')
    })
  })
  const folder = mkdtempSync(join(tmpdir(), 'codex-video-docs-'))
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = `127.0.0.1:${server.address().port}`
    writeFileSync(join(folder, 'clip.mp4'), clip)
    mkdirSync(join(folder, '.codex-video-api'))
    writeFileSync(join(folder, '.codex-video-api', 'api_key'), `${key}\n`)
    const proxy = `http://${address}`
    const child = spawn('/bin/sh', ['-c', script.replaceAll('127.0.0.1:54650', address)], {
      cwd: folder,
      env: {
        PATH: process.env.PATH,
        HOME: folder,
        TMPDIR: folder,
        http_proxy: proxy,
        https_proxy: proxy,
        all_proxy: proxy,
      },
      stdio: ['ignore', 'ignore', 'pipe'],
      timeout: 30_000,
    })
    let stderr = ''
    child.stderr.on('data', (chunk) => (stderr += chunk))
    const [code] = await once(child, 'close')
    assert.equal(code, 0, `the example failed: ${stderr}`)
    return requests
  } finally {
    server.closeAllConnections()
    server.close()
    rmSync(folder, { recursive: true, force: true })
  }
}

function variableNames(path) {
  return [...new Set(read(path).match(VARIABLE_NAME))].sort()
}

test('P-11.1 the README covers what, requirements, quick start, a video example and links', async () => {
  const readme = read('README.md')
  assert.ok(readme.replace(/\n$/, '').split('\n').length <= 100, 'README.md has more than 100 lines')
  assertContains(
    readme.split('\n## ')[0],
    ['Video Understanding](https://help.openai.com/', 'OpenAI SDK or plain HTTP', '`POST /v1/responses`', 'There is no audio'],
    'the introduction',
  )
  assertContains(
    section('README.md', 'Requirements'),
    ['Blood toolchain 0.0.28', '`ffmpeg`', '`ffprobe`', 'ChatGPT plan'],
    'Requirements',
  )
  const start = fencedBlocks(section('README.md', 'Quick start'))
  assert.ok(start.some((block) => block.includes('codex-video-api login') && block.includes('codex-video-api serve')))
  const example = fencedBlocks(section('README.md', 'Example')).find((block) => block.includes('input_file'))
  assert.ok(example, 'the Example section has no block with an input_file')
  const clip = Buffer.from(Array.from({ length: 200 }, (_, index) => index))
  const requests = await requestsSentBy(example, clip, 'made-up-docs-key')
  assert.equal(requests.length, 1, 'the example has to send one request')
  const [{ method, url, headers, body }] = requests
  assert.equal(method, 'POST')
  assert.equal(url, '/v1/responses')
  assert.equal(headers['x-api-key'], 'made-up-docs-key')
  const [video] = JSON.parse(body).input[0].content
  assert.equal(video.type, 'input_file')
  assert.equal(video.file_data, `data:video/mp4;base64,${clip.toString('base64')}`)
  assertContains(readme, DOCS.map((path) => `](${path})`), 'README.md links')
  for (const path of [...DOCS, 'CONTRIBUTING.md', 'CHANGELOG.md']) {
    assert.ok(read(path).trim().length > 0, `${path} is empty`)
  }
})

test('P-11.1 LICENSE is the MIT text', () => {
  const words = (text) => text.replace(/\s+/g, ' ').trim()
  assert.equal(words(read('LICENSE')), words(MIT))
})

test('P-11.2 every relative link in the Markdown files resolves', () => {
  const files = [...markdownFiles('.', false), ...MARKDOWN_FOLDERS.flatMap((folder) => markdownFiles(folder, true))]
  const broken = []
  let checked = 0
  for (const file of files) {
    const prose = read(file).replace(/^```[\s\S]*?^```/gm, '')
    for (const match of [...prose.matchAll(INLINE_TARGET), ...prose.matchAll(REFERENCE_TARGET)]) {
      const target = match[1] ?? match[2]
      if (/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(target)) continue
      checked += 1
      const path = resolve(REPO, dirname(file), target.split('#')[0])
      if (!existsSync(path)) broken.push(`${file}: ${target} -> ${relative(REPO, path)}`)
    }
  }
  assert.ok(checked > 0, 'no link was checked')
  assert.deepEqual(broken, [])
})

test('P-11.3 the docs say that SSE arrives only once the model has finished', () => {
  assert.ok(read('README.md').includes(SSE_AT_THE_END), `README.md does not say: ${SSE_AT_THE_END}`)
  assert.ok(section('docs/api.md', 'Replies').includes(SSE_AT_THE_END), `docs/api.md does not say: ${SSE_AT_THE_END}`)
})

test('P-11.3 docs/api.md carries every limit', () => {
  assertContains(
    section('docs/api.md', 'Limits'),
    [
      'No audio',
      'frames only',
      '300 px',
      '2 frames per second',
      '64 frames',
      '128 MiB',
      'Token refresh is untested',
      'Replies are buffered',
      "plan's terms",
      'tied to one Codex CLI version',
    ],
    'Limits',
  )
  assertContains(section('docs/api.md', 'Errors'), ['| 400 |', '| 401 |', '| 502 |', '| 503 |'], 'Errors')
})

test('P-11.4 docs/configuration.md names exactly the variables src/config.blood reads', () => {
  const namesInCode = variableNames('src/config.blood')
  assert.ok(namesInCode.length > 0, 'no variable found in src/config.blood')
  assert.deepEqual(variableNames('docs/configuration.md'), namesInCode)
})
