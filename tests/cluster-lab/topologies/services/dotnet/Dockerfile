FROM mcr.microsoft.com/dotnet/sdk:10.0-alpine AS build
WORKDIR /repo
COPY src/BuildingBlocks/Observability src/BuildingBlocks/Observability
COPY tests/cluster-lab/topologies/services/dotnet tests/cluster-lab/topologies/services/dotnet
RUN dotnet publish tests/cluster-lab/topologies/services/dotnet/Service.csproj -c Release -o /app

FROM mcr.microsoft.com/dotnet/aspnet:10.0-alpine
COPY --from=build /app /app
USER $APP_UID
ENTRYPOINT ["dotnet", "/app/Service.dll"]
