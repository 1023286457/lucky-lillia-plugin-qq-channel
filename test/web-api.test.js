import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerChannelWebApi } from '../src/web-api.js'

function setupApi() {
  let handler = null
  const store = {
    state: { targets: [], manualGuilds: [], currentTarget: 0, records: [] },
    async save() {},
  }
  const cli = {
    token: '',
    available: true,
    path: 'tencent-channel-cli',
    versionInfo: async () => ({ version: '1.2.3' }),
    loginStatus: async () => ({ authorized: true }),
    myGuilds: async () => [{ guild_id: 'g1', name: '测试频道' }],
    guildInfo: async (guildId) => ({ guild_id: guildId, name: '手动频道', member_count: 12, guild_number: 'pd123' }),
    searchGuilds: async () => ({ channels: [{ guild_id: 'g2', name: '搜索结果', member_count: 3 }], has_more: true, next_page_token: 'tok' }),
    channels: async () => [{ channel_id: 'c1', name: '全部帖子', type: 1 }],
  }
  const ctx = {
    bots: { values: () => [], get: () => undefined },
    effect: () => () => {},
    webuiServer: {
      route: (prefix, routeHandler) => {
        assert.equal(prefix, '/api/qq-channel')
        handler = routeHandler.fetch
        return () => {}
      },
    },
  }
  registerChannelWebApi(ctx, {
    cli,
    config: { cacheTtlSeconds: 600 },
    getStore: async () => store,
    hostDir: '/tmp/qq-channel',
    cache: new Map(),
    clearCache: () => {},
    cached: async (_key, _ttl, loader) => loader(),
  })
  return { handler, store, cli }
}

test('WebUI status returns safe CLI and auth summary', async () => {
  const { handler } = setupApi()
  const response = await handler(new Request('http://local/api/qq-channel/status'))
  const body = await response.json()
  assert.equal(response.status, 200)
  assert.equal(body.success, true, body.message)
  assert.equal(body.data.cli.version, '1.2.3')
  assert.equal(body.data.auth.authorized, true)
  assert.equal('token' in body.data.auth, false)
  assert.match(JSON.stringify(body), /tokenConfigured/)
  assert.match(body.data.storeError, /Bot|账号/)
})

test('WebUI bind chooses a feed channel and saves target', async () => {
  const { handler, store } = setupApi()
  const response = await handler(new Request('http://local/api/qq-channel/bind', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ botSid: 'qq:10001', guildId: 'g1' }),
  }))
  const body = await response.json()
  assert.equal(body.success, true, body.message)
  assert.equal(body.data.guildId, 'g1')
  assert.equal(body.data.channelId, 'c1')
  assert.equal(store.state.targets[0].channelName, '全部帖子')
})

test('WebUI rejects an empty target list', async () => {
  const { handler } = setupApi()
  const response = await handler(new Request('http://local/api/qq-channel/targets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ botSid: 'qq:10001', targets: [{ guildId: '' }] }),
  }))
  const body = await response.json()
  assert.equal(response.status, 400)
  assert.equal(body.success, false)
})

test('WebUI searches guilds and adds one by channel id', async () => {
  const { handler, store } = setupApi()
  const searchResponse = await handler(new Request('http://local/api/qq-channel/guild-search?keyword=%E6%B5%8B%E8%AF%95'))
  const searchBody = await searchResponse.json()
  assert.equal(searchBody.success, true)
  assert.equal(searchBody.data.items[0].id, 'g2')
  assert.equal(searchBody.data.items[0].memberCount, 3)
  assert.equal(searchBody.data.hasMore, true)

  const addResponse = await handler(new Request('http://local/api/qq-channel/guild-add', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ botSid: 'qq:10001', guildId: '123456789' }),
  }))
  const addBody = await addResponse.json()
  assert.equal(addBody.success, true)
  assert.equal(addBody.data.name, '手动频道')
  assert.equal(addBody.data.source, 'manual')
  assert.equal(store.state.manualGuilds.length, 1)
  assert.equal(store.state.manualGuilds[0].guildNumber, 'pd123')
})
