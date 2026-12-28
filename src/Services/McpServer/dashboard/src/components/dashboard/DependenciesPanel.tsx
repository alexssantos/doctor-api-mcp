import { ArrowRight, Network } from 'lucide-react'

import { EnginePanel } from '@/components/dashboard/EnginePanel'
import { Badge } from '@/components/ui/badge'
import { AnimatedNumber } from '@/components/ui/motion'
import { Progress } from '@/components/ui/progress'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { DependencyEdge, DiscoveredApplication } from '@/lib/api'
import { useServiceDependencies } from '@/lib/api'
import { formatNumber, formatPercent } from '@/lib/format'
import { cn } from '@/lib/utils'

function EdgeTable({ title, empty, edges }: { title: string; empty: string; edges: DependencyEdge[] }) {
  const busiest = Math.max(1, ...edges.map((edge) => edge.callCount))
  return (
    <section aria-label={title} className="min-w-0 space-y-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {edges.length === 0 ? (
        <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Origem e destino</TableHead>
                <TableHead className="text-right">Chamadas</TableHead>
                <TableHead className="text-right">Erros</TableHead>
                <TableHead className="text-right">Latência</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {edges.map((edge) => (
                <TableRow key={`${edge.source.namespace}/${edge.source.serviceName}>${edge.target.namespace}/${edge.target.serviceName}`}>
                  <TableCell>
                    <span className="flex items-center gap-1.5 font-mono text-xs whitespace-nowrap">
                      {edge.source.serviceName}
                      <ArrowRight className="size-3 text-muted-foreground" aria-label="chama" />
                      {edge.target.serviceName}
                    </span>
                  </TableCell>
                  <TableCell className="min-w-24 text-right">
                    <AnimatedNumber value={edge.callCount} />
                    <Progress value={(edge.callCount / busiest) * 100} className="mt-1 h-1" aria-hidden="true" />
                  </TableCell>
                  <TableCell className={cn('text-right tabular', (edge.errorRate ?? 0) >= 0.05 && 'font-medium text-destructive-fg')}>
                    {formatPercent(edge.errorRate, (edge.errorRate ?? 0) > 0 ? 1 : 0)}
                  </TableCell>
                  <TableCell className="text-right tabular whitespace-nowrap">{formatNumber(edge.latencyMilliseconds, 'ms')}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  )
}

export function DependenciesPanel({ app, minutes }: { app?: DiscoveredApplication; minutes: number }) {
  return (
    <EnginePanel
      app={app}
      query={useServiceDependencies(app, minutes, 2)}
      icon={Network}
      title="Dependency Engine"
      description="Quem chama e quem é chamado, segundo os traces"
      errorTitle="Não foi possível montar o grafo"
      errorDescription="O Jaeger não respondeu ou o nome do serviço nos traces não foi reconhecido."
      skeletonClassName="h-64"
    >
      {(graph) => (
        <>
          {graph.criticalPath.length > 1 && (
            <div className="rounded-lg bg-muted/50 px-3 py-3">
              <p className="mb-2 text-xs text-muted-foreground">Caminho crítico observado</p>
              <ol className="flex flex-wrap items-center gap-1.5">
                {graph.criticalPath.map((node, index) => (
                  <li key={`${node}-${index}`} className="flex items-center gap-1.5">
                    {index > 0 && <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden="true" />}
                    <Badge variant="outline" className="bg-background font-mono">{node}</Badge>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div className="grid min-w-0 gap-4 xl:grid-cols-2">
            <EdgeTable title="Dependências de entrada" empty="Nenhum serviço chamou este na janela." edges={graph.inbound} />
            <EdgeTable title="Dependências de saída" empty="Este serviço não chamou outros na janela." edges={graph.outbound} />
          </div>

          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="mb-1.5 font-medium">Serviços que uma falha aqui pode afetar</dt>
              <dd className="flex flex-wrap gap-1.5">
                {graph.potentialBlastRadius.length === 0 && <span className="text-muted-foreground">Nenhum</span>}
                {graph.potentialBlastRadius.map((service) => (
                  <Badge key={service} variant="secondary" className="font-mono">{service}</Badge>
                ))}
              </dd>
            </div>
            <div>
              <dt className="mb-1.5 font-medium">Ciclos de chamada</dt>
              <dd className="space-y-1">
                {graph.cycles.length === 0 && <span className="text-muted-foreground">Nenhum</span>}
                {graph.cycles.map((cycle) => (
                  <p key={cycle.join()} className="font-mono text-xs break-words">{cycle.join(' → ')}</p>
                ))}
              </dd>
            </div>
          </dl>
        </>
      )}
    </EnginePanel>
  )
}
