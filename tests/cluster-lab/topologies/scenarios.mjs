// Each scenario places the services, the observability backends and the doctor in
// a cluster ("a" or "b") and a namespace. `calls` builds the trace cascade.
const service = (name, stack, cluster, ns, calls = [], options = {}) => ({ name, stack, cluster, ns, calls, ...options })

export const scenarios = [
  {
    id: 's1', title: 'Um cluster, tudo no mesmo namespace', levels: 2,
    obs: ['a', 's1'], doctor: ['a', 's1'], port: 80,
    services: [
      service('web', 'go', 'a', 's1', ['users']),
      service('users', 'node', 'a', 's1'),
    ],
  },
  {
    id: 's2', title: 'Um cluster, serviços num namespace e observabilidade em outro', levels: 3,
    obs: ['a', 's2-obs'], doctor: ['a', 's2-obs'],
    // The usual port of each stack instead of 80.
    port: { go: 8080, node: 3000, python: 8000, java: 8080, dotnet: 8080 },
    services: [
      service('shop-api', 'node', 'a', 's2-apps', ['cart-api']),
      service('cart-api', 'python', 'a', 's2-apps', ['price-api']),
      service('price-api', 'java', 'a', 's2-apps'),
    ],
  },
  {
    id: 's3', title: 'Um cluster, um namespace por serviço, observabilidade e doctor separados', levels: 4,
    obs: ['a', 's3-obs'], doctor: ['a', 's3-doctor'],
    // Label written by "helm create", without the classic "app".
    podLabel: 'app.kubernetes.io/name',
    services: [
      service('checkout-api', 'dotnet', 'a', 's3-checkout', ['orders-api']),
      service('orders-api', 'go', 'a', 's3-orders', ['stock-api']),
      service('stock-api', 'node', 'a', 's3-stock', ['supplier-api']),
      service('supplier-api', 'python', 'a', 's3-supplier'),
    ],
  },
  {
    id: 's4', title: 'Um cluster, os mesmos nomes em dois namespaces; só um time tem falha', levels: 3,
    obs: ['a', 's4-obs'], doctor: ['a', 's4-obs'],
    services: ['s4-blue', 's4-green'].flatMap((ns) => [
      service('portal-api', 'go', 'a', ns, ['invoice-api']),
      service('invoice-api', 'dotnet', 'a', ns, ['tax-api']),
      service('tax-api', 'python', 'a', ns, [], ns === 's4-green' ? { failEvery: 2 } : {}),
    ]),
  },
  {
    id: 's5', title: 'Um cluster, dois namespaces alternados, cinco linguagens e falha no último nível', levels: 5,
    obs: ['a', 's5-obs'], doctor: ['a', 's5-obs'],
    services: [
      service('gateway-api', 'go', 'a', 's5-edge', ['account-api']),
      service('account-api', 'node', 'a', 's5-core', ['ledger-api']),
      service('ledger-api', 'python', 'a', 's5-edge', ['card-api']),
      service('card-api', 'java', 'a', 's5-core', ['fraud-api']),
      service('fraud-api', 'dotnet', 'a', 's5-edge', [], { failEvery: 2 }),
    ],
  },
  {
    id: 's6', title: 'Dois clusters com o mesmo namespace e observabilidade central', levels: 5,
    obs: ['a', 's6'], doctor: ['a', 's6'],
    services: [
      service('store-api', 'python', 'a', 's6', ['search-api']),
      service('search-api', 'go', 'a', 's6', ['catalog-api']),
      service('catalog-api', 'dotnet', 'b', 's6', ['media-api']),
      service('media-api', 'node', 'b', 's6', ['cdn-api']),
      service('cdn-api', 'go', 'b', 's6'),
    ],
  },
  {
    id: 's7', title: 'Dois clusters, namespaces diferentes, observabilidade no cluster remoto', levels: 4,
    obs: ['b', 's7-obs'], doctor: ['a', 's7-doctor'],
    services: [
      service('booking-api', 'node', 'a', 's7-front', ['seat-api']),
      service('seat-api', 'dotnet', 'a', 's7-front', ['route-api']),
      service('route-api', 'python', 'b', 's7-back', ['map-api']),
      service('map-api', 'go', 'b', 's7-back'),
    ],
  },
  {
    id: 's8', title: 'Doctor num cluster sem acesso à API do Kubernetes, serviços todos no outro', levels: 2,
    obs: ['b', 's8-obs'], doctor: ['a', 's8-doctor'], restricted: true,
    services: [
      service('ticket-api', 'java', 'b', 's8-apps', ['mail-api']),
      service('mail-api', 'node', 'b', 's8-apps'),
    ],
  },
]
