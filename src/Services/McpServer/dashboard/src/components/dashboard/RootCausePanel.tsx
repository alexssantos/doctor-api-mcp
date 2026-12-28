import { BrainCircuit, ShieldAlert, ShieldCheck } from 'lucide-react'

import { EnginePanel } from '@/components/dashboard/EnginePanel'
import { ConclusionBadge } from '@/components/dashboard/StatusBadge'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { AnimatedNumber } from '@/components/ui/motion'
import { Progress } from '@/components/ui/progress'
import type { DiscoveredApplication, RootCauseHypothesis } from '@/lib/api'
import { useRootCause } from '@/lib/api'
import { formatPercent, plural } from '@/lib/format'

function Hypothesis({ hypothesis }: { hypothesis: RootCauseHypothesis }) {
  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm/relaxed font-medium">{hypothesis.summary}</p>
        {/* Confidence is magnitude, not good or bad: no status colour here. */}
        <p className="shrink-0 text-right">
          <span className="block text-xl leading-none font-semibold">
            <AnimatedNumber value={hypothesis.confidence} format={(value) => formatPercent(value)} />
          </span>
          <span className="text-xs text-muted-foreground">confiança</span>
        </p>
      </div>
      <Progress value={hypothesis.confidence * 100} className="mt-3" aria-label="Confiança da hipótese" />
      <p className="mt-2 text-xs text-muted-foreground">
        {plural(hypothesis.supportingEvidenceIds.length, 'evidência a favor', 'evidências a favor')},{' '}
        {hypothesis.contradictingEvidenceIds.length} contra
        {hypothesis.potentiallyAffectedServices.length > 0 &&
          ` · pode afetar ${hypothesis.potentiallyAffectedServices.join(', ')}`}
      </p>
    </div>
  )
}

export function RootCausePanel({ app, minutes }: { app?: DiscoveredApplication; minutes: number }) {
  return (
    <EnginePanel
      app={app}
      query={useRootCause(app, minutes, 2)}
      icon={BrainCircuit}
      title="RCA explicável"
      description="Hipóteses ordenadas pelas evidências"
      errorTitle="Não foi possível analisar a causa raiz"
      errorDescription="A análise depende da saúde, das dependências e da timeline. Confira as fontes e tente de novo."
      skeletonClassName="h-96"
    >
      {(report) => (
        <>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-muted-foreground">Cobertura das evidências</p>
              <p className="text-sm font-medium tabular">{formatPercent(report.coverage)}</p>
            </div>
            <ConclusionBadge conclusion={report.analysisConclusion} />
          </div>

          {report.primaryHypothesis ? (
            <section aria-labelledby="primary-hypothesis-title" className="rounded-lg border border-primary/40 bg-primary/5 p-4">
              <h3 id="primary-hypothesis-title" className="mb-2 text-xs font-medium text-primary">Hipótese principal</h3>
              <Hypothesis hypothesis={report.primaryHypothesis} />
            </section>
          ) : (
            <EmptyState
              icon={ShieldAlert}
              title={report.analysisConclusion === 'notDetected' ? 'Nenhum incidente detectado' : 'Evidência insuficiente para apontar uma causa'}
              description="Hipóteses com pouca confiança não são exibidas."
            />
          )}

          {report.alternatives.length > 0 && (
            <Accordion type="single" collapsible className="rounded-lg border px-4">
              <AccordionItem value="alternatives">
                <AccordionTrigger className="min-h-11 py-3">
                  {plural(report.alternatives.length, 'hipótese alternativa', 'hipóteses alternativas')}
                </AccordionTrigger>
                <AccordionContent className="space-y-5">
                  {report.alternatives.map((hypothesis) => <Hypothesis key={hypothesis.id} hypothesis={hypothesis} />)}
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          )}

          {report.limitations.length > 0 && (
            <Alert className="border-warning/40 bg-warning/10 text-warning-fg">
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>Limitações desta análise</AlertTitle>
              <AlertDescription className="text-warning-fg">
                <ul className="space-y-1">
                  {report.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          <section aria-labelledby="recommendations-title" className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 id="recommendations-title" className="text-sm font-medium">Próximos passos</h3>
              <Badge variant="secondary"><ShieldCheck aria-hidden="true" /> somente leitura</Badge>
            </div>
            {report.recommendations.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma ação necessária nesta janela.</p>
            ) : (
              <ol className="divide-y rounded-lg border">
                {report.recommendations.map((recommendation, index) => (
                  <li key={`${recommendation.priority}-${index}`} className="flex items-start gap-3 px-3 py-3">
                    <Badge variant={recommendation.priority === 'P1' ? 'warning' : 'outline'}>{recommendation.priority}</Badge>
                    <div className="min-w-0">
                      <p className="text-sm/relaxed font-medium">{recommendation.action}</p>
                      <p className="mt-0.5 text-xs/relaxed text-muted-foreground">{recommendation.reason}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </EnginePanel>
  )
}
