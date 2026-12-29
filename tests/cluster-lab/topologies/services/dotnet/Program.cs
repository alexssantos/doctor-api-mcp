using System.Text.Json;
using McpApis.BuildingBlocks.Observability;

var builder = WebApplication.CreateBuilder(args);
builder.AddDoctorTelemetry();
builder.Services.AddOpenApi();
builder.Services.AddHttpClient();
var app = builder.Build();
app.MapDoctorEndpoints();
app.MapOpenApi();

var settings = app.Configuration;
var (service, resource) = (settings["OTEL_SERVICE_NAME"]!, settings["RESOURCE"]!);
var calls = (settings["CALLS"] ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries);
var failEvery = settings.GetValue("FAIL_EVERY", 0L);
var requests = 0L;

app.MapGet($"/api/{resource}/{{id}}", async (string id, HttpClient client) =>
{
    if (failEvery > 0 && Interlocked.Increment(ref requests) % failEvery == 0)
    {
        app.Logger.LogError("{Resource} storage failed", resource);
        return Results.Problem("storage failed");
    }
    var results = new List<JsonElement>();
    foreach (var url in calls)
    {
        using var reply = await client.GetAsync($"{url}/{id}");
        if (!reply.IsSuccessStatusCode)
        {
            app.Logger.LogError("downstream call failed: {Url} returned HTTP {Status}", url, (int)reply.StatusCode);
            return Results.Problem("downstream call failed", statusCode: 502);
        }
        results.Add(await reply.Content.ReadFromJsonAsync<JsonElement>());
    }
    return Results.Ok(new { service, stack = "dotnet", id, calls = results });
}).WithSummary($"Get {resource}");

app.Run($"http://+:{settings["PORT"]}");
