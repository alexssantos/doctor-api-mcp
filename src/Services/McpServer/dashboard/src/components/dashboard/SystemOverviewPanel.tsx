import { AlertCircle, AlertTriangle, ArrowRight, CheckCircle2, CircleHelp, XCircle, type LucideIcon } from 'lucide-react'

import { HealthStatusBadge } from '@/components/dashboard/StatusBadge'
import { SourceStatusStrip } from '@/components/dashboard/SourceStatusStrip'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { AnimatedNumber, StaggerItem } from '@/components/ui/motion'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { HealthState, OverviewResponse, ServiceIdentity, SystemHealthSummary } from '@/lib/api'
import { formatPercent, formatWindow, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

const STATES: Array<{ key: HealthState; label: string; icon: LucideIcon; fill: string; ink: string }> = [
  { key: 'critical', label: 'Críticos', icon: XCircle, fill: 'bg-destructive', ink: 'text-destructive-fg' },
  { key: 'degraded', label: 'Degradados', icon: AlertTriangle, fill: 'bg-warning', ink: 'text-warning-fg' },
  { key: 'unknown', label: 'Desconhecidos', icon: CircleHelp, fill: 'bg-muted-foreground', ink: 'text-muted-foreground' },
  { key: 'healthy', label: 'Saudáveis', icon: CheckCircle2, fill: 'bg-success', ink: 'text-success-fg' },
]
const PRIORITY = Object.fromEntries(STATES.map((state, index) => [state.key, index])) as Record<HealthState, number>
const SCORE_FILL = Object.fromEntries(STATES.map((state) => [state.key, state.fill])) as Record<HealthState, string>

function verdict(system: SystemHealthSummary) {
  const attention = system.critical + system.degraded
  if (system.totalServices === 0) return 'Nenhum serviço em análise'
  if (attention > 0) {
    if (system.totalServices === 1) return 'O serviço precisa de atenção'
    return `${attention} de ${system.totalServices} serviços ${attention === 1 ? 'precisa' : 'precisam'} de atenção`
  }
  if (system.unknown > 0) return `Faltam sinais de ${plural(system.unknown, 'serviço', 'serviços')}`
  return system.totalServices === 1 ? 'O serviço está saudável' : `Os ${system.totalServices} serviços estão saudáveis`
}

function Readiness({ label, ready, total }: { label: string; ready: number; total: number }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium"><AnimatedNumber value={ready} /> de <AnimatedNumber value={total} /></span>
      </div>
      <Progress
        value={total > 0 ? (ready / total) * 100 : 0}
        indicatorClassName={ready < total ? 'bg-warning' : 'bg-success'}
        aria-label={label}
      />
    </div>
  )
}

