FROM golang:1.27-alpine AS build
WORKDIR /repo
COPY instrumentation/go instrumentation/go
COPY tests/cluster-lab/topologies/services/go tests/cluster-lab/topologies/services/go
WORKDIR /repo/tests/cluster-lab/topologies/services/go
RUN CGO_ENABLED=0 go build -mod=mod -trimpath -ldflags="-s -w" -o /service .

FROM scratch
COPY --from=build /service /service
USER 1654
ENTRYPOINT ["/service"]
