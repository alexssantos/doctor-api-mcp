FROM node:24-alpine
WORKDIR /telemetry
COPY instrumentation/node/package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY instrumentation/node/*.js ./
WORKDIR /app
COPY tests/cluster-lab/topologies/services/node/ ./
RUN npm install --omit=dev --no-audit --no-fund && npm install --install-links=false --no-audit --no-fund /telemetry
USER node
CMD ["node", "--require", "@doctor-api/telemetry/register", "app.js"]
