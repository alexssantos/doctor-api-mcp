using System.Net;
using McpApis.McpServer.Services;
using McpApis.McpServer.Services.Contracts;

namespace McpApis.McpServer.Tests;

public sealed class OpenApiRoutesTests
{
    [Fact]
    public async Task Path_level_members_are_not_treated_as_operations()
    {
        const string spec = """
            {"paths":{"/items/{id}":{"summary":"Item","parameters":[{"name":"id","in":"path"}],
            "get":{"operationId":"getItem","responses":{"200":{}}}}}}
            """;

        var route = Assert.Single(await Service(validated: true, spec).GetRoutesAsync("items-api"));

        Assert.Equal(("GET", "/items/{id}", "getItem"), (route.Method, route.Path, route.OperationId));
    }

    [Fact]
    public async Task Service_without_a_valid_spec_returns_no_routes_instead_of_throwing()
    {
        Assert.Empty(await Service(validated: false, "").GetRoutesAsync("items-api"));
        Assert.Empty(await Service(validated: false, "").GetRoutesAsync("missing-api"));
    }

    private static OpenApiService Service(bool validated, string spec)
    {
        var catalog = new ApplicationCatalog();
        catalog.ReplaceSnapshot(
        [
            new DiscoveredApplication
            {
                Name = "items-api",
                Namespace = "mcp-apis",
                Sources = DiscoverySources.Config,
                BaseUrl = "http://items-api.mcp-apis.svc.cluster.local",
                OpenApi = new OpenApiInfo(validated, validated ? "/openapi/v1.json" : null, []),
                Enabled = true,
                FirstSeen = DateTimeOffset.UtcNow,
                LastSeen = DateTimeOffset.UtcNow
            }
        ], TimeSpan.FromHours(1));
        return new OpenApiService(
            new ServiceRegistry(catalog), catalog, new HttpClient(new StubHandler(spec)));
    }

    private sealed class StubHandler(string body) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body) });
    }
}
