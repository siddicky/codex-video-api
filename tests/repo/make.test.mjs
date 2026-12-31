import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { startServer } from '../helpers/server.mjs'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TARGETS = ['help', 'check', 'test', 'lint', 'build', 'serve', 'smoke', 'ci']

function testFiles() {
  return readdirSync(join(REPO, 'tests'), { withFileTypes: true })
    .filter((folder) => folder.isDirectory())
    .flatMap((folder) =>
      readdirSync(join(REPO, 'tests', folder.name))
        .filter((name) => name.endsWith('.test.mjs'))
        .map((name) => `tests/${folder.name}/${name}`),
    )
    .sort()
}

function standIn(path, label) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `#!/bin/sh\necho "${label} $*" >> "$CALL_LOG"\n[ "${label} $1" != "$FAIL_ON" ]\n`)
  chmodSync(path, 0o755)
  return path
}

async function withTempDir(body) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'codex-video-make-')))
  try {
    await body(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function cleanEnv(extra) {
  const env = { ...process.env }
  for (const name of ['MAKEFLAGS', 'MFLAGS', 'MAKEOVERRIDES', 'MAKELEVEL', 'BLOOD', 'NODE', 'VIDEO']) {
    delete env[name]
  }
  return { ...env, ...extra }
}

function make(dir, targets, failOn = '') {
  const log = join(dir, 'calls')
  writeFileSync(log, '')
  const overrides = [`BLOOD=${standIn(join(dir, 'blood'), 'blood')}`, `NODE=${standIn(join(dir, 'node'), 'node')}`]
  const run = spawnSync('make', [...targets, ...overrides], {
    cwd: REPO,
    env: cleanEnv({ CALL_LOG: log, FAIL_ON: failOn }),
    encoding: 'utf8',
    timeout: 60_000,
  })
  const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean)
  return { status: run.status, stdout: run.stdout, output: `${run.stdout}${run.stderr}`, calls }
}

test('P-9.1 help is the default and describes every target', () =>
  withTempDir((dir) => {
    const help = make(dir, ['help'])
    assert.equal(help.status, 0, help.output)
    assert.deepEqual(help.calls, [])
    const lines = help.stdout.split('\n')
    for (const target of TARGETS) {
      const described = lines.filter((line) => new RegExp(`^${target}\\s+\\S`).test(line))
      assert.equal(described.length, 1, `${target} in:\n${help.stdout}`)
    }
    assert.equal(make(dir, []).stdout, help.stdout)
  }))

test('P-9.2 each target makes its calls', () =>
  withTempDir((dir) => {
    const files = testFiles()
    assert.ok(files.includes('tests/repo/make.test.mjs'))
    const nodeTests = `node --test --test-concurrency=1 ${files.join(' ')}`
    const expected = {
      check: ['blood check'],
      lint: ['blood lint'],
      build: ['blood build -o bin/codex-video-api'],
      serve: ['blood run -- serve'],
      smoke: ['node scripts/smoke.mjs'],
      test: ['blood test', nodeTests],
      ci: ['blood check', 'blood lint', 'blood test', nodeTests],
    }
    for (const [target, calls] of Object.entries(expected)) {
      const run = make(dir, [target])
      assert.equal(run.status, 0, run.output)
      assert.deepEqual(run.calls, calls, target)
    }
  }))

test('P-9.2 a failing program fails ci and test, and nothing runs after it', () =>
  withTempDir((dir) => {
    const order = ['blood check', 'blood lint', 'blood test', 'node --test']
    for (const [target, failing] of [['ci', order], ['test', order.slice(2)]]) {
      for (const failOn of failing) {
        const run = make(dir, [target], failOn)
        assert.equal(run.status, 2, `${target} with a failing ${failOn}: ${run.output}`)
        assert.ok(run.calls.at(-1)?.startsWith(failOn), `${target} ran on after ${failOn}: ${run.calls}`)
      }
    }
  }))

test('P-9.2 run.sh uses the blood in HOME, else the one on PATH', () =>
  withTempDir((dir) => {
    const log = join(dir, 'calls')
    standIn(join(dir, 'path', 'blood'), 'path')
    const runScript = () => {
      writeFileSync(log, '')
      const env = cleanEnv({
        CALL_LOG: log,
        HOME: join(dir, 'home'),
        PATH: `${join(dir, 'path')}${delimiter}${process.env.PATH}`,
      })
      const run = spawnSync(join(REPO, 'run.sh'), ['status'], { env, encoding: 'utf8', timeout: 60_000 })
      assert.equal(run.status, 0, run.stderr)
      return readFileSync(log, 'utf8')
    }
    assert.equal(runScript(), 'path run -- status\n')
    standIn(join(dir, 'home', '.local', 'bin', 'blood'), 'home')
    assert.equal(runScript(), 'home run -- status\n')
  }))

function smoke(script, env) {
  return new Promise((done) => {
    execFile(process.execPath, [script], { env, timeout: 60_000 }, (error, stdout, stderr) => {
      const lines = stdout.split('\n')
      done({ code: error ? error.code : 0, ok: lines.filter((line) => line.startsWith('ok ')), lines, stderr })
    })
  })
}

test('P-9.3 smoke checks a running server and fails on a wrong key', () =>
  withTempDir(async (dir) => {
    assert.ok(!existsSync(join(REPO, 'check.mjs')), 'check.mjs is still there')
    const server = await startServer()
    try {
      assert.equal(server.outcome, 'listening', server.stderr)
      const key = readFileSync(join(server.dataDir, 'api_key'), 'utf8').trim()
      const script = join(REPO, 'scripts', 'smoke.mjs')
      const video = join(dir, 'missing.mp4')
      const env = cleanEnv({ CODEX_VIDEO_URL: server.url, CODEX_VIDEO_KEY: key, VIDEO: video })

      const good = await smoke(script, env)
      assert.equal(good.code, 0, good.stderr)
      assert.equal(good.ok.length, 7, good.lines.join('\n'))
      assert.ok(good.lines.includes(`skip video: no clip at ${video}`))

      const wrong = await smoke(script, { ...env, CODEX_VIDEO_KEY: 'wrong' })
      assert.equal(wrong.code, 1, wrong.stderr)
      assert.ok(wrong.ok.includes('ok health'))
      assert.match(wrong.stderr, /FAIL models: status 401/)

      const copy = join(dir, 'scripts', 'smoke.mjs')
      cpSync(script, copy)
      mkdirSync(join(dir, 'data', 'api'), { recursive: true })
      writeFileSync(join(dir, 'data', 'api', 'api_key'), `${key}\n`)
      const byDefault = await smoke(copy, cleanEnv({ CODEX_VIDEO_URL: server.url, CODEX_VIDEO_KEY: '' }))
      assert.equal(byDefault.code, 0, byDefault.stderr)
      assert.ok(byDefault.lines.includes(`skip video: no clip at ${join(dir, 'clips', 'sample.mp4')}`))
    } finally {
      await server.stop()
    }
  }))
