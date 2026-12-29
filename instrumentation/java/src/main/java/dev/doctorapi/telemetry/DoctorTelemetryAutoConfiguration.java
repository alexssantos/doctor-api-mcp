package dev.doctorapi.telemetry;

import com.sun.management.OperatingSystemMXBean;
import io.opentelemetry.api.OpenTelemetry;
import io.opentelemetry.api.trace.Span;
import io.swagger.v3.oas.annotations.Hidden;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.lang.management.ManagementFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Adds what the OpenTelemetry starter does not: /health, the trace id in every
 * log line and the CPU and memory metrics that doctor-api-mcp reads.
 */
@AutoConfiguration
public class DoctorTelemetryAutoConfiguration implements WebMvcConfigurer {

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
                var span = Span.current().getSpanContext();
                if (span.isValid()) {
                    MDC.put("trace_id", span.getTraceId());
                }
                return true;
            }

            @Override
            public void afterCompletion(
                    HttpServletRequest request, HttpServletResponse response, Object handler, Exception error) {
                MDC.remove("trace_id");
            }
        });
    }

    @Bean
    SmartInitializingSingleton doctorProcessMetrics(OpenTelemetry telemetry) {
        return () -> {
            var system = (OperatingSystemMXBean) ManagementFactory.getOperatingSystemMXBean();
            var memory = ManagementFactory.getMemoryMXBean();
            var meter = telemetry.getMeter("dev.doctorapi.telemetry");
            meter.counterBuilder("process_cpu_seconds").ofDoubles().setUnit("s")
                    .buildWithCallback(result -> result.record(system.getProcessCpuTime() / 1e9));
            // The JVM does not expose its resident memory: used heap and non-heap is the closest figure.
            meter.gaugeBuilder("process_resident_memory_bytes").ofLongs().setUnit("By")
                    .buildWithCallback(result -> result.record(
                            memory.getHeapMemoryUsage().getUsed() + memory.getNonHeapMemoryUsage().getUsed()));
        };
    }

    @Hidden
    @RestController
    static class HealthController {
        @GetMapping("/health")
        String health() {
            return "ok";
        }
    }
}
