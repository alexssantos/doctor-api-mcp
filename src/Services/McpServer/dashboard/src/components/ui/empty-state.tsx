import { AlertTriangle } from 'lucide-react'
import type { ComponentType, ReactNode } from 'react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

/** "Nothing here" and "it broke" share one shape: icon, explanation, way out. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  variant = 'empty',
  className,
}: {
  icon: ComponentType<{ className?: string }>
  title: string
  description?: ReactNode
  action?: { label: string; onClick: () => void; isPending?: boolean }
  variant?: 'empty' | 'error'
  className?: string
}) {
  const isError = variant === 'error'

  return (
    <Empty
      role={isError ? 'alert' : undefined}
      className={cn('gap-4 border p-6 md:p-8', isError ? 'border-destructive/40 bg-destructive/5' : 'bg-muted/30', className)}
    >
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          className={cn('mb-1 [&_svg]:size-5', isError ? 'bg-destructive/12 text-destructive-fg' : 'text-muted-foreground')}
        >
          <Icon aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle className="text-sm">{title}</EmptyTitle>
        {description && <EmptyDescription className="text-xs/relaxed">{description}</EmptyDescription>}
      </EmptyHeader>
      {action && (
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={action.onClick} disabled={action.isPending}>
            {action.isPending && <Spinner />}
            {action.label}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  )
}

/** A refresh failed but the previous result is still on screen. */
export function StaleNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <Alert role="status" className="flex items-center gap-3 border-warning/40 bg-warning/10 py-1.5 pr-1.5 text-warning-fg">
      <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
      <AlertDescription className="flex-1 text-xs text-warning-fg">
        Falha ao atualizar. Estes são os últimos dados recebidos.
      </AlertDescription>
      <Button variant="ghost" size="sm" onClick={onRetry}>Tentar novamente</Button>
    </Alert>
  )
}
