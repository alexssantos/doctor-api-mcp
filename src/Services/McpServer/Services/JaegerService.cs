using System.Net.Http.Json;
using System.Text.Json;
using McpApis.McpServer.Services.Contracts;

namespace McpApis.McpServer.Services;

public class JaegerService : IJaegerCollector
{
    private readonly HttpClient _http;

    public JaegerService(HttpClient http)
    {
        _http = http;
    }

    public async Task<List<string>> GetServicesAsync(CancellationToken cancellationToken = default)
    {
        var response = await _http.GetFromJsonAsync<JsonElement>("/api/services", cancellationToken);
        return Data(response)
            .Select(s => s.GetString()!)
            .Where(s => s is not ("jaeger-query" or "jaeger-all-in-one"))
            .ToList();
    }

    public async Task<List<string>> GetOperationsAsync(
        string service, CancellationToken cancellationToken = default)
    {
        var response = await _http.GetFromJsonAsync<JsonElement>(
            $"/api/services/{Uri.EscapeDataString(service)}/operations", cancellationToken);
        return Data(response).Select(operation => operation.GetString()!).ToList();
    }

    public async Task<JsonElement> GetTracesAsync(
        string service,
        int limit = 20,
        DateTimeOffset? start = null,
        DateTimeOffset? end = null,
        CancellationToken cancellationToken = default)
    {
        var response = await _http.GetFromJsonAsync<JsonElement>(
            BuildTraceUrl(service, null, limit, start, end), cancellationToken);
        return response.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.Array
            ? data
            : JsonSerializer.SerializeToElement(Array.Empty<object>());
    }

    public async Task<JsonElement> GetDependenciesAsync(
        long lookbackMilliseconds = 3_600_000,
        CancellationToken cancellationToken = default)
    {
        var endTs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var response = await _http.GetFromJsonAsync<JsonElement>(
            $"/api/dependencies?endTs={endTs}&lookback={Math.Max(1, lookbackMilliseconds)}",
            cancellationToken);
        return response;
    }

    // Kubernetes detectors write the second attribute; many setups only have one.
    private static readonly string[] NamespaceAttributes = ["service.namespace", "k8s.namespace.name"];

    public async Task<List<TraceSpan>> GetTraceSpansAsync(
        string service,
        string? operation = null,
        int limit = 5,
        DateTimeOffset? start = null,
        DateTimeOffset? end = null,
        string? namespaceName = null,
        CancellationToken cancellationToken = default)
    {
        var url = BuildTraceUrl(service, operation, limit, start, end);
        if (namespaceName is null)
            return await ReadSpansAsync(url, cancellationToken);

        foreach (var attribute in NamespaceAttributes)
        {
            var tags = JsonSerializer.Serialize(new Dictionary<string, string> { [attribute] = namespaceName });
            var found = await ReadSpansAsync($"{url}&tags={Uri.EscapeDataString(tags)}", cancellationToken);
            if (found.Count > 0)
                return found;
        }
        return [];
    }

