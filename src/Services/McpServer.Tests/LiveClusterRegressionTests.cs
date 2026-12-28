using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using McpApis.McpServer.Domain.Contracts;
using McpApis.McpServer.Domain.Models;
using McpApis.McpServer.Infrastructure.Caching;
using McpApis.McpServer.Infrastructure.Options;
using McpApis.McpServer.Infrastructure.Security;
using McpApis.McpServer.Providers.Loki;
using McpApis.McpServer.Providers.Prometheus;
using McpApis.McpServer.Services;
using McpApis.McpServer.Services.Contracts;

namespace McpApis.McpServer.Tests;

/// <summary>Defects first seen against a real cluster rather than fixtures.</summary>
public sealed class LiveClusterRegressionTests
{
    [Fact]
    public async Task Jaeger_null_data_means_empty()
    {
        var jaeger = new JaegerService(Client(_ => (HttpStatusCode.OK, """{"data":null,"total":0}""")));

        Assert.Empty(await jaeger.GetServicesAsync());
        Assert.Empty(await jaeger.GetTraceSpansAsync("Orders"));
        Assert.Equal(0, (await jaeger.GetTracesAsync("Orders")).GetArrayLength());
    }

    [Fact]
    public async Task Validator_falls_back_to_root_when_health_reports_5xx()
    {
        var validator = new ServiceValidator(
            Client(uri => uri.AbsolutePath switch
            {
                "/health" => (HttpStatusCode.ServiceUnavailable, ""),
                "/openapi/v1.json" => (HttpStatusCode.OK, """{"paths":{"/a":{}}}"""),
                _ => (HttpStatusCode.NotFound, "")
            }),
            new ConfigurationBuilder().Build(), NullLogger<ServiceValidator>.Instance, new AllowAll());

        var result = await validator.ValidateAsync("orders", "http://orders");

        Assert.True(result.IsValid, string.Join("; ", result.Failures));
    }

    [Theory]
    [InlineData("/api/products/{id}")]
    [InlineData("GET /api/Products/{id}")]
    [InlineData("GET api/products/{id:guid}")]
    public void Route_selection_matches_instrumented_names_and_never_unrelated_traces(string route)
    {
        TraceSpan[] spans =
        [
            Span("probe", "/metrics"),
            Span("list", "api/products"),
            Span("item", "api/products/{id:guid}"),
            new() { TraceId = "item", OperationName = "db" }
        ];

        var selected = TraceSelection.ForRoute(spans, route, 5);

        Assert.Equal(2, selected.Count);
        Assert.All(selected, span => Assert.Equal("item", span.TraceId));
        Assert.Empty(TraceSelection.ForRoute(spans, "/missing", 5));
        Assert.Empty(TraceSelection.ForRoute(spans, "DELETE /api/products/{id}", 5));
        Assert.DoesNotContain(TraceSelection.WithoutProbes(spans, 5), span => span.TraceId == "probe");
    }

    [Fact]
    public async Task Route_traces_are_found_behind_any_amount_of_probe_traffic()
    {
        static string Traces(string id, string operation, string route) => $$$"""
            {"data":[{"traceID":"{{{id}}}","processes":{"p1":{"serviceName":"Orders"}},"spans":[{"traceID":"{{{id}}}","spanID":"{{{id}}}",
            "operationName":"{{{operation}}}","processID":"p1","startTime":1,"duration":5,
            "tags":[{"key":"http.route","value":"{{{route}}}"},{"key":"http.request.method","value":"GET"}]}]}]}
            """;
        var jaeger = new JaegerService(Client(uri => (HttpStatusCode.OK,
            uri.AbsolutePath.EndsWith("/operations")
                ? """{"data":["GET /health","GET api/orders/{id:guid}"]}"""
                : uri.Query.Contains("orders")
                    ? Traces("real", "GET api/orders/{id:guid}", "api/orders/{id:guid}")
                    // Without an operation, the newest traces are all probes.
                    : Traces("probe", "GET /health", "/health"))));

        var byRoute = await TraceSelection.FindForRouteAsync(jaeger, "Orders", "/api/orders/{id}", 3);
        var recent = await TraceSelection.FindRecentAsync(jaeger, "Orders", 100);

        Assert.Equal("real", Assert.Single(byRoute).TraceId);
        Assert.Equal("real", Assert.Single(recent).TraceId);
    }

    private static TraceSpan Span(string trace, string route) => new()
    {
        TraceId = trace,
        OperationName = $"GET {route}",
        Tags = new() { ["http.route"] = route, ["http.request.method"] = "GET" }
    };

    private static HttpClient Client(Func<Uri, (HttpStatusCode, string)> respond) =>
        new(new StubHandler(respond)) { BaseAddress = new Uri("http://stub/") };

    private sealed class StubHandler(Func<Uri, (HttpStatusCode Status, string Body)> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var (status, body) = respond(request.RequestUri!);
            return Task.FromResult(new HttpResponseMessage(status)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json")
            });
        }
    }

    private sealed class AllowAll : IServiceUrlPolicy
    {
        public bool TryValidate(string value, string? namespaceName, out Uri uri, out string error)
        {
            uri = new Uri(value);
            error = string.Empty;
            return true;
        }
    }
}
