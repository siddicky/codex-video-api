import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

function bloodProgram() {
  if (process.env.BLOOD) return process.env.BLOOD
  const installed = join(homedir(), '.local', 'bin', 'blood')
  return existsSync(installed) ? installed : 'blood'
}

export function runBloodJson(files = []) {
  const run = spawnSync(bloodProgram(), ['test', '--json', ...files], {
    cwd: REPO,
    env: { ...process.env, BLOOD_NO_VERDICT_CACHE: '1' },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 280_000,
  })
  try {
    return JSON.parse(run.stdout)
  } catch {
    throw new Error([run.error?.message, run.stdout, run.stderr].filter(Boolean).join('\n'))
  }
}

export function reportBloodTests(files = []) {
  let report
  let failure
  try {
    report = runBloodJson(files)
  } catch (error) {
    failure = error
  }

  test('blood test runs every picked test', () => {
    if (failure) throw failure
    assert.deepEqual(report.refusals, [])
    assert.equal(report.skipped, 0)
    assert.ok(report.executed > 0, 'no Blood test ran')
    assert.equal(report.executed, report.picked)
  })

  for (const { name, observation } of report?.choices ?? []) {
    test(name.replace(/^codex_video_api\./, ''), () => {
      assert.equal(observation?.stop, 'Complete', `${observation?.detail}\n${observation?.stderr}`)
    })
  }
}
