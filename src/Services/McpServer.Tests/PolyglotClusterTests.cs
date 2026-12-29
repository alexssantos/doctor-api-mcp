using System.Net;
using System.Text;
using System.Text.Json;
using k8s.Models;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using McpApis.McpServer.Domain.Contracts;
using McpApis.McpServer.Domain.Models;
using McpApis.McpServer.Engines.Anomalies;
using McpApis.McpServer.Engines.Correlation;
using McpApis.McpServer.Engines.Dependencies;
using McpApis.McpServer.Engines.Health;
using McpApis.McpServer.Engines.Recommendations;
using McpApis.McpServer.Engines.RootCause;
using McpApis.McpServer.Infrastructure.Options;
using McpApis.McpServer.Providers.Contracts;
using McpApis.McpServer.Providers.Jaeger;
using McpApis.McpServer.Providers.Loki;
using McpApis.McpServer.Providers.Prometheus;
using McpApis.McpServer.Services;
using McpApis.McpServer.Services.Contracts;
using McpApis.McpServer.Tools;

namespace McpApis.McpServer.Tests;

/// <summary>
/// Defects found by tests/cluster-lab/topologies: other stacks than .NET, several
/// namespaces and several clusters.
/// </summary>
public sealed class PolyglotClusterTests
{
    private static readonly DateTimeOffset Now = DateTimeOffset.UtcNow;
    private static readonly TimeWindow Window = TimeWindow.EndingAt(Now, TimeSpan.FromMinutes(15));

    [Fact]
    public void Service_url_uses_the_port_that_serves_http()
    {
        static V1ServicePort Port(int port, string? name = null) => new() { Port = port, Name = name, Protocol = "TCP" };

        Assert.Equal(3000, KubernetesService.SelectHttpPort([Port(3000)]));
        Assert.Equal(8000, KubernetesService.SelectHttpPort([Port(9464, "metrics"), Port(8000)]));
        Assert.Equal(5000, KubernetesService.SelectHttpPort([Port(8080, "admin"), Port(5000, "http")]));
        Assert.Equal(80, KubernetesService.SelectHttpPort([Port(443), Port(80)]));
        Assert.Null(KubernetesService.SelectHttpPort(null));
        Assert.Equal("http://a.b.svc.cluster.local", KubernetesService.ClusterUrl("a", "b", 80));
        Assert.Equal("http://a.b.svc.cluster.local:3000", KubernetesService.ClusterUrl("a", "b", 3000));
        Assert.Equal("https://a.b.svc.cluster.local", KubernetesService.ClusterUrl("a", "b", 443));
    }

    [Theory]
    [InlineData("GET /api/users/:id")]
    [InlineData("/api/users/<int:id>")]
    [InlineData("/api/users/<id>")]
    [InlineData("GET api/users/{id:guid}")]
    public void Route_parameters_of_every_stack_match_openapi(string native) =>
        Assert.Equal(TraceSelection.Normalize("/api/users/{id}"), TraceSelection.Normalize(native));

    [Fact]
    public void Metrics_match_any_name_of_the_service_in_its_namespace()
    {
        var service = Identity("ordersapi", "blue", "orders-api");

        Assert.Equal(
            "job=~\"orders-api|ordersapi\",namespace=~\"blue|\"",
            PrometheusMetricsProvider.BuildSelector(service, new MetricsTemplateOptions()));
        Assert.Equal(
            "job=~\"custom\",namespace=~\"blue|\"",
            PrometheusMetricsProvider.BuildSelector(
                service with { MetricsId = "custom" }, new MetricsTemplateOptions()));
    }

