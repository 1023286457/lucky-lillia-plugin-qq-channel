import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerChannelTools } from '../src/ai-tools.js'

function setupTools() {
  const registered = new Map()
  const ctx = {
    tools: {
      register(tool) {
        registered.set(tool.name, tool)
        return () => registered.delete(tool.name)
      },
    },
    effect() {},
  }
  const store = {
    state: { targets: [{ guildId: 'g1', channelId: 'c1', guildName: '账号频道', channelName: '全部帖子' }], manualGuilds: [], currentTarget: 0, records: [] },
    addRecord() {},
    async save() {},
  }
  const muted = []
  const cli = {
    versionInfo: async () => ({ version: '1.0.10' }),
    loginStatus: async () => ({ authorized: true }),
    myGuilds: async () => [{ guild_id: 'g1', name: '账号频道', member_count: 5 }],
    searchGuilds: async (keyword) => ({ channels: [{ guild_id: 'g2', name: `${keyword}频道`, member_count: 8 }], has_more: false }),
    channels: async () => [{ channel_id: 'c1', name: '全部帖子', type: 1 }],
    searchMembers: async () => [
      { tiny_id: '1111111111', nickname: '小明同学' },
      { tiny_id: '2222222222', nickname: '小明' },
    ],
    muteMember: async (payload) => { muted.push(payload) },
  }
  registerChannelTools(ctx, {
    cli,
    config: {},
    getStore: async () => store,
    botEntries: () => [{ sid: 'ntqq:10001', platform: 'ntqq', selfId: '10001' }],
    clearCache: () => {},
  })
  return { registered, store, cli, muted }
}

test('LLM tools register expected channel tools and respect read-only policies', async () => {
  const { registered } = setupTools()
  for (const name of [
    'qq_channel_status',
    'qq_channel_list_guilds',
    'qq_channel_search_guilds',
    'qq_channel_guild_info',
    'qq_channel_list_channels',
    'qq_channel_list_targets',
    'qq_channel_list_feeds',
    'qq_channel_publish_feed',
    'qq_channel_comment_feed',
    'qq_channel_like_feed',
    'qq_channel_delete_feed',
    'qq_channel_list_members',
    'qq_channel_member_action',
  ]) {
    assert.ok(registered.has(name), `missing tool ${name}`)
  }
  assert.equal(registered.get('qq_channel_status').readonly, true)
  assert.equal(registered.get('qq_channel_status').policy, 'allow')
  assert.equal(registered.get('qq_channel_publish_feed').policy, 'ask')
  assert.equal(registered.get('qq_channel_delete_feed').policy, 'ask')
})

test('LLM search and status tools return usable text and structured details', async () => {
  const { registered } = setupTools()
  const search = await registered.get('qq_channel_search_guilds').execute({ keyword: '测试' }, { session: { chat: 'ntqq:10001/group1' } })
  assert.equal(search.isError, undefined)
  assert.match(search.content, /测试频道/)
  assert.equal(search.details.items[0].id, 'g2')

  const status = await registered.get('qq_channel_status').execute({}, { session: { chat: 'ntqq:10001/group1' } })
  assert.match(status.content, /1\.0\.10/)
  assert.equal(status.details.authAuthorized, true)
})

test('member actions require exact nickname or user id and never fall back to fuzzy results', async () => {
  const { registered, muted } = setupTools()
  const action = registered.get('qq_channel_member_action')
  const ambiguous = await action.execute({ action: 'mute', member: '小明' }, { session: { chat: 'ntqq:10001/group1' } })
  assert.equal(ambiguous.isError, undefined)
  assert.equal(muted.length, 1)
  assert.equal(muted[0].tinyId, '2222222222')

  const fuzzyOnly = await action.execute({ action: 'mute', member: '小明同' }, { session: { chat: 'ntqq:10001/group1' } })
  assert.equal(fuzzyOnly.isError, true)
  assert.match(fuzzyOnly.content, /没有精确匹配|不会自动选择/)
  assert.equal(muted.length, 1)
})