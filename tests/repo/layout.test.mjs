import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runBloodJson } from '../helpers/blood.mjs'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const BASELINE_TESTS = [
  'b64url_decode round trips payloads',
  'chatgpt body edit forces streaming and drops limits',
  'chatgpt completed extraction pulls the response object',
  'chatgpt completed extraction returns a bare response object from a real stream',
  'error bodies carry the OpenAI shape',
  'jwt_exp_ms reads the exp claim',
  'needs_refresh covers missing and near-expiry grants',
  'passthrough keeps provider headers and drops hop and auth headers',
  'remove_member keeps commas balanced in every position',
  'set_member inserts into an object with and without members',
  'set_member replaces an existing member in place',
  'set_member replaces the first member including its comma',
  'set_member replaces the last member without leaving a comma',
  'video: a clip whose duration has a fraction expands to 2 frames per second',
  'video: body without videos is returned unchanged',
  'video: ffprobe durations with six fraction digits parse to milliseconds',
  'video: ffprobe durations without a fraction do not trap',
  'video: finds input_file video blocks',
].map((name) => `codex_video_api.${name}`)

function isSource(name) {
  return name.endsWith('.blood') && !name.endsWith('_tests.blood')
}

function sourcesUnder(folder) {
  return readdirSync(join(REPO, folder), { recursive: true })
    .filter(isSource)
    .map((name) => join(REPO, folder, name))
}

function lineCount(path) {
  return readFileSync(path, 'utf8').replace(/\n$/, '').split('\n').length
}

function blood(...args) {
  const installed = join(homedir(), '.local', 'bin', 'blood')
  const program = process.env.BLOOD || (existsSync(installed) ? installed : 'blood')
  const run = spawnSync(program, args, { cwd: REPO, encoding: 'utf8', timeout: 120_000 })
  assert.equal(run.status, 0, [run.error?.message, run.stdout, run.stderr].join('\n'))
  return run.stdout
}

test('P-1.1 package.blood is the only root source and points at src', () => {
  const rootSources = readdirSync(REPO, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.blood'))
    .map((entry) => entry.name)
  assert.deepEqual(rootSources, ['package.blood'])

  const manifest = readFileSync(join(REPO, 'package.blood'), 'utf8').replace(
    /("(?:[^"\\\n]|\\.)*")|\/\/.*$/gm,
    (_, text) => text ?? '',
  )
  const srcFields = [...manifest.matchAll(/\bsrc\s*:\s*("[^"\n]*"|[^\s,}]*)/g)].map((match) => match[1])
  assert.deepEqual(srcFields, ['"src"'])

  for (const path of ['src/main.blood', 'src/config.blood']) {
    assert.ok(existsSync(join(REPO, path)), `${path} is missing`)
  }
})

test('P-1.2 every area folder holds a source file', () => {
  for (const area of ['server', 'codex', 'auth', 'video', 'json']) {
    assert.ok(sourcesUnder(`src/${area}`).length > 0, `src/${area} holds no source file`)
  }
})

test('P-1.3 no source file is longer than 250 lines', () => {
  const tooLong = sourcesUnder('src')
    .map((path) => ({ path: relative(REPO, path), lines: lineCount(path) }))
    .filter(({ lines }) => lines > 250)
    .map(({ path, lines }) => `${path} has ${lines} lines`)
  assert.deepEqual(tooLong, [])
})

test('P-1.4 the baseline Blood tests are listed and run to completion', () => {
  blood('check')

  const listed = blood('test', '--list')
    .split('\n')
    .map((line) => line.replace(/ \(depth .*\)$/, ''))
  assert.deepEqual(
    BASELINE_TESTS.filter((name) => !listed.includes(name)),
    [],
  )

  for (const attempt of ['first run', 'repeat run']) {
    const report = runBloodJson()
    assert.deepEqual(report.refusals, [], attempt)
    assert.equal(report.refused, 0, attempt)
    assert.equal(report.failed, 0, attempt)
    assert.equal(report.skipped, 0, attempt)
    assert.equal(report.executed, report.picked, attempt)
    const complete = new Set(
      report.choices.filter(({ observation }) => observation?.stop === 'Complete').map(({ name }) => name),
    )
    assert.deepEqual(
      BASELINE_TESTS.filter((name) => !complete.has(name)),
      [],
      attempt,
    )
    assert.equal(complete.size, report.executed, attempt)
  }
})
