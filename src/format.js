export function pick(source, keys, fallback = '') {
  if (source == null || typeof source !== 'object') return fallback
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== null && source[key] !== '') {
      return source[key]
    }
  }
  return fallback
}

export function asList(value, keys = []) {
  if (Array.isArray(value)) return value.filter((item) => item && typeof item === 'object')
  if (value && typeof value === 'object') {
    for (const key of keys) {
      if (Array.isArray(value[key])) return value[key].filter((item) => item && typeof item === 'object')
    }
    for (const item of Object.values(value)) {
      if (Array.isArray(item) && item.length && typeof item[0] === 'object') {
        return item.filter((entry) => entry && typeof entry === 'object')
      }
    }
  }
  return []
}

export function truncate(text, limit = 120) {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim()
  return value.length <= limit ? value : `${value.slice(0, Math.max(0, limit - 1))}…`
}

export function formatTime(value) {
  if (!value) return ''
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.replace('T', ' ').slice(0, 19)
  const seconds = Number(value)
  if (!Number.isFinite(seconds) || seconds <= 0) return String(value)
  const date = new Date(seconds > 1e12 ? seconds : seconds * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function parseDuration(text) {
  const raw = String(text ?? '').trim()
  if (!raw) return 600
  const direct = Number(raw)
  if (Number.isFinite(direct) && direct > 0) return Math.max(60, Math.floor(direct))
  // 纯数字按分钟处理；命令行禁言接口也有最短时长限制。
  const match = raw.match(/^(\d+(?:\.\d+)?)\s*(秒|分钟|分|小时|时|天|日)?/)
  if (!match) return 600
  const amount = Number(match[1])
  const unit = match[2] || '分'
  const factor = {
    秒: 1,
    分: 60,
    分钟: 60,
    时: 3600,
    小时: 3600,
    日: 86400,
    天: 86400,
  }[unit] || 60
  return Math.max(60, Math.floor(amount * factor))
}

export function splitPost(text) {
  const raw = String(text ?? '').trim()
  const index = raw.indexOf('|')
  if (index < 0) return { title: '', content: raw }
  return {
    title: raw.slice(0, index).trim(),
    content: raw.slice(index + 1).trim(),
  }
}

const MARKDOWN_PATTERN = /(^|\n)\s*(#{1,6}\s|[-*+]\s+|\d+[.)]\s+|>\s+)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)]+\))|(`[^`]+`)/

export function looksLikeMarkdown(text) {
  return MARKDOWN_PATTERN.test(String(text ?? ''))
}

export function stripMarkup(text) {
  return String(text ?? '')
    .replace(/<at\b[^>]*>([\s\S]*?)<\/at>/gi, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim()
}

export function extractShareUrl(data, seen = new Set()) {
  if (!data || typeof data !== 'object' || seen.has(data)) return ''
  seen.add(data)
  for (const key of ['share_url', 'shareUrl', 'url', 'short_url', 'feed_url', 'shareLink']) {
    const value = data[key]
    if (typeof value === 'string' && /^https?:\/\//i.test(value)) return value
  }
  for (const value of Object.values(data)) {
    if (value && typeof value === 'object') {
      const found = extractShareUrl(value, seen)
      if (found) return found
    }
  }
  return ''
}

export function normalizeFeed(item = {}) {
  const info = item.feed_info && typeof item.feed_info === 'object' ? item.feed_info : item
  const feed = item.feed && typeof item.feed === 'object' ? item.feed : info
  const id = String(pick(feed, ['feed_id', 'feedId', 'id'], ''))
  return {
    id,
    title: String(pick(feed, ['title', 'feed_title'], '')),
    content: String(pick(feed, ['content', 'content_snippet', 'summary', 'abstract'], '')),
    createTime: String(pick(feed, ['create_time_raw', 'createTimeRaw', 'create_time', 'createTime'], '')),
    createText: String(pick(feed, ['create_time', 'createTime', 'create_time_text'], '')),
    author: String(pick(feed, ['author', 'author_name', 'nick', 'nickname', 'user_name'], '')),
    comments: pick(feed, ['comment_count', 'commentCount', 'comments', 'reply_count'], 0),
    likes: pick(feed, ['prefer_count', 'like_count', 'likeCount', 'likes', 'digg_count'], 0),
    shareUrl: extractShareUrl(feed),
    channelName: String(pick(feed, ['channel_name', 'channelName', 'sub_channel_name'], '')),
    raw: item,
  }
}

export function normalizeMember(item = {}) {
  const user = item.user && typeof item.user === 'object' ? item.user : item
  return {
    tinyId: String(pick(item, ['tiny_id', 'tinyId', 'member_id', 'memberId', 'id'], pick(user, ['tiny_id', 'tinyId', 'id'], ''))),
    nickname: String(pick(item, ['nick', 'nickname', 'name', 'user_name'], pick(user, ['nick', 'nickname', 'name'], ''))),
    userId: String(pick(user, ['id', 'user_id', 'userId', 'openid', 'member_openid'], '')),
    role: String(pick(item, ['role', 'role_name', 'roleName', 'member_role'], '')),
    raw: item,
  }
}

export function formatFeedLine(feed, index) {
  const title = feed.title || truncate(feed.content, 48) || '（无文本）'
  const time = feed.createText || formatTime(feed.createTime)
  const meta = [feed.author, time && `⏰ ${time}`, feed.comments !== '' && `💬 ${feed.comments}`, feed.likes !== '' && `👍 ${feed.likes}`]
    .filter(Boolean)
    .join(' · ')
  return `${index + 1}. ${title}\n   ID：${feed.id}${meta ? `\n   ${meta}` : ''}${feed.shareUrl ? `\n   ${feed.shareUrl}` : ''}`
}

export function parseMemberTarget(text, elements = []) {
  const raw = String(text ?? '').trim()
  const at = elements.find((element) => element?.type === 'at' || element?.type === 'mention')
  const atId = at ? String(at.attrs?.id ?? at.attrs?.userId ?? at.attrs?.tinyId ?? '') : ''
  const atName = at ? String(at.attrs?.name ?? at.attrs?.nick ?? at.attrs?.displayName ?? '') : ''
  if (atId) {
    return { value: atId, name: atName || raw.replace(/<[^>]+>/g, '').trim(), fromMention: true }
  }
  return { value: raw, name: raw, fromMention: false }
}
