# Cluster installation lab

Laboratório reproduzível para validar o MCP Server nos perfis `cluster`, `namespace-only`, `no-volumes`, `no-service-discovery` e `restricted`.

## Validação sem cluster

```bash
bash tests/cluster-lab/scripts/validate-installation-scenarios.sh
dotnet test src/McpServer.slnx
```

## Matriz em k3d

Crie ou selecione um cluster dedicado e execute:

```powershell
.\tests\cluster-lab\scripts\Invoke-InstallationMatrix.ps1 `
  -Context k3d-mcp-test-access `
  -BuildImage
```

O runner cria um namespace por cenário, importa `doctor-api-mcp-test:local`, valida RBAC, readiness e a superfície MCP, salva evidências em `reports/` e remove somente os namespaces marcados pela própria execução.

Use `-PreserveOnFailure` para manter o namespace que falhou. No WSL, os argumentos equivalentes são:

```bash
bash tests/cluster-lab/scripts/run-installation-matrix.sh \
  --context k3d-mcp-test-access \
  --build-image \
  --preserve-on-failure
```

## Topologias com várias linguagens

[`topologies/`](topologies/) sobe dois clusters k3s e instala oito cenários com serviços em Go, Node, Python, Java e .NET, em cascatas de 2 a 5 níveis. Para cada um, compara a resposta das ferramentas com o que foi de fato instalado.

| Cenário | Clusters | Namespaces | Níveis |
|---|---|---|---|
| `s1` | 1 | tudo no mesmo | 2 |
| `s2` | 1 | serviços e observabilidade separados, portas nativas (3000, 8000) | 3 |
| `s3` | 1 | um por serviço, só com o label `app.kubernetes.io/name` | 4 |
| `s4` | 1 | os mesmos nomes em dois namespaces, com falha só em um | 3 |
| `s5` | 1 | dois alternados, cinco linguagens, falha no último nível | 5 |
| `s6` | 2 | o mesmo nos dois clusters, observabilidade central | 5 |
| `s7` | 2 | diferentes, observabilidade no cluster remoto | 4 |
| `s8` | 2 | Doctor sem acesso à API do Kubernetes, serviços no outro cluster | 2 |

Num host Linux com Docker dedicado ao laboratório (12 GB de RAM livres), a partir da raiz do repositório:

```bash
docker build -t doctor-api-mcp:lab -f src/Services/McpServer/Dockerfile .
bash tests/cluster-lab/topologies/up.sh doctor-api-mcp:lab
run() { docker run --rm --network lab -v /tmp/lab-kube:/kube -v "$PWD:/repo" lab-runner:local node /repo/tests/cluster-lab/topologies/run.mjs "$@"; }
run deploy --only s1,s2,s3,s4
run check --only s1,s2,s3,s4
run clean
```

Instale no máximo quatro cenários por vez. Para remover tudo: `docker rm -f lab-a lab-b && docker network rm lab`.

## Cenário individual e carga

```bash
bash tests/cluster-lab/scripts/run-installation-scenario.sh \
  --scenario restricted \
  --context k3d-mcp-test-access \
  --namespace mcp-install-restricted
```

Adicione `--load-profile smoke|average|spike|soak` quando o k6 estiver instalado. Os relatórios locais não são versionados.

Veja o contrato, os requisitos e os critérios de aceite em [../../doc/006_infraestrutura_testes_clusters.md](../../doc/006_infraestrutura_testes_clusters.md).
