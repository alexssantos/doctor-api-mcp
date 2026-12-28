// Calls every MCP tool and dashboard endpoint of a running server over real HTTP.
// Usage: node mcp-smoke.mjs [baseUrl] [--out report.json]
import { writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
const outIndex = args.indexOf('--out')
const out = outIndex >= 0 ? args.splice(outIndex, 2)[1] : null
const base = (args[0] ?? 'http://127.0.0.1:4000').replace(/\/$/, '')
const apiKey = process.env.OBSERVABILITY_API_KEY
const service = process.env.SMOKE_SERVICE ?? 'produtoapi'
const route = process.env.SMOKE_ROUTE ?? '/api/Products'
const auth = apiKey ? { 'X-Observability-Api-Key': apiKey } : {}
const report = []
let session
let id = 0

async function rpc(method, params, notification = false) {
  const response = await fetch(`${base}/`, {
    method: 'POST',
    headers: {
      ...auth,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(session ? { 'Mcp-Session-Id': session } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', ...(notification ? {} : { id: ++id }), method, params }),
    signal: AbortSignal.timeout(40_000),
  })
  session = response.headers.get('mcp-session-id') ?? session
  const text = await response.text()
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 200)}`)
  if (notification) return null
  const payload = text.startsWith('{') ? text : text.split('\n').find((l) => l.startsWith('data:'))?.slice(5)
  const message = JSON.parse(payload)
  if (message.error) throw new Error(message.error.message)
  return message.result
}

async function check(name, run) {
  const started = Date.now()
  try {
    const body = await run()
    report.push({ name, ok: true, ms: Date.now() - started, body })
  } catch (error) {
    report.push({ name, ok: false, ms: Date.now() - started, error: String(error.message ?? error) })
  }
  const last = report.at(-1)
  console.log(`${last.ok ? 'PASS' : 'FAIL'} ${name} (${last.ms}ms)${last.ok ? '' : ` ${last.error}`}`)
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function tool(name, input = {}) {
  const result = await rpc('tools/call', { name, arguments: input })
  const text = result.content?.map((c) => c.text).join('') ?? ''
  assert(!result.isError, text.slice(0, 200) || 'tool returned isError')
  try { return JSON.parse(text) } catch { return text }
}

async function http(path, expected = 200, init = {}) {
  const response = await fetch(base + path, {
    ...init, headers: { ...auth, ...init.headers }, signal: AbortSignal.timeout(40_000),
  })
  const text = await response.text()
  assert(response.status === expected, `expected HTTP ${expected}, got ${response.status}: ${text.slice(0, 160)}`)
  try { return JSON.parse(text) } catch { return text.slice(0, 200) }
}

const envelope = (name, input) => async () => {
  const body = await tool(name, input)
  assert(!body.error, `${body.error?.code}: ${body.error?.message}`)
  assert(body.data, 'missing data')
  assert(body.executionStatus !== 'unavailable', `unavailable: ${body.warnings?.join('; ')}`)
  return body
}

await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } })
await rpc('notifications/initialized', {}, true)
const listed = (await rpc('tools/list', {})).tools.map((t) => t.name).sort()
console.log(`${listed.length} tools: ${listed.join(', ')}`)

const tools = {
  list_services: async () => { const b = await tool('list_services'); assert(b.services.length, 'no services'); return b },
  list_discovered_applications: async () => { const b = await tool('list_discovered_applications'); assert(Array.isArray(b) && b.length, 'empty inventory'); return b },
  get_openapi: async () => { const b = await tool('get_openapi', { serviceName: service }); assert(b.paths, 'no spec'); return Object.keys(b.paths) },
  explain_api: async () => { const b = await tool('explain_api', { serviceName: service }); assert(b.routes.length, 'no routes'); assert(b.recentActivity?.length, 'no trace activity'); return b },
  trace_route: async () => { const b = await tool('trace_route', { service }); assert(b.length, 'no traces'); return b },
  get_health: async () => { const b = await tool('get_health', { appName: service }); assert((b.PodCount ?? b.podCount) > 0, 'no pods'); return b },
  find_dependencies: async () => { const b = await tool('find_dependencies'); assert(b.data.length, 'no edges'); return b },
  find_data_origin: async () => {
    const b = await tool('find_data_origin', { serviceName: service, route })
    assert(b.dataFlow.length, 'no data flow'); assert(b.matchingEndpoint, 'route not matched'); assert(b.runningPods.length, 'no pods')
    return b
  },
  service_get_spec: envelope('service_get_spec', { serviceName: service }),
  service_get_health: envelope('service_get_health', { serviceName: service }),
  service_get_score: envelope('service_get_score', { serviceName: service }),
  service_get_dependencies: envelope('service_get_dependencies', { serviceName: service }),
  service_detect_anomalies: envelope('service_detect_anomalies', { serviceName: service }),
  service_get_incident_timeline: envelope('service_get_incident_timeline', { serviceName: service }),
  service_find_root_cause: envelope('service_find_root_cause', { serviceName: service }),
  system_get_health_summary: envelope('system_get_health_summary', {}),
}
for (const [name, run] of Object.entries(tools)) await check(`tool ${name}`, run)
for (const name of listed) if (!tools[name] && name !== 'query_metrics') await check(`tool ${name}`, () => { throw new Error('no smoke case for this tool') })
if (listed.includes('query_metrics')) await check('tool query_metrics', () => tool('query_metrics', { query: 'up' }))

await check('tool unknown service is explained', async () => {
  const body = await tool('explain_api', { serviceName: 'does-not-exist' })
  assert(typeof body === 'object', 'expected a structured answer')
  return body
})
await check('tool invalid window is rejected', async () => {
  const body = await tool('service_get_health', { serviceName: service, windowMinutes: 999999 })
  assert(body.error?.code === 'invalid_window', JSON.stringify(body.error))
})

for (const path of ['/live', '/ready', '/health', '/api/status', '/api/requirements', '/dashboard/', '/metrics',
  '/api/dashboard/links', '/api/dashboard/overview', '/api/dashboard/applications', '/api/dashboard/intelligence/system'])
  await check(`GET ${path}`, () => http(path))
for (const view of ['spec', 'health', 'dependencies', 'anomalies', 'timeline', 'root-cause'])
  await check(`GET service ${view}`, () => http(`/api/dashboard/intelligence/services/${service}/${view}`))
await check('GET unknown service -> 400', () => http('/api/dashboard/intelligence/services/nope/health', 400))
await check('GET raw metrics disabled -> 404', () => http('/api/dashboard/admin/metrics?query=up', 404))
await check('toggle indexing off and on', async () => {
  const put = (enabled) => http(`/api/dashboard/applications/${service}/indexing`, 200, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }),
  })
  const off = await put(false)
  try {
    const blocked = await tool('trace_route', { service })
    assert(blocked.error?.includes('disabled'), 'disabled service was still served')
  } finally { await put(true) }
  assert(off.persisted, 'toggle was not persisted')
  return off
})
await check('POST rescan', () => http('/api/dashboard/discovery/rescan', 202, { method: 'POST' }))

if (out) writeFileSync(out, JSON.stringify(report, null, 1))
const failed = report.filter((r) => !r.ok).length
console.log(`\n${report.length - failed} passed, ${failed} failed`)
process.exitCode = failed ? 1 : 0
