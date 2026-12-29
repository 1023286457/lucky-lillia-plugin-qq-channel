import path from 'node:path'
import fs from 'node:fs/promises'
import { Schema, h } from '@luckylillia-dev/plugin-sdk'
import { TencentChannelCli, ChannelCliError, resolveCliPath, hasStoredToken } from './cli.js'
import { ChannelStore } from './store.js'
import { registerChannelWebApi } from './web-api.js'
import { registerChannelTools } from './ai-tools.js'
import {
  asList,
  extractShareUrl,
  formatFeedLine,
  formatTime,
  normalizeFeed,
  normalizeMember,
  parseDuration,
  parseMemberTarget,
  pick,
  splitPost,
  stripMarkup,
  truncate,
} from './format.js'

export const name = 'llbot-qq-channel'
export const inject = ['bots', 'commands']

export const Config = Schema.object({
  cliPath: Schema.string()
    .default('')
    .description('tencent-channel-cli 可执行文件路径；留空时自动从 PATH、npm 全局目录和常见安装目录查找。'),
  authMode: Schema.string()
    .default('auto')
    .pattern(/^(auto|token|qrcode)$/)
    .description('鉴权方式：auto=有 Token 时优先 Token，否则使用扫码/本机凭据；token=始终使用 Token；qrcode=忽略 Token，使用扫码登录凭据。'),
  channelToken: Schema.string()
    .role('secret')
    .default('')
    .description('腾讯频道 AI Connect Token（对应 CLI 的 QQ_AI_CONNECT_TOKEN）。填写后优先使用 Token；留空时使用 CLI 扫码登录保存在本机的凭据。'),
  defaultGuildId: Schema.string().default('').description('默认腾讯频道 ID。也可以用「频道绑定」设置。'),
  defaultChannelId: Schema.string().default('').description('默认发帖版块 ID。留空时绑定频道后自动选择可发帖版块。'),
  targets: Schema.array(Schema.object({
    guildId: Schema.string().default('').description('频道 ID'),
    channelId: Schema.string().default('').description('版块/子频道 ID'),
    guildName: Schema.string().default('').description('频道名称（仅用于展示）'),
    channelName: Schema.string().default('').description('版块名称（仅用于展示）'),
  })).role('table').default([]).description('多发帖位置；第一个为主位置。'),
  extraAdmins: Schema.array(Schema.string()).role('table').default([])
    .description('可选：在 LLBot 已判定为管理员后追加校验的 QQ 号、openid、频道 ID 或会话标识，一行一个；不会绕过 LLBot 的管理员权限检查。'),
  commandWhitelist: Schema.array(Schema.string()).role('table').default([])
    .description('可用会话白名单：群 ID、频道 ID、QQ 官方会话标识等，一行一个；留空表示不限制。'),
  cacheTtlSeconds: Schema.natural().min(30).default(600).description('频道和版块列表缓存秒数，最低 30 秒。'),
  timeoutSeconds: Schema.natural().min(15).default(90).description('单次 CLI 调用超时秒数。'),
})

const COMMAND_HELP = [
  '📣 腾讯频道 v0.1.2',
  '',
  '【登录与状态】',
  '频道登录 [重新]｜频道登录完成｜频道状态',
  '',
  '【频道与发帖位置】',
  '频道列表 [频道ID]｜频道绑定 频道ID [版块ID]｜频道位置｜频道添加位置 频道ID 版块ID｜频道移除位置 序号或频道ID',
  '',
  '【帖子与互动】',
  '频道发帖 标题|正文（无竖线则为短贴）',
  '频道帖子 [页码]｜频道下一页｜频道详情 帖子ID',
  '频道评论 帖子ID 评论内容｜频道点赞 帖子ID｜频道取消赞 帖子ID｜频道删帖 帖子ID 确认',
  '',
  '【成员管理】',
  '频道成员 [频道ID] [关键词]',
  '频道禁言 @成员或ID [时长]，例如 10分、2小时、1天',
  '频道解禁 @成员或ID｜频道踢人 @成员或ID 确认',
  '',
  '【记录】',
  '频道记录 [条数]',
  '',
  '说明：查询类指令对所有人开放；登录/扫码、发帖、评论、点赞、删帖、成员管理和发帖位置修改均仅管理员可用（LLBot 主人或群/频道管理员，受 LLBot 指令权限体系约束）。发帖只发送到当前主位置，不会遍历全部位置。删帖、踢人需带“确认”。独立 WebUI 可管理扫码/Token、手动添加/搜索频道、频道位置和操作记录；已注册供 AI 调用的 LLM 工具；AI 写作、定时任务、图片上传和批量互动尚未迁移。',
].join('\n')

