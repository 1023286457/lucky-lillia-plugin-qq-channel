import { spawnSync } from 'node:child_process'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const requireLocal = createRequire(import.meta.url)

const AUTH_ENV_KEY = 'QQ_AI_CONNECT_TOKEN'
const RETRY_HINTS = {
  8011: '还没登录腾讯频道。请使用「频道登录」扫码授权，或在插件配置中填写频道 Token。',
  153: '接口触发频率限制，请稍后再试；写操作未自动重试，避免重复发布。',
  20047: '这个频道需要先加入才能浏览。',
  20006: '这个频道没有开放访客互动，需要先加入频道再评论。',
  130000: '搜索只能搜已加入的频道，请先加入该频道。',
  10046: '指定版块不存在，可使用「频道绑定」重新选择可发帖版块。',
}

export class ChannelCliError extends Error {
  constructor(message, { code = '', raw = '', command = '' } = {}) {
    super(message)
    this.name = 'ChannelCliError'
    this.code = code
    this.raw = raw
    this.command = command
  }
}

function parseJsonOutput(text) {
  const raw = String(text ?? '').trim()
  if (!raw) return {}
  try {
    const value = JSON.parse(raw)
    return value && typeof value === 'object' ? value : { data: value }
  } catch {
    // CLI 偶尔会在 JSON 前输出日志；从最后一个完整 JSON 对象恢复。
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        const value = JSON.parse(raw.slice(start, end + 1))
        return value && typeof value === 'object' ? value : { data: value }
      } catch {
        // 继续按行找。
      }
    }
    for (const line of raw.split(/\r?\n/).reverse()) {
      const trimmed = line.trim()
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        try {
          return JSON.parse(trimmed)
        } catch {
          // 尝试更早的行。
        }
      }
    }
    return { _text: raw }
  }
}

function findInPath(command) {
  const where = process.platform === 'win32' ? 'where' : 'which'
  const result = spawnSync(where, [command], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10_000,
  })
  if (result.status === 0) {
    const first = String(result.stdout || '').split(/\r?\n/).map((x) => x.trim()).find(Boolean)
    if (first && fs.existsSync(first)) return first
  }
  return ''
}

function isNodeScript(file) {
  try {
    const fd = fs.openSync(file, 'r')
    try {
      const buffer = Buffer.alloc(128)
      const bytes = fs.readSync(fd, buffer, 0, buffer.length, 0)
      return /^#!.*\bnode\b/.test(buffer.subarray(0, bytes).toString('utf8'))
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return false
  }
}

export function resolveBundledCliPath() {
  const candidates = []
  for (const spec of ['tencent-channel-cli/bin/tencent-channel-cli', 'tencent-channel-cli/package.json']) {
    try {
      const resolved = requireLocal.resolve(spec)
      if (spec.endsWith('package.json')) {
        candidates.push(path.join(path.dirname(resolved), 'bin', 'tencent-channel-cli'))
      } else {
        candidates.push(resolved)
      }
    } catch {
      // 插件安装时未成功下载可选依赖，或当前版本不包含该入口；继续回退到全局 CLI。
    }
  }
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate
  }
  return ''
}

