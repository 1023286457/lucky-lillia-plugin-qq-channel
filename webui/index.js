import { createElement as h, useCallback, useEffect, useState } from 'react'
import { SchemaForm, usePluginConfig, usePluginContext } from '@luckylillia-dev/plugin-sdk/webui'

let webuiCsrfToken = ''

const CSS = `
.qqc-root { color: var(--text-primary, #f5f7fb); padding: 4px 2px 28px; }
.qqc-hero { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; margin-bottom:18px; }
.qqc-title { font-size:24px; line-height:1.25; margin:0 0 6px; font-weight:750; letter-spacing:.2px; }
.qqc-sub { color:var(--text-secondary, rgba(235,240,255,.68)); font-size:13px; margin:0; line-height:1.6; }
.qqc-bot { min-width:220px; }
.qqc-tabs { display:flex; gap:8px; flex-wrap:wrap; margin:18px 0; padding:5px; border:1px solid var(--border-color,rgba(255,255,255,.09)); border-radius:14px; background:var(--glass-bg,rgba(255,255,255,.045)); width:max-content; max-width:100%; }
.qqc-tab { border:0; background:transparent; color:var(--text-secondary,rgba(235,240,255,.68)); padding:9px 15px; border-radius:10px; cursor:pointer; font:inherit; font-size:13px; white-space:nowrap; }
.qqc-tab.active { color:#fff; background:linear-gradient(135deg,var(--accent,#8b5cf6),var(--accent-strong,#ec4899)); box-shadow:0 8px 22px rgba(139,92,246,.28); }
.qqc-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(330px,1fr)); gap:16px; align-items:start; }
.qqc-card { background:var(--glass-bg,rgba(255,255,255,.055)); border:1px solid var(--border-color,rgba(255,255,255,.1)); border-radius:18px; padding:18px; box-shadow:0 18px 45px rgba(0,0,0,.16); backdrop-filter:blur(18px); }
.qqc-card h3 { margin:0 0 14px; font-size:16px; font-weight:720; }
.qqc-card h4 { margin:18px 0 9px; font-size:13px; color:var(--text-secondary,rgba(235,240,255,.68)); }
.qqc-row { display:flex; gap:9px; align-items:center; flex-wrap:wrap; margin:10px 0; }
.qqc-field { display:flex; flex-direction:column; gap:6px; margin:12px 0; }
.qqc-field label { font-size:12px; color:var(--text-secondary,rgba(235,240,255,.72)); }
.qqc-input, .qqc-select { width:100%; box-sizing:border-box; border:1px solid var(--border-color,rgba(255,255,255,.12)); background:var(--input-bg,rgba(0,0,0,.22)); color:var(--text-primary,#fff); border-radius:11px; padding:10px 12px; outline:none; font:inherit; font-size:13px; }
.qqc-input:focus, .qqc-select:focus { border-color:var(--accent,#8b5cf6); box-shadow:0 0 0 3px rgba(139,92,246,.18); }
.qqc-select option { color:#111; }
.qqc-btn { border:1px solid var(--border-color,rgba(255,255,255,.13)); background:rgba(255,255,255,.08); color:var(--text-primary,#fff); border-radius:11px; padding:9px 13px; cursor:pointer; font:inherit; font-size:13px; transition:transform .12s ease,background .12s ease,opacity .12s; }
.qqc-btn:hover:not(:disabled) { background:rgba(255,255,255,.14); transform:translateY(-1px); }
.qqc-btn:disabled { opacity:.55; cursor:not-allowed; }
.qqc-btn-primary { border-color:transparent; background:linear-gradient(135deg,var(--accent,#8b5cf6),var(--accent-strong,#ec4899)); box-shadow:0 9px 24px rgba(236,72,153,.24); }
.qqc-btn-danger { border-color:rgba(248,113,113,.38); background:rgba(239,68,68,.16); color:#fecaca; }
.qqc-btn-sm { padding:6px 9px; font-size:12px; border-radius:9px; }
.qqc-pill { display:inline-flex; align-items:center; gap:6px; border-radius:999px; padding:4px 9px; font-size:12px; border:1px solid rgba(255,255,255,.1); background:rgba(255,255,255,.07); color:var(--text-secondary,rgba(235,240,255,.78)); }
.qqc-pill.ok { color:#bbf7d0; border-color:rgba(34,197,94,.3); background:rgba(34,197,94,.13); }
.qqc-pill.bad { color:#fecaca; border-color:rgba(239,68,68,.32); background:rgba(239,68,68,.14); }
.qqc-pill.warn { color:#fde68a; border-color:rgba(245,158,11,.32); background:rgba(245,158,11,.14); }
.qqc-dot { width:7px; height:7px; border-radius:50%; background:currentColor; box-shadow:0 0 10px currentColor; }
.qqc-muted { color:var(--text-secondary,rgba(235,240,255,.62)); font-size:12px; line-height:1.65; }
.qqc-error { border:1px solid rgba(239,68,68,.32); background:rgba(239,68,68,.13); color:#fecaca; border-radius:12px; padding:10px 12px; font-size:13px; line-height:1.55; margin:12px 0; white-space:pre-wrap; word-break:break-word; }
.qqc-notice { border:1px solid rgba(245,158,11,.32); background:rgba(245,158,11,.12); color:#fde68a; border-radius:12px; padding:10px 12px; font-size:12px; line-height:1.65; margin:12px 0; }
.qqc-qr { display:flex; justify-content:center; align-items:center; min-height:248px; padding:14px; border-radius:16px; background:#fff; margin:14px 0; }
.qqc-qr img { width:220px; height:220px; object-fit:contain; }
.qqc-qr .qqc-muted { color:#64748b; }
.qqc-qr-logged { color:#166534; font-weight:650; line-height:1.7; text-align:center; max-width:260px; }
.qqc-list { display:flex; flex-direction:column; gap:10px; margin-top:12px; }
.qqc-subhead { margin-top:16px; padding-top:14px; border-top:1px solid var(--border-color,rgba(255,255,255,.09)); font-weight:680; font-size:13px; }
.qqc-item { border:1px solid var(--border-color,rgba(255,255,255,.09)); background:rgba(0,0,0,.14); border-radius:13px; padding:12px; }
.qqc-item-title { font-weight:680; font-size:13px; margin-bottom:5px; word-break:break-all; }
.qqc-item-meta { color:var(--text-secondary,rgba(235,240,255,.62)); font-size:12px; line-height:1.6; word-break:break-all; }
.qqc-actions { display:flex; gap:7px; flex-wrap:wrap; margin-top:10px; }
.qqc-table-wrap { overflow:auto; border:1px solid var(--border-color,rgba(255,255,255,.09)); border-radius:13px; }
.qqc-table { width:100%; border-collapse:collapse; min-width:640px; font-size:12px; }
.qqc-table th { text-align:left; color:var(--text-secondary,rgba(235,240,255,.65)); font-weight:650; padding:10px 12px; background:rgba(255,255,255,.045); position:sticky; top:0; }
.qqc-table td { padding:10px 12px; border-top:1px solid var(--border-color,rgba(255,255,255,.07)); vertical-align:top; line-height:1.55; word-break:break-word; }
.qqc-code { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:11px; opacity:.78; }
.qqc-scroll { max-height:430px; overflow:auto; padding-right:3px; }
.qqc-empty { padding:22px 12px; text-align:center; color:var(--text-muted,rgba(235,240,255,.48)); font-size:13px; }
@media (max-width: 760px) { .qqc-hero { flex-direction:column; } .qqc-bot { width:100%; min-width:0; } .qqc-title { font-size:21px; } .qqc-card { padding:15px; border-radius:15px; } .qqc-tabs { width:100%; overflow:auto; } }
`

