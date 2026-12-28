import { useId } from 'react'
import { motion } from 'motion/react'

import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { applicationKey, type DiscoveredApplication } from '@/lib/api'

const WINDOWS = [
  { value: 15, short: '15 min', label: 'Últimos 15 minutos' },
  { value: 30, short: '30 min', label: 'Últimos 30 minutos' },
  { value: 60, short: '1 h', label: 'Última hora' },
  { value: 120, short: '2 h', label: 'Últimas 2 horas' },
  { value: 360, short: '6 h', label: 'Últimas 6 horas' },
]

/** One filter row for every report below it: which service, which time window. */
export function ServiceSwitcher({
  applications,
  selectedKey,
  onSelect,
  minutes,
  onMinutesChange,
}: {
  applications: DiscoveredApplication[]
  selectedKey?: string
  onSelect: (key: string) => void
  minutes: number
  onMinutesChange: (minutes: number) => void
}) {
  const id = useId()
  if (applications.length === 0) return null
  const current = applications.find((app) => applicationKey(app) === selectedKey)

  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <label htmlFor={`${id}-service`} className="shrink-0 text-sm font-medium">Serviço</label>
        <Select value={selectedKey ?? ''} onValueChange={onSelect}>
          <SelectTrigger id={`${id}-service`} className="w-full min-w-0 bg-card font-mono md:w-72">
            <SelectValue placeholder="Selecione um serviço" />
          </SelectTrigger>
          <SelectContent>
            {applications.map((app) => (
              <SelectItem key={applicationKey(app)} value={applicationKey(app)} className="min-h-11 font-mono md:min-h-8">
                {app.name}
                {app.namespace && <span className="text-muted-foreground">{app.namespace}</span>}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {current && !current.enabled && <Badge variant="outline">não indexado</Badge>}
      </div>

      <ToggleGroup
        type="single"
        spacing={1}
        value={String(minutes)}
        onValueChange={(value) => value && onMinutesChange(Number(value))}
        aria-label="Janela de análise"
        className="w-full rounded-lg bg-muted p-1 md:w-auto"
      >
        {WINDOWS.map((option) => (
          <ToggleGroupItem
            key={option.value}
            value={String(option.value)}
            aria-label={option.label}
            className="relative h-10 flex-1 cursor-pointer px-2 text-xs whitespace-nowrap text-muted-foreground transition-colors duration-150 hover:bg-transparent hover:text-foreground data-[state=on]:bg-transparent data-[state=on]:text-foreground md:h-7 md:px-3"
          >
            {option.value === minutes && (
              <motion.span
                layoutId={`${id}-window`}
                className="absolute inset-0 rounded-md bg-card shadow-sm"
                transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
              />
            )}
            <span className="relative">{option.short}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}
