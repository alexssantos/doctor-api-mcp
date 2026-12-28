import { useEffect, useState } from 'react'
import { Activity, Check, Moon, RefreshCw, Search, Sun, TriangleAlert } from 'lucide-react'
import { motion } from 'motion/react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { IconSwap } from '@/components/ui/motion'
import { TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { HealthState } from '@/lib/api'
import { TAB_META, TABS, type TabId } from '@/lib/tabs'
import { cn } from '@/lib/utils'

const SYSTEM_STATUS = {
  healthy: { label: 'Sistema operacional', variant: 'success', dot: 'bg-success' },
  degraded: { label: 'Sistema degradado', variant: 'warning', dot: 'bg-warning' },
  critical: { label: 'Sistema crítico', variant: 'destructive', dot: 'bg-destructive' },
  unknown: { label: 'Cobertura desconhecida', variant: 'outline', dot: 'bg-muted-foreground' },
} as const

type RefreshState = 'idle' | 'pending' | 'done' | 'failed'

function RefreshButton({ onRefresh }: { onRefresh: () => Promise<boolean> }) {
  const [state, setState] = useState<RefreshState>('idle')

  useEffect(() => {
    if (state !== 'done' && state !== 'failed') return
    const timer = setTimeout(() => setState('idle'), 1600)
    return () => clearTimeout(timer)
  }, [state])

  const refresh = async () => {
    if (state === 'pending') return
    setState('pending')
    setState((await onRefresh()) ? 'done' : 'failed')
  }

  return (
    <>
      <Button variant="outline" size="icon" onClick={refresh} aria-label="Atualizar dados" aria-disabled={state === 'pending'}>
        <IconSwap id={state === 'done' || state === 'failed' ? state : 'refresh'}>
          {state === 'done' ? (
            <Check className="size-4 text-success-fg" />
          ) : state === 'failed' ? (
            <TriangleAlert className="size-4 text-destructive-fg" />
          ) : (
            <RefreshCw className={cn('size-4', state === 'pending' && 'animate-spin')} />
          )}
        </IconSwap>
      </Button>
      {/* Only a refresh the person asked for is announced, not the 15s polling. */}
      <span role="status" className="sr-only">
        {state === 'done' ? 'Dados atualizados' : state === 'failed' ? 'Falha ao atualizar os dados' : ''}
      </span>
    </>
  )
}

export function Header({
  activeTab,
  lastUpdated,
  systemStatus,
  hasDataError,
  isLocked,
  isDark,
  onToggleTheme,
  onRefresh,
  onOpenSearch,
}: {
  activeTab: TabId
  lastUpdated: number
  systemStatus?: HealthState
  hasDataError: boolean
  isLocked: boolean
  isDark: boolean
  onToggleTheme: () => void
  onRefresh: () => Promise<boolean>
  onOpenSearch: () => void
}) {
  const status = isLocked
    ? ({ label: 'Acesso protegido', variant: 'outline', dot: 'bg-muted-foreground' } as const)
    : hasDataError
    ? ({ label: 'Dados indisponíveis', variant: 'destructive', dot: 'bg-destructive' } as const)
    : systemStatus
      ? SYSTEM_STATUS[systemStatus]
      : ({ label: 'Coletando dados', variant: 'outline', dot: 'bg-muted-foreground' } as const)

  // Keeps the current tab visible in the scrollable strip on narrow screens.
  useEffect(() => {
    document.querySelector('[data-slot=tabs-trigger][data-state=active]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeTab])

  return (
    <header className="sticky top-0 z-[var(--z-sticky)] border-b bg-background/85 backdrop-blur">
      <div className="mx-auto flex max-w-[90rem] items-center gap-3 px-4 pt-3 sm:px-6 lg:px-8">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Activity className="size-5" aria-hidden="true" />
        </div>
        <h1 className="truncate text-base font-semibold">mcp-apis</h1>
        <Badge variant={status.variant} className="hidden sm:inline-flex">
          <span className={cn('size-1.5 rounded-full', status.dot)} aria-hidden="true" />
          {status.label}
        </Badge>

        <div className="ml-auto flex items-center gap-2">
          <span className="hidden text-xs text-muted-foreground tabular lg:inline">
            {lastUpdated > 0 && `Atualizado às ${new Date(lastUpdated).toLocaleTimeString('pt-BR')}`}
          </span>
          <Button
            variant="outline"
            className="text-muted-foreground max-md:w-11 max-md:px-0"
            onClick={onOpenSearch}
            aria-label="Buscar serviço, página ou ação"
            aria-keyshortcuts="Control+K Meta+K"
          >
            <Search aria-hidden="true" />
            <span className="hidden md:inline">Buscar</span>
            <Kbd className="hidden md:inline-flex">Ctrl K</Kbd>
          </Button>
          <RefreshButton onRefresh={onRefresh} />
          <Button variant="outline" size="icon" onClick={onToggleTheme} aria-label={isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro'}>
            <IconSwap id={isDark ? 'sun' : 'moon'}>
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </IconSwap>
          </Button>
        </div>
      </div>

      <nav className="mx-auto max-w-[90rem] px-4 sm:px-6 lg:px-8" aria-label="Seções do dashboard">
        <TabsList variant="line" className="scrollbar-none h-auto! w-full justify-start gap-1 overflow-x-auto p-0">
          {TABS.map((id) => {
            const { label, icon: Icon } = TAB_META[id]
            return (
              <TabsTrigger key={id} value={id} className="h-11 flex-none px-3 after:hidden">
                <Icon aria-hidden="true" />
                {label}
                {activeTab === id && (
                  <motion.span
                    layoutId="active-tab"
                    className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary"
                    transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
                  />
                )}
              </TabsTrigger>
            )
          })}
        </TabsList>
      </nav>
    </header>
  )
}
