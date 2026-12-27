import { Schema } from '@luckylillia-dev/plugin-sdk'
import {
  extractShareUrl,
  formatFeedLine,
  normalizeFeed,
  normalizeMember,
  pick,
  truncate,
} from './format.js'

function id(value) {
  return String(value ?? '').trim()
}

function toolOk(content, details) {
  return details === undefined ? { content } : { content, details }
}

function toolFail(error) {
  return {
    content: error?.message ? `操作失败：${error.message}` : '操作失败，请查看插件日志。',
    isError: true,
  }
}

function normalizeGuild(item = {}, source = 'account') {
  const guildId = id(pick(item, ['guild_id', 'guildId', 'id']))
  return {
    id: guildId,
    name: String(pick(item, ['name', 'guild_name', 'guildName'], guildId)),
    guildNumber: String(pick(item, ['guild_number', 'guildNumber'], '')),
    memberCount: Number(pick(item, ['member_count', 'memberCount'], 0)) || 0,
    shareUrl: String(pick(item, ['share_url', 'shareUrl'], '')),
    avatarUrl: String(pick(item, ['avatar_url', 'avatarUrl'], '')),
    source,
  }
}

function mergeGuilds(manual, account) {
  const result = []
  const seen = new Set()
  for (const raw of [...(manual || []).map((g) => normalizeGuild(g, 'manual')), ...(account || []).map((g) => normalizeGuild(g))]) {
    if (!raw.id || seen.has(raw.id)) continue
    seen.add(raw.id)
    result.push(raw)
  }
  return result
}

function formatGuildLines(guilds) {
  if (!guilds.length) return '没有获取到频道。可搜索频道名称，或直接用频道 ID 绑定。'
  return guilds.map((guild, index) => {
    const meta = [
      `ID：${guild.id}`,
      guild.memberCount ? `${guild.memberCount} 人` : '',
      guild.guildNumber || '',
      guild.source === 'manual' ? '手动添加' : '',
    ].filter(Boolean).join(' · ')
    return `${index + 1}. ${guild.name || guild.id}\n   ${meta}`
  }).join('\n')
}

function formatChannelList(channels) {
  if (!channels.length) return '该频道下没有读取到版块。'
  return channels.map((item, index) => {
    const channelId = id(pick(item, ['channel_id', 'channelId', 'id']))
    const name = String(pick(item, ['name', 'channel_name', 'channelName'], channelId))
    const type = pick(item, ['type', 'channel_type', 'channelType'], '')
    return `${index + 1}. ${name}（ID：${channelId}${type !== '' ? `，类型：${type}` : ''}）`
  }).join('\n')
}

function primaryTarget(store) {
  const targets = Array.isArray(store.state.targets) ? store.state.targets : []
  const index = Math.max(0, Math.min(Number(store.state.currentTarget || 0), Math.max(0, targets.length - 1)))
  return targets[index] || targets[0] || null
}

async function resolveFeedChannel(cli, guildId) {
  const channels = await cli.channels(guildId)
  const items = channels.map((item) => ({
    id: id(pick(item, ['channel_id', 'channelId', 'id'])),
    name: String(pick(item, ['name', 'channel_name', 'channelName'], '')),
    type: pick(item, ['type', 'channel_type', 'channelType'], ''),
  })).filter((item) => item.id)
  return items.find((item) => /全部|帖子|广场|feed|forum/i.test(item.name))
    || items.find((item) => String(item.type) === '1' || /forum|feed/i.test(String(item.type)))
    || items[0]
    || null
}

async function resolveTarget(cli, store, { guildId = '', channelId = '', targetIndex } = {}) {
  let target = null
  const saved = store.state.targets || []
  if (guildId) {
    target = saved.find((item) => item.guildId === guildId && (!channelId || item.channelId === channelId))
      || { guildId, channelId }
  } else if (Number.isInteger(targetIndex) && targetIndex >= 0 && targetIndex < saved.length) {
    target = saved[targetIndex]
  } else {
    target = primaryTarget(store)
  }
  if (!target?.guildId) {
    throw new Error('还没有发帖位置。请先调用 qq_channel_bind 绑定频道，或者传 guildId。')
  }
  const resolvedChannelId = id(channelId || target.channelId)
  if (resolvedChannelId) {
    return { guildId: target.guildId, channelId: resolvedChannelId, guildName: target.guildName || '', channelName: target.channelName || '' }
  }
  const fallback = await resolveFeedChannel(cli, target.guildId)
  return {
    guildId: target.guildId,
    channelId: fallback?.id || '',
    guildName: target.guildName || '',
    channelName: fallback?.name || '',
  }
}

