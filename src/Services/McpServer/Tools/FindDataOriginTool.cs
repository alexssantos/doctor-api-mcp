using System.ComponentModel;
using System.Text.Json;
using McpApis.McpServer.Services;
using McpApis.McpServer.Services.Contracts;
using ModelContextProtocol.Server;

namespace McpApis.McpServer.Tools;

[McpServerToolType]
public class FindDataOriginTool
{
    [McpServerTool(Name = "find_data_origin"), Description("Traces the origin of data for a given route by combining OpenAPI structure with Jaeger traces. Shows the full call chain from client to database.")]
    public static async Task<string> Execute(
        IOpenApiCollector openApi,
        IJaegerCollector jaeger,
        IKubernetesCollector k8s,
        IApplicationCatalog catalog,
        [Description("Service name (e.g. orders-api)")] string serviceName,
        [Description("Route path (e.g. /api/orders/{id})")] string route)
    {
        if (!ToolGuard.EnsureEnabled(catalog, serviceName, out var error))
            return error;

        // Get routes for context
        var routes = await openApi.GetRoutesAsync(serviceName);
        var matchingRoute = routes.FirstOrDefault(r =>
            TraceSelection.Normalize(r.Path) == TraceSelection.Normalize(route));

        // Prefer the raw OTel name from the catalog (Jaeger is case-sensitive);
        // fall back to a case-insensitive match against Jaeger's service list.
        string? jaegerServiceName = null;
        if (catalog.TryGet(serviceName, out var app))
            jaegerServiceName = app.OtelServiceName;

        if (jaegerServiceName is null)
        {
            var jaegerServices = await jaeger.GetServicesAsync();
            jaegerServiceName = jaegerServices.FirstOrDefault(s =>
                s.Equals(serviceName, StringComparison.OrdinalIgnoreCase)) ?? serviceName;
        }

        // Get traces for this route
        var allRelatedSpans = await TraceSelection.FindForRouteAsync(
            jaeger, jaegerServiceName, route, maxTraces: 3, app?.OtelNamespace);

        // Build data flow
        var dataFlow = allRelatedSpans
            .GroupBy(s => s.TraceId)
            .Select(g => new
            {
                traceId = g.Key,
                chain = OrderCausally(g).Select(s => new
                {
                    s.ServiceName,
                    s.Namespace,
                    s.OperationName,
                    s.SpanId,
                    s.ParentSpanId,
                    startedAt = s.StartedAt,
                    spanStatus = s.Status,
                    durationMs = s.Duration / 1000.0,
                    dbStatement = s.Tags.GetValueOrDefault("db.statement", ""),
                    dbSystem = s.Tags.GetValueOrDefault("db.system", ""),
                    httpRoute = s.Tags.GetValueOrDefault("http.route", ""),
                    httpMethod = s.Tags.GetValueOrDefault("http.request.method", ""),
                    peerService = s.Tags.GetValueOrDefault("peer.service", "")
                })
            });

        // Get pod info for context
        var relevantPods = (await k8s.GetHealthAsync(
            app?.DeploymentName ?? app?.KubernetesServiceName ?? serviceName,
            app?.Namespace,
            app?.Selector)).Pods;

        var result = new
        {
            service = serviceName,
            route,
            matchingEndpoint = matchingRoute != null ? new { matchingRoute.Method, matchingRoute.Path, matchingRoute.Summary } : null,
            dataFlow,
            note = allRelatedSpans.Count == 0
                ? $"No recent trace of '{route}' was found, so its data origin is unknown."
                : null,
            runningPods = relevantPods.Select(p => new { p.Name, Status = p.Phase, p.Ready })
        };

        return JsonSerializer.Serialize(result, new JsonSerializerOptions { WriteIndented = true });
    }

    private static IReadOnlyList<TraceSpan> OrderCausally(IEnumerable<TraceSpan> spans)
    {
        var items = spans.ToArray();
        var byParent = items
            .Where(s => !string.IsNullOrWhiteSpace(s.ParentSpanId))
            .GroupBy(s => s.ParentSpanId!, StringComparer.Ordinal)
            .ToDictionary(g => g.Key, g => g.OrderBy(s => s.StartedAt).ToArray(), StringComparer.Ordinal);
        var roots = items
            .Where(s => string.IsNullOrWhiteSpace(s.ParentSpanId) ||
                        items.All(candidate => candidate.SpanId != s.ParentSpanId))
            .OrderBy(s => s.StartedAt)
            .ToArray();
        var ordered = new List<TraceSpan>(items.Length);
        var visited = new HashSet<string>(StringComparer.Ordinal);
        foreach (var root in roots)
            Visit(root);
        foreach (var remaining in items.OrderBy(s => s.StartedAt))
            Visit(remaining);
        return ordered;

        void Visit(TraceSpan span)
        {
            if (!visited.Add(span.SpanId))
                return;
            ordered.Add(span);
            if (byParent.TryGetValue(span.SpanId, out var children))
                foreach (var child in children)
                    Visit(child);
        }
    }
}
