// Package telemetry configures a net/http service with everything doctor-api-mcp
// reads: OTLP traces, Prometheus metrics, JSON logs, /health and /openapi.json.
package telemetry

import (
	"context"
	"log/slog"
	"net/http"
	"os"

	"github.com/prometheus/client_golang/prometheus/promhttp"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	promexporter "go.opentelemetry.io/otel/exporters/prometheus"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/trace"
)

// Client propagates the trace context to the next service. Requests must carry
// the context of the incoming request: http.NewRequestWithContext(r.Context(), ...).
var Client = &http.Client{Transport: otelhttp.NewTransport(http.DefaultTransport)}

// Start configures traces, metrics and logs. The service name and the collector
// come from OTEL_SERVICE_NAME and OTEL_EXPORTER_OTLP_ENDPOINT.
// Call the returned function before the process exits.
func Start(ctx context.Context) (func(context.Context) error, error) {
	slog.SetDefault(slog.New(traceHandler{slog.NewJSONHandler(os.Stdout, nil)}))

	exporter, err := otlptracehttp.New(ctx)
	if err != nil {
		return nil, err
	}
	reader, err := promexporter.New()
	if err != nil {
		return nil, err
	}
	res := resource.Default()
	traces := sdktrace.NewTracerProvider(sdktrace.WithBatcher(exporter), sdktrace.WithResource(res))
	otel.SetTracerProvider(traces)
	otel.SetMeterProvider(metric.NewMeterProvider(metric.WithReader(reader), metric.WithResource(res)))
	otel.SetTextMapPropagator(propagation.TraceContext{})
	return traces.Shutdown, nil
}

// Handle registers an instrumented route, such as "GET /api/orders/{id}".
func Handle(mux *http.ServeMux, pattern string, handler http.HandlerFunc) {
	mux.Handle(pattern, otelhttp.NewHandler(handler, pattern))
}

// Mount adds /health, /metrics and /openapi.json.
func Mount(mux *http.ServeMux, openAPI []byte) {
	mux.Handle("GET /metrics", promhttp.Handler())
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("ok"))
	})
	mux.HandleFunc("GET /openapi.json", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(openAPI)
	})
}

type traceHandler struct{ slog.Handler }

func (h traceHandler) Handle(ctx context.Context, record slog.Record) error {
	if span := trace.SpanContextFromContext(ctx); span.IsValid() {
		record.AddAttrs(slog.String("trace_id", span.TraceID().String()))
	}
	return h.Handler.Handle(ctx, record)
}

func (h traceHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return traceHandler{h.Handler.WithAttrs(attrs)}
}

func (h traceHandler) WithGroup(name string) slog.Handler {
	return traceHandler{h.Handler.WithGroup(name)}
}
