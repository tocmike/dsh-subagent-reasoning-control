import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import * as plugin from '../lib/index.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'src-test-'))
const base = {
  'tool-subagent': { provider: 'spawn', agentOptions: { model: 'parent-model', reasoningEffort: 'low' } },
  'tool-subagent-fork': { agentOptions: { reasoningEffort: 'low' } },
  'subagent-model-selection-settings': { enabled: true },
}
const initial = {
  'tool-subagent': structuredClone(base['tool-subagent']),
  'tool-subagent-fork': structuredClone(base['tool-subagent-fork']),
  'subagent-model-selection-settings': { enabled: true, defaultModel: { provider: 'antdigital', model: 'x' } },
}
const entries = Object.entries(initial).map(([id, config]) => ({ options: { id, config }, _active: true }))
const clone = v => v === undefined ? undefined : structuredClone(v)
function overrideOf(id) {
  const current = entries.find(e => e.options.id === id).options.config
  const b = base[id] ?? {}
  const out = {}
  for (const [k, v] of Object.entries(current)) {
    if (JSON.stringify(v) !== JSON.stringify(b[k])) out[k] = clone(v)
  }
  return out
}
const editor = {
  ownerContext: { profileContext: { dir } },
  entries: () => entries,
  configuration: () => entries.map(entry => ({ entry, override: overrideOf(entry.options.id) })),
  async edit(entry, fn) {
    if (!entry._active) throw new Error('Configuration entry is no longer available')
    await this.editRow(entry, fn)
  },
  async editRow(entry, fn) {
    const id = entry.options.id
    const current = clone(entry.options.config)
    const inherited = clone(base[id] ?? {})
    entry.options.config = fn(current, inherited)
  },
}
let handler
const ctx = {
  configEditor: editor,
  webServer: { register(route) { handler = route.handler; assert.equal(route.path, '/api/subagent-reasoning-control'); assert.equal(route.auth, 'required') } },
  effect(fn) { fn() },
}
plugin.apply(ctx)
assert.equal(typeof handler, 'function')

async function request(method, body, headers = {}) {
  const req = new PassThrough()
  req.method = method
  req.url = '/api/subagent-reasoning-control'
  req.headers = { host: 'localhost', ...headers }
  if (body !== undefined) req.headers['content-type'] = 'application/json'
  req.end(body === undefined ? undefined : JSON.stringify(body))
  const res = new PassThrough()
  res.statusCode = 200
  const chunks = []
  res.on('data', c => chunks.push(c))
  res.on('end', () => { res.body = Buffer.concat(chunks).toString() })
  res.setHeader = (k, v) => { res.headers ??= {}; res.headers[k.toLowerCase()] = v }
  const done = new Promise(resolve => res.on('finish', resolve))
  await handler(req, res)
  await done
  return { status: res.statusCode, json: JSON.parse(res.body) }
}

let r = await request('GET')
assert.equal(r.status, 200)
assert.equal(r.json.value.enabled, false)
assert.deepEqual(r.json.value.targets.map(x => x.reasoningEffort), ['low', 'low'])
assert.equal(r.json.value.modelSelection.defaultModel.model, 'x')

r = await request('POST', { enabled: true, effort: 'high' })
assert.equal(r.json.value.enabled, true)
assert.equal(r.json.value.effort, 'high')
assert.deepEqual(r.json.value.targets.map(x => x.reasoningEffort), ['high', 'high'])
assert.equal(r.json.value.modelSelection.defaultModel, null)
assert.deepEqual(entries[2].options.config, { enabled: true })
assert.equal(entries[0].options.config.provider, 'spawn')
assert.equal(entries[0].options.config.agentOptions.model, 'parent-model')

// Inactive configuration rows are still persisted through editRow.
entries[1]._active = false
r = await request('POST', { effort: 'max' })
assert.equal(r.json.value.effort, 'max')
assert.deepEqual(r.json.value.targets.map(x => x.reasoningEffort), ['max', 'max'])

r = await request('POST', { enabled: false })
assert.equal(r.json.value.enabled, false)
assert.equal(r.json.value.effort, 'max')
assert.deepEqual(r.json.value.targets.map(x => x.reasoningEffort), ['low', 'low'])
assert.deepEqual(entries[2].options.config, { enabled: true, defaultModel: { provider: 'antdigital', model: 'x' } })
assert.equal(JSON.parse(fs.readFileSync(path.join(dir, '.subagent-reasoning-control.json'), 'utf8')).enabled, false)

r = await request('POST', { enabled: true, effort: 'medium' }, { origin: 'http://evil.example' })
assert.equal(r.status, 403)
r = await request('POST', { enabled: true, effort: 'ultra' })
assert.equal(r.status, 500)
assert.match(r.json.error, /ultra/)

fs.rmSync(dir, { recursive: true, force: true })
console.log('mock lifecycle tests passed')
