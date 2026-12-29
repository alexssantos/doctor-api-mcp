// Kubernetes objects of one scenario, grouped by cluster.
const BACKENDS = { jaeger: { ui: 16686, otlp: 4318, grpc: 4317 }, prometheus: { http: 9090 }, loki: { http: 3100 } }

const meta = (name, namespace, extra = {}) => ({ name, namespace, ...extra })
const configMap = (name, ns, data) => ({ apiVersion: 'v1', kind: 'ConfigMap', metadata: meta(name, ns), data })

function deployment(name, ns, containers, { labels = { app: name }, volumes, serviceAccountName } = {}) {
  return {
    apiVersion: 'apps/v1', kind: 'Deployment', metadata: meta(name, ns, { labels }),
    spec: {
      selector: { matchLabels: labels },
      template: { metadata: { labels }, spec: { serviceAccountName, volumes, containers } },
    },
  }
}

const servicePorts = (ports, nodePorts = {}) => Object.entries(ports).map(([name, port]) => ({
  name, port: port.port ?? port, targetPort: port.target ?? port, nodePort: nodePorts[name],
}))

function kubeService(name, ns, selector, ports, { nodePorts, labels } = {}) {
  return {
    apiVersion: 'v1', kind: 'Service', metadata: meta(name, ns, { labels }),
    spec: { type: nodePorts ? 'NodePort' : 'ClusterIP', selector, ports: servicePorts(ports, nodePorts) },
  }
}

/** A Service without Pods whose endpoints are node ports of the other cluster. */
function mirror(name, ns, ports, nodePorts, address, labels) {
  return [
    { apiVersion: 'v1', kind: 'Service', metadata: meta(name, ns, { labels }), spec: { ports: servicePorts(ports) } },
    {
      apiVersion: 'v1', kind: 'Endpoints', metadata: meta(name, ns),
      subsets: [{ addresses: [{ ip: address }], ports: Object.keys(ports).map((key) => ({ name: key, port: nodePorts[key] })) }],
    },
  ]
}

const prometheusConfig = (scenario, cluster, remote) => JSON.stringify({
  global: { scrape_interval: '5s', external_labels: { cluster } },
  ...(remote ? { remote_write: [{ url: `http://prometheus.${scenario.obs[1]}:9090/api/v1/write`, queue_config: { batch_send_deadline: '1s' } }] } : {}),
  scrape_configs: [{
    // Same job and namespace labels as a ServiceMonitor of the Prometheus Operator.
    job_name: 'services',
    kubernetes_sd_configs: [{ role: 'endpoints', namespaces: { names: namespacesOf(scenario, cluster) } }],
    relabel_configs: [
      { source_labels: ['__meta_kubernetes_endpoint_port_name'], regex: 'metrics', action: 'keep' },
      { source_labels: ['__meta_kubernetes_pod_name'], regex: '.+', action: 'keep' },
      { source_labels: ['__meta_kubernetes_service_name'], target_label: 'job' },
      { source_labels: ['__meta_kubernetes_namespace'], target_label: 'namespace' },
      { source_labels: ['__meta_kubernetes_pod_name'], target_label: 'pod' },
    ],
  }],
})

const lokiConfig = JSON.stringify({
  // Its own spans would reach the Jaeger agent of the same Pod.
  tracing: { enabled: false },
  auth_enabled: false, server: { http_listen_port: 3100 },
  common: { path_prefix: '/tmp/loki', replication_factor: 1, storage: { filesystem: { chunks_directory: '/tmp/loki/chunks', rules_directory: '/tmp/loki/rules' } }, ring: { kvstore: { store: 'inmemory' } } },
  schema_config: { configs: [{ from: '2024-01-01', store: 'tsdb', object_store: 'filesystem', schema: 'v13', index: { prefix: 'index_', period: '24h' } }] },
  limits_config: { allow_structured_metadata: false },
})

const promtailConfig = (scenario, cluster) => JSON.stringify({
  // Its default gRPC port is also Loki's, and both share the Pod.
  server: { http_listen_port: 9080, grpc_listen_port: 0 }, positions: { filename: '/tmp/positions.yaml' },
  clients: [{ url: `http://loki.${scenario.obs[1]}:3100/loki/api/v1/push`, batchwait: '1s', external_labels: { cluster } }],
  scrape_configs: [{
    job_name: 'pods',
    static_configs: [{ targets: ['localhost'], labels: { job: 'pods', __path__: `/var/log/pods/{${namespacesOf(scenario, cluster).join(',')},}_*/*/*.log` } }],
    pipeline_stages: [
      { cri: {} },
      { regex: { source: 'filename', expression: '/var/log/pods/(?P<namespace>[^_]+)_(?P<pod>[^_]+)_[^/]+/(?P<container>[^/]+)/' } },
      { labels: { namespace: '', pod: '', container: '' } },
    ],
  }],
})

