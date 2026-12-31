import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('the video example keeps the API key out of curl arguments', () => {
  const readme = readFileSync('README.md', 'utf8')
  const sample = readme.split('## Example')[1].match(/```sh\n([\s\S]*?)\n```/)[1]
  const key = 'synthetic-local-key'
  const prelude = [
    "cat() { printf '%s' \"$DOCS_TEST_KEY\"; }",
    "base64() { printf 'AA=='; }",
    "curl() { \"$DOCS_TEST_NODE\" -e 'const fs = require(\"node:fs\"); process.stdout.write(JSON.stringify({ args: process.argv.slice(1), body: fs.readFileSync(0, \"utf8\") }))' -- \"$@\"; }",
  ].join('\n')
  const result = spawnSync('/bin/sh', ['-c', prelude + '\n' + sample.replace('base64 < clip.mp4', 'base64')], {
    encoding: 'utf8',
    env: { ...process.env, DOCS_TEST_KEY: key, DOCS_TEST_NODE: process.execPath },
  })
  assert.equal(result.status, 0, result.stderr)
  const { args, body } = JSON.parse(result.stdout)
  assert.ok(args.some((arg) => arg.endsWith('/v1/responses')))
  assert.equal(JSON.parse(body).input[0].content[0].type, 'input_file')
  assert.ok(!args.some((arg) => arg.includes(key)), 'API key is present in curl process arguments')
})