async function resolveMember(cli, guildId, member) {
  const raw = id(member)
  if (/^\d{10,}$/.test(raw)) return raw
  if (!raw) throw new Error('请提供成员昵称或频道用户 ID。')
  const members = (await cli.searchMembers(guildId, raw)).map(normalizeMember).filter((item) => item.tinyId)
  const lower = raw.toLowerCase()
  const exact = members.filter((item) => (
    item.tinyId === raw ||
    (item.nickname && item.nickname.trim().toLowerCase() === lower)
  ))
  const unique = [...new Map(exact.map((item) => [item.tinyId, item])).values()]
  if (unique.length === 1) return unique[0].tinyId
  if (unique.length > 1) {
    const choices = unique.slice(0, 5).map((item) => `${item.nickname || '未命名'}（${item.tinyId}）`).join('、')
    throw new Error(`找到多个完全匹配“${raw}”的成员：${choices}。请直接提供频道用户 ID，避免误操作。`)
  }
  const candidates = members
    .filter((item) => item.nickname && item.nickname.toLowerCase().includes(lower))
    .slice(0, 5)
    .map((item) => `${item.nickname}（${item.tinyId}）`)
  const hint = candidates.length ? `相近成员：${candidates.join('、')}。` : ''
  throw new Error(`没有精确匹配到成员“${raw}”。${hint}请提供完整昵称或频道用户 ID；插件不会自动选择模糊匹配结果。`)
}

