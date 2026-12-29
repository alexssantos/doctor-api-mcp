FROM alpine/helm:3 AS helm
FROM rancher/k3s:v1.36.1-k3s1 AS k3s
FROM node:24-alpine
COPY --from=helm /usr/bin/helm /usr/bin/helm
COPY --from=k3s /bin/k3s /usr/bin/kubectl
ENV KUBECONFIG=/kube/a:/kube/b
