import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTestApp } from '@luckylillia-dev/plugin-sdk/testing'
import plugin from '../src/index.js'

async function setup(config = {}) {
  const app = await createTestApp()
  await app.ctx.plugin(plugin, {
    cliPath: 'definitely-not-installed',
    channelToken: '',
    ...config,
  })
  const bot = app.bot({ platform: 'qq', selfId: 'test-bot' })
  return { app, bot }
}

test('Chinese help command is registered and readable', async () => {
  const { app, bot } = await setup()
  try {
    const replies = await bot.receive('频道帮助')
    assert.equal(replies.length, 1)
    assert.match(replies[0], /腾讯频道/)
    assert.match(replies[0], /频道绑定/)
  } finally {
    await app.dispose()
  }
})

test('danger command is denied for a non-admin by default', async () => {
  const { app, bot } = await setup()
  try {
    const replies = await bot.receive('频道绑定 123456')
    assert.equal(replies.length, 1)
    assert.match(replies[0], /权限/)
    const commands = app.ctx.commands.list()
    const bind = commands.find((command) => command.name === '频道绑定')
    assert.equal(bind.defaultAuthority, 'admin')
    const help = commands.find((command) => command.name === '频道帮助')
    assert.equal(help.defaultAuthority, 'everyone')
  } finally {
    await app.dispose()
  }
})

test('write and login commands are declared admin-only', async () => {
  const { app, bot } = await setup()
  try {
    for (const text of ['频道发帖 测试', '频道登录', '频道评论 123 测试', '频道踢人 某人 确认']) {
      const replies = await bot.receive(text)
      assert.equal(replies.length, 1, text)
      assert.match(replies[0], /权限/, text)
    }
  } finally {
    await app.dispose()
  }
})

test('extra admin id does not bypass LLBot admin authority', async () => {
  const { app, bot } = await setup({ extraAdmins: ['user-1'] })
  try {
    const replies = await bot.receive('频道绑定 123456', { userId: 'user-1' })
    assert.equal(replies.length, 1)
    assert.match(replies[0], /权限/)
  } finally {
    await app.dispose()
  }
})

test('whitelist silently ignores sessions outside the configured IDs', async () => {
  const { app, bot } = await setup({ commandWhitelist: ['other-guild'] })
  try {
    const replies = await bot.receive('频道帮助', { guildId: 'g1', channelId: 'c1' })
    assert.deepEqual(replies, [])
  } finally {
    await app.dispose()
  }
})
