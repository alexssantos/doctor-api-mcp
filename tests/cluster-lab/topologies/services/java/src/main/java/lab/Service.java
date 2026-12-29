package lab;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@RestController
@SpringBootApplication
public class Service {
    private static final Logger log = LoggerFactory.getLogger(Service.class);
    private final AtomicLong requests = new AtomicLong();
    private final RestClient client;

    @Value("${OTEL_SERVICE_NAME}") String service;
    @Value("${RESOURCE}") String resource;
    @Value("${CALLS:}") List<String> calls;
    @Value("${FAIL_EVERY:0}") long failEvery;

    // The injected builder is the instrumented one: RestClient.create() loses the trace.
    Service(RestClient.Builder builder) {
        client = builder.build();
    }

    public static void main(String[] args) {
        SpringApplication.run(Service.class, args);
    }

    @GetMapping("/api/${RESOURCE}/{id}")
    Map<String, Object> read(@PathVariable("id") String id) {
        if (failEvery > 0 && requests.incrementAndGet() % failEvery == 0) {
            log.error("{} storage failed", resource);
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "storage failed");
        }
        var results = new ArrayList<Object>();
        for (var url : calls) {
            try {
                results.add(client.get().uri(url + "/" + id).retrieve().body(Map.class));
            } catch (RestClientException error) {
                log.error("downstream call failed: {}", error.getMessage());
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "downstream call failed");
            }
        }
        return Map.of("service", service, "stack", "java", "id", id, "calls", results);
    }
}