function Button({ children, primary, danger, small, loading, disabled, ...rest }) {
  return h('button', {
    type: 'button',
    className: `qqc-btn ${primary ? 'qqc-btn-primary' : ''} ${danger ? 'qqc-btn-danger' : ''} ${small ? 'qqc-btn-sm' : ''}`,
    disabled: disabled || loading,
    ...rest,
  }, loading ? '处理中…' : children)
}

function Card({ title, extra, children, className = '' }) {
  return h('section', { className: `qqc-card ${className}` },
    title ? h('div', { className: 'qqc-row', style: { justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 } },
      h('h3', { style: { margin: 0 } }, title), extra) : null,
    children)
}

function Pill({ tone = '', children }) {
  return h('span', { className: `qqc-pill ${tone}` }, h('span', { className: 'qqc-dot' }), children)
}

function ConfigCard() {
  const config = usePluginConfig()
  if (!config.value) {
    return h(Card, { title: 'CLI 与 Token' }, h('div', { className: 'qqc-muted' }, '正在读取插件配置…'))
  }
  return h(Card, { title: 'CLI 与 Token' },
    h('div', { className: 'qqc-muted', style: { marginBottom: 12 } },
      'Token 使用 LLBot 密钥框保存；选择“扫码/本机凭据”后会忽略 Token，使用 CLI 扫码登录信息。修改并保存后插件会自动重载。'),
    h('div', { className: 'qqc-field' },
      h('label', null, '鉴权方式'),
      h('select', {
        className: 'qqc-select',
        value: config.value.authMode || 'auto',
        onChange: async (event) => {
          const next = { ...config.value, authMode: event.target.value }
          config.setValue(next)
          const saved = await config.save(next)
          if (saved) window.location.reload()
        },
      },
      h('option', { value: 'auto' }, '自动：有 Token 优先，否则使用扫码凭据'),
      h('option', { value: 'token' }, '仅 Token'),
      h('option', { value: 'qrcode' }, '扫码/本机凭据')),
    ),
    config.schema
      ? h(SchemaForm, {
          schema: config.schema,
          value: config.value,
          onChange: config.setValue,
          errors: config.errors,
          onClearSecret: config.clearSecret,
          fields: ['cliPath', 'channelToken'],
        })
      : null,
    h('div', { className: 'qqc-row', style: { marginTop: 14 } },
      h(Button, {
        primary: true,
        loading: config.saving,
        onClick: async () => {
          const saved = await config.save()
          if (saved) window.location.reload()
        },
      }, '保存配置'),
      h('span', { className: 'qqc-muted' }, '保存后约需数秒重启')),
  )
}

