import { ArrowUpRight, BarChart3, Flame, Link2, Waypoints, type LucideIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import type { DashboardLinks } from '@/lib/api'

const LINK_ICON: Record<string, LucideIcon> = { jaeger: Waypoints, prometheus: Flame, grafana: BarChart3 }

export function QuickLinks({ links }: { links?: DashboardLinks }) {
  const entries = Object.entries(links ?? {})
  if (entries.length === 0) return null

  return (
    <nav aria-label="Ferramentas conectadas" className="flex flex-wrap items-center gap-2">
      <span className="mr-1 text-sm text-muted-foreground">Abrir em</span>
      {entries.map(([name, url]) => {
        const Icon = LINK_ICON[name.toLowerCase()] ?? Link2
        return (
          <Button key={name} variant="outline" size="sm" asChild>
            <a href={url} target="_blank" rel="noreferrer noopener">
              <Icon aria-hidden="true" />
              {name}
              <span className="sr-only"> (abre em nova aba)</span>
              <ArrowUpRight className="text-muted-foreground" aria-hidden="true" />
            </a>
          </Button>
        )
      })}
    </nav>
  )
}
