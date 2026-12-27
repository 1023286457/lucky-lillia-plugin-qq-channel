import fs from 'node:fs/promises'
import path from 'node:path'

function defaultState() {
  return {
    version: 1,
    targets: [],
    manualGuilds: [],
    currentTarget: 0,
    feedTokens: {},
    feedPages: {},
    records: [],
    ownFeeds: [],
    seq: 0,
  }
}

export class ChannelStore {
  constructor(filePath, state = defaultState()) {
    this.filePath = filePath
    this.state = state
    this.saveChain = Promise.resolve()
  }

  static async create(filePath) {
    const store = new ChannelStore(filePath)
    await store.load()
    return store
  }

  async load() {
    try {
      const text = await fs.readFile(this.filePath, 'utf8')
      const parsed = JSON.parse(text)
      this.state = { ...defaultState(), ...parsed }
      for (const key of ['targets', 'records', 'ownFeeds', 'manualGuilds']) {
        if (!Array.isArray(this.state[key])) this.state[key] = []
      }
      for (const key of ['feedTokens', 'feedPages']) {
        if (!this.state[key] || typeof this.state[key] !== 'object') this.state[key] = {}
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        // 损坏文件不覆盖，保留现场；插件仍可使用默认空状态。
        const backup = `${this.filePath}.corrupt-${Date.now()}`
        await fs.copyFile(this.filePath, backup).catch(() => {})
      }
      this.state = defaultState()
    }
    return this.state
  }

  async save() {
    this.saveChain = this.saveChain.then(async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true })
      const tmp = `${this.filePath}.tmp-${process.pid}-${Date.now()}`
      await fs.writeFile(tmp, JSON.stringify(this.state, null, 2), 'utf8')
      try {
        await fs.rename(tmp, this.filePath)
      } catch (error) {
        if (error?.code === 'EPERM' || error?.code === 'EEXIST') {
          await fs.copyFile(tmp, this.filePath)
          await fs.unlink(tmp).catch(() => {})
        } else {
          throw error
        }
      }
      await fs.copyFile(this.filePath, `${this.filePath}.bak`).catch(() => {})
    })
    await this.saveChain
  }

  async update(mutator) {
    const result = mutator(this.state)
    await this.save()
    return result
  }

  addRecord(action, detail = '', ok = true) {
    const record = {
      id: ++this.state.seq,
      time: new Date().toISOString(),
      action,
      detail: String(detail || '').slice(0, 1000),
      ok: Boolean(ok),
    }
    this.state.records.unshift(record)
    const limit = 100
    if (this.state.records.length > limit) this.state.records.length = limit
    return record
  }
}
