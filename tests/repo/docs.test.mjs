import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const MARKDOWN_FOLDERS = ['docs', '.github', 'scripts', 'src', 'tests']
const DOCS = ['docs/api.md', 'docs/configuration.md', 'docs/architecture.md']
const VARIABLE_NAME = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g
const SSE_AT_THE_END = /With `"stream": true`[^.\n]*\bis SSE\b[^\n]*only once the model has finished/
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

function variableNames(path) {
  return [...new Set(read(path).match(VARIABLE_NAME))].sort()
}

test('P-11.1 the README covers what, requirements, quick start, a video example and links', () => {
  const readme = read('README.md')
  assert.ok(readme.replace(/\n$/, '').split('\n').length <= 100, 'README.md has more than 100 lines')
  assert.match(readme.split('\n## ')[0], /answers questions about videos through ChatGPT Codex/)
  assertContains(
    section('README.md', 'Requirements'),
    ['Blood toolchain 0.0.28', '`ffmpeg`', '`ffprobe`', 'ChatGPT plan'],
    'Requirements',
  )
  const start = fencedBlocks(section('README.md', 'Quick start'))
  assert.ok(start.some((block) => block.includes('./run.sh login') && block.includes('./run.sh serve')))
  const example = fencedBlocks(section('README.md', 'Example'))
  const post = example.find((block) => block.includes('input_file'))?.split(/\bcurl\b/)[1]
  assert.ok(post?.includes('/v1/responses'), 'the example does not send input_file to /v1/responses')
  assert.match(post, /\s(--data(-binary|-raw)?|--json|-d)[\s=]/)
  assert.doesNotMatch(post, /\s(--get|-[a-zA-Z]*G[a-zA-Z]*|(-X|--request)[\s=]*["']?(?!POST\b)\w+["']?)(?=\s|$)/)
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
    for (const [, inline, reference] of prose.matchAll(/\]\(\s*([^)\s]+)[^)]*\)|^\[[^\]]+\]:\s*(\S+)/gm)) {
      const target = inline ?? reference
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
  assert.match(read('README.md'), SSE_AT_THE_END)
  assert.match(section('docs/api.md', 'Replies'), SSE_AT_THE_END)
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
