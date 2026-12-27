import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveCliInvocation } from '../src/cli.js'

test('Windows npm .cmd shims resolve to a direct executable or Node entry without a shell', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qq-channel-cli-'))
  try {
    const cmd = path.join(dir, 'tencent-channel-cli.cmd')
    fs.writeFileSync(cmd, '@ECHO off\r\n')
    const nodeEntry = path.join(dir, 'node_modules', 'tencent-channel-cli', 'bin', 'tencent-channel-cli')
    fs.mkdirSync(path.dirname(nodeEntry), { recursive: true })
    fs.writeFileSync(nodeEntry, '#!/usr/bin/env node\n')

    const invocation = resolveCliInvocation(cmd, 'win32')
    assert.equal(invocation.command, process.execPath)
    assert.deepEqual(invocation.argsPrefix, [nodeEntry])
    assert.equal(invocation.shell, false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('non-shim CLI paths are launched directly with shell disabled', () => {
  const invocation = resolveCliInvocation('/opt/tencent-channel-cli', 'linux')
  assert.equal(invocation.command, '/opt/tencent-channel-cli')
  assert.deepEqual(invocation.argsPrefix, [])
  assert.equal(invocation.shell, false)
})