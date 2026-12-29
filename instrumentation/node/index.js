'use strict'
const { trace } = require('@opentelemetry/api')
const { metricsHandler } = require('./register')

/** Adds /health, /metrics and /openapi.json to an Express application. */
function mount(app, openApi) {
  app.get('/health', (_, response) => response.send('ok'))
  app.get('/metrics', metricsHandler)
  app.get('/openapi.json', (_, response) => response.json(openApi))
}

/** Writes one JSON line with the trace of the current request. */
function log(level, message, fields = {}) {
  const trace_id = trace.getActiveSpan()?.spanContext().traceId
  console.log(JSON.stringify({ time: new Date().toISOString(), level, message, trace_id, ...fields }))
}

module.exports = {
  mount,
  log: {
    info: (message, fields) => log('info', message, fields),
    warn: (message, fields) => log('warn', message, fields),
    error: (message, fields) => log('error', message, fields),
  },
}
