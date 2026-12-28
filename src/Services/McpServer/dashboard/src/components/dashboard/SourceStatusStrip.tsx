import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { SourceAvailability, SourceStatus } from '@/lib/api'
import { formatDateTime, humanize } from '@/lib/format'
import { cn } from '@/lib/utils'

const STATE: Record<SourceAvailability, string> = {
  available: 'disponível',
  stale: 'desatualizada',
  unavailable: 'indisponível',
}
const DOT: Record<SourceAvailability, string> = {
  available: 'bg-success',
  stale: 'bg-warning',
  unavailable: 'border border-muted-foreground',
}

export function SourceStatusStrip({ sources }: { sources: SourceStatus[] }) {
  if (sources.length === 0) return null
  const byName = sources.reduce((groups, source) => {
    const key = source.name.toLowerCase()
    const entries = groups.get(key) ?? []
    entries.push(source)
    groups.set(key, entries)
    return groups
  }, new Map<string, SourceStatus[]>())
  const grouped = Array.from(byName.values(), (entries) => {
      const availability = entries.some((entry) => entry.availability === 'available')
        ? 'available'
        : entries.some((entry) => entry.availability === 'stale')
          ? 'stale'
          : 'unavailable'
      const latest = entries
        .map((entry) => entry.observedAt)
        .filter((value): value is string => Boolean(value))
        .sort()
        .at(-1) ?? null
      return {
        name: entries[0].name,
        availability,
        observedAt: latest,
        freshnessSeconds: Math.max(...entries.map((entry) => entry.freshnessSeconds ?? 0)),
        elapsedMilliseconds: entries.reduce((sum, entry) => sum + entry.elapsedMilliseconds, 0),
        warnings: Array.from(new Set(entries.flatMap((entry) => entry.warnings))),
      } satisfies SourceStatus
    })

  return (
    <ul className="flex flex-wrap gap-1.5 max-md:gap-y-0" aria-label="Estado das fontes de telemetria">
      {grouped.map((source) => (
        <li key={source.name}>
          <Tooltip>
            {/* A real button: the freshness details must be reachable by keyboard. */}
            <TooltipTrigger className="inline-flex min-h-11 min-w-11 cursor-help items-center rounded-md text-xs text-muted-foreground transition-colors duration-150 hover:text-foreground md:min-h-7">
              <span className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2 py-0.5">
                <span className={cn('size-1.5 rounded-full', DOT[source.availability])} aria-hidden="true" />
                {humanize(source.name)}
                {source.availability !== 'available' && <span>· {STATE[source.availability]}</span>}
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs space-y-0.5">
              <p className="font-medium">{humanize(source.name)}: {STATE[source.availability]}</p>
              <p>Observado em {formatDateTime(source.observedAt)}</p>
              <p>Consulta em {source.elapsedMilliseconds} ms, dado de {source.freshnessSeconds ?? 0}s atrás</p>
              {source.warnings.map((warning) => <p key={warning}>{warning}</p>)}
            </TooltipContent>
          </Tooltip>
        </li>
      ))}
    </ul>
  )
}
