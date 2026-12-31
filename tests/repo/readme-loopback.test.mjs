import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

test('the README video example bypasses the environment proxy for loopback', () => {
  const readme = readFileSync('README.md', 'utf8')
  const sample = readme.split('## Example')[1].match(/```sh\n([\s\S]*?)\n```/)[1]
  const prelude = [
    "cat() { printf '%s' synthetic-local-key; }",
    "base64() { printf 'AA=='; }",
    // An invalid proxy port cannot connect. The interface guard stops a
    // direct connection before any data can be sent.
    "curl() { command curl \"$@\" --verbose --max-time 2 --interface 'if!z_noif_doc_1'; }",
  ].join('\n')
  const unusedConfigDir = join(process.cwd(), 'tests/repo/nonexistent-curl-home')
  const result = spawnSync(
    '/bin/sh',
    ['-c', prelude + '\n' + sample.replace('base64 < clip.mp4', 'base64')],
    {
      encoding: 'utf8',
      timeout: 5_000,
      env: {
        PATH: process.env.PATH,
        HOME: unusedConfigDir,
        CURL_HOME: unusedConfigDir,
        TMPDIR: process.cwd(),
        LC_ALL: 'C',
        http_proxy: 'http://127.0.0.1:65536',
        no_proxy: '',
      },
    },
  )
  assert.ifError(result.error)
  assert.doesNotMatch(result.stderr, /Uses proxy env variable http_proxy/, result.stderr)
  assert.match(result.stderr, /Trying 127\.0\.0\.1:54650/, result.stderr)
})
