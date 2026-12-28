export function formatDateTime(value?: string | null) {
  if (!value) return '—'
  return new Date(value).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function formatNumber(value: number | null | undefined, unit?: string | null) {
  if (value == null || !Number.isFinite(value)) return '—'
  if (unit === 'ratio') return `${(value * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
  if (unit === 'bytes') {
    const units = ['B', 'KiB', 'MiB', 'GiB']
    let current = value
    let index = 0
    while (Math.abs(current) >= 1024 && index < units.length - 1) {
      current /= 1024
      index++
    }
    return `${current.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${units[index]}`
  }
  const formatted = value.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
  return unit ? `${formatted} ${unit}` : formatted
}

export function formatPercent(value: number | null | undefined, digits = 0) {
  if (value == null || !Number.isFinite(value)) return '—'
  return `${(value * 100).toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}%`
}

/** Engine vocabulary shown to people. Unknown terms fall back to a readable form. */
const TERMS: Record<string, string> = {
  availability: 'Disponibilidade',
  errors: 'Erros',
  latency: 'Latência',
  saturation: 'Saturação',
  stability: 'Estabilidade',
  resources: 'Recursos',
  request_rate: 'Requisições',
  error_rate: 'Taxa de erro',
  latency_p95: 'Latência p95',
  cpu_usage: 'CPU',
  memory_usage: 'Memória',
  pod_restarts: 'Reinícios de pods',
  no_pods: 'Sem pods',
  crash_loop: 'Crash loop',
  oom_killed: 'Morto por falta de memória',
  probe_failure: 'Falha de probe',
  scale_event: 'Mudança de escala',
  rollout_event: 'Rollout',
  kubernetes_event: 'Evento do Kubernetes',
  log_error_pattern: 'Padrão de erro nos logs',
  trace_errors: 'Erros em traces',
  slow_traces: 'Traces lentos',
  catalog: 'Catálogo',
  application_spec: 'Especificação',
  metrics: 'Métricas',
  logs: 'Logs',
  traces: 'Traces',
  events: 'Eventos',
  deployments: 'Deploys',
  openApi: 'OpenAPI',
  openapi: 'OpenAPI',
}

export function humanize(value: string) {
  return TERMS[value] ?? value
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (character) => character.toUpperCase())
}

export function formatWindow(window: { from: string; to: string }) {
  const minutes = Math.round((Date.parse(window.to) - Date.parse(window.from)) / 60_000)
  return minutes % 60 === 0 && minutes > 0 ? `${minutes / 60} h` : `${minutes} min`
}

export function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`
}
