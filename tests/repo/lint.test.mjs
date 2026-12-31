import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

test('P-3.1 blood lint reports no unused needs or fails', () => {
  const installed = join(homedir(), '.local', 'bin', 'blood')
  const program = process.env.BLOOD || (existsSync(installed) ? installed : 'blood')
  const blood = (command) => {
    const run = spawnSync(program, [command], { cwd: REPO, encoding: 'utf8', timeout: 120_000 })
    const output = [run.error?.message, run.stdout, run.stderr].filter(Boolean).join('\n')
    assert.equal(run.status, 0, output)
    return output
  }
  // check fetches dependencies into an empty Blood store; lint does not.
  blood('check')
  const output = blood('lint')
  assert.deepEqual(
    output.split('\n').filter((line) => /lint\[unused_(needs|fails)\]/.test(line)),
    [],
  )
})
