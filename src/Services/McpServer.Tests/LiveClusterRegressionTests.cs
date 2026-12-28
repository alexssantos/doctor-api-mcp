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