export function SystemOverviewPanel({
  overview,
  isError,
  isRetrying,
  onRetry,
  onInspect,
}: {
  overview?: OverviewResponse
  isError: boolean
  isRetrying: boolean
  onRetry: () => void
  onInspect: (service: ServiceIdentity) => void
}) {
  if (!overview) {
    return isError ? (
      <EmptyState
        variant="error"
        icon={AlertCircle}
        title="Não foi possível carregar a saúde do sistema"
        description="Confira se o MCP Server está no ar e se você tem acesso a ele."
        action={{ label: 'Tentar novamente', onClick: onRetry, isPending: isRetrying }}
      />
    ) : (
      <div className="space-y-4" aria-busy="true" aria-label="Carregando a saúde do sistema">
        <Skeleton className="h-60 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    )
  }

  const { system, cluster } = overview
  const services = [...system.services].sort(
    (a, b) => PRIORITY[a.healthStatus] - PRIORITY[b.healthStatus] || (a.score ?? 101) - (b.score ?? 101),
  )

  return (
    <>
      <StaggerItem>
        <Card>
          <CardContent className="grid gap-8 p-5 sm:p-6 lg:grid-cols-[1fr_18rem]">
            <section aria-labelledby="system-summary-heading" className="min-w-0">
              <h2 id="system-summary-heading" className="text-sm text-muted-foreground">
                Saúde consolidada, últimos {formatWindow(overview.window)}
              </h2>
              <p className="mt-1 text-2xl font-semibold tracking-tight text-balance sm:text-3xl">{verdict(system)}</p>

              {system.totalServices > 0 && (
                <div className="mt-6 flex h-3 gap-0.5" aria-hidden="true">
                  {STATES.filter((state) => system[state.key] > 0).map((state) => (
                    <div
                      key={state.key}
                      className={cn('rounded-sm transition-[flex-grow] duration-500 ease-[cubic-bezier(0.2,0,0,1)]', state.fill)}
                      style={{ flexGrow: system[state.key], flexBasis: 0 }}
                    />
                  ))}
                </div>
              )}
              <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {STATES.map(({ key, label, icon: Icon, ink }) => (
                  <div key={key}>
                    <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Icon className={cn('size-3.5', ink)} aria-hidden="true" /> {label}
                    </dt>
                    <dd className={cn('mt-0.5 text-2xl font-semibold', system[key] === 0 && 'text-muted-foreground')}>
                      <AnimatedNumber value={system[key]} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            <section aria-labelledby="cluster-heading" className="space-y-4 lg:border-l lg:pl-8">
              <h2 id="cluster-heading" className="text-sm font-medium">Prontidão do cluster</h2>
              <Readiness label="Pods prontos" ready={cluster.readyPods} total={cluster.totalPods} />
              <Readiness label="Deployments prontos" ready={cluster.readyDeployments} total={cluster.totalDeployments} />
              <SourceStatusStrip sources={overview.sources} />
            </section>
          </CardContent>
        </Card>
      </StaggerItem>

      {overview.warnings.length > 0 && (
        <StaggerItem>
          <Alert role="status" className="border-warning/40 bg-warning/10 text-warning-fg">
            <AlertTriangle aria-hidden="true" />
            <AlertDescription className="text-warning-fg">
              {overview.warnings.map((warning) => <p key={warning}>{warning}</p>)}
            </AlertDescription>
          </Alert>
        </StaggerItem>
      )}

      <StaggerItem>
        <Card>
          <CardHeader>
            <CardTitle>Prioridade por serviço</CardTitle>
            <CardDescription>Os que mais precisam de atenção vêm primeiro</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pt-2 pb-1">
            {services.length === 0 ? (
              <EmptyState
                icon={CircleHelp}
                title="Nenhum serviço habilitado para análise"
                description="Habilite aplicações no catálogo para vê-las aqui."
                className="m-5"
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Serviço</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead>Score</TableHead>
                    <TableHead className="text-right">Cobertura</TableHead>
                    <TableHead className="text-right">Achados críticos</TableHead>
                    <TableHead><span className="sr-only">Ação</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {services.map((summary) => (
                    <TableRow key={`${summary.service.namespace}/${summary.service.serviceName}`} className="group">
                      <TableCell className="pl-5">
                        <p className="font-mono text-sm font-medium whitespace-nowrap">{summary.service.serviceName}</p>
                        <p className="text-xs text-muted-foreground">{summary.service.namespace}</p>
                      </TableCell>
                      <TableCell><HealthStatusBadge status={summary.healthStatus} /></TableCell>
                      <TableCell>
                        <div className="flex min-w-32 items-center gap-2">
                          <span className="w-7 font-medium">
                            {summary.score == null ? '—' : <AnimatedNumber value={summary.score} />}
                          </span>
                          <Progress value={summary.score ?? 0} indicatorClassName={SCORE_FILL[summary.healthStatus]} aria-hidden="true" />
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular">{formatPercent(summary.coverage)}</TableCell>
                      <TableCell className={cn('text-right tabular', summary.criticalFindings > 0 && 'font-medium text-destructive-fg')}>
                        {summary.criticalFindings}
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        <Button variant="ghost" size="sm" onClick={() => onInspect(summary.service)}>
                          Analisar
                          <span className="sr-only"> {summary.service.serviceName}</span>
                          <ArrowRight className="transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </StaggerItem>
    </>
  )
}
