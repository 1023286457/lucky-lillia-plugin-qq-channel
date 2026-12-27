import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { ChannelStore } from '../src/store.js'

test('store persists targets and operation records', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'llbot-channel-store-'))
  const file = path.join(dir, 'data.json')
  try {
    const store = await ChannelStore.create(file)
    await store.update((state) => {
      state.targets.push({ guildId: 'g1', channelId: 'c1', guildName: 'G', channelName: 'C' })
      store.addRecord('发帖', 'hello', true)
    })

    const reloaded = await ChannelStore.create(file)
    assert.equal(reloaded.state.targets[0].guildId, 'g1')
    assert.equal(reloaded.state.records[0].action, '发帖')
    assert.equal(reloaded.state.records[0].ok, true)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})
