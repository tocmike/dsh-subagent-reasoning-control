import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'subagent-reasoning-control'
export const inject = ['configEditor', 'webServer']

const ROUTE = '/api/subagent-reasoning-control'
const STATE_FILE = '.subagent-reasoning-control.json'
const EFFORTS = Object.freeze(['low', 'medium', 'high', 'max'])
const DEFAULT_EFFORT = 'medium'
const TOOL_IDS = ['tool-subagent', 'tool-subagent-fork']
const MODEL_SETTINGS_ID = 'subagent-model-selection-settings'
const MAX_BODY_BYTES = 16 * 1024

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasOwn(object, key) {
  return isObject(object) && Object.prototype.hasOwnProperty.call(object, key)
}

function clone(value) {
  return value === undefined ? undefined : structuredClone(value)
}

function normalizeEffort(value) {
  if (EFFORTS.includes(value)) return value
  if (value === 'minimal') return 'low'
  return DEFAULT_EFFORT
}

function defaultState() {
  return { version: 1, enabled: false, effort: DEFAULT_EFFORT, saved: null }
}

function normalizeState(raw) {
  if (!isObject(raw)) return defaultState()
  return {
    version: 1,
    enabled: raw.enabled === true,
    effort: normalizeEffort(raw.effort),
    saved: isObject(raw.saved) ? raw.saved : null,
  }
}

function resolveProfileDir(editor) {
  const fromService = editor?.ownerContext?.profileContext?.dir
  if (typeof fromService === 'string' && fromService.length > 0) return fromService
  const here = path.dirname(fileURLToPath(import.meta.url))
  const parts = here.split(path.sep)
  const nodeModules = parts.lastIndexOf('node_modules')
  if (nodeModules > 0) return parts.slice(0, nodeModules).join(path.sep) || path.parse(here).root
  return path.resolve(here, '..')
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  res.end(body)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    req.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        fail(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!isObject(parsed)) throw new Error('请求体必须是 JSON 对象')
        resolve(parsed)
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', fail)
    req.on('aborted', () => fail(new Error('请求已中断')))
  })
}

