import { useMemo, useState } from 'react'
import { AlertCircle, RefreshCw, SearchX, Telescope } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { toast } from 'sonner'

import { ApplicationCard } from '@/components/dashboard/ApplicationCard'
import { Button } from '@/components/ui/button'
import { EmptyState, StaleNotice } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import type { DiscoveredApplication } from '@/lib/api'
import { applicationKey, useRescanDiscovery, useSetIndexing } from '@/lib/api'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'

type StatusFilter = 'todas' | 'habilitadas' | 'desabilitadas' | 'atencao'

function matchesStatus(app: DiscoveredApplication, filter: StatusFilter) {
  switch (filter) {
    case 'habilitadas':
      return app.enabled
    case 'desabilitadas':
      return !app.enabled
    case 'atencao':
      return app.health?.healthStatus === 'degraded' || app.health?.healthStatus === 'critical'
    default:
      return true
  }
}

export function ApplicationsPanel({
  applications,
  lastScanAt,
  isLoading,
  isError,
  canManage,
  selectedAppKey,
  onSelectApp,
  onRetry,
}: {
  applications: DiscoveredApplication[]
  lastScanAt: string | null
  isLoading: boolean
  isError: boolean
  canManage: boolean
  selectedAppKey?: string
  onSelectApp: (key: string) => void
  onRetry: () => void
}) {
  const setIndexing = useSetIndexing()
  const rescan = useRescanDiscovery()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('todas')
  const enabledCount = applications.filter((app) => app.enabled).length

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase()
    return applications.filter(
      (app) =>
        matchesStatus(app, status) &&
        [app.name, app.namespace, app.baseUrl].some((field) => (field ?? '').toLowerCase().includes(term)),
    )
  }, [applications, search, status])

  const runRescan = () =>
    rescan.mutate(undefined, {
      onSuccess: () => toast.success('Varredura iniciada', { description: 'O catálogo se atualiza em instantes.' }),
      onError: () =>
        toast.error('A varredura não foi iniciada', {
          description: 'Confira sua permissão de administrador e tente de novo.',
          duration: Infinity,
        }),
    })

  const toggleIndexing = (app: DiscoveredApplication, enabled: boolean) =>
    setIndexing.mutate(
      { name: app.name, namespace: app.namespace, enabled },
      {
        onSuccess: (result) => {
          const title = enabled ? `${app.name} está visível para o MCP` : `${app.name} saiu do MCP`
          if (result.persisted) toast.success(title)
          else toast.warning(title, { description: 'A escolha não foi salva e se perde quando o servidor reiniciar.', duration: Infinity })
        },
        onError: () =>
          toast.error(`Não foi possível alterar ${app.name}`, {
            description: 'O estado anterior foi restaurado. Tente de novo.',
            duration: Infinity,
          }),
      },
    )

  const hasApps = applications.length > 0

  return (
    <section aria-labelledby="catalog-heading" aria-busy={isLoading} className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="catalog-heading" className="text-xl font-semibold tracking-tight">Aplicações descobertas</h2>
          <p role="status" className="mt-0.5 text-sm text-muted-foreground tabular">
            {hasApps &&
              (visible.length === applications.length
                ? `${plural(applications.length, 'aplicação', 'aplicações')}, ${enabledCount} no MCP`
                : `Mostrando ${visible.length} de ${applications.length}`)}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <p className="text-xs text-muted-foreground">
            {!canManage && hasApps
              ? 'Re-scan só para administradores'
              : lastScanAt && `Última varredura às ${new Date(lastScanAt).toLocaleTimeString('pt-BR')}`}
          </p>
          <Button variant="outline" onClick={runRescan} disabled={!canManage || rescan.isPending}>
            <RefreshCw className={cn(rescan.isPending && 'animate-spin')} aria-hidden="true" />
            Re-scan
          </Button>
        </div>
      </div>

      {isError && hasApps && <StaleNotice onRetry={onRetry} />}

      {/* Filters only earn their space once the list is long enough to scan. */}
      {applications.length > 3 && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Filtrar por nome, namespace ou URL"
            aria-label="Filtrar aplicações"
            className="bg-card sm:max-w-xs"
          />
          <Select value={status} onValueChange={(value) => setStatus(value as StatusFilter)}>
            <SelectTrigger aria-label="Filtrar por estado" className="w-full bg-card sm:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="habilitadas">Visíveis para o MCP</SelectItem>
              <SelectItem value="desabilitadas">Fora do MCP</SelectItem>
              <SelectItem value="atencao">Precisam de atenção</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {isLoading && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-60 rounded-xl" />)}
        </div>
      )}

      {!isLoading && isError && !hasApps && (
        <EmptyState
          variant="error"
          icon={AlertCircle}
          title="Não foi possível carregar as aplicações"
          description="Confira se o MCP Server está no ar e se ele tem permissão para listar deployments."
          action={{ label: 'Tentar novamente', onClick: onRetry }}
        />
      )}

      {!isLoading && !isError && !hasApps && (
        <EmptyState
          icon={Telescope}
          title="Nenhuma aplicação descoberta ainda"
          description="A descoberta procura deployments, endpoints de rede e traces. Confira a configuração de Discovery ou rode uma nova varredura."
          action={canManage ? { label: 'Rodar re-scan', onClick: runRescan, isPending: rescan.isPending } : undefined}
        />
      )}

      {hasApps && visible.length === 0 && (
        <EmptyState
          icon={SearchX}
          title="Nenhuma aplicação corresponde ao filtro"
          action={{
            label: 'Limpar filtros',
            onClick: () => {
              setSearch('')
              setStatus('todas')
            },
          }}
        />
      )}

      {visible.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <AnimatePresence initial={false} mode="popLayout">
            {visible.map((app) => (
              <motion.li
                key={applicationKey(app)}
                layout="position"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
                className="min-w-0"
              >
                <ApplicationCard
                  app={app}
                  canManage={canManage}
                  selected={applicationKey(app) === selectedAppKey}
                  onSelect={() => onSelectApp(applicationKey(app))}
                  onToggle={(enabled) => toggleIndexing(app, enabled)}
                  isToggling={
                    setIndexing.isPending &&
                    setIndexing.variables.name === app.name &&
                    setIndexing.variables.namespace === app.namespace
                  }
                />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </section>
  )
}
