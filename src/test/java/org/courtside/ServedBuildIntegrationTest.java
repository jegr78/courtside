package org.courtside;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.nio.file.Path;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
public abstract class ServedBuildIntegrationTest extends AbstractIntegrationTest {

    // One build for every subclass, because they share the context that serves it.
    protected static final Path BUILD = TestApplicationBuild.create();

    static {
        Runtime.getRuntime().addShutdownHook(new Thread(() -> TestApplicationBuild.delete(BUILD)));
    }

    @DynamicPropertySource
    static void serveTheBuild(DynamicPropertyRegistry registry) {
        registry.add(TestApplicationBuild.STATIC_LOCATIONS, () -> BUILD.toUri().toString());
    }
}