function sameOriginRequest(req) {
  const origin = req.headers.origin
  if (origin === undefined) return true
  const host = req.headers.host
  if (typeof origin !== 'string' || typeof host !== 'string' || host.length === 0) return false
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

export function apply(ctx) {
  const getEditor = () => ctx.configEditor
  const statePath = path.join(resolveProfileDir(getEditor()), STATE_FILE)
  let state = loadState()
  let queue = Promise.resolve()

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms))
  }

  function isStaleEntryError(error) {
    return error instanceof Error
      && /no longer available|changed during reload|no longer active/.test(error.message)
  }

  function loadState() {
    try {
      return normalizeState(JSON.parse(fs.readFileSync(statePath, 'utf8')))
    } catch {
      return defaultState()
    }
  }

  function persistFile(next) {
    const temp = `${statePath}.${process.pid}.tmp`
    fs.writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
    fs.renameSync(temp, statePath)
  }

  function findEntry(id) {
    return getEditor().entries().find(entry => entry.options?.id === id)
  }

  function readLayers() {
    return getEditor().configuration().flatMap((row) => {
      const id = row.entry?.options?.id
      return id === undefined ? [] : [{ id, ...row }]
    })
  }

  function effectiveConfigOf(entry) {
    if (entry === undefined) return {}
    const config = entry.options?.config
    return isObject(config) ? config : {}
  }

  function snapshotConfig() {
    const layers = readLayers()
    const layerOf = id => layers.find(row => row.id === id)
    const tools = {}
    for (const id of TOOL_IDS) {
      const entry = findEntry(id)
      if (entry === undefined) continue
      const layer = layerOf(id)
      const override = isObject(layer?.override) ? layer.override : {}
      const agentOverride = isObject(override.agentOptions) ? override.agentOptions : undefined
      tools[id] = {
        hadReasoningOverride: hasOwn(agentOverride, 'reasoningEffort'),
        reasoningOverride: clone(agentOverride?.reasoningEffort),
      }
    }
    const modelEntry = findEntry(MODEL_SETTINGS_ID)
    let model = null
    if (modelEntry !== undefined) {
      const layer = layerOf(MODEL_SETTINGS_ID)
      const override = isObject(layer?.override) ? layer.override : {}
      model = {
        hadDefaultModelOverride: hasOwn(override, 'defaultModel'),
        overrideDefaultModel: clone(override.defaultModel),
        effectiveDefaultModel: clone(effectiveConfigOf(modelEntry).defaultModel),
      }
    }
    return { tools, model }
  }

  function inspect() {
    const modelEntry = findEntry(MODEL_SETTINGS_ID)
    const modelConfig = effectiveConfigOf(modelEntry)
    const targets = TOOL_IDS.map((id) => {
      const entry = findEntry(id)
      const config = effectiveConfigOf(entry)
      const effort = isObject(config.agentOptions) ? config.agentOptions.reasoningEffort : undefined
      return {
        id,
        label: id === 'tool-subagent-fork' ? '子智能体 fork' : '子智能体',
        present: entry !== undefined,
        reasoningEffort: typeof effort === 'string' ? effort : null,
      }
    })
    const savedModel = state.saved?.model
    return {
      enabled: state.enabled,
      effort: state.effort,
      targets,
      modelSelection: {
        defaultModel: isObject(modelConfig.defaultModel) ? clone(modelConfig.defaultModel) : null,
        suppressedDefaultModel: state.enabled && isObject(savedModel?.effectiveDefaultModel)
          ? clone(savedModel.effectiveDefaultModel)
          : null,
      },
    }
  }

  async function removeDefaultModel() {
    const entry = findEntry(MODEL_SETTINGS_ID)
    if (entry === undefined) return
    if (!hasOwn(effectiveConfigOf(entry), 'defaultModel')) return
    await editEntryWithRetry(MODEL_SETTINGS_ID, (current) => {
      if (!hasOwn(current, 'defaultModel')) return current
      delete current.defaultModel
      return current
    })
  }

  async function editEntryWithRetry(id, change) {
    let lastError
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const entry = findEntry(id)
      if (entry === undefined) return false
      try {
        // editRow behaves like edit for a running row and still persists a
        // disabled row (fiber === undefined), which edit rejects up front.
        await getEditor().editRow(entry, change)
        return true
      } catch (error) {
        lastError = error
        if (!isStaleEntryError(error) || attempt === 5) throw error
        // ConfigEditor reconciles asynchronously; a sibling entry may be
        // replaced by that reload. Always look the entry up again.
        await sleep(80 * (attempt + 1))
      }
    }
    throw lastError
  }

  async function writeToolEffort(expectedCurrent, nextEffort) {
    for (const id of TOOL_IDS) {
      for (let pass = 0; pass < 3; pass += 1) {
        const entry = findEntry(id)
        if (entry === undefined) break
        const currentConfig = effectiveConfigOf(entry)
        const currentEffort = isObject(currentConfig.agentOptions)
          ? currentConfig.agentOptions.reasoningEffort
          : undefined
        if (expectedCurrent !== undefined && currentEffort !== expectedCurrent) break
        if (currentEffort === nextEffort) break
        try {
          await editEntryWithRetry(id, (current) => {
            const agentOptions = isObject(current.agentOptions) ? { ...current.agentOptions } : {}
            agentOptions.reasoningEffort = nextEffort
            current.agentOptions = agentOptions
            return current
          })
          break
        } catch (error) {
          if (!isStaleEntryError(error) || pass === 2) throw error
          await sleep(100 * (pass + 1))
        }
      }
    }
  }

  async function enable(effort) {
    const saved = snapshotConfig()
    if (Object.keys(saved.tools).length === 0) {
      throw new Error('没有找到可配置的子智能体工具（tool-subagent / tool-subagent-fork）')
    }
    const previous = state
    const pending = { version: 1, enabled: true, effort, saved }
    state = pending
    persistFile(pending)
    try {
      await removeDefaultModel()
      await writeToolEffort(undefined, effort)
    } catch (error) {
      try {
        await restoreConfig(saved, effort)
        state = previous
        persistFile(previous)
      } catch (restoreError) {
        throw new Error(`${error.message}（回滚未完成：${restoreError.message}；请再次点击关闭开关重试恢复）`)
      }
      throw error
    }
  }

  async function restoreConfig(saved, appliedEffort) {
    const tools = isObject(saved?.tools) ? saved.tools : {}
    for (const id of TOOL_IDS) {
      const savedTool = tools[id]
      if (!isObject(savedTool)) continue
      for (let pass = 0; pass < 3; pass += 1) {
        const entry = findEntry(id)
        if (entry === undefined) break
        const currentConfig = effectiveConfigOf(entry)
        const currentEffort = isObject(currentConfig.agentOptions)
          ? currentConfig.agentOptions.reasoningEffort
          : undefined
        // A value differing from ours was edited elsewhere while the switch was on; leave it alone.
        if (currentEffort !== appliedEffort) break
        let changed = false
        try {
          await editEntryWithRetry(id, (current, inherited) => {
            if (!isObject(current.agentOptions) || current.agentOptions.reasoningEffort !== appliedEffort) {
              return current
            }
            changed = true
            if (savedTool.hadReasoningOverride === true) {
              current.agentOptions = {
                ...current.agentOptions,
                reasoningEffort: clone(savedTool.reasoningOverride),
              }
              return current
            }
            const baseAgent = isObject(inherited.agentOptions) ? inherited.agentOptions : undefined
            if (baseAgent !== undefined && hasOwn(baseAgent, 'reasoningEffort')) {
              current.agentOptions = {
                ...current.agentOptions,
                reasoningEffort: clone(baseAgent.reasoningEffort),
              }
              return current
            }
            const rest = { ...current.agentOptions }
            delete rest.reasoningEffort
            if (Object.keys(rest).length > 0) current.agentOptions = rest
            else delete current.agentOptions
            return current
          })
          if (!changed) break
          // Re-check after the sibling reload: a stale first attempt may not
          // have committed even though ConfigEditor reported no error.
          await sleep(40)
          const check = effectiveConfigOf(findEntry(id))
          if (isObject(check.agentOptions) ? check.agentOptions.reasoningEffort !== appliedEffort : true) break
        } catch (error) {
          if (!isStaleEntryError(error) || pass === 2) throw error
          await sleep(100 * (pass + 1))
        }
      }
    }
    const savedModel = saved?.model
    if (!isObject(savedModel)) return
    for (let pass = 0; pass < 3; pass += 1) {
      const modelEntry = findEntry(MODEL_SETTINGS_ID)
      if (modelEntry === undefined) break
      if (hasOwn(effectiveConfigOf(modelEntry), 'defaultModel')) break
      try {
        await editEntryWithRetry(MODEL_SETTINGS_ID, (current, inherited) => {
          if (hasOwn(current, 'defaultModel')) return current
          if (savedModel.hadDefaultModelOverride === true) {
            current.defaultModel = clone(savedModel.overrideDefaultModel)
          } else if (hasOwn(inherited, 'defaultModel')) {
            current.defaultModel = clone(inherited.defaultModel)
          } else {
            delete current.defaultModel
          }
          return current
        })
        await sleep(40)
        if (hasOwn(effectiveConfigOf(findEntry(MODEL_SETTINGS_ID)), 'defaultModel')) break
      } catch (error) {
        if (!isStaleEntryError(error) || pass === 2) throw error
        await sleep(100 * (pass + 1))
      }
    }
  }

  async function disable() {
    const previous = state
    await restoreConfig(previous.saved, previous.effort)
    const next = { version: 1, enabled: false, effort: previous.effort, saved: null }
    state = next
    persistFile(next)
  }

  async function changeEffort(nextEffort) {
    const previousEffort = state.effort
    if (nextEffort === previousEffort) return
    try {
      await writeToolEffort(previousEffort, nextEffort)
    } catch (error) {
      try {
        await writeToolEffort(nextEffort, previousEffort)
      } catch {
        // The state still names the old effort; a second change retries any drifted rows.
      }
      throw error
    }
    const next = { ...state, effort: nextEffort }
    state = next
    persistFile(next)
  }

  async function configure(patch) {
    const wantedEnabled = patch.enabled === undefined ? state.enabled : patch.enabled
    if (typeof wantedEnabled !== 'boolean') throw new Error('enabled 必须是布尔值')
    const wantedEffort = patch.effort === undefined ? state.effort : patch.effort
    if (!EFFORTS.includes(wantedEffort)) {
      throw new Error(`不支持的推理强度：${String(wantedEffort)}（可选：${EFFORTS.join(' / ')}）`)
    }
    if (wantedEnabled) {
      if (!state.enabled) await enable(wantedEffort)
      else await changeEffort(wantedEffort)
    } else if (state.enabled) {
      await disable()
      if (wantedEffort !== state.effort) {
        const next = { ...state, effort: wantedEffort }
        state = next
        persistFile(next)
      }
    } else if (wantedEffort !== state.effort) {
      const next = { ...state, effort: wantedEffort }
      state = next
      persistFile(next)
    }
    return inspect()
  }

  async function handler(req, res) {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      if (url.pathname !== ROUTE) {
        sendJson(res, 404, { ok: false, error: 'not found' })
        return
      }
      if (req.method === 'GET') {
        sendJson(res, 200, { ok: true, value: inspect() })
        return
      }
      if (req.method !== 'POST') {
        res.setHeader('allow', 'GET, POST')
        sendJson(res, 405, { ok: false, error: 'method not allowed' })
        return
      }
      if (!sameOriginRequest(req)) {
        sendJson(res, 403, { ok: false, error: 'cross-origin request refused' })
        return
      }
      const contentType = String(req.headers['content-type'] ?? '').toLowerCase()
      if (!contentType.startsWith('application/json')) {
        sendJson(res, 415, { ok: false, error: 'content-type must be application/json' })
        return
      }
      let patch
      try {
        patch = await readJsonBody(req)
      } catch (error) {
        sendJson(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) })
        return
      }
      const task = queue.then(() => configure(patch), () => configure(patch))
      queue = task.then(() => undefined, () => undefined)
      const value = await task
      sendJson(res, 200, { ok: true, value })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: message })
      else res.end()
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE,
    auth: 'required',
    handler,
  }))
}
