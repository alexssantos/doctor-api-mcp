package dev.doctorapi.telemetry;

import java.util.Map;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;

/** Defaults with the lowest precedence: the application can override any of them. */
public class DoctorTelemetryDefaults implements EnvironmentPostProcessor {
    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        environment.getPropertySources().addLast(new MapPropertySource("doctorTelemetry", Map.of(
                // Metrics are served on http://:9464/metrics; the default host is
                // localhost, which Prometheus cannot reach from outside the Pod.
                "otel.metrics.exporter", "prometheus",
                "otel.exporter.prometheus.host", "0.0.0.0",
                // Exemplars with a long URL log a warning on every request.
                "otel.metrics.exemplar.filter", "always_off",
                "otel.logs.exporter", "none",
                "otel.propagators", "tracecontext",
                "logging.structured.format.console", "logstash",
                "springdoc.api-docs.path", "/v3/api-docs")));
    }
}