export function resolveCliPath(configuredPath = '', env = process.env) {
  const candidates = []
  const configured = String(configuredPath || '').trim().replace(/^["']|["']$/g, '')
  if (configured) return configured

  const bundled = resolveBundledCliPath()
  if (bundled) return bundled

  const home = env.USERPROFILE || env.HOME || os.homedir()
  const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming')
  const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')

  if (process.platform === 'win32') {
    candidates.push(
      path.join(appData, 'npm', 'node_modules', 'tencent-channel-cli-win32-x64', 'bin', 'tencent-channel-cli.exe'),
      path.join(appData, 'npm', 'tencent-channel-cli.cmd'),
      path.join(home, 'qqcli', 'node_modules', '.bin', 'tencent-channel-cli.cmd'),
      path.join(home, 'qqcli', 'node_modules', 'tencent-channel-cli-win32-x64', 'bin', 'tencent-channel-cli.exe'),
      path.join(localAppData, 'npm', 'tencent-channel-cli.cmd'),
    )
  } else {
    candidates.push(
      path.join(home, '.npm-global', 'bin', 'tencent-channel-cli'),
      path.join('/usr/local/bin', 'tencent-channel-cli'),
      path.join('/opt/homebrew/bin', 'tencent-channel-cli'),
    )
  }

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate
  }
  return findInPath('tencent-channel-cli') || ''
}

export function resolveCliInvocation(cliPath, platform = process.platform) {
  const target = String(cliPath || '').trim()
  if (!target) return { command: '', argsPrefix: [], shell: false }

  // Windows 的 npm 全局 .cmd 包装脚本会经过 cmd.exe 解析参数；用户可控参数一旦进入
  // shell 就可能变成命令注入。这里改为直接启动同目录下的原生二进制或 Node 入口，
  // 全程使用参数数组、shell:false。
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(target)) {
    const dir = path.dirname(target)
    const exeCandidates = [
      path.join(dir, 'node_modules', 'tencent-channel-cli-win32-x64', 'bin', 'tencent-channel-cli.exe'),
      path.join(dir, 'node_modules', 'tencent-channel-cli', 'node_modules', 'tencent-channel-cli-win32-x64', 'bin', 'tencent-channel-cli.exe'),
    ]
    for (const candidate of exeCandidates) {
      if (fs.existsSync(candidate)) return { command: candidate, argsPrefix: [], shell: false }
    }
    const nodeEntry = path.join(dir, 'node_modules', 'tencent-channel-cli', 'bin', 'tencent-channel-cli')
    if (fs.existsSync(nodeEntry)) return { command: process.execPath, argsPrefix: [nodeEntry], shell: false }
    return { command: '', argsPrefix: [], shell: false }
  }

  if (isNodeScript(target)) {
    return { command: process.execPath, argsPrefix: [target], shell: false }
  }

  return { command: target, argsPrefix: [], shell: false }
}

export function hasStoredToken(home = os.homedir()) {
  const file = path.join(home, '.qqcli', '.env')
  try {
    const text = fs.readFileSync(file, 'utf8')
    return /^\s*QQ_AI_CONNECT_TOKEN\s*=/m.test(text)
  } catch {
    return false
  }
}

export class TencentChannelCli {
  constructor({ cliPath = '', token = '', timeoutMs = 60_000, home = os.homedir() } = {}) {
    this.configuredPath = cliPath
    this.token = token
    this.timeoutMs = Math.max(15_000, Number(timeoutMs) || 60_000)
    this.home = home
    this.version = ''
    this.path = resolveCliPath(cliPath)
  }

  get available() {
    return Boolean(this.path)
  }

