import { Boxes, BrainCircuit, LayoutDashboard, Microscope, Sparkles, type LucideIcon } from 'lucide-react'

/**
 * Tab identity lives outside the Header component so the constant can be shared
 * with App.tsx and the command menu without breaking React Fast Refresh.
 */
export const TABS = ['visao', 'servico', 'incidente', 'catalogo', 'projeto'] as const

export type TabId = (typeof TABS)[number]

export const TAB_META: Record<TabId, { label: string; icon: LucideIcon }> = {
  visao: { label: 'Visão geral', icon: LayoutDashboard },
  servico: { label: 'Serviço', icon: Microscope },
  incidente: { label: 'Incidente', icon: BrainCircuit },
  catalogo: { label: 'Catálogo', icon: Boxes },
  projeto: { label: 'Projeto', icon: Sparkles },
}
