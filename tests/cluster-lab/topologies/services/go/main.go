package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync/atomic"

	telemetry "github.com/alexssantos/doctor-api-mcp/instrumentation/go"
)

func main() {
	stop, err := telemetry.Start(context.Background())
	if err != nil {
		panic(err)
	}
	defer stop(context.Background())

	name, resource := os.Getenv("OTEL_SERVICE_NAME"), os.Getenv("RESOURCE")
	calls := strings.FieldsFunc(os.Getenv("CALLS"), func(r rune) bool { return r == ',' })
	failEvery, _ := strconv.ParseInt(os.Getenv("FAIL_EVERY"), 10, 64)
	var requests atomic.Int64

	mux := http.NewServeMux()
	telemetry.Mount(mux, fmt.Appendf(nil, `{"openapi":"3.0.3","info":{"title":%q,"version":"1"},"paths":{"/api/%s/{id}":{"get":{"summary":"Get %s","responses":{"200":{"description":"OK"}}}}}}`, name, resource, resource))
	telemetry.Handle(mux, "GET /api/"+resource+"/{id}", func(w http.ResponseWriter, r *http.Request) {
		if failEvery > 0 && requests.Add(1)%failEvery == 0 {
			slog.ErrorContext(r.Context(), resource+" storage failed")
			http.Error(w, "storage failed", http.StatusInternalServerError)
			return
		}
		results := []json.RawMessage{}
		for _, url := range calls {
			body, err := get(r.Context(), url+"/"+r.PathValue("id"))
			if err != nil {
				slog.ErrorContext(r.Context(), "downstream call failed: "+err.Error())
				http.Error(w, "downstream call failed", http.StatusBadGateway)
				return
			}
			results = append(results, body)
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"service": name, "stack": "go", "id": r.PathValue("id"), "calls": results})
	})
	slog.Info("listening")
	panic(http.ListenAndServe(":"+os.Getenv("PORT"), mux))
}

func get(ctx context.Context, url string) (body json.RawMessage, err error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	response, err := telemetry.Client.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s returned HTTP %d", url, response.StatusCode)
	}
	return body, json.NewDecoder(response.Body).Decode(&body)
}
