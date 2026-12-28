import { useEffect } from 'react'
import { LogOut, Moon, RefreshCw, Server, Sun } from 'lucide-react'

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { applicationKey, type DiscoveredApplication } from '@/lib/api'
import { TAB_META, TABS, type TabId } from '@/lib/tabs'

export function CommandMenu({
  open,
  onOpenChange,
  applications,
  onOpenService,
  onNavigate,
  onRefresh,
  isDark,
  onToggleTheme,
  onForgetKey,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  applications: DiscoveredApplication[]
  onOpenService: (key: string) => void
  onNavigate: (tab: TabId) => void
  onRefresh: () => void
  isDark: boolean
  onToggleTheme: () => void
  /** Only given when a key is in use. */
  onForgetKey?: () => void
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  const run = (action: () => void) => () => {
    onOpenChange(false)
    action()
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Buscar" description="Abra um serviço, uma página ou execute uma ação">
      <CommandInput placeholder="Buscar serviço, página ou ação" />
      <CommandList>
        <CommandEmpty>Nada encontrado.</CommandEmpty>
        {applications.length > 0 && (
          <CommandGroup heading="Serviços">
            {applications.map((app) => (
              <CommandItem key={applicationKey(app)} value={`${app.name} ${app.namespace ?? ''}`} onSelect={run(() => onOpenService(applicationKey(app)))}>
                <Server aria-hidden="true" />
                <span className="font-mono">{app.name}</span>
                <span className="ml-auto text-xs text-muted-foreground">{app.namespace ?? 'sem namespace'}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandGroup heading="Páginas">
          {TABS.map((id) => {
            const { label, icon: Icon } = TAB_META[id]
            return (
              <CommandItem key={id} value={label} onSelect={run(() => onNavigate(id))}>
                <Icon aria-hidden="true" /> {label}
              </CommandItem>
            )
          })}
        </CommandGroup>
        <CommandGroup heading="Ações">
          <CommandItem onSelect={run(onRefresh)}><RefreshCw aria-hidden="true" /> Atualizar dados</CommandItem>
          <CommandItem onSelect={run(onToggleTheme)}>
            {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />} Usar tema {isDark ? 'claro' : 'escuro'}
          </CommandItem>
          {onForgetKey && (
            <CommandItem onSelect={run(onForgetKey)}><LogOut aria-hidden="true" /> Sair e esquecer a chave</CommandItem>
          )}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
