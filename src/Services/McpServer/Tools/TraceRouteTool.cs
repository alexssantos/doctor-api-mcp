using System.ComponentModel;
using System.Text.Json;
using McpApis.McpServer.Services;
using McpApis.McpServer.Services.Contracts;
using ModelContextProtocol.Server;

namespace McpApis.McpServer.Tools;

[McpServerToolType]
public class TraceRouteTool
{
    [McpServerTool(Name = "trace_route"), Description("Retrieves recent traces for a service and optional operation/route from Jaeger. Shows the call chain and timing.")]
    public static async Task<string> Execute(
        IJaegerCollector jaeger,
        IApplicationCatalog catalog,
        [Description("Service name to trace (e.g. CatalogAPI, OrdersAPI)")] string service,
        [Description("Optional operation name or HTTP route to filter (e.g. GET /api/orders)")] string? operation = null,
        [Description("Max number of traces to return (default 5)")] int limit = 5)
    {
        if (!ToolGuard.EnsureEnabled(catalog, service, out var error))
            return error;

        // Jaeger service names are case-sensitive; prefer the raw OTel name from
        // the catalog so aliases like "catalogapi" resolve to "CatalogAPI".
        string? ns = null;
        if (catalog.TryGet(service, out var app) && app.OtelServiceName is not null)
        {
            service = app.OtelServiceName;
            ns = app.OtelNamespace;
        }

        limit = Math.Clamp(limit, 1, TraceSelection.SearchDepth);
        List<TraceSpan> spans;
        if (string.IsNullOrWhiteSpace(operation))
        {
            spans = await TraceSelection.FindRecentAsync(jaeger, service, limit, ns);
        }
        else
        {
            spans = await TraceSelection.FindForRouteAsync(jaeger, service, operation, limit, ns);
            if (spans.Count == 0)
                spans = await jaeger.GetTraceSpansAsync(service, operation, limit, namespaceName: ns);
        }

        var grouped = spans
            .GroupBy(s => s.TraceId)
            .Select(g => new
            {
                traceId = g.Key,
                spans = g.Select(s => new
                {
                    s.OperationName,
                    s.ServiceName,
                    s.Namespace,
                    durationMs = s.Duration / 1000.0,
                    httpMethod = s.Tags.GetValueOrDefault("http.request.method", ""),
                    httpRoute = s.Tags.GetValueOrDefault("http.route", ""),
                    httpStatus = s.Tags.GetValueOrDefault("http.response.status_code", "")
                })
            });

        return JsonSerializer.Serialize(grouped, new JsonSerializerOptions { WriteIndented = true });
    }
}