function LoginPanel({ status, botSid, api, refresh }) {
  const [qr, setQr] = useState(null)
  const [busy, setBusy] = useState('')

  const start = async () => {
    setBusy('start')
    try {
      const data = await api('/login/start', { method: 'POST', body: { botSid, force: true } })
      setQr(data)
    } finally {
      setBusy('')
    }
  }

  const poll = async () => {
    setBusy('poll')
    try {
      const data = await api('/login/poll', { method: 'POST', body: { botSid } })
      if (data.authorized) {
        setQr(null)
        await refresh()
      } else {
        setQr((current) => ({ ...(current || {}), pollStatus: data.status || 'waiting' }))
      }
    } finally {
      setBusy('')
    }
  }

  const auth = status?.auth || {}
  const mode = auth.mode || 'auto'
  return h(Card, {
    title: '扫码授权',
    extra: auth.authorized ? h(Pill, { tone: 'ok' }, '已登录') : h(Pill, { tone: auth.tokenConfigured ? 'warn' : 'bad' }, auth.tokenConfigured ? 'Token 优先' : '未登录'),
  },
    auth.tokenSaved && mode !== 'qrcode'
      ? h('div', { className: 'qqc-notice' }, '当前仍为 Token 优先模式。若要使用扫码账号，请在右侧“CLI 与 Token”中把鉴权方式改为“扫码/本机凭据”并保存，然后再生成二维码。')
      : null,
    h('div', { className: 'qqc-grid', style: { gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))' } },
      h('div', null,
        h('div', { className: 'qqc-muted' }, '授权状态'),
        h('div', { className: 'qqc-row', style: { marginTop: 8 } },
          auth.authorized ? h(Pill, { tone: 'ok' }, 'CLI 登录有效') : h(Pill, { tone: 'bad' }, '未检测到有效登录')),
        auth.error ? h('div', { className: 'qqc-muted', style: { marginTop: 8 } }, auth.error) : null,
        h('div', { className: 'qqc-row', style: { marginTop: 14 } },
          h(Button, { primary: true, loading: busy === 'start', onClick: start }, qr ? '重新生成二维码' : '生成登录二维码')),
        h('div', { className: 'qqc-muted', style: { marginTop: 12 } },
          '若已填写 Token 且未强制生成，接口会提示先清空 Token；也可直接使用下方按钮强制扫码。'),
      ),
      h('div', null,
        qr?.qrImage
          ? h('div', { className: 'qqc-qr' }, h('img', { src: qr.qrImage, alt: '腾讯频道登录二维码' }))
          : h('div', { className: 'qqc-qr' },
              auth.authorized
                ? h('div', { className: 'qqc-qr-logged' }, '当前 CLI 登录有效，可直接在“频道与位置”中操作。如需切换账号，可强制生成新的二维码。')
                : h('div', { className: 'qqc-muted' }, '二维码将显示在这里')),
        qr?.url ? h('div', { className: 'qqc-muted', style: { wordBreak: 'break-all' } }, '授权链接：', qr.url) : null,
        qr?.pollStatus ? h('div', { className: 'qqc-muted', style: { marginTop: 8 } }, '当前状态：', qr.pollStatus) : null,
        h('div', { className: 'qqc-row' },
          h(Button, { loading: busy === 'poll', disabled: !qr, onClick: poll }, '我已扫码，轮询登录')))
    )
  )
}

