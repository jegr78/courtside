package org.courtside;

import org.courtside.identity.Role;
import org.courtside.identity.testfixture.IdentityTestFixture;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import javax.sql.DataSource;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.HttpCookie;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class StaticFileSessionTest extends AbstractIntegrationTest {

    private static final String USERNAME = "mary.major";
    private static final String PASSWORD = "correct-horse-battery-staple";

    private static final Path BUILD = TestApplicationBuild.create();

    private final HttpClient browser = HttpClient.newBuilder()
            .cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL))
            .connectTimeout(Duration.ofSeconds(5))
            .build();

    @LocalServerPort
    private int port;

    @Autowired
    private IdentityTestFixture identity;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private DataSource dataSource;

    @DynamicPropertySource
    static void serveTheBuild(DynamicPropertyRegistry registry) {
        registry.add(TestApplicationBuild.STATIC_LOCATIONS, () -> BUILD.toUri().toString());
    }

    @AfterAll
    static void removeTheBuild() {
        TestApplicationBuild.delete(BUILD);
    }

    @BeforeEach
    void signIn() throws Exception {
        identity.createEnabledAccount(identity.createPerson("Mary", "Major"), USERNAME,
                passwordEncoder.encode(PASSWORD), Set.of(Role.MEMBER));
        send("GET", "/api/session", null);
        HttpResponse<String> answer = send("POST", "/api/session",
                "username=" + USERNAME + "&password=" + PASSWORD);
        assertThat(answer.statusCode()).as(answer.body()).isEqualTo(200);
    }

    @Test
    void givenASignedInBrowser_whenItFetchesEveryBuiltFile_thenItsSessionIsNotWritten() throws Exception {
        // given
        long untouched = markUntouched();

        // when
        List<String> files = staticFiles();
        for (String file : files) {
            assertThat(send("GET", file, null).statusCode()).as("GET %s is served", file).isEqualTo(200);
        }

        // then
        assertThat(lastAccess())
                .as("a built file needs no session, so fetching %s must not write its row", files)
                .isEqualTo(untouched);
        send("GET", "/api/session", null);
        assertThat(lastAccess()).as("the same cookie on an API read still records the access")
                .isNotEqualTo(untouched);
    }

    @Test
    void givenTheSessionRowIsLocked_whenABuiltFileIsFetched_thenItAnswersWithoutWaitingForTheLock() throws Exception {
        // given
        settled();
        try (Connection holder = dataSource.getConnection()) {
            holder.setAutoCommit(false);
            try (PreparedStatement lock = holder.prepareStatement(
                    "SELECT 1 FROM spring_session WHERE session_id = ? FOR UPDATE")) {
                lock.setString(1, sessionId());
                assertThat(lock.executeQuery().next()).as("the browser's session row is held").isTrue();
            }

            // when
            HttpResponse<String> answer = sendWithin("/assets/probe.js", Duration.ofSeconds(2));

            // then
            assertThat(answer.statusCode())
                    .as("a font or script must not queue behind a transaction that holds the session row")
                    .isEqualTo(200);
            holder.rollback();
        }
    }

    @Test
    void givenABuiltFilePath_whenItIsWrittenTo_thenTheMainChainStillDemandsTheCsrfToken() throws Exception {
        // when
        HttpResponse<String> answer = browser.send(HttpRequest.newBuilder(URI.create(base() + "/assets/probe.js"))
                .POST(HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.ofString());

        // then
        assertThat(answer.statusCode()).isEqualTo(403);
        assertThat(answer.body()).as("only reads leave the main chain").contains("urn:courtside:error:access-denied");
    }

    private List<String> staticFiles() {
        return TestApplicationBuild.staticPaths();
    }

    // A minute back keeps the session inside its inactivity window, so only a write can change it.
    private long markUntouched() throws InterruptedException {
        settled();
        long untouched = System.currentTimeMillis() - Duration.ofMinutes(1).toMillis();
        assertThat(jdbc.sql("UPDATE spring_session SET last_access_time = :untouched WHERE session_id = :id")
                .param("untouched", untouched).param("id", sessionId()).update())
                .as("the browser's session has a row").isEqualTo(1);
        return untouched;
    }

    // Spring Session saves once more after the answer has left, so the sign-in's last write can trail it.
    private void settled() throws InterruptedException {
        long seen = lastAccess();
        for (int checks = 0; checks < 50; checks++) {
            Thread.sleep(100);
            long now = lastAccess();
            if (now == seen) {
                return;
            }
            seen = now;
        }
        throw new AssertionError("the session row kept changing after the sign-in");
    }

    private long lastAccess() {
        return jdbc.sql("SELECT last_access_time FROM spring_session WHERE session_id = :id")
                .param("id", sessionId()).query(Long.class).single();
    }

    private String sessionId() {
        String cookie = cookie("SESSION");
        return new String(Base64.getDecoder().decode(cookie), StandardCharsets.UTF_8);
    }

    private String cookie(String name) {
        return ((CookieManager) browser.cookieHandler().orElseThrow()).getCookieStore().getCookies().stream()
                .filter(candidate -> candidate.getName().equals(name))
                .map(HttpCookie::getValue)
                .findFirst()
                .orElseThrow(() -> new AssertionError("the browser holds no " + name + " cookie"));
    }

    private HttpResponse<String> send(String method, String path, String form) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(base() + path));
        if (form == null) {
            request.method(method, HttpRequest.BodyPublishers.noBody());
        } else {
            request.header("Content-Type", "application/x-www-form-urlencoded")
                    .header("X-XSRF-TOKEN", cookie("XSRF-TOKEN"))
                    .method(method, HttpRequest.BodyPublishers.ofString(form));
        }
        return browser.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> sendWithin(String path, Duration patience) {
        try {
            return browser.send(HttpRequest.newBuilder(URI.create(base() + path)).timeout(patience).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
        } catch (HttpTimeoutException exception) {
            throw new AssertionError(path + " waited longer than " + patience + " for the session row", exception);
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(exception);
        }
    }

    private String base() {
        return "http://127.0.0.1:" + port;
    }
}