const COMMAND_DESCRIPTIONS = {
  频道登录: '扫码授权或切换频道登录状态',
  频道登录完成: '完成扫码后的登录轮询',
  频道状态: '查看 CLI、鉴权、发帖位置和记录数量',
  频道列表: '列出已加入频道或指定频道的版块',
  频道绑定: '绑定默认频道和发帖版块',
  频道位置: '查看当前全部发帖位置',
  频道添加位置: '追加一个发帖位置',
  频道移除位置: '移除一个发帖位置',
  频道发帖: '发布短贴或带标题的长贴',
  频道帖子: '查看频道帖子列表',
  频道下一页: '查看下一页帖子',
  频道详情: '查看指定帖子详情',
  频道评论: '评论指定帖子',
  频道点赞: '给帖子点赞',
  频道取消赞: '取消帖子点赞',
  频道删帖: '删除指定帖子，需要确认',
  频道成员: '搜索或列出频道成员',
  频道禁言: '禁言频道成员',
  频道解禁: '解除频道成员禁言',
  频道踢人: '移出频道成员，需要确认',
  频道记录: '查看近期操作记录',
  频道帮助: '显示腾讯频道帮助',
}

const COMMAND_ALIASES = {
  频道帮助: ['频道菜单'],
}

const commandPrefixes = new Set(Object.keys(COMMAND_DESCRIPTIONS))

function textOf(session) {
  let text = stripMarkup(session?.stripped?.content ?? '')
  const prefixes = [...commandPrefixes].sort((a, b) => b.length - a.length)
  for (const prefix of prefixes) {
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const next = text.replace(new RegExp(`^\\s*(?:/|${escaped})(?:\\s+|$)`, 'i'), '')
    if (next !== text) {
      text = next
      break
    }
  }
  return text.trim()
}

function normalizeId(value) {
  return String(value ?? '').trim()
}

function qqGuildParts(id) {
  const raw = normalizeId(id)
  if (!raw.startsWith('qqguild:')) return { guildId: raw, channelId: '' }
  const body = raw.slice('qqguild:'.length)
  const [guildId, channelId] = body.split('_')
  return { guildId: guildId || '', channelId: channelId || '' }
}

function uniqueStrings(values) {
  return [...new Set(values.map(normalizeId).filter(Boolean))]
}

function isPlatformAdmin(session) {
  const event = session?.event || {}
  const member = event.member || event.author?.member || event.sender?.member || event.user?.member || {}
  const roles = member.roles || event.roles || event.role_list
  const roleText = Array.isArray(roles)
    ? roles.map((role) => (typeof role === 'string' ? role : pick(role, ['name', 'role_name', 'id', 'roleId'], ''))).join(' ')
    : String(roles ?? '')
  return Boolean(
    event.is_admin === true ||
    event.isAdmin === true ||
    member.is_admin === true ||
    member.isAdmin === true ||
    /(^|[^a-z0-9])(owner|admin|administrator|super_admin|管理员|群主|频道主)([^a-z0-9]|$)/i.test(roleText),
  )
}

function extractAtName(session, fallback) {
  const at = (session?.elements || []).find((element) => element?.type === 'at')
  return normalizeId(at?.attrs?.name || at?.attrs?.nick || fallback)
}

function parseFeedPage(text, currentPage) {
  const first = text.split(/\s+/)[0] || ''
  if (/^\d+$/.test(first)) return { page: Math.max(1, Number(first)), explicit: true }
  return { page: currentPage || 1, explicit: false }
}

function memberTargetText(text) {
  const cleaned = text.replace(/\b确认\b/g, ' ').replace(/\s+/g, ' ').trim()
  const firstSpace = cleaned.indexOf(' ')
  if (firstSpace < 0) return { target: cleaned, rest: '', needsConfirm: /确认/.test(text) }
  return {
    target: cleaned.slice(0, firstSpace).trim(),
    rest: cleaned.slice(firstSpace + 1).trim(),
    needsConfirm: /确认/.test(text),
  }
}

function friendlyError(error) {
  if (error instanceof ChannelCliError) return error.message
  if (error?.code === 'TIMEOUT') return '频道 CLI 执行超时，请稍后重试；如果是写操作，请先确认是否已经生效，避免重复发布。'
  return error?.message ? `操作失败：${error.message}` : '操作失败，请查看插件日志。'
}