const namespacesOf = (scenario, cluster) => [...new Set(scenario.services.filter((s) => s.cluster === cluster).map((s) => s.ns))]

export const httpPort = (scenario, service) =>
  (typeof scenario.port === 'object' ? scenario.port[service.stack] : scenario.port) ?? 8080
export const resourceOf = (service) => service.name.replace('-api', '')

/** @param nodeIps address of each cluster node, @param basePort first of 40 node ports of the scenario */
export function build(scenario, nodeIps, basePort) {
  const objects = { a: [], b: [] }
  const [obsCluster, obsNs] = scenario.obs
  const [doctorCluster, doctorNs] = scenario.doctor
  const twoClusters = new Set([obsCluster, doctorCluster, ...scenario.services.map((s) => s.cluster)]).size > 1
  let next = basePort
  const allocate = (ports) => Object.fromEntries(Object.keys(ports).map((key) => [key, next++]))

  const namespaces = { a: new Set(), b: new Set() }
  namespaces[obsCluster].add(obsNs)
  namespaces[doctorCluster].add(doctorNs)
  for (const s of scenario.services) namespaces[s.cluster].add(s.ns)
  for (const cluster of new Set([...scenario.services.map((s) => s.cluster), doctorCluster])) namespaces[cluster].add(obsNs)

  // Backends and collectors share one Pod per cluster: every Pod costs the host two
  // inotify instances, and Linux allows root only 128 by default.
  const other = obsCluster === 'a' ? 'b' : 'a'
  for (const [name, ports] of Object.entries(BACKENDS)) {
    const nodePorts = twoClusters ? allocate(ports) : undefined
    objects[obsCluster].push(kubeService(name, obsNs, { app: 'jaeger' }, ports, { nodePorts }))
    if (twoClusters) objects[other].push(...mirror(name, obsNs, ports, nodePorts, nodeIps[obsCluster]))
  }
  const role = `lab-${scenario.id}-prometheus`
  const labels = { 'doctor-lab': scenario.id }
  for (const cluster of new Set([...scenario.services.map((s) => s.cluster), obsCluster])) {
    const remote = cluster !== obsCluster
    // The doctor ignores workloads with the name of a known backend.
    const name = remote ? 'prometheus' : 'jaeger'
    const config = [{ name: 'config', mountPath: '/etc/lab' }]
    const pull = { imagePullPolicy: 'IfNotPresent' }
    objects[cluster].push(
      { apiVersion: 'v1', kind: 'ServiceAccount', metadata: meta('prometheus', obsNs) },
      { apiVersion: 'rbac.authorization.k8s.io/v1', kind: 'ClusterRole', metadata: { name: role, labels }, rules: [{ apiGroups: [''], resources: ['pods', 'services', 'endpoints'], verbs: ['get', 'list', 'watch'] }] },
      { apiVersion: 'rbac.authorization.k8s.io/v1', kind: 'ClusterRoleBinding', metadata: { name: role, labels }, subjects: [{ kind: 'ServiceAccount', name: 'prometheus', namespace: obsNs }], roleRef: { apiGroup: 'rbac.authorization.k8s.io', kind: 'ClusterRole', name: role } },
      configMap('observability', obsNs, {
        'prometheus.yml': prometheusConfig(scenario, cluster, remote),
        'promtail.yaml': promtailConfig(scenario, cluster),
        'loki.yaml': lokiConfig,
      }),
      deployment(name, obsNs, [
        {
          name: 'prometheus', image: 'prom/prometheus:v2.53.0', volumeMounts: config, ...pull,
          args: ['--config.file=/etc/lab/prometheus.yml', '--storage.tsdb.path=/tmp/data', '--web.enable-remote-write-receiver'],
        },
        {
          name: 'promtail', image: 'grafana/promtail:2.9.10', args: ['-config.file=/etc/lab/promtail.yaml'], ...pull,
          volumeMounts: [...config, { name: 'logs', mountPath: '/var/log/pods', readOnly: true }],
        },
        ...(remote ? [] : [
          { name: 'jaeger', image: 'jaegertracing/all-in-one:1.57', args: ['--memory.max-traces=5000'], env: [{ name: 'COLLECTOR_OTLP_ENABLED', value: 'true' }], ...pull },
          { name: 'loki', image: 'grafana/loki:2.9.10', args: ['-config.file=/etc/lab/loki.yaml'], volumeMounts: config, readinessProbe: { tcpSocket: { port: 3100 } }, ...pull },
        ]),
      ], {
        serviceAccountName: 'prometheus',
        volumes: [{ name: 'config', configMap: { name: 'observability' } }, { name: 'logs', hostPath: { path: '/var/log/pods' } }],
      }),
    )
  }

  // Services
  for (const s of scenario.services) {
    const labels = { [scenario.podLabel ?? 'app']: s.name }
    const indexed = { 'mcp-apis/indexed': 'true' }
    const listen = 8080
    const port = httpPort(scenario, s)
    const ports = { http: { port, target: listen }, metrics: { port: 9464, target: s.stack === 'java' ? 9464 : listen } }
    const callers = scenario.services.filter((c) => c.calls.includes(s.name) && (c.ns === s.ns || c.name !== s.name))
    const remoteTo = new Set(callers.map((c) => c.cluster).concat(doctorCluster).filter((c) => c !== s.cluster))
    const nodePorts = remoteTo.size ? allocate(ports) : undefined
    const calls = s.calls.map((name) => {
      const target = scenario.services.find((t) => t.name === name && t.ns === s.ns) ?? scenario.services.find((t) => t.name === name)
      return `http://${name}.${target.ns}:${httpPort(scenario, target)}/api/${resourceOf(target)}`
    })
    objects[s.cluster].push(
      deployment(s.name, s.ns, [{
        name: s.name, imagePullPolicy: 'Never', image: `lab-${s.stack}:local`,
        env: Object.entries({
          PORT: listen, RESOURCE: resourceOf(s), CALLS: calls.join(','), FAIL_EVERY: s.failEvery ?? 0,
          OTEL_SERVICE_NAME: s.name, OTEL_RESOURCE_ATTRIBUTES: `service.namespace=${s.ns}`,
          OTEL_EXPORTER_OTLP_ENDPOINT: `http://jaeger.${obsNs}:4318`,
        }).map(([name, value]) => ({ name, value: String(value) })),
        resources: { limits: { memory: s.stack === 'java' ? '400Mi' : '256Mi' } },
        readinessProbe: { httpGet: { path: '/health', port: listen }, periodSeconds: 2 },
      }], { labels }),
      kubeService(s.name, s.ns, labels, ports, { nodePorts, labels: indexed }),
    )
    for (const cluster of remoteTo) {
      namespaces[cluster].add(s.ns)
      objects[cluster].push(...mirror(s.name, s.ns, { http: ports.http }, nodePorts, nodeIps[s.cluster], indexed))
    }
  }

  for (const cluster of ['a', 'b'])
    objects[cluster].unshift(...[...namespaces[cluster]].map((name) => ({
      apiVersion: 'v1', kind: 'Namespace', metadata: { name, labels: { 'doctor-lab': scenario.id } },
    })))
  if (!twoClusters) objects.b = []
  return objects
}

