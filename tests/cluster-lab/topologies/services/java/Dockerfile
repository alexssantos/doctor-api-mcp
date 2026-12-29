FROM maven:3-eclipse-temurin-21-alpine AS build
WORKDIR /telemetry
COPY instrumentation/java/ ./
RUN mvn -q -B install
WORKDIR /app
COPY tests/cluster-lab/topologies/services/java/ ./
RUN mvn -q -B package

FROM eclipse-temurin:21-jre-alpine
COPY --from=build /app/target/service.jar /service.jar
USER 1654
ENTRYPOINT ["sh", "-c", "exec java -XX:MaxRAMPercentage=60 -XX:TieredStopAtLevel=1 -Dserver.port=$PORT -jar /service.jar"]