export function registerChannelTools(ctx, deps) {
  const registry = ctx.tools
  if (!registry?.register && typeof ctx.tool !== 'function') return

  const registeredNames = []
  const register = (tool) => {
    const originalExecute = tool.execute
    const wrapped = {
      ...tool,
      async execute(args, toolCtx) {
        try {
          return await originalExecute(args || {}, toolCtx)
        } catch (error) {
          return toolFail(error)
        }
      },
    }
    const dispose = registry?.register ? registry.register(wrapped) : ctx.tool(wrapped)
    registeredNames.push(tool.name)
    if (typeof ctx.effect === 'function') ctx.effect(() => dispose)
    else if (typeof dispose === 'function') return dispose
  }

  async function storeFor(toolCtx) {
    const chat = id(toolCtx?.session?.chat)
    const bots = deps.botEntries?.() || []
    let sid = ''
    for (const bot of bots) {
      const botSid = id(bot?.sid)
      if (!botSid) continue
      if (!chat || chat === botSid || chat.startsWith(`${botSid}/`) || (bot.platform && bot.selfId && chat.startsWith(`${bot.platform}:${bot.selfId}/`))) {
        sid = botSid
        break
      }
    }
    if (!sid) sid = id(bots[0]?.sid) || 'default'
    return deps.getStore(sid)
  }

  register({
    name: 'qq_channel_status',
    description: '查看腾讯频道插件状态：CLI 是否可用、登录是否有效、已保存发帖位置数量和主位置。只读工具。',
    parameters: Schema.object({}),
    readonly: true,
    policy: 'allow',
    async execute(_args, toolCtx) {
      const [version, auth] = await Promise.all([
        deps.cli.versionInfo().catch((error) => ({ version: '', error: error.message })),
        deps.cli.loginStatus().catch((error) => ({ authorized: false, error: error.message })),
      ])
      const store = await storeFor(toolCtx)
      const target = primaryTarget(store)
      const content = [
        `CLI：${version.version ? `v${version.version}` : version.error || '不可用'}`,
        `登录：${auth.authorized ? '有效' : `无效${auth.error ? `（${auth.error}）` : ''}`}`,
        `已保存发帖位置：${(store.state.targets || []).length} 个`,
        target?.guildId ? `主位置：${target.guildName || target.guildId} / ${target.channelName || target.channelId || '自动版块'}` : '主位置：未绑定',
      ].join('\n')
      return toolOk(content, {
        cli: version,
        authAuthorized: Boolean(auth.authorized),
        targets: store.state.targets || [],
        currentTarget: store.state.currentTarget || 0,
      })
    },
  })

  register({
    name: 'qq_channel_list_guilds',
    description: '列出腾讯频道列表：当前 CLI 账号加入/创建的频道，加上本插件手动添加过的频道。只读工具。',
    parameters: Schema.object({}),
    readonly: true,
    policy: 'allow',
    async execute(_args, toolCtx) {
      const store = await storeFor(toolCtx)
      let account = []
      let warning = ''
      try {
        account = await deps.cli.myGuilds()
      } catch (error) {
        warning = `\n读取账号频道失败：${error.message}`
      }
      const guilds = mergeGuilds(store.state.manualGuilds || [], account)
      return toolOk(`${formatGuildLines(guilds)}${warning}`, { items: guilds })
    },
  })

  register({
    name: 'qq_channel_search_guilds',
    description: '按名称关键词搜索公开腾讯频道，返回频道名称、频道 ID、成员数和分享链接。搜索后可把 guildId 传给 qq_channel_list_channels 查看版块或 qq_channel_bind 绑定发帖位置。只读工具。',
    parameters: Schema.object({
      keyword: Schema.string().required().description('要搜索的频道名称关键词'),
      nextPageToken: Schema.string().default('').description('可选：上一页返回的翻页令牌'),
    }),
    readonly: true,
    policy: 'allow',
    async execute({ keyword, nextPageToken = '' }) {
      const raw = await deps.cli.searchGuilds(id(keyword), { nextPageToken: id(nextPageToken) })
      const list = raw?.channels || raw?.guilds || raw?.list || raw?.items || (Array.isArray(raw) ? raw : [])
      const items = (Array.isArray(list) ? list : []).map((item) => normalizeGuild(item)).filter((item) => item.id)
      const token = id(raw?.next_page_token || raw?.nextPageToken || '')
      const content = items.length
        ? `${formatGuildLines(items)}${token ? '\n如需更多结果，可把 nextPageToken 原样传回。' : ''}`
        : '没有搜索到相关频道。'
      return toolOk(content, {
        items,
        hasMore: Boolean(raw?.has_more ?? raw?.hasMore ?? token),
        nextPageToken: token,
      })
    },
  })

  register({
    name: 'qq_channel_guild_info',
    description: '根据数字频道 ID 查询腾讯频道资料（名称、成员数、频道号、简介等）。只读工具。',
    parameters: Schema.object({
      guildId: Schema.string().required().description('数字频道 ID，例如 123456789'),
    }),
    readonly: true,
    policy: 'allow',
    async execute({ guildId }) {
      const raw = await deps.cli.guildInfo(id(guildId))
      const info = raw?.guild || raw?.guild_info || raw?.guildInfo || raw || {}
      const guild = normalizeGuild({ ...info, guild_id: pick(info, ['guild_id', 'guildId', 'id']) || id(guildId) })
      const content = [
        `频道：${guild.name || guild.id}`,
        `ID：${guild.id}`,
        guild.guildNumber ? `频道号：${guild.guildNumber}` : '',
        guild.memberCount ? `成员数：${guild.memberCount}` : '',
        guild.shareUrl ? `分享链接：${guild.shareUrl}` : '',
        info.profile ? `简介：${truncate(info.profile, 200)}` : '',
      ].filter(Boolean).join('\n')
      return toolOk(content, { guild, raw: info })
    },
  })

  register({
    name: 'qq_channel_list_channels',
    description: '查看指定腾讯频道下的版块列表，返回每个版块的名称和 channelId。只读工具。',
    parameters: Schema.object({
      guildId: Schema.string().required().description('腾讯频道 ID'),
    }),
    readonly: true,
    policy: 'allow',
    async execute({ guildId }) {
      const channels = await deps.cli.channels(id(guildId))
      const items = channels.map((item) => ({
        id: id(pick(item, ['channel_id', 'channelId', 'id'])),
        name: String(pick(item, ['name', 'channel_name', 'channelName'], '')),
        type: pick(item, ['type', 'channel_type', 'channelType'], ''),
      })).filter((item) => item.id)
      return toolOk(formatChannelList(items), { items })
    },
  })

  register({
    name: 'qq_channel_list_targets',
    description: '查看腾讯频道插件里已保存的发帖位置以及当前主位置。只读工具。',
    parameters: Schema.object({}),
    readonly: true,
    policy: 'allow',
    async execute(_args, toolCtx) {
      const store = await storeFor(toolCtx)
      const targets = store.state.targets || []
      const current = Number(store.state.currentTarget || 0)
      const content = targets.length
        ? targets.map((item, index) => `${index === current ? '⭐ ' : ''}${index + 1}. ${item.guildName || item.guildId} / ${item.channelName || item.channelId || '自动'}\n   频道：${item.guildId}；版块：${item.channelId || '未指定'}`).join('\n')
        : '还没有绑定发帖位置。'
      return toolOk(content, { targets, currentTarget: current })
    },
  })

  register({
    name: 'qq_channel_bind',
    description: '把一个腾讯频道和版块保存为主发帖位置（覆盖原位置）。这是写操作，需要主人批准；使用前先用 qq_channel_list_channels 确认 channelId。',
    parameters: Schema.object({
      guildId: Schema.string().required().description('腾讯频道 ID'),
      channelId: Schema.string().default('').description('可选：版块 ID；留空自动选择全部/帖子广场'),
    }),
    readonly: false,
    policy: 'ask',
    async execute({ guildId, channelId = '' }, toolCtx) {
      const store = await storeFor(toolCtx)
      const gid = id(guildId)
      let cid = id(channelId)
      let guildName = ''
      let channelName = ''
      try {
        const info = await deps.cli.guildInfo(gid)
        const guild = info?.guild || info?.guild_info || info?.guildInfo || info || {}
        guildName = String(pick(guild, ['name', 'guild_name', 'guildName'], ''))
      } catch {
        // 频道资料失败不阻止绑定，后续版块读取会返回更具体的错误。
      }
      if (cid) {
        const channels = await deps.cli.channels(gid)
        const found = channels.find((item) => id(pick(item, ['channel_id', 'channelId', 'id'])) === cid)
        channelName = String(pick(found, ['name', 'channel_name', 'channelName'], ''))
      } else {
        const feed = await resolveFeedChannel(deps.cli, gid)
        if (feed) {
          cid = feed.id
          channelName = feed.name
        }
      }
      const target = { guildId: gid, channelId: cid, guildName, channelName }
      store.state.targets = [target]
      store.state.currentTarget = 0
      store.addRecord('AI 绑定主位置', `${guildName || gid} / ${channelName || cid || '自动'}`)
      await store.save()
      deps.clearCache('channels')
      return toolOk(`已绑定主发帖位置：${guildName || gid} / ${channelName || cid || '自动选择'}`, { target })
    },
  })

  register({
    name: 'qq_channel_add_target',
    description: '追加一个新的腾讯频道发帖位置，不覆盖原主位置（如果已存在相同频道+版块则不会重复添加）。这是写操作，需要主人批准。',
    parameters: Schema.object({
      guildId: Schema.string().required().description('腾讯频道 ID'),
      channelId: Schema.string().required().description('版块 ID'),
    }),
    readonly: false,
    policy: 'ask',
    async execute({ guildId, channelId }, toolCtx) {
      const store = await storeFor(toolCtx)
      const gid = id(guildId)
      const cid = id(channelId)
      if (!gid || !cid) throw new Error('guildId 和 channelId 都不能为空。')
      let guildName = ''
      let channelName = ''
      try {
        const info = await deps.cli.guildInfo(gid)
        const guild = info?.guild || info?.guild_info || info?.guildInfo || info || {}
        guildName = String(pick(guild, ['name', 'guild_name', 'guildName'], ''))
      } catch {
        // 忽略资料查询失败，仍继续保存目标并让后续接口验证。
      }
      const channels = await deps.cli.channels(gid)
      channelName = String(pick(channels.find((item) => id(pick(item, ['channel_id', 'channelId', 'id'])) === cid), ['name', 'channel_name', 'channelName'], ''))
      const targets = store.state.targets || []
      if (!targets.some((item) => item.guildId === gid && item.channelId === cid)) {
        targets.push({ guildId: gid, channelId: cid, guildName, channelName })
        store.state.targets = targets
        store.addRecord('AI 添加位置', `${guildName || gid} / ${channelName || cid}`)
        await store.save()
      }
      return toolOk(`已添加发帖位置：${guildName || gid} / ${channelName || cid}`, { targets: store.state.targets })
    },
  })

  register({
    name: 'qq_channel_list_feeds',
    description: '读取腾讯频道的近期帖子列表，返回帖子 ID、标题/摘要、作者、时间、评论数和点赞数。只读工具。',
    parameters: Schema.object({
      guildId: Schema.string().default('').description('可选：频道 ID；留空使用当前主位置'),
      channelId: Schema.string().default('').description('可选：版块 ID'),
      targetIndex: Schema.natural().default(0).description('可选：使用已保存位置序号，从 0 开始；仅在未传 guildId 时生效'),
      count: Schema.natural().min(1).max(30).default(10).description('读取条数，1-30'),
    }),
    readonly: true,
    policy: 'allow',
    async execute({ guildId = '', channelId = '', targetIndex = 0, count = 10 }, toolCtx) {
      const store = await storeFor(toolCtx)
      const target = await resolveTarget(deps.cli, store, { guildId: id(guildId), channelId: id(channelId), targetIndex: Number(targetIndex) || 0 })
      const result = await deps.cli.feeds({ guildId: target.guildId, channelId: target.channelId, count: Math.max(1, Math.min(30, Number(count) || 10)) })
      const feeds = result.items.map(normalizeFeed).filter((item) => item.id)
      const content = feeds.length
        ? feeds.map((feed, index) => formatFeedLine(feed, index)).join('\n')
        : '该位置没有读取到帖子。'
      return toolOk(content, { target, items: feeds, hasMore: result.hasMore })
    },
  })

  register({
    name: 'qq_channel_publish_feed',
    description: '向腾讯频道发布一条帖子。未传 guildId 时使用当前主发帖位置；content 必填，title 存在时按带标题长贴发布。这是写操作，需要主人批准。',
    parameters: Schema.object({
      guildId: Schema.string().default('').description('可选：频道 ID；留空使用当前主位置'),
      channelId: Schema.string().default('').description('可选：版块 ID'),
      title: Schema.string().default('').description('可选：帖子标题；留空发布短贴'),
      content: Schema.string().required().description('帖子正文'),
      markdown: Schema.boolean().default(false).description('正文是否按 Markdown 发布'),
    }),
    readonly: false,
    policy: 'ask',
    async execute({ guildId = '', channelId = '', title = '', content, markdown = false }, toolCtx) {
      const text = id(content)
      if (!text) throw new Error('帖子正文不能为空。')
      const store = await storeFor(toolCtx)
      const target = await resolveTarget(deps.cli, store, { guildId: id(guildId), channelId: id(channelId) })
      const data = await deps.cli.publishFeed({
        guildId: target.guildId,
        channelId: target.channelId,
        title: id(title),
        content: text,
        markdown: Boolean(id(title) || markdown),
      })
      const feedId = String(pick(data, ['feed_id', 'feedId', 'id'], ''))
      const url = extractShareUrl(data)
      store.addRecord('AI 发帖', `${target.guildName || target.guildId} / ${target.channelName || target.channelId}：${truncate(id(title) || text, 120)}`)
      await store.save()
      return toolOk(`✅ 已发布帖子。${feedId ? `\n帖子 ID：${feedId}` : ''}${url ? `\n链接：${url}` : ''}`, { target, feedId, shareUrl: url, raw: data })
    },
  })

  register({
    name: 'qq_channel_comment_feed',
    description: '评论指定腾讯频道帖子。需要帖子 feedId 和评论内容。这是写操作，需要主人批准。',
    parameters: Schema.object({
      feedId: Schema.string().required().description('要评论的帖子 ID'),
      content: Schema.string().required().description('评论内容'),
      guildId: Schema.string().default('').description('可选：频道 ID；留空使用当前主位置'),
      channelId: Schema.string().default('').description('可选：版块 ID'),
    }),
    readonly: false,
    policy: 'ask',
    async execute({ feedId, content, guildId = '', channelId = '' }, toolCtx) {
      const fid = id(feedId)
      const text = id(content)
      if (!fid || !text) throw new Error('feedId 和 content 都不能为空。')
      const store = await storeFor(toolCtx)
      const target = await resolveTarget(deps.cli, store, { guildId: id(guildId), channelId: id(channelId) })
      let createTime = ''
      try {
        const detail = await deps.cli.feedDetail(fid, { guildId: target.guildId, channelId: target.channelId })
        createTime = normalizeFeed(detail).createTime
      } catch {
        // 某些帖子评论不依赖 createTime，失败时继续尝试。
      }
      await deps.cli.commentFeed({ feedId: fid, createTime, content: text, guildId: target.guildId, channelId: target.channelId })
      store.addRecord('AI 评论', `帖子 ${fid}：${truncate(text, 120)}`)
      await store.save()
      return toolOk(`✅ 已评论帖子 ${fid}。`, { feedId: fid })
    },
  })

  register({
    name: 'qq_channel_like_feed',
    description: '给指定腾讯频道帖子点赞；传 unlike=true 则取消点赞。这是写操作，需要主人批准。',
    parameters: Schema.object({
      feedId: Schema.string().required().description('帖子 ID'),
      unlike: Schema.boolean().default(false).description('true 表示取消点赞'),
      guildId: Schema.string().default('').description('可选：频道 ID；留空使用当前主位置'),
      channelId: Schema.string().default('').description('可选：版块 ID'),
    }),
    readonly: false,
    policy: 'ask',
    async execute({ feedId, unlike = false, guildId = '', channelId = '' }, toolCtx) {
      const fid = id(feedId)
      if (!fid) throw new Error('feedId 不能为空。')
      const store = await storeFor(toolCtx)
      const target = await resolveTarget(deps.cli, store, { guildId: id(guildId), channelId: id(channelId) })
      await deps.cli.likeFeed(fid, unlike ? 3 : 1, { guildId: target.guildId, channelId: target.channelId })
      return toolOk(unlike ? `✅ 已取消点赞帖子 ${fid}。` : `✅ 已给帖子 ${fid} 点赞。`, { feedId: fid, unlike: Boolean(unlike) })
    },
  })

  register({
    name: 'qq_channel_delete_feed',
    description: '删除指定腾讯频道帖子。必须显式传 confirm=true，且这是需要主人批准的高风险写操作。',
    parameters: Schema.object({
      feedId: Schema.string().required().description('要删除的帖子 ID'),
      confirm: Schema.boolean().required().description('必须传 true 明确确认删除'),
      guildId: Schema.string().default('').description('可选：频道 ID；留空使用当前主位置'),
      channelId: Schema.string().default('').description('可选：版块 ID'),
    }),
    readonly: false,
    policy: 'ask',
    async execute({ feedId, confirm, guildId = '', channelId = '' }, toolCtx) {
      const fid = id(feedId)
      if (confirm !== true) throw new Error('删除帖子必须传 confirm=true 明确确认。')
      const store = await storeFor(toolCtx)
      const target = await resolveTarget(deps.cli, store, { guildId: id(guildId), channelId: id(channelId) })
      let createTime = ''
      try {
        const detail = await deps.cli.feedDetail(fid, { guildId: target.guildId, channelId: target.channelId })
        createTime = normalizeFeed(detail).createTime
      } catch {
        // 删除接口在部分情况下不强依赖 createTime。
      }
      await deps.cli.deleteFeed({ feedId: fid, guildId: target.guildId, channelId: target.channelId, createTime })
      store.addRecord('AI 删帖', `帖子 ${fid}`)
      await store.save()
      return toolOk(`✅ 已删除帖子 ${fid}。`, { feedId: fid })
    },
  })

  register({
    name: 'qq_channel_list_members',
    description: '查看或搜索腾讯频道成员。传 keyword 时按昵称搜索，否则读取成员列表。只读工具。',
    parameters: Schema.object({
      guildId: Schema.string().default('').description('可选：频道 ID；留空使用当前主位置'),
      keyword: Schema.string().default('').description('可选：成员昵称关键词'),
      limit: Schema.natural().min(1).max(50).default(20).description('最多返回条数，1-50'),
    }),
    readonly: true,
    policy: 'allow',
    async execute({ guildId = '', keyword = '', limit = 20 }, toolCtx) {
      const store = await storeFor(toolCtx)
      const target = await resolveTarget(deps.cli, store, { guildId: id(guildId) })
      const list = await (id(keyword) ? deps.cli.searchMembers(target.guildId, id(keyword)) : deps.cli.listMembers(target.guildId))
      const members = list.map(normalizeMember).filter((item) => item.tinyId || item.nickname).slice(0, Math.max(1, Math.min(50, Number(limit) || 20)))
      const content = members.length
        ? members.map((member, index) => `${index + 1}. ${member.nickname || '(无昵称)'}${member.role ? ` · ${member.role}` : ''}\n   ID：${member.tinyId || member.userId || '未知'}`).join('\n')
        : '没有找到频道成员。'
      return toolOk(content, { guildId: target.guildId, items: members })
    },
  })

  register({
    name: 'qq_channel_member_action',
    description: '对腾讯频道成员执行管理操作：mute 禁言、unmute 解禁、kick 踢人。需要频道内成员昵称或用户 ID；kick 必须传 confirm=true。这是写操作，需要主人批准。',
    parameters: Schema.object({
      action: Schema.string().required().pattern(/^(mute|unmute|kick)$/).description('操作：mute、unmute 或 kick'),
      member: Schema.string().required().description('成员昵称或频道用户 ID（10 位以上数字）'),
      guildId: Schema.string().default('').description('可选：频道 ID；留空使用当前主位置'),
      durationSeconds: Schema.natural().min(60).max(2592000).default(600).description('禁言时长（秒），默认 600；仅 mute 使用'),
      confirm: Schema.boolean().default(false).description('踢人时必须传 true 明确确认'),
    }),
    readonly: false,
    policy: 'ask',
    async execute({ action, member, guildId = '', durationSeconds = 600, confirm = false }, toolCtx) {
      const act = id(action)
      if (!['mute', 'unmute', 'kick'].includes(act)) throw new Error('action 只能是 mute、unmute 或 kick。')
      if (act === 'kick' && confirm !== true) throw new Error('踢人必须传 confirm=true 明确确认。')
      const store = await storeFor(toolCtx)
      const target = await resolveTarget(deps.cli, store, { guildId: id(guildId) })
      const tinyId = await resolveMember(deps.cli, target.guildId, member)
      if (act === 'mute') await deps.cli.muteMember({ guildId: target.guildId, tinyId, seconds: Number(durationSeconds) || 600 })
      else if (act === 'unmute') await deps.cli.muteMember({ guildId: target.guildId, tinyId, seconds: 0 })
      else await deps.cli.kickMember({ guildId: target.guildId, tinyId })
      store.addRecord(`AI ${act} 成员`, `频道 ${target.guildId} 成员 ${tinyId}`)
      await store.save()
      const label = { mute: '禁言', unmute: '解禁', kick: '移出' }[act]
      return toolOk(`✅ 已${label}成员 ${tinyId}。`, { guildId: target.guildId, tinyId, action: act })
    },
  })

  ctx.logger?.info?.(`[qq-channel] 已注册 ${registeredNames.length} 个 LLM 工具：${registeredNames.join(', ')}`)
  return registeredNames
}