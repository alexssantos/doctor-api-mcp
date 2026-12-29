#!/bin/sh
# Starts two disposable k3s clusters in Docker, side by side in one network, and
# loads the lab images. Usage: up.sh [doctor image]
set -eu
doctor=${1:-doctor-api-mcp:lab}
cd "$(dirname "$0")/../../.."

for stack in go node python java dotnet; do
  docker build -q -t "lab-$stack:local" -f "tests/cluster-lab/topologies/services/$stack/Dockerfile" . &
done
docker build -q -t lab-runner:local -f tests/cluster-lab/topologies/Dockerfile . &
wait

infra="jaegertracing/all-in-one:1.57 prom/prometheus:v2.53.0 grafana/loki:2.9.10 grafana/promtail:2.9.10"
for image in $infra "$doctor"; do
  docker image inspect "$image" >/dev/null 2>&1 || docker pull -q "$image" &
done
wait

docker network inspect lab >/dev/null 2>&1 || docker network create lab >/dev/null
start() {
  # Distinct pod ranges: the clusters reach each other only through node ports.
  docker run -d --name "lab-$1" --hostname "lab-$1" --network lab --privileged --tmpfs /run --tmpfs /var/run \
    rancher/k3s:v1.36.1-k3s1 server --disable traefik,servicelb,metrics-server \
    --cluster-cidr "10.$2.0.0/16" --service-cidr "10.$3.0.0/16" --cluster-dns "10.$3.0.10" \
    --tls-san "lab-$1" --kubelet-arg max-pods=200 >/dev/null
  until docker exec "lab-$1" kubectl get nodes 2>/dev/null | grep -q ' Ready'; do sleep 1; done
  docker save lab-go:local lab-node:local lab-python:local lab-java:local lab-dotnet:local $infra "$doctor" |
    docker exec -i "lab-$1" ctr -n k8s.io images import - >/dev/null
}
start a 42 43 &
start b 52 53 &
wait
for cluster in a b; do
  mkdir -p "/tmp/lab-kube"
  docker exec "lab-$cluster" cat /etc/rancher/k3s/k3s.yaml |
    sed "s/127.0.0.1/lab-$cluster/; s/: default/: lab-$cluster/" >"/tmp/lab-kube/$cluster"
done
docker ps --filter network=lab --format '{{.Names}} {{.Status}}'