    private async Task<List<TraceSpan>> ReadSpansAsync(string url, CancellationToken cancellationToken)
    {
        var response = await _http.GetFromJsonAsync<JsonElement>(url, cancellationToken);
        var spans = new List<TraceSpan>();

        foreach (var trace in Data(response))
        {
            foreach (var span in trace.GetProperty("spans").EnumerateArray())
            {
                var parsedTags = span.TryGetProperty("tags", out var tags)
                    ? tags.EnumerateArray()
                        .Where(t => t.TryGetProperty("key", out _))
                        .GroupBy(t => t.GetProperty("key").GetString() ?? string.Empty)
                        .Where(g => g.Key.Length > 0)
                        .ToDictionary(g => g.Key, g => g.Last().GetProperty("value").ToString())
                    : new Dictionary<string, string>();

                var parentSpanId = span.TryGetProperty("references", out var references)
                    ? references.EnumerateArray()
                        .Where(r => r.TryGetProperty("refType", out var type) &&
                                    type.GetString() == "CHILD_OF")
                        .Select(r => r.TryGetProperty("spanID", out var parent) ? parent.GetString() : null)
                        .FirstOrDefault(id => !string.IsNullOrWhiteSpace(id))
                    : null;

                var events = new List<string>();
                if (span.TryGetProperty("logs", out var logs) && logs.ValueKind == JsonValueKind.Array)
                {
                    foreach (var log in logs.EnumerateArray())
                    {
                        if (!log.TryGetProperty("fields", out var fields))
                            continue;
                        var values = fields.EnumerateArray()
                            .Select(f => $"{f.GetProperty("key").GetString()}={f.GetProperty("value")}");
                        events.Add(string.Join(", ", values));
                    }
                }

                var startMicros = span.TryGetProperty("startTime", out var started)
                    ? started.GetInt64()
                    : 0;
                var status = parsedTags.GetValueOrDefault("otel.status_code") ??
                             parsedTags.GetValueOrDefault("status.code") ??
                             (parsedTags.GetValueOrDefault("error") == "true" ? "ERROR" : "UNSET");

                var process = trace.GetProperty("processes")
                    .GetProperty(span.GetProperty("processID").GetString()!);

                spans.Add(new TraceSpan
                {
                    TraceId = trace.GetProperty("traceID").GetString()!,
                    SpanId = span.GetProperty("spanID").GetString()!,
                    OperationName = span.GetProperty("operationName").GetString()!,
                    Duration = span.GetProperty("duration").GetInt64(),
                    StartedAt = startMicros > 0
                        ? DateTimeOffset.FromUnixTimeMilliseconds(startMicros / 1000)
                        : DateTimeOffset.UnixEpoch,
                    ParentSpanId = parentSpanId,
                    Status = status,
                    ServiceName = process.GetProperty("serviceName").GetString()!,
                    Namespace = ReadNamespace(process),
                    Tags = parsedTags,
                    Events = events
                });
            }
        }

        return spans;
    }

    private static string? ReadNamespace(JsonElement process)
    {
        if (!process.TryGetProperty("tags", out var tags) || tags.ValueKind != JsonValueKind.Array)
            return null;
        return NamespaceAttributes
            .Select(attribute => tags.EnumerateArray()
                .Where(tag => tag.GetProperty("key").GetString() == attribute)
                .Select(tag => tag.GetProperty("value").ToString())
                .FirstOrDefault())
            .FirstOrDefault(value => !string.IsNullOrWhiteSpace(value));
    }

    // Jaeger answers "data": null, not [], until it has received the first span.
    private static IEnumerable<JsonElement> Data(JsonElement response) =>
        response.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.Array
            ? data.EnumerateArray()
            : [];

    private static string BuildTraceUrl(
        string service,
        string? operation,
        int limit,
        DateTimeOffset? start,
        DateTimeOffset? end)
    {
        var url = $"/api/traces?service={Uri.EscapeDataString(service)}&limit={Math.Max(1, limit)}";
        if (operation is not null)
            url += $"&operation={Uri.EscapeDataString(operation)}";
        if (start is not null && end is not null)
        {
            url += $"&start={start.Value.ToUnixTimeMilliseconds() * 1000}" +
                   $"&end={end.Value.ToUnixTimeMilliseconds() * 1000}";
        }
        else
        {
            url += "&lookback=1h";
        }
        return url;
    }
}

public class TraceSpan
{
    public string TraceId { get; set; } = "";
    public string SpanId { get; set; } = "";
    public string OperationName { get; set; } = "";
    public long Duration { get; set; }
    public DateTimeOffset StartedAt { get; set; }
    public string? ParentSpanId { get; set; }
    public string Status { get; set; } = "UNSET";
    public string ServiceName { get; set; } = "";
    public string? Namespace { get; set; }
    public Dictionary<string, string> Tags { get; set; } = new();
    public List<string> Events { get; set; } = [];
}
