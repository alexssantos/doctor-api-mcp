import { ChevronRight, EyeOff, FileJson, Lock } from 'lucide-react'

import { HealthStatusBadge } from '@/components/dashboard/StatusBadge'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import type { DiscoveredApplication, DiscoverySource } from '@/lib/api'
import { formatPercent } from '@/lib/format'
import { cn } from '@/lib/utils'

const SOURCE_LABEL: Record<DiscoverySource, string> = {
  deployment: 'Deployment',
  network: 'Rede',
  otel: 'Traces',
  config: 'Configuração',
}

function minutesSince(iso: string) {
  return Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60_000))
}

export function ApplicationCard({
  app,
  canManage,
  selected,
  onSelect,
  onToggle,
  isToggling,
}: {
  app: DiscoveredApplication
  canManage: boolean
  selected: boolean
  onSelect: () => void
  onToggle: (enabled: boolean) => void
  isToggling: boolean
}) {
  const details = [
    app.version && (/^\d/.test(app.version) ? `v${app.version}` : app.version),
    app.team ?? app.owner,
    app.desiredReplicas > 0 && `${app.readyReplicas} de ${app.desiredReplicas} réplicas`,
    app.health?.score != null && `score ${app.health.score.toFixed(0)}`,
    app.health && `${formatPercent(app.health.coverage)} de cobertura`,
  ].filter(Boolean)
  const hint = app.lockedDisabled
    ? 'Travado pela label mcp-apis/indexed=false no Service.'
    : !canManage
      ? 'Só administradores podem alterar.'
      : null
  const switchId = `indexing-${app.namespace ?? 'none'}-${app.name}`

  return (
    <Card
      className={cn(
        'flex h-full flex-col transition-[border-color,box-shadow] duration-150 hover:border-primary/40',
        selected && 'border-primary/60',
      )}
    >
      <div className="flex flex-1 flex-col gap-3 p-5 pb-4">
        <div className="flex items-start justify-between gap-3">
          {/* A real button, not a clickable card: the card also holds the switch. */}
          <button
            type="button"
            onClick={onSelect}
            className="group/open -my-2 flex min-h-11 min-w-0 cursor-pointer items-center gap-1 rounded-md text-left font-mono text-sm font-medium break-all transition-colors duration-150 hover:text-primary"
          >
            <span className="sr-only">Analisar </span>
            {app.name}
            <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover/open:translate-x-0.5" aria-hidden="true" />
          </button>
          <HealthStatusBadge status={app.health?.healthStatus ?? 'unknown'} />
        </div>

        <p className="text-xs break-all text-muted-foreground">
          {app.baseUrl ?? 'Sem endpoint HTTP, detectada só por traces'}
        </p>
        {details.length > 0 && <p className="text-xs text-muted-foreground tabular">{details.join(' · ')}</p>}

        <div className="flex flex-wrap items-center gap-1.5">
          {app.namespace && <Badge variant="outline">{app.namespace}</Badge>}
          {app.openApi.validated && <Badge variant="outline"><FileJson aria-hidden="true" /> OpenAPI</Badge>}
          {app.missing && (
            <Badge variant="warning"><EyeOff aria-hidden="true" /> Não vista há {minutesSince(app.lastSeen)} min</Badge>
          )}
          <span className="text-xs text-muted-foreground">
            via {app.sources.map((source) => SOURCE_LABEL[source] ?? source).join(', ')}
          </span>
        </div>

        {!app.openApi.validated && app.baseUrl && (
          <p className="text-xs/relaxed break-words text-warning-fg">
            Sem OpenAPI válido. {app.openApi.failures[0] ?? 'Ainda não verificado.'}
          </p>
        )}
      </div>

      <div className="flex min-h-14 items-center justify-between gap-3 border-t px-5 py-3">
        <label htmlFor={switchId} className={cn('text-sm', !hint && 'cursor-pointer')}>
          Visível para o MCP
          {hint && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Lock className="size-3 shrink-0" aria-hidden="true" /> {hint}
            </span>
          )}
        </label>
        <Switch
          id={switchId}
          checked={app.enabled}
          disabled={hint !== null}
          aria-busy={isToggling}
          onCheckedChange={(enabled) => !isToggling && onToggle(enabled)}
          aria-label={`Visível para o MCP: ${app.name}`}
        />
      </div>
    </Card>
  )
}
