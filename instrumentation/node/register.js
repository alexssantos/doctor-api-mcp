'use strict'
// Load before the application: node --require @doctor-api/telemetry/register app.js
// The service name and the collector come from OTEL_SERVICE_NAME and OTEL_EXPORTER_OTLP_ENDPOINT.
process.env.OTEL_SEMCONV_STABILITY_OPT_IN ??= 'http'

const { metrics } = require('@opentelemetry/api')
const { PrometheusExporter } = require('@opentelemetry/exporter-prometheus')
const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http')
const { ExpressInstrumentation, ExpressLayerType } = require('@opentelemetry/instrumentation-express')
const { HttpInstrumentation } = require('@opentelemetry/instrumentation-http')
const { UndiciInstrumentation } = require('@opentelemetry/instrumentation-undici')
const { NodeSDK } = require('@opentelemetry/sdk-node')

const exporter = new PrometheusExporter({ preventServerStart: true })
const sdk = new NodeSDK({
  traceExporter: new OTLPTraceExporter(),
  metricReaders: [exporter],
  // This exporter does not append the unit that Prometheus names carry in the other languages.
  views: [{ instrumentName: 'http.server.request.duration', name: 'http.server.request.duration.seconds' }],
  instrumentations: [
    new HttpInstrumentation({
      ignoreIncomingRequestHook: (request) => ['/health', '/metrics', '/openapi.json'].includes(request.url),
    }),
    // One span per request: middleware spans only add noise to the call chain.
    new ExpressInstrumentation({ ignoreLayersType: [ExpressLayerType.MIDDLEWARE, ExpressLayerType.REQUEST_HANDLER] }),
    new UndiciInstrumentation(),
  ],
})
sdk.start()

const meter = metrics.getMeter('@doctor-api/telemetry')
meter.createObservableCounter('process_cpu_seconds', { unit: 's' }).addCallback((result) => {
  const { user, system } = process.cpuUsage()
  result.observe((user + system) / 1e6)
})
meter.createObservableGauge('process_resident_memory_bytes', { unit: 'By' }).addCallback((result) => {
  result.observe(process.memoryUsage.rss())
})

process.once('SIGTERM', () => sdk.shutdown().finally(() => process.exit(0)))

module.exports = { metricsHandler: (request, response) => exporter.getMetricsRequestHandler(request, response) }
