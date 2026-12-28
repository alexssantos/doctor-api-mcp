import { Suspense, lazy, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { AccessGate } from '@/components/dashboard/AccessGate'
import { AnomaliesPanel } from '@/components/dashboard/AnomaliesPanel'
import { ApplicationsPanel } from '@/components/dashboard/ApplicationsPanel'
import { CommandMenu } from '@/components/dashboard/CommandMenu'
import { DependenciesPanel } from '@/components/dashboard/DependenciesPanel'
import { Header } from '@/components/dashboard/Header'
import { IncidentTimelinePanel } from '@/components/dashboard/IncidentTimelinePanel'
import { QuickLinks } from '@/components/dashboard/QuickLinks'
import { RootCausePanel } from '@/components/dashboard/RootCausePanel'
import { ServiceHealthPanel } from '@/components/dashboard/ServiceHealthPanel'
import { ServiceSpecPanel } from '@/components/dashboard/ServiceSpecPanel'
import { ServiceSwitcher } from '@/components/dashboard/ServiceSwitcher'
import { SystemOverviewPanel } from '@/components/dashboard/SystemOverviewPanel'
import { Stagger, StaggerItem } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { useDarkMode } from '@/hooks/use-dark-mode'
import { applicationKey, forgetApiKey, hasApiKey, isUnauthorized, useApplications, useOverview } from '@/lib/api'
import { TABS, type TabId } from '@/lib/tabs'
import { useHashTab } from '@/lib/useHashTab'

const LandingPage = lazy(() =>
  import('@/components/landing/LandingPage').then((module) => ({ default: module.LandingPage })),
)

function App() {
  const overviewQuery = useOverview()
  const applicationsQuery = useApplications()
  const queryClient = useQueryClient()
  const { isDark, toggle: toggleTheme } = useDarkMode()
  const [searchOpen, setSearchOpen] = useState(false)
  const [selectedKey, setSelectedKey] = useState<string>()
  const [minutes, setMinutes] = useState(30)
  const [tab, setTab] = useHashTab<TabId>(TABS, 'visao')

  const applications = applicationsQuery.data?.applications ?? []
  const activeApp =
    applications.find((app) => applicationKey(app) === selectedKey) ??
    applications.find((app) => app.enabled && app.namespace) ??
    applications[0]
  const activeKey = activeApp ? applicationKey(activeApp) : undefined
  const enabledCount = applications.filter((app) => app.enabled).length
  const lastUpdated = Math.max(overviewQuery.dataUpdatedAt, applicationsQuery.dataUpdatedAt)

  const isLocked = isUnauthorized(overviewQuery.error)

  const openService = (key: string) => {
    setSelectedKey(key)
    setTab('servico')
  }

  const refresh = async () => {
    await queryClient.refetchQueries({ type: 'active' })
    return queryClient.getQueryCache().findAll({ type: 'active' }).every((query) => query.state.status !== 'error')
  }

  const inspectService = (namespace: string, name: string) => {
    const app = applications.find((candidate) => candidate.namespace === namespace && candidate.name === name)
    if (app) openService(applicationKey(app))
  }

  return (
    <Tabs value={tab} onValueChange={setTab} className="min-h-dvh gap-0 bg-background">
      <a href="#main" className="skip-link">Pular para o conteúdo</a>

      <Header
        activeTab={tab}
        lastUpdated={lastUpdated}
        systemStatus={overviewQuery.data?.system.healthStatus}
        isLocked={isLocked}
        hasDataError={overviewQuery.isError || applicationsQuery.isError}
        isDark={isDark}
        onToggleTheme={toggleTheme}
        onRefresh={refresh}
        onOpenSearch={() => setSearchOpen(true)}
      />
      <CommandMenu
        open={searchOpen}
        onOpenChange={setSearchOpen}
        applications={applications}
        onOpenService={openService}
        onNavigate={setTab}
        onRefresh={refresh}
        isDark={isDark}
        onToggleTheme={toggleTheme}
        onForgetKey={
          hasApiKey()
            ? () => {
                forgetApiKey()
                void queryClient.resetQueries()
              }
            : undefined
        }
      />

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[90rem] px-4 py-5 sm:px-6 lg:px-8">
        {isLocked && tab !== 'projeto' && (
          <TabsContent value={tab}>
            <AccessGate
              onUnlock={() => {
                document.getElementById('main')?.focus()
                void queryClient.resetQueries()
              }}
            />
          </TabsContent>
        )}
        {!isLocked && (
          <>
            <TabsContent value="visao">
              <Stagger view="visao" className="flex flex-col gap-4">
                <SystemOverviewPanel
                  overview={overviewQuery.data}
                  isError={overviewQuery.isError}
                  isRetrying={overviewQuery.isFetching}
                  onRetry={() => overviewQuery.refetch()}
                  onInspect={(service) => inspectService(service.namespace, service.serviceName)}
                />
                <QuickLinks links={overviewQuery.data?.links} />
              </Stagger>
            </TabsContent>

            <TabsContent value="servico" className="space-y-4">
              <ServiceSwitcher
                applications={applications}
                selectedKey={activeKey}
                onSelect={setSelectedKey}
                minutes={minutes}
                onMinutesChange={setMinutes}
              />
              <Stagger view="servico" className="space-y-4">
                <div className="grid gap-4 xl:grid-cols-2">
                  <StaggerItem><ServiceHealthPanel app={activeApp} minutes={minutes} /></StaggerItem>
                  <StaggerItem><AnomaliesPanel app={activeApp} minutes={minutes} /></StaggerItem>
                </div>
                <StaggerItem><DependenciesPanel app={activeApp} minutes={minutes} /></StaggerItem>
                <StaggerItem><ServiceSpecPanel app={activeApp} /></StaggerItem>
              </Stagger>
            </TabsContent>

            <TabsContent value="incidente" className="space-y-4">
              <ServiceSwitcher
                applications={applications}
                selectedKey={activeKey}
                onSelect={setSelectedKey}
                minutes={minutes}
                onMinutesChange={setMinutes}
              />
              <Stagger view="incidente" className="grid items-start gap-4 xl:grid-cols-2">
                {/* On narrow screens the likely cause comes before the raw events. */}
                <StaggerItem className="xl:order-2"><RootCausePanel app={activeApp} minutes={minutes} /></StaggerItem>
                <StaggerItem><IncidentTimelinePanel key={activeKey} app={activeApp} minutes={minutes} /></StaggerItem>
              </Stagger>
            </TabsContent>

            <TabsContent value="catalogo">
              <ApplicationsPanel
                applications={applications}
                lastScanAt={applicationsQuery.data?.lastScanAt ?? null}
                isLoading={applicationsQuery.isLoading}
                isError={applicationsQuery.isError}
                canManage={applicationsQuery.data?.canManage ?? false}
                selectedAppKey={activeKey}
                onSelectApp={openService}
                onRetry={() => applicationsQuery.refetch()}
              />
            </TabsContent>
          </>
        )}

        <TabsContent value="projeto">
          <Suspense fallback={<Skeleton className="h-96 w-full" />}>
            <LandingPage
              cluster={overviewQuery.data?.cluster}
              applications={applications}
              enabledCount={enabledCount}
              links={overviewQuery.data?.links}
              onNavigate={setTab}
            />
          </Suspense>
        </TabsContent>
      </main>

      <footer className="mx-auto max-w-[90rem] px-4 py-6 text-center text-xs text-muted-foreground sm:px-6 lg:px-8">
        Dados de Prometheus, Jaeger, Loki e Kubernetes, atualizados a cada 15 segundos
      </footer>
    </Tabs>
  )
}

export default App