function GuildPanel({ botSid, api, status, refresh }) {
  const [guilds, setGuilds] = useState([])
  const [channels, setChannels] = useState([])
  const [guildId, setGuildId] = useState('')
  const [channelId, setChannelId] = useState('')
  const [guildName, setGuildName] = useState('')
  const [busy, setBusy] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searchToken, setSearchToken] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchMessage, setSearchMessage] = useState('')
  const [adding, setAdding] = useState('')

  const upsertGuild = (guild) => {
    setGuilds((current) => [guild, ...current.filter((item) => item.id !== guild.id)])
  }

  const loadGuilds = async () => {
    setBusy('guilds')
    setError('')
    try {
      const params = new URLSearchParams({ fresh: '1' })
      if (botSid) params.set('botSid', botSid)
      const data = await api(`/guilds?${params.toString()}`)
      setGuilds(data || [])
      setLoaded(true)
    } catch (caught) {
      setError(caught?.message || '读取频道失败')
    } finally {
      setBusy('')
    }
  }

  const selectGuild = async (guild) => {
    setGuildId(guild.id)
    setGuildName(guild.name)
    setChannelId('')
    setChannels([])
    setBusy('channels')
    setError('')
    try {
      const data = await api(`/channels?guildId=${encodeURIComponent(guild.id)}`)
      setChannels(data || [])
    } catch (caught) {
      setError(caught?.message || '读取版块失败')
    } finally {
      setBusy('')
    }
  }

  const addGuildById = async (rawId, fallbackName = '') => {
    const guildIdToAdd = String(rawId || '').trim()
    if (!/^\d{5,}$/.test(guildIdToAdd)) {
      setError('请输入正确的数字频道号，例如 123456789')
      return
    }
    setAdding(guildIdToAdd)
    setError('')
    setSearchMessage('')
    try {
      const saved = await api('/guild-add', {
        method: 'POST',
        body: { botSid, guildId: guildIdToAdd, name: fallbackName },
      })
      const guild = { ...saved, source: 'manual' }
      upsertGuild(guild)
      setLoaded(true)
      setQuery('')
      setSearchResults([])
      setSearchToken('')
      await selectGuild(guild)
    } catch (caught) {
      setError(caught?.message || '添加频道失败')
    } finally {
      setAdding('')
    }
  }

  const searchGuilds = async (more = false) => {
    const keyword = query.trim()
    if (!keyword) {
      setError('请输入要搜索的频道名称')
      return
    }
    setSearching(true)
    setError('')
    setSearchMessage('')
    try {
      const token = more ? searchToken : ''
      const data = await api(`/guild-search?keyword=${encodeURIComponent(keyword)}${token ? `&nextPageToken=${encodeURIComponent(token)}` : ''}`)
      const items = Array.isArray(data?.items) ? data.items : []
      setSearchResults((current) => {
        if (!more) return items
        const seen = new Set(current.map((item) => item.id))
        return [...current, ...items.filter((item) => !seen.has(item.id))]
      })
      setSearchToken(data?.nextPageToken || '')
      if (!items.length && !more) setSearchMessage('没有搜索到相关频道，请换个关键词试试。')
    } catch (caught) {
      setError(caught?.message || '搜索频道失败')
    } finally {
      setSearching(false)
    }
  }

  const bind = async () => {
    if (!guildId) return
    setBusy('bind')
    try {
      await api('/bind', { method: 'POST', body: { botSid, guildId, channelId, guildName } })
      await refresh()
    } finally {
      setBusy('')
    }
  }

  return h('div', { className: 'qqc-grid' },
    h(Card, { title: '频道与版块' },
      h('div', { className: 'qqc-row' },
        h(Button, { primary: true, loading: busy === 'guilds', onClick: loadGuilds }, '读取我的频道')),
      error ? h('div', { className: 'qqc-error' }, error) : null,
      h('div', { className: 'qqc-list qqc-scroll' },
        guilds.length === 0
          ? h('div', { className: 'qqc-empty' },
              loaded
                ? '没有获取到账号频道。可以在下方输入频道号添加，或搜索频道名称。'
                : '尚未读取频道。确认 CLI 已登录后点击上方按钮，或在下方手动添加频道。')
          : guilds.map((guild) => h('div', { key: guild.id, className: 'qqc-item' },
              h('div', { className: 'qqc-item-title' },
                guild.name || guild.id,
                guild.source === 'manual' ? ' · 手动添加' : ''),
              h('div', { className: 'qqc-item-meta qqc-code' },
                guild.id,
                guild.memberCount ? ` · ${guild.memberCount} 人` : '',
                guild.guildNumber ? ` · ${guild.guildNumber}` : ''),
              h('div', { className: 'qqc-actions' }, h(Button, { small: true, onClick: () => selectGuild(guild), loading: busy === 'channels' && guildId === guild.id }, '读取版块'))))),
      h('div', { className: 'qqc-subhead' }, '添加 / 搜索频道'),
      h('div', { className: 'qqc-field' },
        h('label', null, '频道号或频道名称'),
        h('input', {
          className: 'qqc-input',
          value: query,
          onChange: (e) => setQuery(e.target.value),
          placeholder: '输入频道号，或输入名称后点“搜索名称”',
          onKeyDown: (e) => {
            if (e.key === 'Enter') {
              if (/^\d{5,}$/.test(query.trim())) addGuildById(query)
              else searchGuilds(false)
            }
          },
        })),
      h('div', { className: 'qqc-row' },
        h(Button, { small: true, loading: adding !== '' && adding === query.trim(), onClick: () => addGuildById(query) }, '按频道号添加'),
        h(Button, { small: true, loading: searching, onClick: () => searchGuilds(false) }, '搜索名称')),
      h('div', { className: 'qqc-muted', style: { marginTop: 8 } }, '按频道号添加会校验频道是否存在；搜索会列出公开腾讯频道，点击结果里的“添加”即可保存到本地列表。'),
      searchMessage ? h('div', { className: 'qqc-muted', style: { marginTop: 8 } }, searchMessage) : null,
      searchResults.length > 0 ? h('div', { className: 'qqc-list qqc-scroll', style: { marginTop: 10 } },
        searchResults.map((item) => {
          const added = guilds.some((guild) => guild.id === item.id)
          return h('div', { key: `search-${item.id}`, className: 'qqc-item' },
            h('div', { className: 'qqc-item-title' }, item.name || item.id),
            h('div', { className: 'qqc-item-meta qqc-code' },
              item.id,
              item.memberCount ? ` · ${item.memberCount} 人` : '',
              item.guildNumber ? ` · ${item.guildNumber}` : ''),
            h('div', { className: 'qqc-actions' },
              h(Button, {
                small: true,
                disabled: added,
                loading: adding === item.id,
                onClick: () => addGuildById(item.id, item.name),
              }, added ? '已添加' : '添加')))
        }),
        searchToken ? h('div', { className: 'qqc-row' },
          h(Button, { small: true, loading: searching, onClick: () => searchGuilds(true) }, '加载更多')) : null) : null,
    ),
    h(Card, { title: '绑定发帖位置' },
      h('div', { className: 'qqc-field' },
        h('label', null, '频道 ID'),
        h('input', { className: 'qqc-input', value: guildId, onChange: (e) => setGuildId(e.target.value), placeholder: '例如 123456789' })),
      h('div', { className: 'qqc-field' },
        h('label', null, '版块 ID（可留空自动选择）'),
        h('input', { className: 'qqc-input', value: channelId, onChange: (e) => setChannelId(e.target.value), placeholder: '留空时尝试选择全部/帖子广场' })),
      channels.length > 0 ? h('div', { className: 'qqc-field' },
        h('label', null, '从读取结果选择'),
        h('select', { className: 'qqc-select', value: channelId, onChange: (e) => {
          const selected = channels.find((item) => item.id === e.target.value)
          setChannelId(e.target.value)
          if (selected) setGuildName((current) => current || guildName)
        } },
        h('option', { value: '' }, '自动选择'),
        channels.map((item) => h('option', { key: item.id, value: item.id }, `${item.name || item.id}（${item.id}）`)))) : null,
      h('div', { className: 'qqc-row' },
        h(Button, { primary: true, loading: busy === 'bind', onClick: bind }, '绑定为主位置')),
      h('div', { className: 'qqc-muted', style: { marginTop: 12 } }, '绑定后，聊天指令和页面发帖都会使用该位置；可在下方管理多个位置。'),
    ),
    h(Card, { title: `已保存位置（${status?.targets?.length || 0}）` },
      h('div', { className: 'qqc-list' },
        (status?.targets || []).length === 0
          ? h('div', { className: 'qqc-empty' }, '还没有绑定发帖位置。')
          : status.targets.map((target, index) => h('div', { key: `${target.guildId}:${target.channelId}:${index}`, className: 'qqc-item' },
              h('div', { className: 'qqc-item-title' },
                index === (status.currentTarget || 0) ? '⭐ ' : '',
                target.guildName || target.guildId, ' / ', target.channelName || target.channelId || '自动'),
              h('div', { className: 'qqc-item-meta qqc-code' }, `频道 ${target.guildId} · 版块 ${target.channelId || '未指定'}`),
              h('div', { className: 'qqc-actions' },
                index !== (status.currentTarget || 0)
                  ? h(Button, { small: true, onClick: async () => {
                      await api('/set-primary', { method: 'POST', body: { botSid, index } })
                      await refresh()
                    } }, '设为主位置')
                  : h(Pill, { tone: 'ok' }, '当前主位置'),
                h(Button, {
                  small: true, danger: true,
                  onClick: async () => {
                    if (!window.confirm(`确认移除第 ${index + 1} 个发帖位置？`)) return
                    await api('/remove-target', { method: 'POST', body: { botSid, index } })
                    await refresh()
                  },
                }, '移除'))))),
    )
  )
}

