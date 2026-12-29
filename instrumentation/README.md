# Preparar um serviço para o Doctor

Passo a passo para um serviço em Go, Node, Python, Java ou .NET funcionar com todas as ferramentas do doctor-api-mcp. Cada pasta aqui é um pacote pequeno que já liga traces, métricas, logs e `/health` no formato que o Doctor lê.

## O que o Doctor precisa encontrar

| Requisito | Usado por | Quem resolve |
|---|---|---|
| Service e Deployment no Kubernetes, num namespace permitido | inventário, saúde, eventos | seu YAML (passo 2) |
| `/health` respondendo e uma spec OpenAPI | `explain_api`, `get_openapi`, `find_data_origin` | pacote (a spec em Go e Node é sua) |
| Traces OTLP no Jaeger, com o contexto W3C repassado entre serviços | `trace_route`, dependências, causa raiz | pacote |
| Métrica `http_server_request_duration_seconds`, CPU e memória no Prometheus | saúde, anomalias | pacote + coleta (passo 3) |
| Logs no Loki com os labels `namespace` e `pod` | linha do tempo, causa raiz | pacote (JSON com `trace_id`) + coleta (passo 3) |

Sem um deles o Doctor continua funcionando: a fonte aparece como indisponível e só as ferramentas daquela linha perdem dados.

## Passo 1: instalar o pacote

Os pacotes ainda não estão em npm, PyPI, Maven Central ou NuGet. Use-os a partir de um clone deste repositório; nos exemplos, `../doctor-api-mcp`.

### Go

```bash
go mod edit -replace github.com/alexssantos/doctor-api-mcp/instrumentation/go=../doctor-api-mcp/instrumentation/go
go get github.com/alexssantos/doctor-api-mcp/instrumentation/go
```

```go
stop, err := telemetry.Start(ctx)
if err != nil { panic(err) }
defer stop(context.Background())

mux := http.NewServeMux()
telemetry.Mount(mux, openAPI)                              // /health, /metrics e /openapi.json
telemetry.Handle(mux, "GET /api/orders/{id}", readOrder)   // rota instrumentada

// Chamada a outro serviço: use o Client e o contexto da requisição recebida.
request, _ := http.NewRequestWithContext(r.Context(), "GET", url, nil)
response, err := telemetry.Client.Do(request)
```

### Node (Express)

```bash
npm install --install-links ../doctor-api-mcp/instrumentation/node
node --require @doctor-api/telemetry/register app.js
```

O `--require` é obrigatório: a instrumentação precisa carregar antes do Express.

```js
const { mount, log } = require('@doctor-api/telemetry')
mount(app, openApiSpec)      // /health, /metrics e /openapi.json
log.error('estoque falhou')  // JSON com trace_id
```

`fetch` e `http` já repassam o trace.

### Python (FastAPI)

```bash
pip install ../doctor-api-mcp/instrumentation/python
```

```python
from doctor_telemetry import setup   # importe antes do FastAPI

app = FastAPI(title="orders-api")
setup(app)                           # /health e /metrics; a spec é a do FastAPI
```

Chame outros serviços com `httpx`, que repassa o trace. Use `logging` normalmente.

### Java (Spring Boot 3)

```bash
mvn -f ../doctor-api-mcp/instrumentation/java install
```

```xml
<properties>
  <!-- O Spring Boot fixa versões antigas, que não servem ao pacote. -->
  <opentelemetry.version>1.68.0</opentelemetry.version>
  <prometheus-client.version>1.8.0</prometheus-client.version>
</properties>

<dependency>
  <groupId>dev.doctorapi</groupId>
  <artifactId>doctor-telemetry-spring-boot-starter</artifactId>
  <version>0.1.0</version>
</dependency>
```

Não há código a escrever. As duas propriedades são obrigatórias: sem a primeira o serviço não sobe, e sem a segunda `/metrics` não responde. Crie clientes HTTP com o `RestClient.Builder` injetado pelo Spring, que repassa o trace.

As métricas saem em outra porta, **9464**. A spec fica em `/v3/api-docs`.

### .NET

```bash
dotnet add reference ../doctor-api-mcp/src/BuildingBlocks/Observability/McpApis.BuildingBlocks.Observability.csproj
dotnet add package Microsoft.AspNetCore.OpenApi
```

```csharp
builder.AddDoctorTelemetry();
builder.Services.AddOpenApi();

app.MapDoctorEndpoints();   // /health e /metrics
app.MapOpenApi();           // /openapi/v1.json
```

`HttpClient` já repassa o trace. Use `ILogger` normalmente.

## Passo 2: publicar no Kubernetes

