import { AlertCircle, LockKeyhole, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'

import { ExecutionStatusBadge } from '@/components/dashboard/StatusBadge'
import { SourceStatusStrip } from '@/components/dashboard/SourceStatusStrip'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState, StaleNotice } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import type { DiscoveredApplication, ObservationEnvelope } from '@/lib/api'
import { cn } from '@/lib/utils'

/**
 * Shell shared by every engine report: header, sources, and the states a report
 * can be in (no service, not indexed, loading, failed, stale, refreshing).
 */
export function EnginePanel<T>({
  app,
  query,
  icon: Icon,
  title,
  description,
  errorTitle,
  errorDescription,
  skeletonClassName = 'h-56',
  children,
}: {
  app?: DiscoveredApplication
  query: UseQueryResult<ObservationEnvelope<T>>
  icon: LucideIcon
  title: string
  description: string
  errorTitle: string
  errorDescription: string
  skeletonClassName?: string
  children: (data: T, envelope: ObservationEnvelope<T>) => ReactNode
}) {
  const envelope = query.data
  const data = envelope?.data
  const canQuery = Boolean(app?.enabled && app.namespace)

  return (
    <Card aria-busy={query.isFetching} className="h-full">
      <CardHeader>
        <CardTitle>
          <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
        {canQuery && envelope && (
          <CardAction><ExecutionStatusBadge status={envelope.executionStatus} /></CardAction>
        )}
      </CardHeader>
      <CardContent className="space-y-4 pt-2">
        {!canQuery ? (
          <EmptyState
            icon={LockKeyhole}
            title={app ? 'Análise indisponível para este serviço' : 'Nenhum serviço selecionado'}
            description={
              !app
                ? 'Escolha um serviço acima para começar.'
                : !app.enabled
                  ? 'Habilite a indexação no catálogo para consultar os engines.'
                  : 'O serviço ainda não foi associado a um namespace do Kubernetes.'
            }
          />
        ) : data ? (
          <div className={cn('space-y-4 transition-opacity duration-150', query.isPlaceholderData && 'opacity-50')}>
            {query.isError && <StaleNotice onRetry={() => query.refetch()} />}
            {children(data, envelope!)}
            <SourceStatusStrip sources={envelope!.sources} />
          </div>
        ) : query.isError ? (
          <EmptyState
            variant="error"
            icon={AlertCircle}
            title={errorTitle}
            description={errorDescription}
            action={{ label: 'Tentar novamente', onClick: () => query.refetch(), isPending: query.isFetching }}
          />
        ) : (
          <Skeleton className={cn('w-full', skeletonClassName)} />
        )}
      </CardContent>
    </Card>
  )
}
