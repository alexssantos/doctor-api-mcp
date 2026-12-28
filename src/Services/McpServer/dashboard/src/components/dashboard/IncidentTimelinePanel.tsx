import { useState } from 'react'
import { Boxes, Clock3, FileWarning, GitCommitHorizontal, ScrollText, Waypoints, type LucideIcon } from 'lucide-react'

import { EnginePanel } from '@/components/dashboard/EnginePanel'
import { ConclusionBadge, SeverityBadge } from '@/components/dashboard/StatusBadge'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import type { DiscoveredApplication, FindingSeverity, IncidentEvent } from '@/lib/api'
import { useIncidentTimeline } from '@/lib/api'
import { formatDateTime, humanize, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

const SOURCE_ICON: Record<string, LucideIcon> = {
  deployments: GitCommitHorizontal,
  traces: Waypoints,
  logs: ScrollText,
  kubernetes: Boxes,
  events: Boxes,
}
const MARKER: Record<FindingSeverity, string> = {
  info: 'text-muted-foreground',
  warning: 'border-warning text-warning-fg',
  critical: 'border-destructive text-destructive-fg',
}
const COLLAPSED = 12

function TimelineEvent({ event }: { event: IncidentEvent }) {
  const Icon = SOURCE_ICON[event.source] ?? FileWarning
  return (
    <li className="group/event relative grid grid-cols-[1.75rem_1fr] gap-3 pb-5 last:pb-0">
      <span className="absolute top-7 bottom-0 left-3.5 w-px bg-border group-last/event:hidden" aria-hidden="true" />
      <span className={cn('flex size-7 items-center justify-center rounded-full border bg-card', MARKER[event.severity])}>
        <Icon className="size-3.5" aria-hidden="true" />
      </span>
      <div className="min-w-0 pt-0.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="text-sm font-medium">{humanize(event.type)}</p>
          {event.severity !== 'info' && <SeverityBadge severity={event.severity} />}
        </div>
        <p className="mt-0.5 text-sm/relaxed break-words text-muted-foreground">{event.summary}</p>
        <p className="mt-1 text-xs text-muted-foreground tabular">
          <time dateTime={event.timestamp}>{formatDateTime(event.timestamp)}</time> · {humanize(event.source)}
        </p>
      </div>
    </li>
  )
}

export function IncidentTimelinePanel({ app, minutes }: { app?: DiscoveredApplication; minutes: number }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <EnginePanel
      app={app}
      query={useIncidentTimeline(app, minutes)}
      icon={Clock3}
      title="Timeline correlacionada"
      description="Deploys, métricas, logs e traces em ordem"
      errorTitle="Não foi possível montar a timeline"
      errorDescription="Nenhuma fonte com histórico respondeu. Confira Prometheus, Loki e Jaeger."
      skeletonClassName="h-96"
    >
      {(timeline) => (
        <>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-muted-foreground">Início provável do incidente</p>
              <p className="text-sm font-medium tabular">
                {timeline.incidentStartedAt ? formatDateTime(timeline.incidentStartedAt) : 'Sem incidente'}
              </p>
            </div>
            <ConclusionBadge conclusion={timeline.analysisConclusion} />
          </div>

          {timeline.events.length === 0 ? (
            <EmptyState
              icon={Clock3}
              title="Nenhum evento na janela"
              description="Amplie a janela de análise para procurar eventos mais antigos."
            />
          ) : (
            <>
              <ol>
                {(expanded ? timeline.events : timeline.events.slice(0, COLLAPSED)).map((event) => (
                  <TimelineEvent key={event.id} event={event} />
                ))}
              </ol>
              {timeline.events.length > COLLAPSED && (
                <Button variant="outline" size="sm" className="w-full" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
                  {expanded ? 'Mostrar menos' : `Mostrar mais ${plural(timeline.events.length - COLLAPSED, 'evento', 'eventos')}`}
                </Button>
              )}
            </>
          )}

          {timeline.correlations.length > 0 && (
            <Accordion type="single" collapsible className="rounded-lg border px-3">
              <AccordionItem value="correlations">
                <AccordionTrigger className="min-h-11 py-3">
                  {plural(timeline.correlations.length, 'correlação encontrada', 'correlações encontradas')}
                </AccordionTrigger>
                <AccordionContent>
                  <ul className="space-y-1.5 font-mono text-xs break-all text-muted-foreground">
                    {timeline.correlations.map((correlation) => <li key={correlation}>{correlation}</li>)}
                  </ul>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          )}
        </>
      )}
    </EnginePanel>
  )
}
