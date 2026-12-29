namespace McpApis.McpServer.Services.Contracts;

public interface IJaegerCollector
{
    Task<List<string>> GetServicesAsync(CancellationToken cancellationToken = default);
    Task<List<string>> GetOperationsAsync(string service, CancellationToken cancellationToken = default);
    Task<System.Text.Json.JsonElement> GetTracesAsync(
        string service,
        int limit = 20,
        DateTimeOffset? start = null,
        DateTimeOffset? end = null,
        CancellationToken cancellationToken = default);
    Task<System.Text.Json.JsonElement> GetDependenciesAsync(
        long lookbackMilliseconds = 3_600_000,
        CancellationToken cancellationToken = default);
    /// <param name="namespaceName">
    /// Set only when services of several namespaces share the name: keeps the traces
    /// whose resource attributes carry this namespace.
    /// </param>
    Task<List<TraceSpan>> GetTraceSpansAsync(
        string service,
        string? operation = null,
        int limit = 5,
        DateTimeOffset? start = null,
        DateTimeOffset? end = null,
        string? namespaceName = null,
        CancellationToken cancellationToken = default);
}
