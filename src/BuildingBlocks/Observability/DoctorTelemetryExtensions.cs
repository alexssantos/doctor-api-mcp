using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace McpApis.BuildingBlocks.Observability;

/// <summary>One-call setup of everything doctor-api-mcp reads from an API.</summary>
public static class DoctorTelemetryExtensions
{
    /// <summary>
    /// Enables traces, metrics and JSON logs. The service name and the collector come
    /// from OTEL_SERVICE_NAME and OTEL_EXPORTER_OTLP_ENDPOINT, as in the other languages.
    /// </summary>
    public static WebApplicationBuilder AddDoctorTelemetry(this WebApplicationBuilder builder)
    {
        var serviceName = builder.Configuration["OTEL_SERVICE_NAME"] ?? builder.Environment.ApplicationName;
        builder.Services.AddObservability(serviceName, builder.Configuration);
        builder.Logging.ClearProviders();
        builder.Logging.AddJsonConsole(options => options.IncludeScopes = true);
        return builder;
    }

    /// <summary>Maps /health and /metrics.</summary>
    public static WebApplication MapDoctorEndpoints(this WebApplication app)
    {
        app.MapGet("/health", () => Results.Text("ok")).ExcludeFromDescription();
        app.MapPrometheusScrapingEndpoint();
        return app;
    }
}
