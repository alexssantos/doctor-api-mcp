import { FileJson2 } from 'lucide-react'

import { EnginePanel } from '@/components/dashboard/EnginePanel'
import { AvailabilityBadge } from '@/components/dashboard/StatusBadge'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { DiscoveredApplication, SignalCoverage } from '@/lib/api'
import { useServiceSpec } from '@/lib/api'
import { humanize, plural } from '@/lib/format'

const SIGNALS: Array<keyof SignalCoverage> = ['kubernetes', 'metrics', 'traces', 'logs', 'openApi', 'events']

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium break-words tabular">{children}</dd>
    </div>
  )
}

export function ServiceSpecPanel({ app }: { app?: DiscoveredApplication }) {
  return (
    <EnginePanel
      app={app}
      query={useServiceSpec(app)}
      icon={FileJson2}
      title="Catálogo técnico"
      description="Versão, réplicas, sinais e endpoints publicados"
      errorTitle="Não foi possível carregar a especificação"
      errorDescription="O catálogo não respondeu. Tente de novo em alguns segundos."
      skeletonClassName="h-72"
    >
      {(spec) => (
        <>
          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Fact label="Versão">
              {spec.version ?? spec.image ?? 'Não declarada'}
              <span className="block text-xs font-normal text-muted-foreground">revisão {spec.revision ?? '—'}</span>
            </Fact>
            <Fact label="Réplicas prontas">{spec.readyReplicas} de {spec.desiredReplicas}</Fact>
            <Fact label="Responsável">{spec.team ?? spec.owner ?? 'Não informado'}</Fact>
            <Fact label="Dependências declaradas">{spec.declaredDependencies.length}</Fact>
          </dl>

          <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
            <section aria-labelledby="spec-signals-title" className="space-y-2">
              <h3 id="spec-signals-title" className="text-sm font-medium">Sinais disponíveis</h3>
              <ul className="divide-y rounded-lg border">
                {SIGNALS.map((signal) => (
                  <li key={signal} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    {humanize(signal)}
                    <AvailabilityBadge availability={spec.coverage[signal]} />
                  </li>
                ))}
              </ul>
            </section>

            <section aria-labelledby="spec-endpoints-title" className="min-w-0 space-y-2">
              <h3 id="spec-endpoints-title" className="text-sm font-medium">
                {plural(spec.endpoints.length, 'endpoint', 'endpoints')} no OpenAPI
              </h3>
              {spec.endpoints.length === 0 ? (
                <EmptyState
                  icon={FileJson2}
                  title="Spec OpenAPI não encontrada"
                  description="O serviço continua monitorado, mas suas rotas não aparecem para o agente."
                />
              ) : (
                <div className="scrollbar-thin max-h-72 overflow-y-auto rounded-lg border" tabIndex={0} role="region" aria-labelledby="spec-endpoints-title">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Método</TableHead>
                        <TableHead>Rota</TableHead>
                        <TableHead>Respostas</TableHead>
                        <TableHead>Resumo</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {spec.endpoints.map((endpoint) => (
                        <TableRow key={`${endpoint.method}-${endpoint.path}`}>
                          <TableCell><Badge variant="outline" className="font-mono">{endpoint.method}</Badge></TableCell>
                          <TableCell className="font-mono text-xs whitespace-nowrap">{endpoint.path}</TableCell>
                          <TableCell className="text-xs text-muted-foreground tabular">{endpoint.responseCodes.join(', ') || '—'}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{endpoint.summary || endpoint.operationId || '—'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </EnginePanel>
  )
}
