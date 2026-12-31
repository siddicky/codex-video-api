import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

export function bloodProgram() {
  if (process.env.BLOOD) return process.env.BLOOD
  const installed = join(homedir(), '.local', 'bin', 'blood')
  return existsSync(installed) ? installed : 'blood'
}

function bloodRun(files) {
  const run = spawnSync(bloodProgram(), ['test', '--json', ...files], {
    cwd: REPO,
    env: { ...process.env, BLOOD_NO_VERDICT_CACHE: '1' },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 280_000,
  })
  const output = [run.error?.message, run.stdout, run.stderr].filter(Boolean).join('\n')
  try {
    return { report: JSON.parse(run.stdout), status: run.status, output }
  } catch {
    throw new Error(output)
  }
}

export function runBloodJson(files = []) {
  return bloodRun(files).report
}

export function reportBloodTests(files = []) {
  let report
  let status
  let output
  let failure
  try {
    ;({ report, status, output } = bloodRun(files))
  } catch (error) {
    failure = error
  }

  test('blood test runs every picked test', () => {
    if (failure) throw failure
    assert.deepEqual(report.refusals, [])
    assert.equal(report.skipped, 0)
    assert.ok(report.executed > 0, 'no Blood test ran')
    assert.equal(report.executed, report.picked)
    assert.equal(report.choices?.length, report.executed, 'per-test results do not match `executed`')
    assert.equal(status, 0, output)
  })

  for (const { name, observation } of report?.choices ?? []) {
    test(name.replace(/^codex_video_api\./, ''), () => {
      assert.equal(observation?.stop, 'Complete', `${observation?.detail}\n${observation?.stderr}`)
    })
  }
}
