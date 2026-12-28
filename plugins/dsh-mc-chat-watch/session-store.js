/**
 * 会话级配置存储（dsh-mc-chat-watch）。
 *
 * 每个 sessionId 一条配置：{ enabled, config, updatedAt }。
 * 文件：$DSH_HOME/mc-chat-watch/sessions.json
 * 写：串行队列 + 临时文件原子替换；读：内存（引擎/路由是同步读）。
 * 原文件损坏时只读不写（避免静默覆盖用户数据）。
 */
import { readFileSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { randomBytes } from 'node:crypto'

export const STORE_VERSION = 1

export function isValidSessionId(value) {
  return typeof value === 'string' && /^session-[A-Za-z0-9_-]{1,160}$/.test(value)
}

export function resolveStoreDir() {
  const raw = typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : ''
  const home = raw !== '' ? raw : join(homedir(), '.dsh')
  return join(home, 'mc-chat-watch')
}

const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

export function createSessionStore(directory, { onWarn } = {}) {
  const path = join(directory, 'sessions.json')
  let sessions = {}
  let loadError = ''
  let existed = false
  const warn = (m) => { try { onWarn?.(m) } catch { /* ignore */ } }

  const adopt = (parsed) => {
    if (!isRecord(parsed) || parsed.version !== STORE_VERSION || !isRecord(parsed.sessions)) {
      throw new Error('unexpected schema')
    }
    const out = {}
    for (const [id, rec] of Object.entries(parsed.sessions)) {
      if (!isValidSessionId(id) || !isRecord(rec)) continue
      out[id] = {
        enabled: rec.enabled === true,
        config: isRecord(rec.config) ? rec.config : {},
        updatedAt: Number.isFinite(rec.updatedAt) ? rec.updatedAt : 0,
      }
    }
    return out
  }

  try {
    const text = readFileSync(path, 'utf8')
    sessions = adopt(JSON.parse(text))
    existed = true
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      loadError = String(error?.message ?? error)
      warn(`会话配置存储读取失败（${path}）：${loadError}。为保护原文件，修复前不会写入。`)
    }
  }

  let queue = Promise.resolve()
  const serialized = (task) => {
    const run = queue.then(task, task)
    queue = run.then(() => {}, () => {})
    return run
  }

  const publish = async (next) => {
    await mkdir(directory, { recursive: true })
    const temp = join(directory, `.sessions.${process.pid}.${randomBytes(6).toString('hex')}.tmp`)
    try {
      await writeFile(temp, JSON.stringify({ version: STORE_VERSION, sessions: next }, null, 2) + '\n', 'utf8')
      let lastError
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          await rename(temp, path)
          lastError = undefined
          break
        } catch (error) {
          lastError = error
          if (!['EPERM', 'EACCES', 'EBUSY'].includes(error?.code)) break
          await new Promise(r => setTimeout(r, 40 * (attempt + 1)))
        }
      }
      if (lastError !== undefined) throw lastError
    } finally {
      await rm(temp, { force: true }).catch(() => {})
    }
  }

  return {
    path,
    get loadError() { return loadError },
    get existed() { return existed },
    get(sessionId) {
      if (!isValidSessionId(sessionId)) return undefined
      const r = sessions[sessionId]
      return r === undefined ? undefined : { enabled: r.enabled, config: { ...r.config }, updatedAt: r.updatedAt }
    },
    all() {
      return Object.fromEntries(Object.entries(sessions).map(([id, r]) => [id, { ...r, config: { ...r.config } }]))
    },
    put(sessionId, record) {
      if (!isValidSessionId(sessionId)) return Promise.reject(new Error('invalid session id'))
      return serialized(async () => {
        if (loadError !== '') throw new Error(`会话配置存储损坏或版本不兼容，已停止写入：${path}`)
        const next = {
          ...sessions,
          [sessionId]: {
            enabled: record.enabled === true,
            config: { ...record.config },
            updatedAt: Number.isFinite(record.updatedAt) ? record.updatedAt : Date.now(),
          },
        }
        await publish(next)
        sessions = next
        existed = true
      })
    },
    delete(sessionId) {
      if (!isValidSessionId(sessionId)) return Promise.resolve(false)
      return serialized(async () => {
        if (loadError !== '') throw new Error(`会话配置存储损坏或版本不兼容，已停止写入：${path}`)
        if (!Object.hasOwn(sessions, sessionId)) return false
        const next = { ...sessions }
        delete next[sessionId]
        await publish(next)
        sessions = next
        return true
      })
    },
  }
}
