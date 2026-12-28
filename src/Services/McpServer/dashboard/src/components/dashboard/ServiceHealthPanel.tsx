import { Gauge, ShieldCheck } from 'lucide-react'

import { EnginePanel } from '@/components/dashboard/EnginePanel'
import { HealthStatusBadge, SeverityBadge } from '@/components/dashboard/StatusBadge'
import { AnimatedNumber } from '@/components/ui/motion'
import { Progress } from '@/components/ui/progress'
import type { DiscoveredApplication, HealthState } from '@/lib/api'
import { useServiceHealth } from '@/lib/api'
import { formatPercent, humanize, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

const GAUGE_STROKE: Record<HealthState, string> = {
  healthy: 'stroke-success',
  degraded: 'stroke-warning',
  critical: 'stroke-destructive',
  unknown: 'stroke-muted-foreground',
}

function ScoreGauge({ score, status }: { score: number | null; status: HealthState }) {
  const value = Math.max(0, Math.min(100, score ?? 0))
  const length = 100
  const arc = 'M 12 58 A 48 48 0 0 1 108 58'
  return (
    <div className="relative mx-auto w-44" role="img" aria-label={score == null ? 'Score indisponível' : `Score ${score.toFixed(0)} de 100`}>
      <svg viewBox="0 0 120 64" className="w-full" fill="none" strokeWidth="8" strokeLinecap="round" aria-hidden="true">
        <path d={arc} className="stroke-muted" />
        {score != null && (
          <path
            d={arc}
            pathLength={length}
            strokeDasharray={length}
            strokeDashoffset={length - value}
            style={{ '--gauge-length': length } as React.CSSProperties}
            className={cn(
              'gauge-fill transition-[stroke-dashoffset,stroke] duration-500 ease-[cubic-bezier(0.2,0,0,1)]',
              GAUGE_STROKE[status],
            )}
          />
        )}
      </svg>
      <p className="absolute inset-x-0 bottom-0 text-center text-4xl font-semibold leading-none tracking-tight">
        {score == null ? '—' : <AnimatedNumber value={score} />}
      </p>
    </div>
  )
}

function dimensionTone(score: number | null) {
  if (score == null) return 'bg-muted-foreground'
  return score < 60 ? 'bg-destructive' : score < 85 ? 'bg-warning' : 'bg-success'
}

export function ServiceHealthPanel({ app, minutes }: { app?: DiscoveredApplication; minutes: number }) {
  return (
    <EnginePanel
      app={app}
      query={useServiceHealth(app, minutes)}
      icon={Gauge}
      title="Health Engine"
      description="Score ponderado das dimensões com evidência"
      errorTitle="Não foi possível calcular a saúde"
      errorDescription="Confira a conexão com o Prometheus e o Kubernetes e tente de novo."
      skeletonClassName="h-80"
    >
      {(report) => (
        <>
          <div className="grid items-center gap-6 sm:grid-cols-[12rem_1fr]">
            <div className="flex flex-col items-center gap-3">
              <ScoreGauge score={report.score} status={report.healthStatus} />
              <HealthStatusBadge status={report.healthStatus} />
              <p className="text-xs text-muted-foreground tabular">{formatPercent(report.coverage)} de cobertura dos sinais</p>
            </div>

            <ul className="space-y-3">
              {report.dimensions.map((dimension) => (
                <li key={dimension.name}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                    <span>
                      {humanize(dimension.name)}
                      {!dimension.required && <span className="ml-1.5 text-xs text-muted-foreground">opcional</span>}
                    </span>
                    <span className="font-medium tabular">
                      {dimension.score == null ? (
                        <span className="text-xs font-normal text-muted-foreground">sem sinal</span>
                      ) : (
                        <AnimatedNumber value={dimension.score} />
                      )}
                    </span>
                  </div>
                  <Progress
                    value={dimension.score ?? 0}
                    indicatorClassName={dimensionTone(dimension.score)}
                    aria-label={`Score de ${humanize(dimension.name)}`}
                  />
                </li>
              ))}
            </ul>
          </div>

          <section aria-labelledby="health-findings-title" className="space-y-2">
            <h3 id="health-findings-title" className="text-sm font-medium">
              {report.findings.length === 0 ? 'Achados' : plural(report.findings.length, 'achado', 'achados')}
            </h3>
            {report.findings.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <ShieldCheck className="size-4 text-success-fg" aria-hidden="true" /> Nada acima dos limites configurados.
              </p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {report.findings.map((finding, index) => (
                  <li key={`${finding.type}-${index}`} className="flex items-start justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{humanize(finding.type)}</p>
                      <p className="text-xs/relaxed text-muted-foreground">{finding.message}</p>
                    </div>
                    <SeverityBadge severity={finding.severity} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </EnginePanel>
  )
}