    [Fact]
    public async Task Informational_logs_are_not_errors_and_nested_trace_ids_are_read()
    {
        const string traceId = "0123456789abcdef0123456789abcdef";
        string[] lines =
        [
            """{"level":"INFO","msg":"no error found"}""",
            """{"LogLevel":"Information","Message":"timeout is 30s"}""",
            """{"log":{"level":"INFO"},"message":"warn threshold loaded"}""",
            $$$"""{"LogLevel":"Error","Message":"payment failed","Scopes":[{"TraceId":"{{{traceId}}}"}]}"""
        ];
        var values = lines.Select(line => new[] { $"{Now.ToUnixTimeMilliseconds()}000000", line });
        var payload = JsonSerializer.Serialize(new
        {
            status = "success",
            data = new { result = new[] { new { stream = new { pod = "orders-1" }, values } } }
        });
        var provider = new LokiLogsProvider(
            Client(_ => payload), Options.Create(new ObservabilityLimitsOptions()),
            Options.Create(new ObservabilityFeatureOptions()), NullLogger<LokiLogsProvider>.Instance);

        var result = await provider.GetErrorPatternsAsync(Identity("orders", "blue"), Window, 20);

        var pattern = Assert.Single(result.Value!);
        Assert.Equal("payment failed", pattern.Message);
        Assert.Equal(traceId, pattern.TraceId);
    }

    [Fact]
    public async Task Traces_of_a_shared_name_are_read_by_namespace_and_mostly_after_they_settle()
    {
        var requests = new List<Uri>();
        var jaeger = new JaegerService(Client(uri =>
        {
            lock (requests) requests.Add(uri);
            // Only the Kubernetes attribute is present in this cluster.
            return !Uri.UnescapeDataString(uri.Query).Contains("k8s.namespace.name")
                ? """{"data":[]}"""
                : """
                  {"data":[{"traceID":"t","processes":{"p1":{"serviceName":"tax-api","tags":[{"key":"k8s.namespace.name","value":"blue"}]}},
                  "spans":[{"traceID":"t","spanID":"s","operationName":"GET","processID":"p1","startTime":1,"duration":5,"tags":[]}]}]}
                  """;
        }));
        var provider = new JaegerTraceProvider(
            jaeger, Options.Create(new ObservabilityLimitsOptions { MaxTraces = 50 }),
            NullLogger<JaegerTraceProvider>.Instance);

        var result = await provider.GetSpansAsync(
            Identity("taxapi", "blue", "tax-api") with { OtelNamespace = "blue" }, Window, 50);

        Assert.Equal("blue", Assert.Single(result.Value!).Namespace);
        Assert.All(requests, uri => Assert.Contains("\"blue\"", Uri.UnescapeDataString(uri.Query)));
        Assert.Contains(requests, uri => uri.Query.Contains("limit=40"));
        Assert.Contains(requests, uri => uri.Query.Contains("limit=10"));
    }

    [Fact]
    public async Task Same_names_in_two_namespaces_keep_separate_dependencies()
    {
        var catalog = SharedCatalog();
        var resolver = Resolver(catalog);
        var engine = new DependencyEngine(
            new FakeTraces(
                [Failed("root", null, "portal-api", "green"), Failed("child", "root", "tax-api", "green")],
                [new DependencyObservation("portal-api", "tax-api", Now, 9, 0, null, "fixture", [])]),
            catalog, resolver, Options.Create(new ObservabilityLimitsOptions()));

        var result = await engine.AnalyzeAsync(resolver.Resolve("portal-api", "green").Identity!, Window, 4);

        var edge = Assert.Single(result.Data.Outbound);
        Assert.Equal("green/taxapi", edge.Target.Key);
        Assert.Equal(1, edge.ErrorRate);
        Assert.DoesNotContain(result.Data.Nodes, node => node.Namespace == "blue");
    }

    [Fact]
    public void Ambiguous_name_asks_for_the_namespace_instead_of_answering_for_any()
    {
        var catalog = SharedCatalog();

        Assert.False(ToolGuard.EnsureEnabled(catalog, "tax-api", out var error));
        Assert.Contains("green/taxapi", error);
        Assert.True(ToolGuard.EnsureEnabled(catalog, "green/tax-api", out _));
    }

