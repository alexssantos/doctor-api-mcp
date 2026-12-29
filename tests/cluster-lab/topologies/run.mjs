// Installs the scenarios and checks what the doctor answers against what was deployed.
// Usage: node run.mjs deploy|check|clean [--only s1,s5] [--image repo:tag] [--out report.json]
import { execFile, spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { build, doctorValues, httpPort, resourceOf } from './manifests.mjs'
import { scenarios as all } from './scenarios.mjs'

const [command, ...rest] = process.argv.slice(2)
const option = (name, fallback) => rest.includes(`--${name}`) ? rest[rest.indexOf(`--${name}`) + 1] : fallback
const only = option('only')?.split(',')
const image = option('image', 'doctor-api-mcp:lab')
const chart = new URL('../../../infra/helm/doctor-api-mcp', import.meta.url).pathname
const scenarios = all.filter((s) => !only || only.includes(s.id))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const context = (cluster) => `lab-${cluster}`

function pipe(program, args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(program, args, { maxBuffer: 1 << 26 }, (error, stdout, stderr) =>
      error ? reject(new Error(`${program} ${args.slice(0, 5).join(' ')}: ${stderr || error.message}`)) : resolve(stdout))
    child.stdin.end(input)
  })
}
const kubectl = (cluster, args, input = '') => pipe('kubectl', ['--context', context(cluster), ...args], input)

// ── deploy ───────────────────────────────────────────────────────────────────

async function deploy(scenario, nodeIps) {
  const objects = build(scenario, nodeIps, 30000 + all.indexOf(scenario) * 40)
  const [doctorCluster, doctorNs] = scenario.doctor
  const isApp = (o) => o.kind === 'Deployment' && scenario.services.some((s) => s.name === o.metadata.name)
  const install = async (cluster, items) => {
    if (!items.length) return
    await kubectl(cluster, ['apply', '-f', '-'], JSON.stringify({ apiVersion: 'v1', kind: 'List', items }))
    await Promise.all(items.filter((o) => o.kind === 'Deployment').map((o) =>
      kubectl(cluster, ['rollout', 'status', `deployment/${o.metadata.name}`, '-n', o.metadata.namespace, '--timeout=150s'])))
  }
  // Backends first: a service that starts without them logs real export errors.
  await Promise.all(['a', 'b'].map((c) => install(c, objects[c].filter((o) => !isApp(o)))))
  await Promise.all(['a', 'b'].map((c) => install(c, objects[c].filter(isApp))))
  await pipe('helm', ['upgrade', '--install', 'doctor', chart, '--kube-context', context(doctorCluster), '-n', doctorNs,
    '-f', '-', '--wait', '--timeout', '100s'], JSON.stringify(doctorValues(scenario, image)))
  console.log(`${scenario.id} installed`)
}

// ── check ────────────────────────────────────────────────────────────────────

/** Opens a port-forward and returns its local address. */
function forward(cluster, ns, target, port) {
  const child = spawn('kubectl', ['--context', context(cluster), '-n', ns, 'port-forward', target, `:${port}`])
  return new Promise((resolve, reject) => {
    child.stdout.on('data', (data) => {
      const match = /127\.0\.0\.1:(\d+)/.exec(data)
      if (match) resolve({ url: `http://127.0.0.1:${match[1]}`, close: () => child.kill() })
    })
    child.stderr.on('data', (data) => reject(new Error(String(data))))
  })
}

