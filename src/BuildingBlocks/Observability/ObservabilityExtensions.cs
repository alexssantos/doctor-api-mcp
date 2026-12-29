using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using OpenTelemetry.Exporter;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;

namespace McpApis.BuildingBlocks.Observability;

public static class ObservabilityExtensions
{
    public static IServiceCollection AddObservability(
        this IServiceCollection services,
        string serviceName,
        IConfiguration configuration)
    {
        var otlpEndpoint = configuration["Otel:Endpoint"];
        var captureBody = configuration.GetValue<bool>("Otel:CaptureBody");

        services.AddOpenApiTelemetry(serviceName, otlpEndpoint);

        services.AddMetricsTelemetry(serviceName);

        services.AddSingleton<IBodyCaptureOptions>(new BodyCaptureOptions
        {
            Enabled = captureBody,
            MaxBodyBytes = Math.Clamp(configuration.GetValue("Otel:MaxCapturedBodyBytes", 16_384), 1024, 1_048_576),
            AllowedContentTypes = new HashSet<string>(
                configuration.GetSection("Otel:AllowedBodyContentTypes").Get<string[]>() ??
                ["application/json", "application/problem+json"],
                StringComparer.OrdinalIgnoreCase),
            SensitiveFields = new HashSet<string>(
                configuration.GetSection("Otel:SensitiveFields").Get<string[]>() ??
                ["password", "secret", "token", "access_token", "refresh_token", "apiKey", "api_key",
                 "authorization", "cookie", "set-cookie", "connectionString"],
                StringComparer.OrdinalIgnoreCase)
        });

        return services;
    }

    private static IServiceCollection AddOpenApiTelemetry(
        this IServiceCollection services,
        string serviceName,
        string? otlpEndpoint)
    {
        services.AddOpenTelemetry()
            .WithTracing(tracing =>
            {
                tracing
                    .SetResourceBuilder(ResourceBuilder.CreateDefault().AddService(serviceName))
                    .AddSource("McpApis.ObservabilityIntelligence")
                    .AddAspNetCoreInstrumentation(opts =>
                    {
                        opts.RecordException = true;
                    })
                    .AddHttpClientInstrumentation(opts =>
                    {
                        opts.RecordException = true;
                    })
                    // EF Core instrumentation 1.13+ always emits sanitized SQL text.
                    // Query parameter values remain disabled by default to avoid PII leaks.
                    .AddEntityFrameworkCoreInstrumentation()
                    .AddOtlpExporter(opts =>
                    {
                        if (otlpEndpoint is not null)
                            opts.Endpoint = new Uri(otlpEndpoint);
                        // Without it, the standard OTEL_EXPORTER_OTLP_* variables apply. HTTP is
                        // the default there, so every language can share one collector address.
                        else if (Environment.GetEnvironmentVariable("OTEL_EXPORTER_OTLP_PROTOCOL") is null)
                            opts.Protocol = OtlpExportProtocol.HttpProtobuf;
                    });
            });

        return services;
    }

    private static IServiceCollection AddMetricsTelemetry(
        this IServiceCollection services,
        string serviceName)
    {
        services.AddOpenTelemetry()
            .WithMetrics(metrics =>
            {
                metrics
                    .SetResourceBuilder(ResourceBuilder.CreateDefault().AddService(serviceName))
                    .AddMeter("McpApis.ObservabilityIntelligence")
                    .AddAspNetCoreInstrumentation()
                    .AddHttpClientInstrumentation()
                    .AddRuntimeInstrumentation()
                    .AddPrometheusExporter();
            });

        return services;
    }

    public static IApplicationBuilder UseBodyCaptureTelemetry(this IApplicationBuilder app)
    {
        var options = app.ApplicationServices.GetRequiredService<IBodyCaptureOptions>();
        if (options.Enabled)
        {
            app.UseMiddleware<RequestBodyTelemetryMiddleware>();
            app.UseMiddleware<ResponseBodyTelemetryMiddleware>();
        }
        return app;
    }
}