    [Fact]
    public async Task Failure_is_attributed_to_the_deepest_service_that_failed()
    {
        // gateway -> card -> fraud: only fraud is broken, the others pass it on.
        NormalizedSpan[] spans =
        [
            Failed("1", null, "gateway-api"), Failed("2", "1", "gateway-api"),
            Failed("3", "2", "card-api"), Failed("4", "3", "card-api"),
            Failed("5", "4", "fraud-api")
        ];
        var gateway = Identity("gatewayapi", "edge", "gateway-api");
        var card = Identity("cardapi", "core", "card-api");
        var fraud = Identity("fraudapi", "edge", "fraud-api");

        var upstream = await Timeline(gateway, spans);
        var leaf = await Timeline(fraud, spans);

        var origin = Assert.Single(upstream.Data.Events, item => item.Type == "downstream_errors");
        Assert.Equal("fraud-api", origin.Service.ServiceName);
        Assert.DoesNotContain(leaf.Data.Events, item => item.Type == "downstream_errors");
        Assert.Equal(1, Assert.Single(leaf.Data.Events, item => item.Type == "trace_errors").Summary[0] - '0');

        DependencyEdge Edge(ServiceIdentity from, ServiceIdentity to) =>
            new(from, to, "service_call", Now, 1, null, null, [], false, true);
        var graph = new DependencyGraph(
            // The requested depth ends before the service that broke.
            gateway, 1, [gateway, card], [], [Edge(gateway, card)], [], [], []);
        var catalog = new ApplicationCatalog();
        catalog.ReplaceSnapshot([App("fraud-api", "edge"), App("card-api", "core")], TimeSpan.FromMinutes(5));
        var engine = new RootCauseEngine(
            new FixedCorrelation(upstream),
            new FixedHealth(new AnalysisResult<HealthReport>(
                new HealthReport(HealthState.Critical, 20, 1, [], [], Now), [], [], [])),
            new FixedDependencies(new AnalysisResult<DependencyGraph>(graph, [], [], [])),
            new ServiceIdentityResolver(
                catalog, Options.Create(new SecurityOptions { AllowedNamespaces = ["edge", "core"] })),
            new RecommendationEngine());

        var report = await engine.AnalyzeAsync(gateway, new Dictionary<string, string>(), Window, 4);

        Assert.Equal("dependency:edge/fraudapi", report.Data.PrimaryHypothesis?.Id);
    }

    private static Task<AnalysisResult<IncidentTimeline>> Timeline(
        ServiceIdentity service, IReadOnlyList<NormalizedSpan> spans) =>
        new CorrelationEngine(
            new QuietAnomalies(), new QuietKubernetes(), new FakeTraces(spans, []), new QuietLogs(),
            // A deployment just before the failure must not outweigh the traces.
            new FixedDeployments([new DeploymentChange(
                "deploy", Now.AddMinutes(-6), "version_change", "New image.", "2", "gateway:2", [])]),
            Options.Create(new ObservabilityLimitsOptions()))
            .BuildTimelineAsync(service, new Dictionary<string, string>(), Window);

    private static NormalizedSpan Failed(string id, string? parent, string service, string? ns = null) => new(
        "trace", id, parent, service, "GET", Now.AddMinutes(-5), 5, "ERROR", true, null,
        new Dictionary<string, string>(), [], false, ns);

    private static ServiceIdentity Identity(string name, string ns, string? native = null) =>
        new(name, ns, native ?? name, native ?? name, native ?? name, null, [name]);

    private static DiscoveredApplication App(string name, string ns) => new()
    {
        Name = NameNormalizer.Normalize(name), Namespace = ns, DeploymentName = name,
        KubernetesServiceName = name, OtelServiceName = name,
        OpenApi = OpenApiInfo.NotValidated, Enabled = true, FirstSeen = Now, LastSeen = Now
    };

    private static ApplicationCatalog SharedCatalog()
    {
        var catalog = new ApplicationCatalog();
        catalog.ReplaceSnapshot(
        [
            .. from ns in new[] { "blue", "green" }
               from name in new[] { "portal-api", "tax-api" }
               select App(name, ns) with { OtelNamespace = ns }
        ], TimeSpan.FromMinutes(5));
        return catalog;
    }

    private static ServiceIdentityResolver Resolver(IApplicationCatalog catalog) =>
        new(catalog, Options.Create(new SecurityOptions { AllowedNamespaces = ["blue", "green"] }));

    private static HttpClient Client(Func<Uri, string> respond) =>
        new(new StubHandler(respond)) { BaseAddress = new Uri("http://stub/") };

