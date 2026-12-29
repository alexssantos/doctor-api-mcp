const express = require('express')
const { mount, log } = require('@doctor-api/telemetry')

const { PORT, RESOURCE, CALLS = '', FAIL_EVERY = 0, OTEL_SERVICE_NAME: service } = process.env
const calls = CALLS.split(',').filter(Boolean)
let requests = 0

const app = express()
mount(app, {
  openapi: '3.0.3',
  info: { title: service, version: '1' },
  paths: { [`/api/${RESOURCE}/{id}`]: { get: { summary: `Get ${RESOURCE}`, responses: { 200: { description: 'OK' } } } } },
})
app.get(`/api/${RESOURCE}/:id`, async (request, response) => {
  if (FAIL_EVERY > 0 && ++requests % FAIL_EVERY === 0) {
    log.error(`${RESOURCE} storage failed`)
    return response.status(500).send('storage failed')
  }
  const results = []
  for (const url of calls) {
    const reply = await fetch(`${url}/${request.params.id}`)
    if (!reply.ok) {
      log.error(`downstream call failed: ${url} returned HTTP ${reply.status}`)
      return response.status(502).send('downstream call failed')
    }
    results.push(await reply.json())
  }
  response.json({ service, stack: 'node', id: request.params.id, calls: results })
})
app.listen(PORT, () => log.info('listening'))