function RecordsPanel({ status }) {
  const records = status?.records || []
  return h(Card, { title: `最近操作（${records.length}）` },
    records.length === 0
      ? h('div', { className: 'qqc-empty' }, '暂无操作记录。')
      : h('div', { className: 'qqc-table-wrap' },
        h('table', { className: 'qqc-table' },
          h('thead', null, h('tr', null, h('th', null, '状态'), h('th', null, '时间'), h('th', null, '动作'), h('th', null, '详情'))),
          h('tbody', null, records.map((record) => h('tr', { key: record.id },
            h('td', null, record.ok ? h(Pill, { tone: 'ok' }, '成功') : h(Pill, { tone: 'bad' }, '失败')),
            h('td', { className: 'qqc-code' }, new Date(record.time).toLocaleString('zh-CN')),
            h('td', null, record.action),
            h('td', { className: 'qqc-muted' }, record.detail)))))))
}

function ManagerPage() {
  const ctx = usePluginContext()
  const [tab, setTab] = useState('login')
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const [botSid, setBotSid] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const api = useCallback(async (path, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD' && !webuiCsrfToken) {
      const bootstrap = await ctx.fetch('/api/qq-channel/status', { headers: { 'Content-Type': 'application/json' } })
      const payload = await bootstrap.json().catch(() => null)
      if (bootstrap.ok && payload?.success && payload.data?.csrfToken) webuiCsrfToken = payload.data.csrfToken
    }
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) }
    if (method !== 'GET' && method !== 'HEAD' && webuiCsrfToken) {
      headers['X-QQ-Channel-CSRF'] = webuiCsrfToken
    }
    const response = await ctx.fetch(`/api/qq-channel${path}`, {
      ...options,
      headers,
      body: options.body ? JSON.stringify(options.body) : options.body,
    })
    let payload = null
    try { payload = await response.json() } catch { payload = null }
    if (!response.ok || payload?.success === false) {
      throw new Error(payload?.message || `HTTP ${response.status}`)
    }
    if (payload?.data?.csrfToken) webuiCsrfToken = payload.data.csrfToken
    return payload.data
  }, [ctx])

  const refresh = useCallback(async () => {
    setRefreshing(true)
    setError('')
    try {
      const query = botSid ? `?botSid=${encodeURIComponent(botSid)}` : ''
      const data = await api(`/status${query}`)
      setStatus(data)
      if (!botSid && data.bots?.[0]?.sid) setBotSid(data.bots[0].sid)
    } catch (caught) {
      setError(caught.message)
      try {
        const botResponse = await ctx.fetch('/api/bots')
        if (botResponse.ok) {
          const botPayload = await botResponse.json()
          const bots = Array.isArray(botPayload?.data) ? botPayload.data : []
          setStatus((current) => ({ ...(current || {}), bots }))
          if (!botSid && bots[0]?.sid) {
            setBotSid(bots[0].sid)
          }
        }
      } catch {
        // 核心 Bot 列表也不可用时保留原始接口错误。
      }
    } finally {
      setRefreshing(false)
    }
  }, [api, botSid])

  useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const bots = status?.bots || []
  const tabs = [
    ['login', '登录与 Token'],
    ['guild', '频道与位置'],
    ['records', '操作记录'],
  ]

  return h('div', { className: 'qqc-root' },
    h('div', { className: 'qqc-hero' },
      h('div', null,
        h('h2', { className: 'qqc-title' }, '腾讯频道'),
        h('p', { className: 'qqc-sub' }, 'Token 与扫码授权、频道版块绑定、发帖位置和最近操作记录。版本 0.1.1。')),
      h('div', { className: 'qqc-bot' },
        h('label', { className: 'qqc-muted' }, '管理的 LLBot 账号'),
        h('select', {
          className: 'qqc-select',
          value: botSid,
          onChange: (event) => setBotSid(event.target.value),
          style: { marginTop: 6 },
        },
        bots.length === 0 ? h('option', { value: '' }, '暂无已连接 Bot') : bots.map((bot) => h('option', { key: bot.sid, value: bot.sid }, `${bot.name ? `${bot.name} ` : ''}${bot.platform}:${bot.selfId || bot.sid}`)))),
    ),
    error ? h('div', { className: 'qqc-error' }, error) : null,
    status?.storeError ? h('div', { className: 'qqc-notice' }, status.storeError) : null,
    h('div', { className: 'qqc-tabs' }, tabs.map(([id, label]) =>
      h('button', { key: id, className: `qqc-tab ${tab === id ? 'active' : ''}`, onClick: () => setTab(id) }, label))),
    tab === 'login' ? h('div', { className: 'qqc-grid' },
      h(LoginPanel, { status, botSid, api, refresh }),
      h(ConfigCard)) : null,
    tab === 'guild' ? h(GuildPanel, { botSid, api, status, refresh }) : null,
    tab === 'records' ? h(RecordsPanel, { status }) : null,
    h('div', { className: 'qqc-row', style: { marginTop: 18 } },
      h(Button, { small: true, loading: refreshing, onClick: refresh }, '刷新页面状态')),
  )
}

export default function apply(ctx) {
  ctx.style('llbot-qq-channel-webui', CSS, { scope: 'plugin', when: 'active' })
  ctx.page({
    id: 'qq-channel-manager',
    title: '腾讯频道',
    icon: 'message-square',
    order: 45,
    component: ManagerPage,
  })
}
