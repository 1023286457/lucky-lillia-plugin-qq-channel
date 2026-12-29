import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveBundledCliPath, resolveCliInvocation } from '../src/cli.js'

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

test('direct Node shebang entry is launched with the host Node binary and shell disabled', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qq-channel-node-entry-'))
  try {
    const entry = path.join(dir, 'tencent-channel-cli')
    fs.writeFileSync(entry, '#!/usr/bin/env node\nconsole.log("ok")\n')
    const invocation = resolveCliInvocation(entry, 'linux')
    assert.equal(invocation.command, process.execPath)
    assert.deepEqual(invocation.argsPrefix, [entry])
    assert.equal(invocation.shell, false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('package declares official CLI as an optional dependency without install scripts', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.version, '0.1.2')
  assert.equal(manifest.optionalDependencies['tencent-channel-cli'], '^1.0.10')
  assert.equal(manifest.scripts?.postinstall, undefined)
  assert.equal(manifest.scripts?.preinstall, undefined)
  assert.equal(manifest.scripts?.install, undefined)
})

test('installed local optional CLI can be resolved and reported', { skip: !resolveBundledCliPath() }, async () => {
  const { TencentChannelCli } = await import('../src/cli.js')
  const cli = new TencentChannelCli({})
  const version = await cli.versionInfo()
  assert.match(version.version, /^\d+\.\d+\.\d+$/)
  assert.match(version.path.replaceAll('\\', '/'), /node_modules\/tencent-channel-cli\/bin\/tencent-channel-cli$/)
})