export function doctorValues(scenario, image) {
  const [repository, tag] = [image.slice(0, image.lastIndexOf(':')), image.slice(image.lastIndexOf(':') + 1)]
  const url = (name, port) => `http://${name}.${scenario.obs[1]}.svc.cluster.local:${port}`
  const namespaces = [...new Set(scenario.services.map((s) => s.ns))]
  const ports = [...new Set([80, 443, 8080, ...scenario.services.map((s) => httpPort(scenario, s))])]
  return {
    image: { repository, tag, pullPolicy: 'IfNotPresent' }, replicaCount: 1, pdb: { enabled: false }, tests: { enabled: false },
    security: { allowedNamespaces: namespaces, allowedServicePorts: ports },
    dataSources: {
      kubernetesNamespace: namespaces[0], jaegerBaseUrl: url('jaeger', 16686),
      prometheusBaseUrl: url('prometheus', 9090), lokiBaseUrl: url('loki', 3100),
    },
    otel: { endpoint: url('jaeger', 4317) },
    discovery: { rescanSeconds: 10 },
    ...(scenario.restricted ? {
      clusterAccess: { scope: 'None', serviceDiscovery: false, stateStorage: 'Memory', allowVolumes: false },
      serviceAccount: { automountToken: false }, observability: { enableDeploymentEvents: false },
      services: Object.fromEntries(scenario.services.map((s) => [s.name.replace('-', '_'), `http://${s.name}.${s.ns}.svc.cluster.local:${httpPort(scenario, s)}`])),
    } : {}),
  }
}