  async run(args = [], { input = '', timeoutMs, useToken = true, signal } = {}) {
    if (!this.path) {
      throw new ChannelCliError('未找到腾讯频道 CLI。安装插件时通常会自动下载依赖；若下载失败，请手动执行 `npm install -g tencent-channel-cli`，或在插件配置填写 CLI 路径。', {
        code: 'CLI_NOT_FOUND',
      })
    }

    const invocation = resolveCliInvocation(this.path)
    if (!invocation.command) {
      throw new ChannelCliError('腾讯频道 CLI 是 Windows 包装脚本，但未找到其 Node/原生入口。请在插件配置中填写 tencent-channel-cli.exe 或可执行入口的完整路径。', {
        code: 'CLI_NOT_FOUND',
      })
    }
    if (!Array.isArray(args) || args.some((arg) => typeof arg !== 'string' || arg.includes('\0'))) {
      throw new ChannelCliError('频道 CLI 参数无效。', { code: 'INVALID_ARGS' })
    }

    const env = { ...process.env }
    if (useToken && this.token) env[AUTH_ENV_KEY] = this.token
    else delete env[AUTH_ENV_KEY]

    const finalArgs = [...invocation.argsPrefix, ...args, '--json']
    const child = spawn(invocation.command, finalArgs, {
      cwd: this.home,
      env,
      windowsHide: true,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    const stdoutChunks = []
    const stderrChunks = []
    child.stdout?.on('data', (chunk) => stdoutChunks.push(chunk))
    child.stderr?.on('data', (chunk) => stderrChunks.push(chunk))

    if (input) child.stdin?.write(input)
    child.stdin?.end()

    const exitCode = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        reject(new ChannelCliError(`频道 CLI 执行超时（${Math.round((timeoutMs || this.timeoutMs) / 1000)} 秒）`, { code: 'TIMEOUT' }))
      }, timeoutMs || this.timeoutMs)

      child.once('error', (error) => {
        clearTimeout(timer)
        reject(new ChannelCliError(`频道 CLI 启动失败：${error.message}`, { code: 'SPAWN_ERROR' }))
      })
      child.once('close', (code) => {
        clearTimeout(timer)
        resolve(code)
      })
      if (signal) {
        signal.addEventListener('abort', () => {
          clearTimeout(timer)
          child.kill('SIGKILL')
          reject(new ChannelCliError('频道 CLI 执行已取消', { code: 'ABORTED' }))
        }, { once: true })
      }
    })

    const stdout = Buffer.concat(stdoutChunks).toString('utf8')
    const stderr = Buffer.concat(stderrChunks).toString('utf8')
    const parsed = parseJsonOutput(stdout || stderr)
    const raw = String(parsed?._text || stdout || stderr || '').slice(0, 1200)
    const code = String(parsed.retCode ?? parsed.ret_code ?? parsed.code ?? '')
    const message = String(
      parsed.message ||
      parsed.msg ||
      parsed.error?.message ||
      (exitCode !== 0 ? `CLI 退出码 ${exitCode}` : '') ||
      'CLI 没有返回可识别的结果',
    )

    const numericCode = Number(code)
    const failed = parsed.success === false || (code !== '' && Number.isFinite(numericCode) && numericCode !== 0) || (!stdout && !stderr)
    if (failed) {
      const hint = RETRY_HINTS[numericCode] || RETRY_HINTS[code] || ''
      throw new ChannelCliError(hint ? `${hint}${message && message !== hint ? `（${message}）` : ''}` : message, {
        code: code || `EXIT_${exitCode}`,
        raw,
        command: args.join(' '),
      })
    }

    if (parsed && Object.prototype.hasOwnProperty.call(parsed, 'data')) {
      return parsed.data
    }
    const { _text, ...rest } = parsed
    return Object.keys(rest).length ? rest : { text: _text || raw }
  }

  async versionInfo() {
    try {
      const data = await this.run(['version'], { timeoutMs: 20_000 })
      this.version = String(data?.version || (typeof data === 'string' ? data : '')).trim()
      return { version: this.version, path: this.path }
    } catch (error) {
      return { version: '', path: this.path, error: error.message }
    }
  }

  async loginStart({ qrcodePath = '', force = false } = {}) {
    const args = ['login']
    if (qrcodePath) args.push('--qrcode-path', qrcodePath)
    if (force) args.push('--yes')
    return this.run(args, { useToken: false, timeoutMs: 45_000 })
  }

  async loginPoll({ timeoutMs = 20_000 } = {}) {
    return this.run(['login', 'poll-token'], { useToken: false, timeoutMs })
  }

  async loginStatus() {
    try {
      const data = await this.run(['login', 'status'], { timeoutMs: 30_000 })
      return { authorized: true, data }
    } catch (error) {
      if (error.code === '8011' || /未登录|登录|unauthorized/i.test(error.message)) {
        return { authorized: false, data: null, error: error.message }
      }
      throw error
    }
  }

  async myGuilds() {
    const data = await this.run(['manage', 'get-my-join-guild-info'])
    const merged = []
    const keys = ['created_guilds', 'managed_guilds', 'joined_guilds', 'guilds', 'list', 'items']
    for (const key of keys) {
      const value = data?.[key]
      if (Array.isArray(value)) merged.push(...value)
    }
    if (!merged.length && Array.isArray(data)) merged.push(...data)
    const seen = new Set()
    return merged.filter((item) => {
      if (!item || typeof item !== 'object') return false
      const id = String(item.guild_id || item.guildId || item.id || '')
      if (!id || seen.has(id)) return false
      seen.add(id)
      return true
    })
  }

  async guildInfo(guildId) {
    return this.run(['manage', 'get-guild-info', '--guild-id', guildId])
  }

  async searchGuilds(keyword, { nextPageToken = '' } = {}) {
    const args = ['manage', 'search-guild-content', '--keyword', keyword, '--scope', 'channel']
    if (nextPageToken) args.push('--next-page-token', nextPageToken)
    return this.run(args)
  }

  async channels(guildId) {
    const data = await this.run(['manage', 'get-guild-channel-list', '--guild-id', guildId])
    if (Array.isArray(data)) return data
    for (const key of ['channels', 'channel_list', 'list', 'items']) {
      if (Array.isArray(data?.[key])) return data[key]
    }
    return Object.values(data || {}).find((value) => Array.isArray(value) && value[0]?.id) || []
  }

  async publishFeed({ guildId, channelId, title = '', content = '', markdown = false, images = [] }) {
    const payload = {
      guild_id: guildId,
      channel_id: channelId,
      feed_type: title || markdown ? 2 : 1,
    }
    if (title) payload.title = title
    if (title || markdown) payload.markdown_content = content
    else payload.content = content
    if (images.length) payload.file_paths = images.map((filePath) => ({ file_path: filePath }))
    return this.run(['feed', 'publish-feed'], { input: JSON.stringify(payload), timeoutMs: 120_000 })
  }

  async feeds({ guildId, channelId = '', count = 10, attachInfo = '', getType = 2 }) {
    const safeCount = Math.max(1, Math.min(50, Number(count) || 10))
    const payload = { count: safeCount }
    let command = ['feed', 'get-guild-feeds']
    if (channelId) {
      command = ['feed', 'get-channel-timeline-feeds']
      payload.guild_id = guildId
      payload.channel_id = channelId
      payload.feed_attch_info = attachInfo
    } else {
      payload.guild_id = guildId
      payload.get_type = getType
      payload.feed_attach_info = attachInfo
    }
    const data = await this.run(command, { input: JSON.stringify(payload) })
    const items = Array.isArray(data)
      ? data
      : (data.feeds || data.feed_list || data.list || data.items || data.feed || [])
    const next = String(
      data?.feed_attach_info || data?.feedAttachInfo || data?.attach_info || data?.attachInfo || '',
    )
    const hasMore = Boolean(data?.has_more ?? data?.hasMore ?? next)
    return { items: Array.isArray(items) ? items : [], next, hasMore }
  }

  async feedDetail(feedId, { guildId = '', channelId = '' } = {}) {
    const payload = { feed_id: feedId }
    if (guildId) payload.guild_id = guildId
    if (channelId) payload.channel_id = channelId
    return this.run(['feed', 'get-feed-detail'], { input: JSON.stringify(payload) })
  }

  async deleteFeed({ feedId, guildId, channelId = '', createTime = '' }) {
    const payload = { feed_id: feedId, guild_id: guildId }
    if (channelId) payload.channel_id = channelId
    if (createTime) payload.create_time = String(createTime)
    return this.run(['feed', 'del-feed', '--yes'], { input: JSON.stringify(payload) })
  }

  async likeFeed(feedId, action = 1, { guildId = '', channelId = '' } = {}) {
    const payload = { feed_id: feedId, action }
    if (guildId) payload.guild_id = guildId
    if (channelId) payload.channel_id = channelId
    return this.run(['feed', 'do-feed-prefer'], { input: JSON.stringify(payload) })
  }

  async commentFeed({ feedId, createTime = '', content, guildId = '', channelId = '' }) {
    const payload = { feed_id: feedId, content }
    if (createTime) payload.feed_create_time = String(createTime)
    if (guildId) payload.guild_id = guildId
    if (channelId) payload.channel_id = channelId
    return this.run(['feed', 'do-comment'], { input: JSON.stringify(payload) })
  }

  async searchMembers(guildId, keyword) {
    const data = await this.run(['manage', 'guild-member-search', '--guild-id', guildId, '--keyword', keyword])
    if (Array.isArray(data)) return data
    for (const key of ['members', 'member_list', 'list', 'items']) {
      if (Array.isArray(data?.[key])) return data[key]
    }
    return []
  }

  async listMembers(guildId) {
    const data = await this.run(['manage', 'get-guild-member-list', '--guild-id', guildId])
    if (Array.isArray(data)) return data
    for (const key of ['members', 'member_list', 'list', 'items']) {
      if (Array.isArray(data?.[key])) return data[key]
    }
    return []
  }

  async muteMember({ guildId, tinyId, seconds }) {
    const timeStamp = seconds <= 0 ? '0' : String(Math.floor(Date.now() / 1000) + Math.max(60, seconds))
    return this.run(
      ['manage', 'modify-member-shut-up', '--yes'],
      { input: JSON.stringify({ guild_id: guildId, tiny_id: tinyId, time_stamp: timeStamp }) },
    )
  }

  async kickMember({ guildId, tinyId }) {
    return this.run(
      ['manage', 'kick-guild-member', '--yes'],
      { input: JSON.stringify({ guild_id: guildId, tiny_id: tinyId }) },
    )
  }
}