Igual para todas as linguagens. Só mudam a porta e, em Java, a porta de métricas.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata: { name: orders-api, namespace: shop }
spec:
  selector: { matchLabels: { app: orders-api } }
  template:
    metadata: { labels: { app: orders-api } }
    spec:
      containers:
        - name: orders-api
          image: orders-api:1.0.0
          env:
            - { name: OTEL_SERVICE_NAME, value: orders-api }          # o nome do Service
            - { name: OTEL_RESOURCE_ATTRIBUTES, value: service.namespace=shop }
            - { name: OTEL_EXPORTER_OTLP_ENDPOINT, value: "http://jaeger.observability:4318" }
          ports: [{ name: http, containerPort: 8080 }]
          readinessProbe: { httpGet: { path: /health, port: http } }
---
apiVersion: v1
kind: Service
metadata:
  name: orders-api
  namespace: shop
  labels:
    app: orders-api
    mcp-apis/indexed: "true"   # habilita no Doctor; sem ele, habilite no dashboard
spec:
  selector: { app: orders-api }
  ports:
    - { name: http, port: 8080 }
    # Só em Java:
    # - { name: metrics, port: 9464 }
```

- Dê à porta da API o nome `http`: é ela que o Doctor chama quando há mais de uma.
- `service.namespace` separa serviços com o mesmo nome em namespaces diferentes.

## Passo 3: coletar métricas e logs

O Prometheus precisa dar a cada alvo os labels `job` (nome do Service) e `namespace`. Um `ServiceMonitor` do Prometheus Operator já faz isso:

```yaml
apiVersion: monitoring.coreos.com/v1
kind: ServiceMonitor
metadata: { name: orders-api, namespace: shop }
spec:
  selector: { matchLabels: { app: orders-api } }
  endpoints: [{ port: http, path: /metrics }]   # em Java: port: metrics
```

Se o `job` tiver outro nome, informe-o na anotação `mcp-apis/metrics-id` do Service.

Para os logs, qualquer coletor serve (Promtail, Alloy, Fluent Bit), desde que envie a saída dos Pods ao Loki com os labels `namespace` e `pod`.

## Passo 4: apontar o Doctor

```yaml
# values.yaml do chart
security:
  allowedNamespaces: [shop]
  allowedServicePorts: [80, 443, 8080, 3000, 8000]   # inclua a porta dos seus Services
dataSources:
  jaegerBaseUrl: http://jaeger.observability.svc.cluster.local:16686
  prometheusBaseUrl: http://prometheus.observability.svc.cluster.local:9090
  lokiBaseUrl: http://loki.observability.svc.cluster.local:3100
```

O padrão de `allowedServicePorts` é 80, 443 e 8080. Um Service em outra porta, como 3000 (Node) ou 8000 (Python), só é lido depois de entrar na lista.

### Serviços em mais de um cluster

O Doctor lê a API do Kubernetes só do cluster onde está. Para enxergar serviços de outro cluster:

1. Envie traces, métricas (`remote_write`) e logs dos dois clusters para o mesmo Jaeger, Prometheus e Loki.
2. No cluster do Doctor, crie um Service com o mesmo nome e namespace apontando para o endereço remoto.

Rotas, traces, dependências, erros e latência funcionam. Pods, eventos e reinícios do outro cluster não aparecem, e a saúde mostra essas dimensões como não medidas.

## Conferir

Gere algumas requisições, espere cerca de um minuto e peça ao Doctor:

| Ferramenta | Deve mostrar |
|---|---|
| `list_discovered_applications` | o serviço com `enabled`, `openApi.validated` e `otelServiceName` |
| `explain_api` | rotas e atividade recente |
| `service_get_health` | todas as dimensões com nota |
| `service_get_dependencies` | as chamadas entre os serviços |

| Sintoma | Causa provável |
|---|---|
| `Port 3000 is not allowed` | falta a porta em `allowedServicePorts` |
| `OpenAPI spec not found` | spec fora dos caminhos conhecidos (`DataSources:OpenApiSpecPaths`) |
| `otelServiceName` vazio | `OTEL_SERVICE_NAME` diferente do nome do Service, ou o Jaeger ainda sem traces |
| trace termina no primeiro serviço | a chamada não usou o cliente HTTP indicado no passo 1 |
| saúde sem erros e latência | o Prometheus não coleta o serviço, ou `job` tem outro nome |
| `exists in several namespaces` | use `namespace/nome` |

Se já usa OpenTelemetry, não precisa do pacote: basta emitir a tabela do início. O exemplo completo nas cinco linguagens está em [tests/cluster-lab/topologies/services](../tests/cluster-lab/topologies/services/README.md).