    private sealed class StubHandler(Func<Uri, string> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(respond(request.RequestUri!), Encoding.UTF8, "application/json")
            });
    }

    private static Task<ProviderResult<T>> Available<T>(string source, T value) =>
        Task.FromResult(ProviderResult<T>.Available(source, value, Now, 1));

    private sealed class FakeTraces(
        IReadOnlyList<NormalizedSpan> spans, IReadOnlyList<DependencyObservation> graph) : ITraceProvider
    {
        public Task<ProviderResult<IReadOnlyList<NormalizedSpan>>> GetSpansAsync(
            ServiceIdentity service, TimeWindow window, int maxTraces, CancellationToken cancellationToken = default) =>
            Available("traces", spans);

        public Task<ProviderResult<IReadOnlyList<DependencyObservation>>> GetDependenciesAsync(
            TimeWindow window, CancellationToken cancellationToken = default) => Available("traces", graph);
    }

    private sealed class QuietAnomalies : IAnomalyEngine
    {
        public Task<AnalysisResult<AnomalyReport>> DetectAsync(
            ServiceIdentity service, TimeWindow window, CancellationToken cancellationToken = default) =>
            Task.FromResult(new AnalysisResult<AnomalyReport>(
                new AnomalyReport(AnalysisConclusion.NotDetected, [], Now), [], [], []));
    }

    private sealed class QuietKubernetes : IKubernetesProvider
    {
        public Task<ProviderResult<KubernetesWorkloadState>> GetWorkloadStateAsync(
            ServiceIdentity service, IReadOnlyDictionary<string, string> selector,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(ProviderResult<KubernetesWorkloadState>.Unavailable("kubernetes", 0, "fixture"));

        public Task<ProviderResult<IReadOnlyList<KubernetesEventRecord>>> GetEventsAsync(
            ServiceIdentity service, TimeWindow window, CancellationToken cancellationToken = default) =>
            Available<IReadOnlyList<KubernetesEventRecord>>("events", []);
    }

    private sealed class QuietLogs : ILogsProvider
    {
        public Task<ProviderResult<IReadOnlyList<LogPattern>>> GetErrorPatternsAsync(
            ServiceIdentity service, TimeWindow window, int limit, CancellationToken cancellationToken = default) =>
            Available<IReadOnlyList<LogPattern>>("logs", []);

        public Task<ProviderResult<IReadOnlyList<LogPattern>>> FindByTraceIdAsync(
            ServiceIdentity service, string traceId, TimeWindow window, int limit,
            CancellationToken cancellationToken = default) => Available<IReadOnlyList<LogPattern>>("logs", []);
    }

    private sealed class FixedDeployments(IReadOnlyList<DeploymentChange> changes) : IDeploymentEventProvider
    {
        public Task<ProviderResult<IReadOnlyList<DeploymentChange>>> GetChangesAsync(
            ServiceIdentity service, TimeWindow window, CancellationToken cancellationToken = default) =>
            Available("deployments", changes);
    }

    private sealed class FixedCorrelation(AnalysisResult<IncidentTimeline> result) : ICorrelationEngine
    {
        public Task<AnalysisResult<IncidentTimeline>> BuildTimelineAsync(
            ServiceIdentity service, IReadOnlyDictionary<string, string> selector, TimeWindow window,
            CancellationToken cancellationToken = default) => Task.FromResult(result);
    }

    private sealed class FixedHealth(AnalysisResult<HealthReport> result) : IHealthAnalysisService
    {
        public Task<AnalysisResult<HealthReport>> EvaluateAsync(
            ServiceIdentity service, IReadOnlyDictionary<string, string> selector, TimeWindow window,
            CancellationToken cancellationToken = default) => Task.FromResult(result);
    }

    private sealed class FixedDependencies(AnalysisResult<DependencyGraph> result) : IDependencyEngine
    {
        public Task<AnalysisResult<DependencyGraph>> AnalyzeAsync(
            ServiceIdentity root, TimeWindow window, int depth,
            CancellationToken cancellationToken = default) => Task.FromResult(result);
    }
}
