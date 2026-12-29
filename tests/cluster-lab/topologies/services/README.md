# Serviços do laboratório

O mesmo serviço mínimo em cinco linguagens. Cada um usa o pacote de [`instrumentation/`](../../../../instrumentation/README.md) da sua linguagem e tem uma rota só:

`GET /api/{RESOURCE}/{id}` chama os endereços de `CALLS` em ordem e devolve `{ service, stack, id, calls: [...] }`. Se uma chamada falhar, a resposta é 502.

| Variável | Uso |
|---|---|
| `PORT` | Porta HTTP |
| `RESOURCE` | Nome do recurso na rota |
| `CALLS` | URLs base separadas por vírgula, como `http://stock.core:8080/api/stock` |
| `FAIL_EVERY` | Falha com HTTP 500 a cada N requisições (0 desliga) |
