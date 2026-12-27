import fs from 'node:fs/promises'
import path from 'node:path'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { hasStoredToken } from './cli.js'
import { pick } from './format.js'

function id(value) {
  return String(value ?? '').trim()
}

function json(response, status = 200) {
  return new Response(JSON.stringify(response), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

function ok(data) {
  return json({ success: true, data })
}

function fail(message, status = 400, extra = {}) {
  return json({ success: false, message, ...extra }, status)
}

function normalizeChannel(item = {}) {
  return {
    id: id(pick(item, ['channel_id', 'channelId', 'id'])),
    name: String(pick(item, ['name', 'channel_name', 'channelName'], '')),
    type: pick(item, ['type', 'channel_type', 'channelType'], ''),
  }
}

function normalizeGuild(item = {}) {
  return {
    id: id(pick(item, ['guild_id', 'guildId', 'id'])),
    name: String(pick(item, ['name', 'guild_name', 'guildName'], '')),
    guildNumber: String(pick(item, ['guild_number', 'guildNumber'], '')),
    memberCount: Number(pick(item, ['member_count', 'memberCount'], 0)) || 0,
    shareUrl: String(pick(item, ['share_url', 'shareUrl'], '')),
    avatarUrl: String(pick(item, ['avatar_url', 'avatarUrl'], '')),
    source: String(item.source || 'account'),
  }
}

function mergeGuilds(manual = [], account = []) {
  const merged = []
  const seen = new Set()
  for (const raw of [...manual.map((item) => ({ ...item, source: 'manual' })), ...account.map((item) => ({ ...item, source: 'account' }))]) {
    const guild = normalizeGuild(raw)
    if (!guild.id || seen.has(guild.id)) continue
    seen.add(guild.id)
    merged.push(guild)
  }
  return merged
}

async function readQrCode(hostDir, result) {
  const base64 = String(result.qr_code || result.qrCode || result.qrcode || '').replace(/^data:image\/[^;]+;base64,/, '')
  if (base64) return `data:image/png;base64,${base64}`

  const qrFile = String(result.qrcode_path || result.qrCodePath || result.qr_path || '')
  if (!qrFile) return ''
  try {
    const absolute = path.isAbsolute(qrFile) ? qrFile : path.resolve(hostDir, qrFile)
    const buffer = await fs.readFile(absolute)
    return `data:image/png;base64,${buffer.toString('base64')}`
  } catch {
    return ''
  }
}

export function registerChannelWebApi(ctx, deps) {
  if (!ctx.webuiServer?.route) return

  const { cli, config, getStore, hostDir, cache, clearCache, cached } = deps
  // LLBot 会将 /api/* 路由放在 WebUI 登录态之后；这里再为所有修改类请求加一层
  // 独立的 CSRF 能力令牌，页面需先从登录态下的 /status 读取，再放入请求头。
  const csrfToken = randomBytes(32).toString('hex')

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

  function firstBotSid() {
    return id(botEntries()[0]?.sid)
  }

  function botList() {
    return botEntries().map((bot) => ({
      sid: id(bot.sid),
      platform: id(bot.platform),
      selfId: id(bot.selfId),
      status: Number(bot.status ?? 0),
      name: id(bot.user?.name || bot.name),
    })).filter((bot) => bot.sid)
  }

  function validBotSid(sid) {
    return /^[\w.@~-]+:[\w.@~-]+$/.test(sid)
  }

  function botRequiredError() {
    const error = new Error('当前没有可选择的 Bot 账号。请先在 LLBot 中连接并启用机器人，或在页面顶部选择正确的账号。')
    error.status = 400
    return error
  }

  async function resolveStore(body = {}, query) {
    const sid = id(body.botSid || query?.get('botSid')) || firstBotSid()
    if (!sid) throw botRequiredError()
    if (!validBotSid(sid)) {
      const error = new Error(`Bot 标识格式无效：${sid}`)
      error.status = 400
      throw error
    }
    let bot
    try {
      bot = ctx.bots?.get?.(sid)
    } catch {
      bot = undefined
    }
    return { sid, store: await getStore(sid, bot) }
  }

  async function handler(request) {
    const url = new URL(request.url)
    const route = url.pathname.replace(/^\/api\/qq-channel/, '') || '/'
    const query = url.searchParams
    const method = request.method.toUpperCase()
    let body = {}
    if (method !== 'GET' && method !== 'HEAD') {
      const contentType = String(request.headers.get('content-type') || '').toLowerCase()
      if (!contentType.startsWith('application/json')) {
        return fail('修改类接口仅接受 application/json 请求。', 415, { code: 'JSON_REQUIRED' })
      }
      const provided = String(request.headers.get('x-qq-channel-csrf') || '').trim()
      const expectedBuffer = Buffer.from(csrfToken, 'utf8')
      const providedBuffer = Buffer.from(provided, 'utf8')
      if (providedBuffer.length !== expectedBuffer.length || !timingSafeEqual(providedBuffer, expectedBuffer)) {
        return fail('缺少或无效的 WebUI 请求校验令牌，请刷新管理页后重试。', 403, { code: 'CSRF_REQUIRED' })
      }
      try {
        body = await request.json()
      } catch {
        body = {}
      }
    }

    try {
      if (route === '/status' && method === 'GET') {
        const [version, auth] = await Promise.all([
          cli.versionInfo().catch((error) => ({ version: '', error: error.message })),
          cli.loginStatus().catch((error) => ({ authorized: false, error: error.message })),
        ])
        let store = null
        let storeError = ''
        try {
          ({ store } = await resolveStore({}, query))
        } catch (error) {
          storeError = error?.message || 'Bot 数据目录暂不可用'
        }
        return ok({
          csrfToken,
          bots: botList(),
          storeError,
          cli: {
            available: cli.available,
            path: cli.path,
            version: version.version || '',
            error: version.error || '',
          },
          auth: {
            mode: String(config.authMode || 'auto'),
            tokenSaved: Boolean(config.channelToken),
            tokenConfigured: config.authMode !== 'qrcode' && Boolean(config.channelToken),
            storedToken: hasStoredToken(),
            authorized: Boolean(auth.authorized),
            error: auth.error || '',
          },
          targets: store?.state?.targets || [],
          currentTarget: store?.state?.currentTarget || 0,
          records: (store?.state?.records || []).slice(0, 20),
        })
      }

      if (route === '/guilds' && method === 'GET') {
        if (query.get('fresh') === '1' || query.get('refresh') === '1') clearCache('guilds')
        let manualGuilds = []
        try {
          const { store } = await resolveStore({}, query)
          manualGuilds = store.state.manualGuilds || []
        } catch {
          // Bot 存储暂不可用时仍可展示 CLI 账号频道。
        }
        let accountGuilds = []
        try {
          accountGuilds = await cached('guilds:all', Number(config.cacheTtlSeconds || 600), () => cli.myGuilds())
        } catch (error) {
          if (!manualGuilds.length) throw error
        }
        return ok(mergeGuilds(manualGuilds, accountGuilds))
      }

      if (route === '/guild-search' && method === 'GET') {
        const keyword = id(query.get('keyword'))
        if (!keyword) return fail('请输入要搜索的频道名称')
        const raw = await cli.searchGuilds(keyword, { nextPageToken: id(query.get('nextPageToken')) })
        const list = raw?.channels || raw?.guilds || raw?.list || raw?.items
          || (Array.isArray(raw) ? raw : [])
        const items = (Array.isArray(list) ? list : [])
          .map(normalizeGuild)
          .filter((item) => item.id)
        return ok({
          items,
          hasMore: Boolean(raw?.has_more ?? raw?.hasMore ?? false),
          nextPageToken: id(raw?.next_page_token || raw?.nextPageToken || ''),
        })
      }

      if (route === '/guild-add' && method === 'POST') {
        const { store } = await resolveStore(body)
        const guildId = id(body.guildId)
        if (!/^\d{5,}$/.test(guildId)) return fail('请输入正确的数字频道号')
        const raw = await cli.guildInfo(guildId)
        const info = raw?.guild || raw?.guild_info || raw?.guildInfo || raw
        const guild = normalizeGuild({
          ...info,
          guild_id: pick(info, ['guild_id', 'guildId', 'id']) || guildId,
          name: pick(info, ['name', 'guild_name', 'guildName']) || id(body.name) || guildId,
          source: 'manual',
        })
        if (!guild.id) return fail('没有识别到有效的频道信息')
        const manual = Array.isArray(store.state.manualGuilds) ? store.state.manualGuilds : []
        store.state.manualGuilds = [
          { id: guild.id, name: guild.name, guildNumber: guild.guildNumber, memberCount: guild.memberCount, shareUrl: guild.shareUrl, avatarUrl: guild.avatarUrl, source: 'manual' },
          ...manual.filter((item) => id(item?.id || item?.guildId) !== guild.id),
        ].slice(0, 200)
        await store.save()
        clearCache(`channels:${guild.id}`)
        return ok(guild)
      }

      if (route === '/channels' && method === 'GET') {
        const guildId = id(query.get('guildId'))
        if (!guildId) return fail('缺少频道 ID')
        const channels = await cached(`channels:${guildId}`, Number(config.cacheTtlSeconds || 600), () => cli.channels(guildId))
        return ok(channels.map(normalizeChannel).filter((item) => item.id))
      }

      if (route === '/targets' && method === 'GET') {
        const { store } = await resolveStore({}, query)
        return ok({
          targets: store.state.targets || [],
          currentTarget: store.state.currentTarget || 0,
        })
      }

      if (route === '/records' && method === 'GET') {
        const { store } = await resolveStore({}, query)
        const limit = Math.min(100, Math.max(1, Number(query.get('limit')) || 20))
        return ok((store.state.records || []).slice(0, limit))
      }

      if (route === '/targets' && method === 'POST') {
        const { store } = await resolveStore(body)
        const targets = Array.isArray(body.targets) ? body.targets : []
        const normalized = targets
          .map((item) => ({
            guildId: id(item?.guildId),
            channelId: id(item?.channelId),
            guildName: id(item?.guildName),
            channelName: id(item?.channelName),
          }))
          .filter((item) => item.guildId)
        if (!normalized.length) return fail('至少需要一个有效频道 ID')
        store.state.targets = normalized
        store.state.currentTarget = 0
        await store.save()
        clearCache('channels:')
        return ok({ targets: normalized, currentTarget: 0 })
      }

      if (route === '/bind' && method === 'POST') {
        const { store } = await resolveStore(body)
        const guildId = id(body.guildId)
        let channelId = id(body.channelId)
        if (!guildId) return fail('请填写频道 ID')

        let guildName = id(body.guildName)
        let channelName = id(body.channelName)
        const guilds = await cached('guilds:all', Number(config.cacheTtlSeconds || 600), () => cli.myGuilds())
        const guild = guilds.find((item) => id(pick(item, ['guild_id', 'guildId', 'id'])) === guildId)
        if (!guildName && guild) guildName = String(pick(guild, ['name', 'guild_name', 'guildName'], ''))

        if (!channelId) {
          const channels = await cached(`channels:${guildId}`, Number(config.cacheTtlSeconds || 600), () => cli.channels(guildId))
          const normalized = channels.map(normalizeChannel)
          const preferred = normalized.find((item) => /全部|帖子|广场|feed|forum/i.test(item.name))
            || normalized.find((item) => String(item.type) === '1' || /forum|feed/i.test(String(item.type)))
            || normalized[0]
          if (preferred) {
            channelId = preferred.id
            channelName = preferred.name
          }
        } else {
          const channels = await cached(`channels:${guildId}`, Number(config.cacheTtlSeconds || 600), () => cli.channels(guildId))
          const channel = channels.map(normalizeChannel).find((item) => item.id === channelId)
          if (channel && !channelName) channelName = channel.name
        }

        const target = { guildId, channelId, guildName, channelName }
        store.state.targets = [target]
        store.state.currentTarget = 0
        await store.save()
        clearCache('channels:')
        return ok(target)
      }

      if (route === '/remove-target' && method === 'POST') {
        const { store } = await resolveStore(body)
        const key = id(body.key || body.guildId)
        const index = Number(body.index)
        const targets = store.state.targets || []
        let removed = null
        if (Number.isInteger(index) && index >= 0 && index < targets.length) {
          removed = targets.splice(index, 1)[0]
        } else {
          const position = targets.findIndex((item) => item.guildId === key || `${item.guildId}:${item.channelId}` === key)
          if (position >= 0) removed = targets.splice(position, 1)[0]
        }
        if (!removed) return fail('没有找到对应发帖位置', 404)
        store.state.currentTarget = 0
        await store.save()
        return ok({ removed, targets: store.state.targets })
      }

      if (route === '/set-primary' && method === 'POST') {
        const { store } = await resolveStore(body)
        const index = Number(body.index)
        if (!Number.isInteger(index) || index < 0 || index >= (store.state.targets || []).length) {
          return fail('发帖位置序号无效', 404)
        }
        store.state.currentTarget = index
        await store.save()
        return ok({ currentTarget: index, targets: store.state.targets })
      }

      if (route === '/login/start' && method === 'POST') {
        if (config.authMode !== 'qrcode' && config.channelToken && body.force !== true) {
          return fail('当前为 Token 优先模式。请把鉴权方式改为“扫码/本机凭据”并保存；或强制生成二维码，但扫码完成后仍需切换鉴权方式。', 409, { code: 'TOKEN_CONFIGURED' })
        }
        await fs.mkdir(hostDir, { recursive: true })
        const qrPath = path.join(hostDir, `qq-channel-login-${Date.now()}.png`)
        const result = await cli.loginStart({ qrcodePath: qrPath, force: true })
        const qrImage = await readQrCode(hostDir, result)
        return ok({
          qrImage,
          qrPath,
          url: String(result.verification_uri || result.verificationUrl || result.url || ''),
          expiresIn: result.expires_in_s || result.expiresIn || null,
          raw: result,
        })
      }

      if (route === '/login/poll' && method === 'POST') {
        const result = await cli.loginPoll({ timeoutMs: 25_000 })
        const status = String(result.status || result.state || '')
        const authorized = status === 'authorized' || result.success === true
        if (authorized) {
          clearCache('guilds')
          clearCache('channels')
        }
        return ok({ authorized, status, raw: result })
      }

      return fail(`接口不存在：${route}`, 404)
    } catch (error) {
      const status = error?.code === 'CLI_NOT_FOUND' ? 409 : (Number(error?.status) || 400)
      return fail(error?.message || '接口执行失败', status, {
        code: error?.code || '',
        details: process.env.NODE_ENV === 'development' ? error?.stack : undefined,
      })
    }
  }

  const dispose = ctx.webuiServer.route('/api/qq-channel', { fetch: handler })
  ctx.effect?.(() => dispose)
}
