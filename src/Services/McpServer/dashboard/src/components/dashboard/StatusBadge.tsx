import { AlertTriangle, CheckCircle2, CircleHelp, Info, ShieldAlert, XCircle, type LucideIcon } from 'lucide-react'
import type { ComponentProps } from 'react'

import { Badge } from '@/components/ui/badge'
import type {
  AnalysisConclusion,
  ExecutionStatus,
  FindingSeverity,
  HealthState,
  SourceAvailability,
} from '@/lib/api'

type Meta = { label: string; variant: ComponentProps<typeof Badge>['variant']; icon: LucideIcon }

function StatusBadge({ meta }: { meta: Meta }) {
  const Icon = meta.icon
  return (
    <Badge variant={meta.variant}>
      <Icon aria-hidden="true" />
      {meta.label}
    </Badge>
  )
}

const HEALTH: Record<HealthState, Meta> = {
  healthy: { label: 'Saudável', variant: 'success', icon: CheckCircle2 },
  degraded: { label: 'Degradado', variant: 'warning', icon: AlertTriangle },
  critical: { label: 'Crítico', variant: 'destructive', icon: XCircle },
  unknown: { label: 'Desconhecido', variant: 'outline', icon: CircleHelp },
}
const EXECUTION: Record<ExecutionStatus, Meta> = {
  complete: { label: 'Completo', variant: 'success', icon: CheckCircle2 },
  partial: { label: 'Parcial', variant: 'warning', icon: AlertTriangle },
  unavailable: { label: 'Indisponível', variant: 'destructive', icon: XCircle },
}
const SEVERITY: Record<FindingSeverity, Meta> = {
  info: { label: 'Info', variant: 'outline', icon: Info },
  warning: { label: 'Atenção', variant: 'warning', icon: AlertTriangle },
  critical: { label: 'Crítico', variant: 'destructive', icon: ShieldAlert },
}
const AVAILABILITY: Record<SourceAvailability, Meta> = {
  available: { label: 'Disponível', variant: 'success', icon: CheckCircle2 },
  stale: { label: 'Desatualizada', variant: 'warning', icon: AlertTriangle },
  unavailable: { label: 'Indisponível', variant: 'outline', icon: XCircle },
}
const CONCLUSION: Record<AnalysisConclusion, Meta> = {
  detected: { label: 'Detectado', variant: 'warning', icon: AlertTriangle },
  notDetected: { label: 'Não detectado', variant: 'success', icon: CheckCircle2 },
  inconclusive: { label: 'Inconclusivo', variant: 'outline', icon: CircleHelp },
}

export const HealthStatusBadge = ({ status }: { status: HealthState }) => <StatusBadge meta={HEALTH[status]} />
export const ExecutionStatusBadge = ({ status }: { status: ExecutionStatus }) => <StatusBadge meta={EXECUTION[status]} />
export const SeverityBadge = ({ severity }: { severity: FindingSeverity }) => <StatusBadge meta={SEVERITY[severity]} />
export const AvailabilityBadge = ({ availability }: { availability: SourceAvailability }) => (
  <StatusBadge meta={AVAILABILITY[availability]} />
)
export const ConclusionBadge = ({ conclusion }: { conclusion: AnalysisConclusion }) => (
  <StatusBadge meta={CONCLUSION[conclusion]} />
)