export async function apply(ctx, config = {}) {
  const storageDir = await ctx.storage.dir()
  const hostDir = await ctx.storage.dir('host')
  const stores = new Map()
  const cache = new Map()
  const cli = new TencentChannelCli({
    cliPath: config.cliPath,
    token: config.authMode === 'qrcode' ? '' : config.channelToken,
    timeoutMs: Number(config.timeoutSeconds || 90) * 1000,
  })
  const authMode = String(config.authMode || 'auto')

  function applyAuthMode() {
    cli.token = authMode === 'qrcode' ? '' : String(config.channelToken || '')
  }
  applyAuthMode()

  ctx.logger?.info?.(`腾讯频道插件已加载；CLI：${cli.available ? cli.path : '未找到'}；鉴权方式：${authMode}；Token：${config.channelToken ? '已配置' : hasStoredToken() ? '本机凭据' : '未配置'}`)

  async function getStore(sid, botLike) {
    const key = normalizeId(sid) || 'default'
    if (stores.has(key)) return stores.get(key)
    const botDir = await ctx.storage.dir('bot', botLike || key)
    const file = path.join(botDir, 'qq-channel-data.json')
    const store = await ChannelStore.create(file)
    const migrated = []
    for (const item of config.targets || []) {
      const guildId = normalizeId(item?.guildId)
      const channelId = normalizeId(item?.channelId)
      if (guildId && !migrated.some((x) => x.guildId === guildId && x.channelId === channelId)) {
        migrated.push({
          guildId,
          channelId,
          guildName: normalizeId(item?.guildName),
          channelName: normalizeId(item?.channelName),
        })
      }
    }
    if (!migrated.length && config.defaultGuildId) {
      migrated.push({
        guildId: normalizeId(config.defaultGuildId),
        channelId: normalizeId(config.defaultChannelId),
        guildName: '',
        channelName: '',
      })
    }
    if (migrated.length && !store.state.targets.length) {
      store.state.targets = migrated
      await store.save()
    }
    stores.set(key, store)
    return store
  }

  async function storeFor(session) {
    const sid = normalizeId(session?.bot?.sid) || `${session?.platform || 'unknown'}:${session?.selfId || 'unknown'}`
    return getStore(sid, session.bot)
  }

  function cacheKey(prefix, value) {
    return `${prefix}:${String(value || '')}`
  }

  async function cached(key, ttlSeconds, loader) {
    const now = Date.now()
    const hit = cache.get(key)
    if (hit && now - hit.time < ttlSeconds * 1000) return hit.value
    const value = await loader()
    cache.set(key, { time: now, value })
    return value
  }

  function clearCache(prefix) {
    for (const key of cache.keys()) {
      if (key.startsWith(prefix)) cache.delete(key)
    }
  }

  const registerWebApi = (webCtx) => registerChannelWebApi(webCtx, {
    cli,
    config,
    getStore,
    hostDir,
    cache,
    clearCache,
    normalizeId,
    pick,
    cached,
  })

  function botEntries() {
    const bots = ctx.bots
    if (!bots) return []
    try {
      if (typeof bots.values === 'function') return [...bots.values()]
      if (typeof bots[Symbol.iterator] === 'function') return [...bots]
    } catch {
      // 账号服务尚未就绪时按空列表处理。
    }
    return []
  }

  const registerAiTools = (toolCtx) => {
    registerChannelTools(toolCtx, {
      cli,
      config,
      getStore,
      botEntries,
      clearCache,
    })
  }

  if (typeof ctx.inject === 'function') {
    ctx.inject(['webuiServer'], registerWebApi)
    ctx.inject(['tools'], registerAiTools)
  } else {
    registerWebApi(ctx)
  }

  function sessionCandidates(session) {
    const rawGuild = normalizeId(session?.guildId)
    const rawChannel = normalizeId(session?.channelId)
    const guildParts = qqGuildParts(rawGuild)
    const channelParts = qqGuildParts(rawChannel)
    const event = session?.event || {}
    const values = [
      session?.userId,
      rawGuild,
      rawChannel,
      guildParts.guildId,
      guildParts.channelId,
      channelParts.guildId,
      channelParts.channelId,
      session?.bot?.sid,
      session?.platform,
      session?.selfId,
      `${session?.platform}:${session?.userId}`,
      event?.unified_msg_origin,
      event?.unifiedMsgOrigin,
      event?.umo,
      event?.group_id,
      event?.group_openid,
      event?.guild_id,
      event?.channel_id,
    ]
    return uniqueStrings(values)
  }

  function sessionAllowed(session) {
    const whitelist = (config.commandWhitelist || []).map(normalizeId).filter(Boolean)
    if (!whitelist.length) return true
    const candidates = new Set(sessionCandidates(session).map((x) => x.toLowerCase()))
    return whitelist.some((item) => candidates.has(item.toLowerCase()))
  }

  function extraAdminIds() {
    const list = Array.isArray(config.extraAdmins) ? config.extraAdmins : String(config.extraAdmins || '').split(/[\s,，;；]+/)
    return uniqueStrings(list)
  }

  function isAdmin(session) {
    if (ctx.commands?.isOwner?.(session)) return true
    if (isPlatformAdmin(session)) return true
    const userIds = new Set([
      normalizeId(session?.userId),
      normalizeId(session?.event?.user?.id),
      normalizeId(session?.event?.author?.id),
      normalizeId(session?.event?.sender?.id),
    ].map((x) => x.toLowerCase()).filter(Boolean))
    return extraAdminIds().some((id) => userIds.has(id.toLowerCase()))
  }

  function permissionDenied(session, level) {
    const admin = isAdmin(session)
    if (level === 'danger' || level === 'write') {
      if (admin) return ''
      return '登录/扫码、发帖、评论、点赞、删帖、成员管理和修改发帖位置仅管理员可用（LLBot 主人或群/频道管理员）。'
    }
    return ''
  }

  function currentGuildTarget(session, store) {
    const saved = primaryTarget(store)
    if (saved.guildId) return saved
    const guild = qqGuildParts(session?.guildId)
    const channel = qqGuildParts(session?.channelId)
    if (guild.guildId) {
      return {
        guildId: guild.guildId,
        channelId: channel.channelId || guild.channelId || '',
        guildName: '',
        channelName: '',
        temporary: true,
      }
    }
    return { guildId: '', channelId: '', guildName: '', channelName: '' }
  }

  function primaryTarget(store) {
    const targets = Array.isArray(store.state.targets) ? store.state.targets : []
    const index = Math.max(0, Math.min(Number(store.state.currentTarget || 0), Math.max(0, targets.length - 1)))
    return targets[index] || targets[0] || { guildId: '', channelId: '', guildName: '', channelName: '' }
  }

  function targetKey(target) {
    return `${target.guildId}:${target.channelId}`
  }

  async function resolveFeedChannel(guildId) {
    const channels = await cached(cacheKey('channels', guildId), config.cacheTtlSeconds || 600, () => cli.channels(guildId))
    const named = channels.map((item) => ({
      id: normalizeId(pick(item, ['channel_id', 'channelId', 'id'])),
      name: String(pick(item, ['name', 'channel_name', 'channelName'], '')),
      type: pick(item, ['type', 'channel_type', 'channelType'], ''),
      raw: item,
    })).filter((item) => item.id)
    return named.find((item) => /全部|帖子|广场|feed|forum/i.test(item.name))
      || named.find((item) => String(item.type) === '1' || /forum|feed/i.test(String(item.type)))
      || named[0]
      || null
  }

  async function ensureFeedTime(feedId, target, cachedFeed) {
    if (cachedFeed?.createTime) return cachedFeed.createTime
    const detail = await cli.feedDetail(feedId, { guildId: target.guildId, channelId: target.channelId })
    return normalizeFeed(detail).createTime
  }

  async function resolveTinyId(session, guildId, member) {
    const raw = normalizeId(member?.value)
    if (/^\d{10,}$/.test(raw)) return { tinyId: raw, name: member.name || raw }

    const keyword = normalizeId(member?.name || raw)
    if (!keyword) throw new Error('请提供成员昵称、@成员，或 10 位以上的频道用户 ID。')

    const members = await cli.searchMembers(guildId, keyword)
    const normalized = members.map(normalizeMember).filter((item) => item.tinyId)
    const lower = keyword.toLowerCase()
    const exact = normalized.filter((item) => (
      item.tinyId === raw ||
      (item.nickname && item.nickname.trim().toLowerCase() === lower)
    ))
    const unique = [...new Map(exact.map((item) => [item.tinyId, item])).values()]
    if (unique.length === 1) return { tinyId: unique[0].tinyId, name: unique[0].nickname || keyword }
    if (unique.length > 1) {
      const choices = unique.slice(0, 5).map((item) => `${item.nickname || '未命名'}（${item.tinyId}）`).join('、')
      throw new Error(`找到多个完全匹配“${keyword}”的成员：${choices}。请直接提供频道用户 ID，避免误操作。`)
    }
    const candidates = normalized
      .filter((item) => item.nickname && item.nickname.toLowerCase().includes(lower))
      .slice(0, 5)
      .map((item) => `${item.nickname}（${item.tinyId}）`)
    const hint = candidates.length ? `相近成员：${candidates.join('、')}。` : ''
    throw new Error(`没有精确匹配到成员“${keyword}”。${hint}请提供完整昵称或 10 位以上的频道用户 ID；插件不会自动选择模糊匹配结果。`)
  }

  function formatGuilds(guilds) {
    if (!guilds.length) return '没有读取到已加入或创建的频道。请确认 CLI 已登录，或在配置中填写 Token。'
    return `已读取 ${guilds.length} 个频道：\n${guilds.slice(0, 20).map((item, index) => {
      const id = normalizeId(pick(item, ['guild_id', 'guildId', 'id']))
      const name = String(pick(item, ['name', 'guild_name', 'guildName'], id))
      return `${index + 1}. ${name}\n   ID：${id}`
    }).join('\n')}${guilds.length > 20 ? '\n（仅显示前 20 个）' : ''}`
  }

  function formatChannels(channels) {
    if (!channels.length) return '该频道下没有读取到版块。'
    return `版块列表：\n${channels.slice(0, 30).map((item, index) => {
      const id = normalizeId(pick(item, ['channel_id', 'channelId', 'id']))
      const name = String(pick(item, ['name', 'channel_name', 'channelName'], id))
      return `${index + 1}. ${name}\n   ID：${id}`
    }).join('\n')}${channels.length > 30 ? '\n（仅显示前 30 个）' : ''}`
  }

  function formatTargets(targets) {
    if (!targets.length) return '还没有绑定发帖位置。发送「频道绑定 频道ID」可自动选择版块；也可以在插件配置中批量添加。'
    return `当前发帖位置（第一个为主位置）：\n${targets.map((item, index) => {
      const name = item.guildName || item.guildId
      const channel = item.channelName || item.channelId || '自动选择'
      return `${index + 1}. ${name} / ${channel}\n   频道：${item.guildId}\n   版块：${item.channelId || '未指定'}`
    }).join('\n')}`
  }

  function formatRecords(records) {
    if (!records.length) return '暂无操作记录。'
    return records.slice(0, 20).map((record) => {
      const time = formatTime(record.time)
      return `${record.ok ? '✅' : '⚠️'} ${time} ${record.action}：${truncate(record.detail, 160)}`
    }).join('\n')
  }

  async function runCommand(name, level, handler) {
    commandPrefixes.add(name)
    for (const alias of COMMAND_ALIASES[name] || []) commandPrefixes.add(alias)
    // 查询类命令对所有人开放；写操作与危险操作向 LLBot 声明为 admin 权限，
    // action 内还会再次校验管理员身份，避免宿主覆盖权限后绕过。
    const authority = level === 'read' ? 'everyone' : 'admin'
    const command = ctx.command(`${name} [text:text]`, COMMAND_DESCRIPTIONS[name] || '腾讯频道指令', { authority })
    const action = command.action(async (argv, textArg = '') => {
      const session = argv.session
      if (!session) return
      if (!sessionAllowed(session)) return undefined

      const denied = permissionDenied(session, level)
      if (denied) return denied

      const text = textOf(session) || textArg
      const store = await storeFor(session)
      try {
        const result = await handler({ session, text, store, name })
        if (result === undefined || result === null || result === '') return undefined
        return result
      } catch (error) {
        ctx.logger?.warn?.(`[qq-channel] ${name} failed`, error)
        return friendlyError(error)
      }
    })
    for (const alias of COMMAND_ALIASES[name] || []) command.alias(alias)
    return action
  }

  // 登录与状态
  await runCommand('频道登录', 'write', async ({ text, session }) => {
    const force = /重新|刷新|force/i.test(text)
    const qrMode = authMode === 'qrcode'
    if (!qrMode && config.channelToken && !force) {
      return '当前鉴权方式会优先使用 Token。若要改用扫码账号，请在插件配置或 WebUI 管理页把鉴权方式改为「扫码/本机凭据」并保存；也可以发送「频道登录 重新」强制生成二维码。'
    }
    const qrDir = await ctx.storage.dir('host')
    const qrPath = path.join(qrDir, `qq-channel-login-${Date.now()}.png`)
    const result = await cli.loginStart({ qrcodePath: qrPath, force })
    const url = String(result.verification_uri || result.verificationUrl || result.url || '')
    let image = null
    const qrBase64 = String(result.qr_code || result.qrCode || result.qrcode || '')
    const qrFile = String(result.qrcode_path || result.qrCodePath || qrPath)
    try {
      if (qrBase64 && /^data:image\//.test(qrBase64)) image = qrBase64
      else if (qrBase64) image = `data:image/png;base64,${qrBase64.replace(/^data:image\/[^;]+;base64,/, '')}`
      else if (qrFile && fs.existsSync(qrFile)) {
        const buffer = await fs.readFile(qrFile)
        image = `data:image/png;base64,${buffer.toString('base64')}`
      }
    } catch {
      image = null
    }
    const lines = [
      '请使用手机 QQ 扫码或打开授权链接完成登录。',
      url ? `授权链接：${url}` : '',
      `有效期约 ${result.expires_in_s || result.expiresIn || '未知'} 秒；完成后发送「频道登录完成」。`,
      image ? '' : `二维码文件：${qrFile}`,
    ].filter(Boolean)
    return image ? [lines.join('\n'), h('img', { src: image })] : lines.join('\n')
  })

  await runCommand('频道登录完成', 'write', async () => {
    const result = await cli.loginPoll({ timeoutMs: 25_000 })
    const status = String(result.status || result.state || '')
    if (status === 'authorized' || result.success === true) {
      const switchHint = authMode !== 'qrcode' && config.channelToken
        ? '\n\n注意：当前仍是 Token 优先；若要让扫码账号生效，请在插件配置或 WebUI 中把鉴权方式改为「扫码/本机凭据」并保存。'
        : ''
      return `✅ 频道授权完成。可发送「频道列表」确认账号，再用「频道绑定」设置发帖位置。${switchHint}`
    }
    return `还未完成授权（${status || '等待中'}）。若二维码已过期，请重新发送「频道登录」。`
  })

  await runCommand('频道状态', 'read', async ({ store }) => {
    const [version, auth] = await Promise.all([
      cli.versionInfo(),
      cli.loginStatus().catch((error) => ({ authorized: false, error: error.message })),
    ])
    const targets = store.state.targets || []
    const primary = primaryTarget(store)
    const tokenMode = authMode === 'token' || (authMode !== 'qrcode' && Boolean(config.channelToken))
    return [
      '📣 腾讯频道状态',
      `CLI：${version.version ? `v${version.version}` : version.error ? `异常（${version.error}）` : '未安装/不可用'}`,
      `鉴权：${authMode === 'qrcode' ? '扫码/本机凭据模式' : tokenMode ? 'Token 优先模式' : auth.authorized ? '扫码/本机凭据已登录' : '未登录或凭据失效'}`,
      `发帖位置：${targets.length} 个${primary.guildId ? `；当前主位置 ${primary.guildName || primary.guildId}/${primary.channelName || primary.channelId || '自动'}` : ''}`,
      `操作记录：${store.state.records?.length || 0} 条`,
      `缓存 TTL：${config.cacheTtlSeconds || 600} 秒；超时：${config.timeoutSeconds || 90} 秒`,
      auth.authorized === false && !tokenMode ? `提示：${auth.error || '请发送「频道登录」。'}` : '',
    ].filter(Boolean).join('\n')
  })

  // 频道与版块
  await runCommand('频道列表', 'read', async ({ text }) => {
    const first = text.split(/\s+/)[0] || ''
    if (first && !/^(全部|我的)$/.test(first)) {
      const channels = await cached(cacheKey('channels', first), config.cacheTtlSeconds || 600, () => cli.channels(first))
      return formatChannels(channels)
    }
    const guilds = await cached(cacheKey('guilds', 'all'), config.cacheTtlSeconds || 600, () => cli.myGuilds())
    return formatGuilds(guilds)
  })

  await runCommand('频道绑定', 'danger', async ({ text, session, store }) => {
    const parts = text.split(/\s+/)
    const guildId = normalizeId(parts[0]) || qqGuildParts(session?.guildId).guildId
    let channelId = normalizeId(parts[1])
    if (!guildId) return '用法：频道绑定 <频道ID> [版块ID]。未填写版块时会尝试自动选择“全部/帖子广场”。'

    const guilds = await cached(cacheKey('guilds', 'all'), config.cacheTtlSeconds || 600, () => cli.myGuilds())
    const guild = guilds.find((item) => normalizeId(pick(item, ['guild_id', 'guildId', 'id'])) === guildId)
    const guildName = String(pick(guild, ['name', 'guild_name', 'guildName'], ''))
    let channelName = ''

    if (!channelId) {
      const feedChannel = await resolveFeedChannel(guildId)
      if (feedChannel) {
        channelId = feedChannel.id
        channelName = feedChannel.name
      }
    } else {
      const channels = await cached(cacheKey('channels', guildId), config.cacheTtlSeconds || 600, () => cli.channels(guildId))
      const channel = channels.find((item) => normalizeId(pick(item, ['channel_id', 'channelId', 'id'])) === channelId)
      channelName = String(pick(channel, ['name', 'channel_name', 'channelName'], ''))
    }

    const target = { guildId, channelId, guildName, channelName }
    store.state.targets = [target]
    store.state.currentTarget = 0
    await store.save()
    clearCache('channels')
    return `✅ 已绑定主发帖位置：${guildName || guildId} / ${channelName || channelId || '自动选择'}`
  })

  await runCommand('频道位置', 'read', async ({ store }) => formatTargets(store.state.targets || []))

  await runCommand('频道添加位置', 'danger', async ({ text, store }) => {
    const [guildId, channelIdRaw] = text.split(/\s+/)
    const guild = normalizeId(guildId)
    const channelId = normalizeId(channelIdRaw)
    if (!guild || !channelId) return '用法：频道添加位置 <频道ID> <版块ID>。'
    const guilds = await cli.myGuilds()
    const guildName = String(pick(guilds.find((x) => normalizeId(pick(x, ['guild_id', 'guildId', 'id'])) === guild), ['name', 'guild_name'], ''))
    const channels = await cli.channels(guild)
    const channelName = String(pick(channels.find((x) => normalizeId(pick(x, ['channel_id', 'channelId', 'id'])) === channelId), ['name', 'channel_name'], ''))
    const targets = store.state.targets || []
    if (!targets.some((x) => x.guildId === guild && x.channelId === channelId)) {
      targets.push({ guildId: guild, channelId, guildName, channelName })
      store.state.targets = targets
      await store.save()
    }
    return `✅ 已添加：${guildName || guild} / ${channelName || channelId}`
  })

  await runCommand('频道移除位置', 'danger', async ({ text, store }) => {
    const key = normalizeId(text)
    const targets = store.state.targets || []
    if (!key || !targets.length) return '用法：频道移除位置 <序号或频道ID>。当前位置：\n' + formatTargets(targets)
    const index = Number(key) - 1
    const removed = Number.isInteger(index) && index >= 0 && index < targets.length
      ? targets.splice(index, 1)[0]
      : targets.find((item) => item.guildId === key || `${item.guildId}:${item.channelId}` === key)
    if (!removed) return '没有找到对应发帖位置。'
    store.state.currentTarget = 0
    await store.save()
    return `已移除：${removed.guildName || removed.guildId} / ${removed.channelName || removed.channelId}`
  })

  // 帖子
  await runCommand('频道发帖', 'write', async ({ text, session, store }) => {
    const { title, content } = splitPost(text)
    if (!content) return '发帖内容为空。格式：频道发帖 标题|正文；无标题时直接写正文。'
    if (!title && looksLikeMarkdown(content) && content.split(/\n/).find((line) => line.startsWith('# '))) {
      const firstLine = content.split(/\n/).find((line) => line.startsWith('# ')) || ''
      title = firstLine.replace(/^#\s+/, '').trim()
    }
    const targets = (store.state.targets?.length ? store.state.targets : [currentGuildTarget(session, store)]).filter((x) => x.guildId)
    if (!targets.length) return '还没有发帖位置。请先发送「频道绑定 频道ID 版块ID」，或在 QQ 频道会话中触发。'

    // 安全策略：一次只向当前主位置发帖，不遍历全部已保存位置，避免一条指令在多个频道扩散。
    const target = primaryTarget(store).guildId ? primaryTarget(store) : targets[0]
    try {
      const data = await cli.publishFeed({
        guildId: target.guildId,
        channelId: target.channelId,
        title,
        content,
        markdown: Boolean(title),
      })
      const feedId = String(pick(data, ['feed_id', 'feedId', 'id'], ''))
      const url = extractShareUrl(data)
      if (feedId && !store.state.ownFeeds.includes(feedId)) store.state.ownFeeds.unshift(feedId)
      store.addRecord('发帖', `${target.guildName || target.guildId}/${target.channelName || target.channelId}: ${title || truncate(content, 40)}`, true)
      await store.save()
      return `✅ ${target.guildName || target.guildId}/${target.channelName || target.channelId}\n${url || (feedId ? `帖子 ID：${feedId}` : '发布成功')}`
    } catch (error) {
      store.addRecord('发帖', `${target.guildId}/${target.channelId}: ${error.message}`, false)
      await store.save()
      return `❌ ${target.guildName || target.guildId}: ${error.message}`
    }
  })

  async function getFeedPage(target, page, store) {
    const key = targetKey(target)
    store.state.feedTokens[key] ||= []
    store.state.feedPages[key] ||= { page: 0, hasMore: true }
    const tokens = store.state.feedTokens[key]
    let current = page
    if (page < 1) current = 1

    if (current > 1) {
      while (tokens.length < current - 1) {
        const lastToken = tokens[tokens.length - 1] || ''
        const previous = await cli.feeds({
          guildId: target.guildId,
          channelId: target.channelId,
          count: 10,
          attachInfo: lastToken,
        })
        if (!previous.next) {
          store.state.feedPages[key] = { page: tokens.length + 1, hasMore: false }
          break
        }
        tokens.push(previous.next)
      }
    }

    const token = current === 1 ? '' : tokens[current - 2] || ''
    const result = await cli.feeds({
      guildId: target.guildId,
      channelId: target.channelId,
      count: 10,
      attachInfo: token,
    })
    const normalized = result.items.map(normalizeFeed)
    if (result.next) tokens[current - 1] = result.next
    else if (tokens.length > current - 1) tokens.length = current - 1
    store.state.feedPages[key] = { page: current, hasMore: Boolean(result.next) }
    await store.save()
    return { feeds: normalized, page: current, hasMore: result.hasMore }
  }

  await runCommand('频道帖子', 'read', async ({ text, session, store }) => {
    const target = currentGuildTarget(session, store)
    if (!target.guildId) return '请先绑定频道和版块：频道绑定 <频道ID> [版块ID]。'
    const { page } = parseFeedPage(text, store.state.feedPages[targetKey(target)]?.page || 1)
    const result = await getFeedPage(target, page, store)
    if (!result.feeds.length) return `第 ${page} 页没有帖子。`
    return `频道帖子（第 ${page} 页）\n${result.feeds.slice(0, 10).map(formatFeedLine).join('\n\n')}`
  })

  await runCommand('频道下一页', 'read', async ({ session, store }) => {
    const target = currentGuildTarget(session, store)
    if (!target.guildId) return '请先绑定频道和版块。'
    const currentPage = store.state.feedPages[targetKey(target)]?.page || 0
    const result = await getFeedPage(target, currentPage + 1, store)
    if (!result.feeds.length) return '已经没有更多帖子了。'
    return `频道帖子（第 ${result.page} 页）\n${result.feeds.slice(0, 10).map(formatFeedLine).join('\n\n')}`
  })

  await runCommand('频道详情', 'read', async ({ text, session, store }) => {
    const feedId = normalizeId(text.split(/\s+/)[0])
    if (!feedId) return '用法：频道详情 <帖子ID>。'
    const target = currentGuildTarget(session, store)
    const data = await cli.feedDetail(feedId, { guildId: target.guildId, channelId: target.channelId })
    const feed = normalizeFeed(data)
    return [
      feed.title || '（无标题）',
      feed.content || '（无正文或需要更多权限）',
      '',
      `作者：${feed.author || '未知'}`,
      `时间：${feed.createText || formatTime(feed.createTime) || '未知'}`,
      `ID：${feed.id || feedId}`,
      feed.shareUrl || '',
    ].filter(Boolean).join('\n')
  })

  await runCommand('频道评论', 'write', async ({ text, session, store }) => {
    const space = text.indexOf(' ')
    const feedId = normalizeId(space < 0 ? text : text.slice(0, space))
    const content = space < 0 ? '' : text.slice(space + 1).trim()
    if (!feedId || !content) return '用法：频道评论 <帖子ID> <评论内容>。'
    const target = currentGuildTarget(session, store)
    const createTime = await ensureFeedTime(feedId, target)
    await cli.commentFeed({ feedId, createTime, content, guildId: target.guildId, channelId: target.channelId })
    store.addRecord('评论', `${feedId}: ${truncate(content, 80)}`, true)
    await store.save()
    return `✅ 已评论帖子 ${feedId}`
  })

  await runCommand('频道点赞', 'write', async ({ text, session, store }) => {
    const feedId = normalizeId(text.split(/\s+/)[0])
    if (!feedId) return '用法：频道点赞 <帖子ID>。'
    const target = currentGuildTarget(session, store)
    await cli.likeFeed(feedId, 1, { guildId: target.guildId, channelId: target.channelId })
    return `👍 已点赞 ${feedId}`
  })

  await runCommand('频道取消赞', 'write', async ({ text, session, store }) => {
    const feedId = normalizeId(text.split(/\s+/)[0])
    if (!feedId) return '用法：频道取消赞 <帖子ID>。'
    const target = currentGuildTarget(session, store)
    await cli.likeFeed(feedId, 3, { guildId: target.guildId, channelId: target.channelId })
    return `已取消点赞 ${feedId}`
  })

  await runCommand('频道删帖', 'danger', async ({ text, session, store }) => {
    if (!/\b确认\b|确认删除|确定删除/.test(text)) {
      return '删帖不可恢复。确认删除请在命令末尾加“确认”，例如：频道删帖 帖子ID 确认。'
    }
    const feedId = normalizeId(text.replace(/确认删除|确定删除|\b确认\b/g, ' ').split(/\s+/)[0])
    if (!feedId) return '用法：频道删帖 <帖子ID> 确认。'
    const target = currentGuildTarget(session, store)
    const createTime = await ensureFeedTime(feedId, target)
    await cli.deleteFeed({ feedId, guildId: target.guildId, channelId: target.channelId, createTime })
    store.addRecord('删帖', feedId, true)
    await store.save()
    return `✅ 已删除帖子 ${feedId}`
  })

  // 成员
  await runCommand('频道成员', 'read', async ({ text, session, store }) => {
    const parts = text.split(/\s+/)
    const target = currentGuildTarget(session, store)
    const guildId = normalizeId(parts[0]) || target.guildId
    if (!guildId) return '用法：频道成员 [频道ID] [关键词]。'
    const keyword = parts.slice(1).join(' ')
    const members = keyword
      ? await cli.searchMembers(guildId, keyword)
      : await cli.listMembers(guildId)
    const normalized = members.map(normalizeMember)
    if (!normalized.length) return '没有找到成员。'
    return `成员（${normalized.length}）：\n${normalized.slice(0, 30).map((m) => `${m.nickname || '未命名'}｜ID：${m.tinyId}${m.role ? `｜${m.role}` : ''}`).join('\n')}`
  })

  async function memberAction(session, store, text, { action, duration }) {
    const guild = currentGuildTarget(session, store)
    if (!guild.guildId) return '请先绑定频道，或在该频道会话中发送命令。'
    const parsed = memberTargetText(text)
    if (!parsed.target) return '请提供成员昵称、@成员或频道用户 ID。'
    if (action === 'kick' && !parsed.needsConfirm) return `踢人不可撤销。确认执行请发送：频道踢人 ${parsed.target} 确认`
    const mentionName = extractAtName(session, parsed.target)
    const member = parseMemberTarget(`${parsed.target} ${mentionName}`, session.elements)
    const resolved = await resolveTinyId(session, guild.guildId, member)
    if (action === 'mute') {
      const seconds = parseDuration(parsed.rest || duration || '10分')
      await cli.muteMember({ guildId: guild.guildId, tinyId: resolved.tinyId, seconds })
      store.addRecord('禁言', `${resolved.name}（${resolved.tinyId}）${seconds} 秒`, true)
      await store.save()
      return `✅ 已禁言 ${resolved.name} ${seconds >= 86400 ? `${Math.round(seconds / 86400)}天` : `${Math.round(seconds / 60)}分钟`}`
    }
    if (action === 'unmute') {
      await cli.muteMember({ guildId: guild.guildId, tinyId: resolved.tinyId, seconds: 0 })
      store.addRecord('解禁', `${resolved.name}（${resolved.tinyId}）`, true)
      await store.save()
      return `✅ 已解除 ${resolved.name} 的禁言`
    }
    if (action === 'kick') {
      await cli.kickMember({ guildId: guild.guildId, tinyId: resolved.tinyId })
      store.addRecord('踢人', `${resolved.name}（${resolved.tinyId}）`, true)
      await store.save()
      return `✅ 已将 ${resolved.name} 移出频道`
    }
    return '未知成员操作。'
  }

  await runCommand('频道禁言', 'danger', (args) => memberAction(args.session, args.store, args.text, { action: 'mute' }))
  await runCommand('频道解禁', 'danger', (args) => memberAction(args.session, args.store, args.text, { action: 'unmute' }))
  await runCommand('频道踢人', 'danger', (args) => memberAction(args.session, args.store, args.text, { action: 'kick' }))

  await runCommand('频道记录', 'read', async ({ text, store }) => {
    const count = Math.min(50, Math.max(1, Number(text.split(/\s+/)[0]) || 20))
    return formatRecords((store.state.records || []).slice(0, count))
  })

  await runCommand('频道帮助', 'read', () => COMMAND_HELP)

  ctx.effect?.(() => () => {
    cache.clear()
  })
}

export default { name, inject, Config, apply }
