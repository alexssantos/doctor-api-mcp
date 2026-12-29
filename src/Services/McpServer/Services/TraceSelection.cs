using System.Text.RegularExpressions;
using McpApis.McpServer.Services.Contracts;

namespace McpApis.McpServer.Services;

/// <summary>
/// Picks the traces that answer a question about a route. Instrumentations name
/// routes differently from OpenAPI ("GET api/orders/{id:guid}" against
/// "/api/orders/{id}"), and probe traffic easily outnumbers real requests.
/// </summary>
public static partial class TraceSelection
{
    /// <summary>Most traces read from Jaeger per search.</summary>
    public const int SearchDepth = 100;

    private const int MaxOperations = 20;

    // Each service exports its spans in batches, every 5 seconds by default. A newer
    // trace usually still lacks the deepest services, so it is only the second choice.
    public static readonly TimeSpan ExportDelay = TimeSpan.FromSeconds(15);

    /// <summary>
    /// Finds traces that serve a route. Jaeger is asked per operation: its newest
    /// traces are mostly probes and scrapes, which push real requests out of any
    /// fixed depth within minutes on a quiet service.
    /// </summary>
    public static async Task<List<TraceSpan>> FindForRouteAsync(
        IJaegerCollector jaeger, string service, string route, int maxTraces, string? namespaceName = null)
    {
        var wanted = Normalize(route);
        var operations = await jaeger.GetOperationsAsync(service);
        var spans = await ReadAsync(jaeger, service,
            operations.Where(operation => Normalize(operation) == wanted), maxTraces, namespaceName);
        var found = ForRoute(spans, route, maxTraces);
        // Some instrumentations keep the route only in a tag, not in the operation name.
        return found.Count > 0
            ? found
            : ForRoute(await jaeger.GetTraceSpansAsync(
                service, limit: SearchDepth, namespaceName: namespaceName), route, maxTraces);
    }

    /// <summary>Finds the most recent traces that are not only probes and scrapes.</summary>
    public static async Task<List<TraceSpan>> FindRecentAsync(
        IJaegerCollector jaeger, string service, int maxTraces, string? namespaceName = null)
    {
        var operations = (await jaeger.GetOperationsAsync(service))
            .Where(operation => !ProbeRoutes.Contains(Normalize(operation)))
            .Take(MaxOperations)
            .ToArray();
        // Share the budget between operations, so a deep search stays a bounded read.
        var perOperation = Math.Min(maxTraces, Math.Max(20, maxTraces / Math.Max(1, operations.Length)));
        var spans = await ReadAsync(jaeger, service, operations, perOperation, namespaceName);
        return WithoutProbes(spans, maxTraces);
    }

    private static async Task<IEnumerable<TraceSpan>> ReadAsync(
        IJaegerCollector jaeger, string service, IEnumerable<string> operations, int limit, string? namespaceName)
    {
        var selected = operations.Take(MaxOperations).ToArray();
        var settledAt = DateTimeOffset.UtcNow - ExportDelay;
        var spans = await ReadOnceAsync(settledAt.AddHours(-1), settledAt);
        return spans.Count > 0 ? spans : await ReadOnceAsync(null, null);

        async Task<List<TraceSpan>> ReadOnceAsync(DateTimeOffset? start, DateTimeOffset? end)
        {
            var batches = await Task.WhenAll(selected.Select(operation => jaeger.GetTraceSpansAsync(
                service, operation, limit, start, end, namespaceName)));
            // One trace comes back once for each of its operations.
            return batches.SelectMany(batch => batch)
                .DistinctBy(span => (span.TraceId, span.SpanId)).ToList();
        }
    }

    private static readonly HashSet<string> ProbeRoutes = new(StringComparer.Ordinal)
        { "health", "healthz", "live", "livez", "ready", "readyz", "metrics" };

    /// <summary>Keeps whole traces in which at least one span serves the route.</summary>
    public static List<TraceSpan> ForRoute(IEnumerable<TraceSpan> spans, string route, int maxTraces)
    {
        var wanted = Normalize(route);
        var method = MethodRegex().Match(route.Trim()) is { Success: true } match
            ? match.Groups[1].Value
            : null;
        return Take(spans, trace => trace.Any(span => Serves(span, wanted, method)), maxTraces);
    }

    /// <summary>Drops traces that contain nothing but health probes and metric scrapes.</summary>
    public static List<TraceSpan> WithoutProbes(IEnumerable<TraceSpan> spans, int maxTraces) =>
        Take(spans, trace => !trace.All(IsProbe), maxTraces);

    public static string Normalize(string route)
    {
        var path = MethodRegex().Replace(route.Trim(), string.Empty).Trim('/', ' ');
        path = ConstraintRegex().Replace(path, "{$1}");
        return NativeParameterRegex().Replace(path, "{$1$2}").ToLowerInvariant();
    }

    private static bool Serves(TraceSpan span, string wanted, string? method)
    {
        var route = span.Tags.GetValueOrDefault("http.route") ?? span.OperationName;
        if (Normalize(route) != wanted)
            return false;
        var spanMethod = span.Tags.GetValueOrDefault("http.request.method");
        return method is null || spanMethod is null ||
               method.Equals(spanMethod, StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsProbe(TraceSpan span) =>
        ProbeRoutes.Contains(Normalize(span.Tags.GetValueOrDefault("http.route") ?? span.OperationName));

    private static List<TraceSpan> Take(
        IEnumerable<TraceSpan> spans, Func<IGrouping<string, TraceSpan>, bool> keep, int maxTraces) =>
        spans.GroupBy(span => span.TraceId)
            .Where(keep)
            .OrderByDescending(trace => trace.Min(span => span.StartedAt))
            .Take(maxTraces)
            .SelectMany(trace => trace)
            .ToList();

    [GeneratedRegex("^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE)\\s+", RegexOptions.IgnoreCase)]
    private static partial Regex MethodRegex();

    [GeneratedRegex("\\{\\*{0,2}([^:}=?]+)[^}]*\\}")]
    private static partial Regex ConstraintRegex();

    // ":id" (Express, Gin) and "<int:id>" (Flask) are "{id}" in OpenAPI.
    [GeneratedRegex("(?<=^|/)(?::(\\w+)(?:\\([^)]*\\))?\\??|<(?:[^:>]+:)?([^>]+)>)(?=/|$)")]
    private static partial Regex NativeParameterRegex();
}
