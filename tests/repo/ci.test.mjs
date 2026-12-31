import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

function workflow() {
  return readFileSync(resolve(REPO, '.github/workflows/ci.yml'), 'utf8')
}

function activeLines() {
  return workflow()
    .split('\n')
    .map((line) => line.replace(/(^|\s)#.*$/, '').trimEnd())
    .filter((line) => line !== '')
}

function block(lines, header) {
  const start = lines.indexOf(header)
  assert.notEqual(start, -1, `no "${header}" block`)
  const indent = header.search(/\S/)
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => line.search(/\S/) <= indent)
  return (end === -1 ? rest : rest.slice(0, end)).map((line) => line.trim())
}

test('P-10.1 ci.yml runs make ci with the pinned toolchain on pushes to main and pull requests', () => {
  const lines = activeLines()
  const steps = lines.map((line) => line.trim().replace(/^- /, ''))

  assert.deepEqual(block(lines, '  push:'), ['branches: [main]'])
  assert.ok(lines.includes('  pull_request:'))
  assert.deepEqual(
    block(lines, 'jobs:').filter((line) => /^(runs-on|timeout-minutes):/.test(line)),
    ['runs-on: ubuntu-24.04', 'timeout-minutes: 15'],
  )

  assert.ok(steps.some((step) => /^uses: actions\/checkout@v\d+$/.test(step)))
  assert.ok(steps.some((step) => /^uses: actions\/setup-node@v\d+$/.test(step)))
  assert.ok(steps.includes('node-version: 24'))
  assert.ok(steps.includes('uses: anomalyco/blood/.github/actions/setup-blood@v0.0.28'))
  assert.ok(steps.includes('run: make ci'))

  const install = steps.find((step) => step.includes('apt-get install'))
  assert.ok(install, 'no apt-get install step')
  const packages = install.slice(install.indexOf('apt-get install')).split(/\s+/)
  for (const name of ['ffmpeg', 'clang', 'lld']) {
    assert.ok(packages.includes(name), `${name} is not installed`)
  }
})

test('P-10.2 ci.yml has read-only permissions, no secret, no token and no VIDEO', () => {
  const lines = activeLines()

  assert.equal(lines.filter((line) => line.trim().startsWith('permissions:')).length, 1)
  assert.deepEqual(block(lines, 'permissions:'), ['contents: read'])
  for (const word of ['secrets.', 'token:', 'VIDEO=']) {
    assert.ok(!workflow().includes(word), `ci.yml contains ${word}`)
  }
})