async function mcpClient(base) {
  let session, id = 0
  async function rpc(method, params, notification) {
    const response = await fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(session ? { 'Mcp-Session-Id': session } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', ...(notification ? {} : { id: ++id }), method, params }),
      signal: AbortSignal.timeout(40_000),
    })
    session = response.headers.get('mcp-session-id') ?? session
    const text = await response.text()
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 200)}`)
    if (notification) return null
    const message = JSON.parse(text.startsWith('{') ? text : text.split('\n').find((line) => line.startsWith('data:')).slice(5))
    if (message.error) throw new Error(message.error.message)
    return message.result
  }
  await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'topologies', version: '1' } })
  await rpc('notifications/initialized', {}, true)
  return {
    tools: async () => (await rpc('tools/list', {})).tools.map((t) => t.name),
    call: async (name, input = {}) => {
      const result = await rpc('tools/call', { name, arguments: input })
      const text = result.content.map((c) => c.text).join('')
      if (result.isError) throw new Error(text.slice(0, 300))
      return JSON.parse(text)
    },
  }
}

const same = (actual, expected, what) => {
  const [a, e] = [[...new Set(actual)].sort().join(', '), [...new Set(expected)].sort().join(', ')]
  if (a !== e) throw new Error(`${what}: expected [${e}], got [${a}]`)
}
const assert = (condition, message) => { if (!condition) throw new Error(message) }
const normalize = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '')

function flatten(reply) {
  return [reply.service, ...reply.calls.flatMap(flatten)]
}

/** Entry points with the ordered chain of services behind them. */
function chainsOf(scenario) {
  const called = new Set(scenario.services.flatMap((s) => s.calls.map((name) => `${s.ns}/${name}`)))
  const sameNames = new Set(scenario.services.map((s) => s.name)).size < scenario.services.length
  const next = (s) => s.calls.map((name) =>
    scenario.services.find((t) => t.name === name && (!sameNames || t.ns === s.ns)))
  const isCalled = (s) => sameNames ? called.has(`${s.ns}/${s.name}`) : scenario.services.some((t) => t.calls.includes(s.name))
  const walk = (s) => [s, ...next(s).flatMap(walk)]
  return scenario.services.filter((s) => !isCalled(s)).map(walk)
}

async function check(scenario) {
  const report = []
  const test = async (name, run) => {
    try {
      const detail = await run()
      report.push({ scenario: scenario.id, name, ok: true, detail })
    } catch (error) {
      report.push({ scenario: scenario.id, name, ok: false, error: String(error.message).slice(0, 900) })
    }
  }
  const chains = chainsOf(scenario)
  const failing = new Set(chains.filter((chain) => chain.some((s) => s.failEvery)).flat())
  const [obsCluster, obsNs] = scenario.obs
  const [doctorCluster, doctorNs] = scenario.doctor
  const remote = (s) => s.cluster !== doctorCluster
  const ambiguous = new Set(scenario.services.map((s) => s.name)).size < scenario.services.length

  const jaeger = await forward(obsCluster, obsNs, 'svc/jaeger', 16686)
  const doctor = await forward(doctorCluster, doctorNs, 'svc/doctor-doctor-api-mcp', 4000)
  const entries = await Promise.all(chains.map(([entry]) => forward(entry.cluster, entry.ns, `svc/${entry.name}`, httpPort(scenario, entry))))
  const request = (index) => fetch(`${entries[index].url}/api/${resourceOf(chains[index][0])}/7`)

  // Constant traffic: rates need samples from before and after the first scrapes.
  let running = true
  const traffic = Promise.all(chains.map(async (_, index) => {
    while (running) { await request(index).then((r) => r.text()).catch(() => {}); await sleep(250) }
  }))
  await sleep(28_000)

  for (const [index, chain] of chains.entries()) {
    const label = ambiguous ? ` (${chain[0].ns})` : ''
    await test(`cadeia HTTP com ${scenario.levels} níveis${label}`, async () => {
      for (let attempt = 0; attempt < 6; attempt++) {
        const response = await request(index)
        if (!response.ok) { await response.text(); continue }
        const names = flatten(await response.json())
        assert(names.join('>') === chain.map((s) => s.name).join('>') && names.length === scenario.levels, `got ${names.join(' > ')}`)
        return names.join(' > ')
      }
      throw new Error('no successful request')
    })
    await test(`trace único no Jaeger${label}`, async () => {
      const { data } = await (await fetch(`${jaeger.url}/api/traces?service=${chain[0].name}&limit=20`)).json()
      const best = data.map((t) => new Set(t.spans.map((span) => t.processes[span.processID].serviceName))).sort((x, y) => y.size - x.size)[0]
      same(best, chain.map((s) => s.name), 'services in one trace')
    })
  }

  const mcp = await mcpClient(doctor.url)
  const tools = await mcp.tools()
  const visible = scenario.services
  const envelope = async (name, input) => {
    const body = await mcp.call(name, input)
    assert(!body.error, `${body.error?.code}: ${body.error?.message}`)
    return body.data
  }
  const target = (s) => ({ serviceName: s.name, namespaceName: s.ns, windowMinutes: 5 })
  const alias = (s) => ambiguous ? `${s.ns}/${s.name}` : s.name

  await test('inventário', async () => {
    const apps = await mcp.call('list_discovered_applications')
    same(apps.map((a) => `${a.ns}/${normalize(a.name)}`), visible.map((s) => `${s.ns}/${normalize(s.name)}`), 'applications')
    const problems = apps.flatMap((a) => [
      ...(a.enabled ? [] : [`${a.name} disabled`]),
      ...(a.openApi.validated ? [] : [`${a.ns}/${a.name} openapi: ${a.openApi.failures.join('; ')}`]),
      ...(scenario.restricted || a.otelServiceName ? [] : [`${a.ns}/${a.name} without traces`]),
    ])
    assert(!problems.length, problems.join(' | '))
  })

  if (tools.includes('list_services'))
    await test('list_services', async () => {
      const body = await mcp.call('list_services')
      const names = JSON.stringify(body)
      const missing = visible.filter((s) => !names.includes(s.name))
      assert(!missing.length, `missing ${missing.map(alias).join(', ')}`)
    })

  for (const s of visible) {
    await test(`explain_api ${alias(s)}`, async () => {
      const body = await mcp.call('explain_api', { serviceName: alias(s) })
      same(body.routes?.map((r) => r.path ?? r.Path) ?? [], [`/api/${resourceOf(s)}/{id}`], 'routes')
      assert(body.recentActivity?.length, 'no trace activity')
      assert(Object.keys((await mcp.call('get_openapi', { serviceName: alias(s) })).paths).length, 'no spec')
    })
    await test(`service_get_health ${alias(s)}`, async () => {
      const data = await envelope('service_get_health', target(s))
      const missing = data.dimensions.filter((d) => d.score == null).map((d) => d.name)
      // The API of another cluster is out of reach, so its Pods cannot be judged.
      const expected = remote(s) ? ['availability', 'stability'] : []
      same(missing, expected, `unmeasured dimensions (${data.healthStatus})`)
      const errors = data.findings.some((f) => f.type === 'error_rate')
      assert(errors === failing.has(s), failing.has(s) ? 'error rate was not reported' : `false error: ${JSON.stringify(data.findings)}`)
      if (!remote(s) && !failing.has(s)) assert(data.healthStatus.toLowerCase() === 'healthy', `status ${data.healthStatus} score ${data.score}: ${JSON.stringify(data.findings)}`)
      return `${data.healthStatus} ${data.score}`
    })
    if (tools.includes('get_health') && !remote(s))
      await test(`get_health ${alias(s)}`, async () => {
        const body = await mcp.call('get_health', { appName: alias(s) })
        assert((body.podCount ?? body.PodCount) === 1 && (body.allReady ?? body.AllReady), JSON.stringify(body).slice(0, 200))
      })
  }

  for (const chain of chains) {
    const [entry] = chain
    const names = chain.map((s) => s.name)
    await test(`trace_route ${alias(entry)}`, async () => {
      const traces = await mcp.call('trace_route', { service: alias(entry), operation: `GET /api/${resourceOf(entry)}/{id}`, limit: 5 })
      assert(traces.length, 'no traces')
      const sizes = traces.map((t) => new Set(t.spans.map((span) => span.serviceName ?? span.ServiceName)))
      same(sizes.sort((x, y) => y.size - x.size)[0], names, 'services')
    })
    if (tools.includes('find_data_origin'))
      await test(`find_data_origin ${alias(entry)}`, async () => {
        const body = await mcp.call('find_data_origin', { serviceName: alias(entry), route: `/api/${resourceOf(entry)}/{id}` })
        assert(body.matchingEndpoint, 'route not matched')
        const longest = body.dataFlow.map((f) => [...new Set(f.chain.map((c) => c.serviceName ?? c.ServiceName))]).sort((x, y) => y.length - x.length)[0] ?? []
        assert(longest.join('>') === names.join('>'), `flow ${longest.join(' > ')}`)
        assert(remote(entry) || body.runningPods.length === 1, `${body.runningPods.length} pods`)
      })
    await test(`service_get_dependencies ${alias(entry)}`, async () => {
      const data = await envelope('service_get_dependencies', { ...target(entry), depth: 4 })
      const key = (s) => `${s.namespace}/${normalize(s.serviceName)}`
      const expected = chain.slice(1).map((s, i) => `${chain[i].ns}/${normalize(chain[i].name)}>${s.ns}/${normalize(s.name)}`)
      same(data.outbound.map((e) => `${key(e.source)}>${key(e.target)}`), expected, 'edges')
      same(data.criticalPath.map((k) => normalize(String(k))), chain.map((s) => normalize(`${s.ns}/${s.name}`)), 'critical path')
    })
    const leaf = chain.at(-1)
    await test(`service_get_incident_timeline ${alias(leaf)}`, async () => {
      const data = await envelope('service_get_incident_timeline', target(leaf))
      const types = new Set(data.events.map((e) => e.type))
      if (leaf.failEvery) assert(types.has('trace_errors') && types.has('log_error_pattern'), `events: ${[...types].join(', ')}`)
      else assert(!types.has('trace_errors') && !types.has('log_error_pattern'), `false errors: ${data.events.filter((e) => /error/.test(e.type)).map((e) => e.summary).join(' | ')}`)
    })
    await test(`service_find_root_cause ${alias(entry)}`, async () => {
      const data = await envelope('service_find_root_cause', target(entry))
      const hypotheses = [data.primaryHypothesis, ...data.alternatives].filter(Boolean)
      const text = hypotheses.map((h) => `${h.id} (${h.confidence})`).join(', ') || data.analysisConclusion
      if (failing.has(entry)) assert(normalize(data.primaryHypothesis?.id ?? '').includes(normalize(`${leaf.ns}/${leaf.name}`)), `should blame ${alias(leaf)}, got ${text}`)
      else assert(!hypotheses.some((h) => /dependency|regression/.test(h.id)), `blamed a healthy service: ${text}`)
      return text
    })
  }
  await test('service_detect_anomalies', async () => { await envelope('service_detect_anomalies', target(visible[0])) })
  await test('system_get_health_summary', async () => {
    const data = await envelope('system_get_health_summary', { windowMinutes: 5 })
    same(data.services.map((s) => `${s.service.namespace}/${normalize(s.service.serviceName)}`), visible.map((s) => `${s.ns}/${normalize(s.name)}`), 'services')
  })

  running = false
  await traffic
  for (const connection of [jaeger, doctor, ...entries]) connection.close()
  return report
}

// ── main ─────────────────────────────────────────────────────────────────────

if (command === 'deploy') {
  const address = async (cluster) => (await kubectl(cluster, ['get', 'nodes', '-o', 'jsonpath={.items[0].status.addresses[?(@.type=="InternalIP")].address}'])).trim()
  const nodeIps = { a: await address('a'), b: await address('b') }
  const results = await Promise.allSettled(scenarios.map((s) => deploy(s, nodeIps)))
  results.forEach((r, i) => r.status === 'rejected' && console.log(`${scenarios[i].id} FAILED ${r.reason.message}`))
  process.exitCode = results.some((r) => r.status === 'rejected') ? 1 : 0
} else if (command === 'check') {
  const results = await Promise.allSettled(scenarios.map(check))
  const report = results.flatMap((r, i) => r.status === 'fulfilled' ? r.value
    : [{ scenario: scenarios[i].id, name: 'execução', ok: false, error: String(r.reason?.message ?? r.reason) }])
  for (const scenario of scenarios) {
    const own = report.filter((r) => r.scenario === scenario.id)
    console.log(`\n${scenario.id} ${scenario.title}: ${own.filter((r) => r.ok).length}/${own.length}`)
    for (const r of own.filter((r) => !r.ok)) console.log(`  FAIL ${r.name}\n       ${r.error}`)
  }
  if (option('out')) writeFileSync(option('out'), JSON.stringify(report, null, 1))
  const failed = report.filter((r) => !r.ok).length
  console.log(`\n${report.length - failed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
} else if (command === 'clean') {
  await Promise.all(['a', 'b'].map((cluster) =>
    kubectl(cluster, ['delete', 'namespace,clusterrole,clusterrolebinding', '-l', `doctor-lab in (${scenarios.map((s) => s.id).join(',')})`, '--ignore-not-found'])))
} else {
  console.error('Usage: node run.mjs deploy|check|clean [--only s1,s5] [--image repo:tag] [--out report.json]')
  process.exitCode = 2
}
