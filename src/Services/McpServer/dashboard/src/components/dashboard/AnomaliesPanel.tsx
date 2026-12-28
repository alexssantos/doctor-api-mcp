import { ScanSearch } from 'lucide-react'

import { EnginePanel } from '@/components/dashboard/EnginePanel'
import { ConclusionBadge, SeverityBadge } from '@/components/dashboard/StatusBadge'
import { EmptyState } from '@/components/ui/empty-state'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { DiscoveredApplication } from '@/lib/api'
import { useServiceAnomalies } from '@/lib/api'
import { formatDateTime, formatNumber, humanize } from '@/lib/format'

function deviation(value: number | null) {
  if (value == null) return '—'
  const percentage = value * 100
  return `${percentage > 0 ? '+' : ''}${percentage.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`
}

export function AnomaliesPanel({ app, minutes }: { app?: DiscoveredApplication; minutes: number }) {
  return (
    <EnginePanel
      app={app}
      query={useServiceAnomalies(app, minutes)}
      icon={ScanSearch}
      title="Anomaly Engine"
      description="Cada sinal comparado ao próprio histórico"
      errorTitle="Não foi possível comparar os sinais"
      errorDescription="O Prometheus não respondeu. Confira se ele está no ar e tente de novo."
      skeletonClassName="h-80"
    >
      {(report) => (
        <>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground">Conclusão da janela</span>
            <ConclusionBadge conclusion={report.analysisConclusion} />
          </div>
          {report.anomalies.length === 0 ? (
            <EmptyState
              icon={ScanSearch}
              title="Nenhuma anomalia detectada"
              description="Os sinais ficaram dentro do comportamento esperado para a janela."
            />
          ) : (
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sinal</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead className="text-right">Atual</TableHead>
                    <TableHead className="text-right">Baseline</TableHead>
                    <TableHead className="text-right">Desvio</TableHead>
                    <TableHead>Início estimado</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.anomalies.map((anomaly) => (
                    <TableRow key={anomaly.metric}>
                      <TableCell>
                        <p className="font-medium">{humanize(anomaly.metric)}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {anomaly.method} · n={anomaly.sampleCount}
                        </p>
                      </TableCell>
                      <TableCell>
                        {anomaly.conclusion === 'detected' ? (
                          <SeverityBadge severity={anomaly.severity} />
                        ) : (
                          <ConclusionBadge conclusion={anomaly.conclusion} />
                        )}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular">
                        {formatNumber(anomaly.currentValue, anomaly.unit)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular">
                        {formatNumber(anomaly.expectedValue, anomaly.unit)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular">
                        {deviation(anomaly.deviation)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDateTime(anomaly.estimatedStart)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}
    </EnginePanel>
  )
}
