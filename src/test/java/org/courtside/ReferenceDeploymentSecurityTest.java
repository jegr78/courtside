package org.courtside;

import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.output.OutputFrame;
import org.testcontainers.containers.output.ToStringConsumer;
import org.testcontainers.containers.startupcheck.OneShotStartupCheckStrategy;
import org.testcontainers.utility.DockerImageName;
import org.testcontainers.utility.MountableFile;
import org.yaml.snakeyaml.Yaml;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

public class ReferenceDeploymentSecurityTest {

    private static final Pattern REVERSE_PROXY_BLOCK = Pattern.compile(
            "(?m)^\\treverse_proxy app:8080 \\{\\R(?<directives>(?:\\t\\t[^\\r\\n]*\\R)*)\\t}$");
    private static final Pattern UPSTREAM = Pattern.compile("(?m)^\\t*reverse_proxy [^\\r\\n]*\\{");
    private static final Pattern APPLICATION_HEADERS = Pattern.compile(
            "(?m)^\\(applicationHeaders\\) \\{\\R(?<directives>(?:\\t[^\\r\\n]*\\R)*)}$");
    private static final Pattern PRODUCTION_SITE_BLOCK = Pattern.compile(
            "(?m)^\\{\\$COURTSIDE_SITE_ADDRESS} \\{\\R(?<body>(?:.*\\R)*?)^}$");
    private static final Pattern UAT_PUBLIC_SITE_BLOCK = Pattern.compile(
            "(?m)^https://localhost:443 \\{\\R(?<body>(?:.*\\R)*?)^}$");
    private static final Pattern PRODUCTION_PLAINTEXT_SITE_BLOCK = Pattern.compile(
            "(?m)^http://:80 \\{\\R(?<body>(?:.*\\R)*?)^}$");
    private static final Pattern UAT_PLAINTEXT_SITE_BLOCK = Pattern.compile(
            "(?m)^http://:80 \\{\\R(?<body>(?:.*\\R)*?)^}$");
    private static final Pattern HEADER_BLOCK = Pattern.compile(
            "(?m)^\\theader \\{\\R(?<fields>(?:\\t\\t.*\\R)*)\\t}$");
    private static final List<String> FORWARDED_HEADERS = List.of("forwarded", "x-forwarded-for",
            "x-forwarded-host", "x-forwarded-port", "x-forwarded-prefix", "x-forwarded-proto",
            "x-forwarded-ssl");
    private static final Map<String, Boolean> APPLICATION_UPSTREAMS = Map.of(
            "app:8080", true, "host.docker.internal:8080", true, "api-ui:8080", false,
            "loxone-simulator:8080", false);
    private static final List<String> TLS_MODES = List.of("plaintext", "serve");
    private static final String CLIENT_HEADER_PLACEHOLDER = "{http.request.header.";
    private static final Pattern CADDY_IMAGE = Pattern.compile(
            "caddy(?::[\\w.-]+)?@sha256:[a-f0-9]{64}");
    private static final List<Path> RECIPE_MAIL_COMPONENTS = List.of(Path.of("deploy/compose.smtp-relay.yaml"),
            Path.of("deploy/compose.stalwart.yaml"), Path.of("deploy/compose.mailpit.yaml"));
    private static final Pattern PRODUCTION_OVERLAYS = Pattern.compile(
            "(?m)^x-courtside-production-overlays:\\R(?<entries>(?:  - compose[\\w.-]+\\.yaml\\R)+)");
    private static final String SITE_IMPORT = "import /etc/caddy/sites.d/*.caddy";
    private static final Pattern SITE_MOUNT = Pattern.compile(
            "(?m)^\\s+- \\./(?<source>Caddyfile[\\w.-]*):/etc/caddy/sites\\.d/[\\w.-]+\\.caddy:ro$");
    private static final Pattern SERVICE_BLOCK = Pattern.compile(
            "(?ms)^  [a-zA-Z0-9_-]+:\\R(?<body>.*?)(?=^  [a-zA-Z0-9_-]+:\\R|\\z)");

    private static final String GHCR_RELEASE_IMAGE =
            "image: ghcr.io/jegr78/courtside@sha256:${COURTSIDE_IMAGE_DIGEST:?set COURTSIDE_IMAGE_DIGEST in .env}";
    private static final String CUSTOM_IMAGE =
            "image: ${COURTSIDE_CUSTOM_IMAGE_REPOSITORY:?set COURTSIDE_CUSTOM_IMAGE_REPOSITORY in .env}"
                    + "@sha256:${COURTSIDE_CUSTOM_IMAGE_DIGEST:?set COURTSIDE_CUSTOM_IMAGE_DIGEST in .env}";
    private static final String UAT_LOCAL_IMAGE_ALIAS =
            "image: ${COURTSIDE_UAT_IMAGE:-courtside:uat-local}";
    private static final String PERF_LOCAL_IMAGE_ALIAS =
            "image: courtside:perf-local";
    private static final String UPGRADE_CANDIDATE_IMAGE_ALIAS =
            "image: ${COURTSIDE_UPGRADE_IMAGE}";
    private static final String RESTORE_CANDIDATE_IMAGE_ALIAS =
            "image: ${COURTSIDE_RESTORE_IMAGE}";
    private static final String SECURITY_CANDIDATE_IMAGE_ALIAS =
            "image: ${COURTSIDE_SECURITY_IMAGE:?required}";
    private static final String SECURITY_FIXTURES_IMAGE_ALIAS =
            "image: ${COURTSIDE_SECURITY_FIXTURES_IMAGE:?required}";
    private static final String UAT_BOOKING_SEED_LOCAL_IMAGE =
            "image: courtside:uat-booking-seed-local";
    private static final String INSTALLED_BOOKING_SEED_IMAGE =
            "image: ${COURTSIDE_BOOKING_SEED_IMAGE:?set COURTSIDE_BOOKING_SEED_IMAGE}";
    private static final String LOXONE_SIMULATOR_IMAGE =
            "image: ${COURTSIDE_LOXONE_SIMULATOR_IMAGE:?set COURTSIDE_LOXONE_SIMULATOR_IMAGE}";
    private static final String FIXTURE_IMAGE_BASE = "FROM ${BASE_IMAGE}";
    private static final Set<String> OWN_IMAGE_REFERENCES =
            Set.of(GHCR_RELEASE_IMAGE, CUSTOM_IMAGE, UAT_LOCAL_IMAGE_ALIAS, PERF_LOCAL_IMAGE_ALIAS,
                    UPGRADE_CANDIDATE_IMAGE_ALIAS, RESTORE_CANDIDATE_IMAGE_ALIAS,
                    SECURITY_CANDIDATE_IMAGE_ALIAS, SECURITY_FIXTURES_IMAGE_ALIAS,
                    UAT_BOOKING_SEED_LOCAL_IMAGE, INSTALLED_BOOKING_SEED_IMAGE,
                    LOXONE_SIMULATOR_IMAGE, FIXTURE_IMAGE_BASE);

    @Test
    void whenReadingImageSources_thenEveryThirdPartyImageIsPinnedByDigest() throws IOException {
        // given
        List<Path> sources;
        try (var deploymentFiles = Files.list(Path.of("deploy"));
             var images = Files.list(Path.of("."))) {
            sources = Stream.concat(
                            images.filter(path -> path.getFileName().toString().matches("Dockerfile(?:\\..+)?")),
                            deploymentFiles.filter(path ->
                                    path.getFileName().toString().matches("compose(?:\\..+)?\\.yaml")))
                    .sorted()
                    .toList();
        }

        // when / then
        assertThat(sources).as("no deployment source was read").hasSizeGreaterThan(1);
        for (Path source : sources) {
            Files.readAllLines(source).stream()
                    .map(String::strip)
                    .filter(line -> line.startsWith("FROM ") || line.startsWith("image:"))
                    .filter(line -> !OWN_IMAGE_REFERENCES.contains(line))
                    .forEach(line -> assertThat(line)
                            .as("%s pins its image by digest", source)
                            .contains("@sha256:"));
        }
    }

    @Test
    void whenReadingProductionCompose_thenOfficialAndCustomImageSourcesAreExplicit() throws IOException {
        // given
        List<String> ownImageLines = new ArrayList<>();
        for (Path source : productionComposeSources()) {
            Files.readAllLines(source).stream()
                    .map(String::strip)
                    .filter(OWN_IMAGE_REFERENCES::contains)
                    .forEach(ownImageLines::add);
        }

        // when / then
        assertThat(ownImageLines).contains(GHCR_RELEASE_IMAGE, CUSTOM_IMAGE);
    }

    @Test
    void whenReadingTheContainerEntrypoint_thenUnsupportedUnsafeAccessIsDenied() throws IOException {
        // when
        String dockerfile = Files.readString(Path.of("Dockerfile"));

        // then
        assertThat(dockerfile)
                .contains("--sun-misc-unsafe-memory-access=deny")
                .doesNotContain("--sun-misc-unsafe-memory-access=allow");
    }

    @Test
    void whenReadingTheImageBuild_thenPublishedDistributionSecurityUpdatesAreApplied() throws IOException {
        // when
        String dockerfile = Files.readString(Path.of("Dockerfile"));

        // then
        assertThat(dockerfile)
                .as("the image upgrades the base distribution's packages after refreshing the index")
                .containsPattern("(?s)apt-get update\\s*\\\\\\s*&& apt-get upgrade -y --no-install-recommends\\b"
                        + ".*rm -rf /var/lib/apt/lists/\\*");
    }

    @Test
    void givenTheProductionImage_whenReadingItsCopyBoundary_thenSourceControlMetadataCannotEnterIt()
            throws IOException {
        // when
        List<String> copiedPaths = Files.readString(Path.of("Dockerfile")).lines()
                .map(String::strip)
                .filter(line -> line.startsWith("COPY "))
                .toList();

        // then
        assertThat(copiedPaths).containsExactly(
                "COPY ${LAYERS}/dependencies/ ./",
                "COPY ${LAYERS}/spring-boot-loader/ ./",
                "COPY ${LAYERS}/snapshot-dependencies/ ./",
                "COPY ${LAYERS}/application/ ./",
                "COPY LICENSE NOTICE ./");
    }

    @Test
    void givenTheProductionDeployment_whenReadingServiceCredentials_thenNoneHasALiteralDefault()
            throws IOException {
        // given
        Pattern credential = Pattern.compile(
                "^\\s+[A-Z0-9_]*(?:PASSWORD|PASS|PWD|TOKEN|AUTHORIZATION|SECRET|API_KEY|CREDENTIAL):"
                        + "\\s+(?<value>\\S.*)$");

        // when
        List<String> values = new ArrayList<>();
        for (Path source : productionComposeSources()) {
            Files.readString(source).lines()
                    .map(credential::matcher)
                    .filter(Matcher::matches)
                    .map(matcher -> matcher.group("value"))
                    .filter(value -> !value.equals("!reset null"))
                    .forEach(values::add);
        }

        // then
        assertThat(values).as("the mail components carry credentials too")
                .anyMatch(value -> value.startsWith("${COURTSIDE_MAIL_PASSWORD:?"));
        assertThat(values).isNotEmpty().allSatisfy(value -> assertThat(value)
                .matches("^\\$\\{[A-Z0-9_]+(?::[-?][^}]*)?}$")
                .doesNotMatch(".*:-[^}]+}.*"));
    }

    @Test
    void givenTheProductionStartup_whenReadingItsCommands_thenNoDebugModeCanBeEnabled()
            throws IOException {
        // when
        StringBuilder sources = new StringBuilder(Files.readString(Path.of("Dockerfile")));
        for (Path source : productionComposeSources()) {
            sources.append('\n').append(Files.readString(source));
        }
        sources.append('\n').append(Files.readString(Path.of("deploy/Caddyfile")))
                .append('\n').append(Files.readString(Path.of("deploy/Caddyfile.stalwart")));
        String startup = sources.toString();

        // then
        assertThat(startup)
                .doesNotContain("-agentlib:jdwp", "-agentpath:", "-Xdebug", "-Xrunjdwp", "--debug",
                        "JAVA_TOOL_OPTIONS", "JDK_JAVA_OPTIONS", "SPRING_PROFILES_ACTIVE",
                        "spring.profiles.active");
        assertThat(startup.lines().map(String::strip).toList()).doesNotContain("debug");
        assertThat(startup).doesNotContainPattern("(?m)^\\s*(?:ENV\\s+)?(?:DEBUG|debug)[:=]");
    }

    @Test
    void whenReadingProductionComponents_thenOnlyCaddyPublishesAWebPort() throws IOException {
        // when
        String compose = Files.readString(Path.of("deploy/compose.yaml"));
        String publicCaddy = Files.readString(Path.of("deploy/compose.caddy-public.yaml"));
        String forwardedCaddy = Files.readString(Path.of("deploy/compose.caddy-forwarded.yaml"));

        // then
        assertThat(compose)
                .contains("127.0.0.1:${COURTSIDE_OPERATIONAL_LOG_PORT:-1514}:"
                        + "${COURTSIDE_OPERATIONAL_LOG_PORT:-1514}/udp")
                .doesNotContain("COURTSIDE_PORT:-8080", "/tcp");
        assertThat(publicCaddy).contains("80:80", "443:443");
        assertThat(forwardedCaddy)
                .contains("127.0.0.1:${COURTSIDE_PORT:-8080}:8080")
                .doesNotContain("80:80", "443:443");
    }

    @Test
    void whenAComposeFileRunsTheApplication_thenItConfiguresTheMailItCannotStartWithout()
            throws IOException {
        // given
        List<Path> sources;
        try (var deploymentFiles = Files.list(Path.of("deploy"))) {
            sources = deploymentFiles
                    .filter(path -> path.getFileName().toString().matches("compose(?:\\..+)?\\.yaml"))
                    .sorted()
                    .toList();
        }

        // when / then
        for (Path source : sources) {
            String compose = Files.readString(source);
            if (serviceBodies(compose).stream().noneMatch(ReferenceDeploymentSecurityTest::runsApplication)) {
                continue;
            }
            List<Path> mailSources = source.equals(Path.of("deploy/compose.yaml")) ? RECIPE_MAIL_COMPONENTS : List.of(source);
            for (Path mailSource : mailSources) {
                assertThat(Files.readString(mailSource))
                        .as("%s configures the mail for the application %s runs", mailSource, source)
                        .contains("COURTSIDE_MAIL_RELAY_HOST")
                        .contains("COURTSIDE_MAIL_FROM")
                        .contains("COURTSIDE_MAIL_REPLY_TO");
            }
        }
    }

    private static boolean runsApplication(String service) {
        return OWN_IMAGE_REFERENCES.stream().anyMatch(service::contains)
                && service.contains("environment:")
                && !service.contains("UatBookingSeedApplication")
                && !service.contains("command: [\"--courtside-database-");
    }

    private static List<String> serviceBodies(String compose) {
        return SERVICE_BLOCK.matcher(compose).results()
                .map(match -> match.group("body"))
                .toList();
    }

    @Test
    void whenReadingCaddyfile_thenForwardedHeadersAreReplacedAtEveryUpstream() throws IOException {
        // when
        String caddyfile = Files.readString(Path.of("deploy/Caddyfile"));
        Matcher headers = APPLICATION_HEADERS.matcher(caddyfile);

        // then
        assertThat(headers.find()).isTrue();
        assertThat(upstreamBodies(caddyfile)).isNotEmpty().allSatisfy(body -> {
            assertThat(body.lines().map(String::strip)
                    .filter("import applicationHeaders"::equals).count()).isEqualTo(1);
            assertThat(body.lines().map(String::strip))
                    .noneMatch(directive -> directive.startsWith("header_up"));
        });
        assertThat(headers.group("directives").lines().map(String::strip).toList()).containsExactly(
                "header_up -Forwarded",
                "header_up -X-Forwarded-Prefix",
                "header_up -X-Forwarded-Ssl",
                "header_up X-Forwarded-For {client_ip}",
                "# Caddy calls this redundant for an untrusted client, but a trusted proxy may supply the header;",
                "# assert the accepted host explicitly so that trust in its client address does not extend to it.",
                "header_up X-Forwarded-Host {host}",
                "header_up X-Forwarded-Port 443",
                "header_up X-Forwarded-Proto https");
    }

    @Test
    void whenReadingCaddyfile_thenOnlyAnExplicitTrustedProxyCanSupplyTheClientAddress()
            throws IOException {
        // when
        String caddyfile = Files.readString(Path.of("deploy/Caddyfile"));
        String common = Files.readString(Path.of("deploy/compose.caddy.yaml"));
        String forwarded = Files.readString(Path.of("deploy/compose.caddy-forwarded.yaml"));

        // then
        assertThat(caddyfile)
                .contains("trusted_proxies static {$COURTSIDE_TRUSTED_PROXIES:127.0.0.1/32 ::1/128}")
                .contains("client_ip_headers X-Forwarded-For")
                .contains("trusted_proxies_strict");
        assertThat(common)
                .contains("COURTSIDE_TRUSTED_PROXIES: 127.0.0.1/32 ::1/128")
                .doesNotContain("${COURTSIDE_TRUSTED_PROXIES");
        assertThat(forwarded).contains("COURTSIDE_TRUSTED_PROXIES: private_ranges");
        assertThat(forwarded).contains("COURTSIDE_INGRESS_MODE: forwardedIngress");
        assertThat(caddyfile)
                .contains("@notForwardedHttps not header X-Forwarded-Proto https")
                .contains("respond @notForwardedHttps \"Secure outer ingress is required.\" 400");
    }

    @Test
    void whenReadingProductionResponseBoundaries_thenServerImplementationsStayUnadvertised()
            throws IOException {
        // given
        String caddyfile = Files.readString(Path.of("deploy/Caddyfile"));
        String compose = Files.readString(Path.of("deploy/compose.caddy.yaml"));
        List<String> productionSites = PRODUCTION_SITE_BLOCK.matcher(caddyfile).results()
                .map(match -> match.group("body"))
                .toList();

        // when / then
        assertThat(compose).containsPattern(
                "image: caddy:[\\w.-]+-alpine@sha256:[a-f0-9]{64}");
        assertThat(productionSites).singleElement().satisfies(site -> {
            List<List<String>> headerBlocks = HEADER_BLOCK.matcher(site).results()
                    .map(match -> match.group("fields").lines().map(String::strip).toList())
                    .toList();
            assertThat(headerBlocks).singleElement().satisfies(headers -> assertThat(headers)
                    .contains("-Server", "-Via"));
        });
        assertReviewedResponseDirectives();
    }

    public static void assertReviewedResponseDirectives() throws IOException {
        String caddyfile = Files.readString(Path.of("deploy/Caddyfile"));
        String mailSites = Files.readString(Path.of("deploy/Caddyfile.stalwart"));
        assertThat(reviewedResponseDirectives(caddyfile, mailSites)).containsExactlyEntriesOf(Map.of(
                "plaintext", List.of("reverse_proxy app:8080 {", "import applicationHeaders"),
                "serve", List.of("reverse_proxy https://app:8080 {", "import applicationHeaders",
                        "transport http {",
                        "tls_trust_pool file /etc/courtside/tls/app-authority/authority.pem"),
                "public-ingress", List.of("import {$COURTSIDE_APP_TLS_MODE:plaintext}"),
                "forwarded-ingress", List.of("@notForwardedHttps not header X-Forwarded-Proto https",
                        "respond @notForwardedHttps \"Secure outer ingress is required.\" 400",
                        "import {$COURTSIDE_APP_TLS_MODE:plaintext}"),
                "production", List.of("encode zstd gzip", "request_body {", "max_size 2MB", "header {",
                        "+Content-Security-Policy \"base-uri 'none'; frame-ancestors 'none'\"",
                        "Strict-Transport-Security \"max-age=31536000; includeSubDomains\"",
                        "X-Content-Type-Options nosniff", "X-Frame-Options DENY",
                        "Referrer-Policy strict-origin-when-cross-origin",
                        "Permissions-Policy \"geolocation=(), camera=(), microphone=()\"",
                        "-Server", "-Via", "handle_errors {", "header {", "Cache-Control \"no-store\"",
                        "Content-Security-Policy \"base-uri 'none'; frame-ancestors 'none'\"",
                        "Strict-Transport-Security \"max-age=31536000; includeSubDomains\"",
                        "X-Content-Type-Options nosniff", "X-Frame-Options DENY",
                        "Referrer-Policy strict-origin-when-cross-origin",
                        "Permissions-Policy \"geolocation=(), camera=(), microphone=()\"",
                        "-Server", "-Via",
                        "respond \"Request could not be completed.\" {http.error.status_code}",
                        "@unknownMethod {", "method QUERY", "path /api/*", "method @unknownMethod TRACE",
                        "import {$COURTSIDE_INGRESS_MODE:publicIngress}"),
                "plaintext-site", List.of("@browserNavigation {", "host {$COURTSIDE_DOMAIN}", "method GET HEAD",
                        "path / /courts /login /initial-password /account-recovery /register /registration/verify /my-bookings /my-messages /my-dependants /payment/paypal/return /payment/paypal/cancel /account /account/security /admin /admin/* /index.html /assets/* /font-licenses.txt /icon.svg /manifest.webmanifest /sw.js /workbox-*.js",
                        "handle @browserNavigation {", "header {", "Cache-Control \"no-store\"",
                        "Content-Security-Policy \"base-uri 'none'; frame-ancestors 'none'\"", "-Server", "-Via",
                        "redir https://{$COURTSIDE_DOMAIN}{uri} permanent", "handle {", "header {",
                        "Cache-Control \"no-store\"", "Content-Security-Policy \"base-uri 'none'; frame-ancestors 'none'\"",
                        "-Location", "-Server", "-Set-Cookie", "-Via",
                        "respond \"Plain HTTP is not accepted.\" 400"),
                "mail-plaintext-site", List.of("header {", "Cache-Control \"no-store\"",
                        "Content-Security-Policy \"base-uri 'none'; frame-ancestors 'none'\"", "-Location", "-Server", "-Via",
                        "respond 404"),
                "mail-site", List.of("header {", "Content-Security-Policy \"base-uri 'none'; frame-ancestors 'none'\"",
                        "-Server", "-Via", "respond 404")));
    }

    @Test
    void whenReadingCaddyProductionDirectives_thenNestedAndSiblingBranchesCannotHide() {
        assertThat(caddyDirectives("""
                header {
                    -Server
                }
                handle_path /debug/* {
                    file_server
                }
                import plaintext
                """))
                .containsExactly("header {", "-Server", "handle_path /debug/* {", "file_server",
                        "import plaintext");
    }

    private static Map<String, List<String>> reviewedResponseDirectives(String caddyfile, String mailSites) {
        return Map.of(
                "plaintext", caddyDirectives(caddyBlockBody(caddyfile, "(plaintext) {")),
                "serve", caddyDirectives(caddyBlockBody(caddyfile, "(serve) {")),
                "public-ingress", caddyDirectives(caddyBlockBody(caddyfile, "(publicIngress) {")),
                "forwarded-ingress", caddyDirectives(caddyBlockBody(caddyfile, "(forwardedIngress) {")),
                "production", caddyDirectives(caddyBlockBody(caddyfile, "{$COURTSIDE_SITE_ADDRESS} {")),
                "plaintext-site", caddyDirectives(caddyBlockBody(caddyfile, "http://:80 {")),
                "mail-plaintext-site", caddyDirectives(caddyBlockBody(mailSites, "http://{$COURTSIDE_MAIL_HOSTNAME} {")),
                "mail-site", caddyDirectives(caddyBlockBody(mailSites, "{$COURTSIDE_MAIL_HOSTNAME} {")));
    }

    private static String caddyBlockBody(String caddyfile, String marker) {
        List<String> body = new ArrayList<>();
        int depth = 0;
        boolean found = false;
        for (String line : caddyfile.lines().toList()) {
            if (!found) {
                if (!line.strip().equals(marker)) {
                    continue;
                }
                found = true;
            } else if (depth > 0) {
                body.add(line);
            }
            for (char character : caddyStructure(line)) {
                depth += character == '{' ? 1 : character == '}' ? -1 : 0;
            }
            if (found && depth == 0) {
                if (!body.isEmpty()) {
                    body.remove(body.size() - 1);
                }
                return String.join("\n", body);
            }
        }
        throw new IllegalArgumentException("Missing or unclosed Caddy block: " + marker);
    }

    private static List<String> caddyDirectives(String blockBody) {
        List<String> directives = new ArrayList<>();
        int depth = 0;
        for (String line : blockBody.lines().toList()) {
            char[] structure = caddyStructure(line);
            String visible = new String(structure).strip();
            if (!visible.isBlank() && !visible.matches("}+") && !line.strip().equals("}")) {
                directives.add(line.strip());
            }
            for (char character : structure) {
                depth += character == '{' ? 1 : character == '}' ? -1 : 0;
            }
            assertThat(depth).as("Caddy directive depth after %s", line).isGreaterThanOrEqualTo(0);
        }
        assertThat(depth).as("final Caddy directive depth").isZero();
        return directives;
    }

    @Test
    @SuppressWarnings("unchecked")
    void whenReadingReferenceDeployment_thenEveryApplicationAndListenerIsInventoried()
            throws IOException {
        // given
        JsonNode inventory = new ObjectMapper().readTree(
                Files.readString(Path.of("security/production-architecture.json")));
        Set<String> services = new LinkedHashSet<>();
        Map<String, List<String>> published = new LinkedHashMap<>();
        for (JsonNode composeFile : inventory.path("sources").path("composeFiles")) {
            String source = Files.readString(Path.of(composeFile.asString()))
                    .replace("!reset null", "null").replace("!reset {}", "{}").replace("!override", "");
            Map<String, Object> compose = new Yaml().load(source);
            Map<String, Map<String, Object>> sourceServices =
                    (Map<String, Map<String, Object>>) compose.get("services");
            services.addAll(sourceServices.keySet());
            sourceServices.forEach((service, definition) -> {
                if (definition != null && definition.containsKey("ports")) {
                    published.computeIfAbsent(service, ignored -> new ArrayList<>())
                            .addAll((List<String>) definition.get("ports"));
                }
            });
        }

        // when / then
        List<String> inventoriedServices = inventory.path("components").values().stream()
                .filter(component -> "compose".equals(component.path("source").asString()))
                .map(component -> component.path("id").asString()).toList();
        assertThat(inventoriedServices).containsExactlyInAnyOrderElementsOf(services);
        Map<String, List<String>> inventoriedListeners = new LinkedHashMap<>();
        inventory.path("publishedListeners").values().forEach(listener -> inventoriedListeners
                .computeIfAbsent(listener.path("service").asString(), ignored -> new ArrayList<>())
                .add(listener.path("published").asString()));
        assertThat(inventoriedListeners).containsExactlyInAnyOrderEntriesOf(published);
        assertThat(productionCaddyTopLevelBlocks(inventory)).containsExactly(
                        "(applicationHeaders)", "(plaintext)", "(serve)", "(publicIngress)",
                        "(forwardedIngress)", "http://:80",
                        "{$COURTSIDE_SITE_ADDRESS}", "http://{$COURTSIDE_MAIL_HOSTNAME}",
                        "{$COURTSIDE_MAIL_HOSTNAME}");
    }

    private static List<Path> productionComposeSources() throws IOException {
        Matcher manifest = PRODUCTION_OVERLAYS.matcher(Files.readString(Path.of("deploy/compose.yaml")));
        assertThat(manifest.find()).as("compose.yaml declares its production components").isTrue();
        List<Path> sources = new ArrayList<>(List.of(Path.of("deploy/compose.yaml")));
        manifest.group("entries").lines().map(line -> Path.of("deploy", line.strip().substring(2)))
                .forEach(sources::add);
        return sources;
    }

    private static List<String> productionCaddyTopLevelBlocks(JsonNode inventory) throws IOException {
        String caddyfile = Files.readString(Path.of("deploy/Caddyfile"));
        assertThat(caddyfile.lines().filter(line -> line.strip().startsWith("import ")
                        && !line.startsWith("\t")).toList())
                .as("the production proxy imports site blocks only from the directory its components mount into")
                .containsExactly(SITE_IMPORT);
        List<String> blocks = new ArrayList<>(topLevelCaddyBlocks(caddyfile.replace(SITE_IMPORT, "")));
        for (JsonNode composeFile : inventory.path("sources").path("composeFiles")) {
            String compose = Files.readString(Path.of(composeFile.asString()));
            assertThat(compose.lines().filter(line -> line.contains("/etc/caddy/sites.d")).toList())
                    .as("%s mounts proxy sites only as single read-only files this inventory can read",
                            composeFile.asString())
                    .allMatch(line -> SITE_MOUNT.matcher(line).matches());
            Matcher mount = SITE_MOUNT.matcher(compose);
            while (mount.find()) {
                blocks.addAll(topLevelCaddyBlocks(Files.readString(Path.of("deploy", mount.group("source")))));
            }
        }
        return blocks;
    }

    @Test
    void whenEveryDeploymentIsAdapted_thenEveryApplicationUpstreamAssertsItsOwnForwardedHeaders()
            throws IOException {
        // given
        List<AdaptedUpstream> upstreams = adaptedUpstreams();

        // when / then
        assertThat(upstreams).hasSizeGreaterThan(6).allSatisfy(upstream -> {
            if (!isApplicationUpstream(upstream)) {
                return;
            }
            Set<String> contradicted = new LinkedHashSet<>(upstream.asserted().keySet());
            contradicted.retainAll(upstream.deleted());
            assertThat(contradicted).as("%s both asserts and deletes a header, so Caddy's own "
                    + "operation order decides which wins", upstream.origin()).isEmpty();
            Set<String> handled = new LinkedHashSet<>(upstream.deleted());
            handled.addAll(upstream.asserted().keySet());
            assertThat(handled).as("%s forwards a client value to the application", upstream.origin())
                    .containsAll(FORWARDED_HEADERS);
            assertThat(upstream.asserted()).allSatisfy((name, value) ->
                    assertThat(value).as("%s asserts %s from what the client sent",
                            upstream.origin(), name).doesNotContain(CLIENT_HEADER_PLACEHOLDER));
        });
    }

    @Test
    void givenAFixedProviderBridge_whenClassifyingUpstreams_thenOnlyItsReviewedDestinationIsNonApplication() {
        // given
        var bridge = new AdaptedUpstream("Caddyfile.security-password-breach@plaintext",
                "api.pwnedpasswords.com:443", Map.of(), Set.of());

        // when / then
        assertThat(isApplicationUpstream(bridge)).isFalse();
        assertThatThrownBy(() -> isApplicationUpstream(new AdaptedUpstream(
                "Caddyfile.dev@plaintext", bridge.dial(), Map.of(), Set.of())))
                .isInstanceOf(AssertionError.class);
        for (String dial : List.of("evil.example:443", "app:8080")) {
            assertThatThrownBy(() -> isApplicationUpstream(new AdaptedUpstream(
                    bridge.origin(), dial, Map.of(), Set.of())))
                    .isInstanceOf(AssertionError.class);
        }
    }

    private static boolean isApplicationUpstream(AdaptedUpstream upstream) {
        if (TLS_MODES.stream().anyMatch(mode -> upstream.origin()
                .equals("Caddyfile.security-password-breach@" + mode))) {
            assertThat(upstream.dial()).as("%s is a fixed external provider bridge", upstream.origin())
                    .isEqualTo("api.pwnedpasswords.com:443");
            return false;
        }
        assertThat(APPLICATION_UPSTREAMS).as("%s dials the uninventoried %s",
                upstream.origin(), upstream.dial()).containsKey(upstream.dial());
        return Boolean.TRUE.equals(APPLICATION_UPSTREAMS.get(upstream.dial()));
    }

    private record AdaptedUpstream(String origin, String dial, Map<String, String> asserted,
                                   Set<String> deleted) {}

    private static List<AdaptedUpstream> adaptedUpstreams() throws IOException {
        List<AdaptedUpstream> upstreams = new ArrayList<>();
        for (Path caddyfile : deploymentCaddyfiles()) {
            for (String mode : TLS_MODES) {
                readUpstreams(caddyfile.getFileName() + "@" + mode,
                        adapted(caddyfile, mode), upstreams);
            }
        }
        return upstreams;
    }

    private static void readUpstreams(String origin, JsonNode node, List<AdaptedUpstream> upstreams) {
        if (node.isArray()) {
            node.values().forEach(element -> readUpstreams(origin, element, upstreams));
            return;
        }
        if (!node.isObject()) {
            return;
        }
        if ("reverse_proxy".equals(node.path("handler").asString(""))) {
            JsonNode request = node.path("headers").path("request");
            Map<String, String> asserted = new LinkedHashMap<>();
            request.path("set").properties().forEach(field -> asserted.put(
                    field.getKey().toLowerCase(Locale.ROOT), field.getValue().toString()));
            Set<String> deleted = new LinkedHashSet<>();
            request.path("delete").values()
                    .forEach(name -> deleted.add(name.asString("").toLowerCase(Locale.ROOT)));
            node.path("upstreams").values().forEach(entry -> upstreams.add(new AdaptedUpstream(
                    origin, entry.path("dial").asString(""), asserted, deleted)));
        }
        node.values().forEach(child -> readUpstreams(origin, child, upstreams));
    }

    // Caddy applies its own header operations in an order the file does not show, and it rewrites
    // every shorthand the Caddyfile allows, so the adapted configuration is what this reads.
    private static JsonNode adapted(Path caddyfile, String tlsMode) throws IOException {
        ToStringConsumer configuration = new ToStringConsumer();
        try (GenericContainer<?> adapter = new GenericContainer<>(DockerImageName.parse(deployedCaddy()))
                .withCopyToContainer(MountableFile.forHostPath(caddyfile), "/etc/caddy/Caddyfile")
                .withEnv("COURTSIDE_DOMAIN", "https://club.example")
                .withEnv("COURTSIDE_SITE_ADDRESS", "club.example")
                .withEnv("COURTSIDE_MAIL_HOSTNAME", "mail.club.example")
                .withEnv("COURTSIDE_APP_TLS_MODE", tlsMode)
                .withCommand("caddy", "adapt", "--config", "/etc/caddy/Caddyfile")
                .withStartupCheckStrategy(new OneShotStartupCheckStrategy())
                .withLogConsumer(frame -> {
                    if (frame.getType() == OutputFrame.OutputType.STDOUT) {
                        configuration.accept(frame);
                    }
                })) {
            adapter.start();
        }
        String json = configuration.toUtf8String();
        assertThat(json).as("Caddy adapts %s under %s", caddyfile, tlsMode).startsWith("{");
        return new ObjectMapper().readTree(json);
    }

    private static String deployedCaddy() throws IOException {
        Matcher image = CADDY_IMAGE.matcher(Files.readString(Path.of("deploy", "compose.caddy.yaml")));
        assertThat(image.find()).as("the deployment pins a Caddy image").isTrue();
        return image.group();
    }

    private static List<Path> deploymentCaddyfiles() throws IOException {
        try (Stream<Path> deployment = Files.walk(Path.of("deploy"))) {
            return deployment.filter(Files::isRegularFile)
                    .filter(path -> path.getFileName().toString().startsWith("Caddyfile"))
                    .sorted().toList();
        }
    }

    @Test
    void whenReadingCaddyTopLevelBlocks_thenLayoutAndCommentsCannotHideAnApplication() {
        assertThat(topLevelCaddyBlocks("""
                {
                    admin off
                }
                (applicationHeaders) {
                    header_up X-Forwarded-For {remote_host}
                }
                    extra.example { # additional site
                    respond 200
                }
                """)).containsExactly("(applicationHeaders)", "extra.example");
        assertThatThrownBy(() -> topLevelCaddyBlocks("import extra.caddy"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Uninventoried top-level Caddy syntax");
    }

    private static List<String> topLevelCaddyBlocks(String caddyfile) {
        List<String> blocks = new ArrayList<>();
        int depth = 0;
        for (String line : caddyfile.lines().toList()) {
            char[] structure = caddyStructure(line);
            int startingDepth = depth;
            boolean containsStructuralBrace = false;
            for (int index = 0; index < structure.length; index++) {
                if (structure[index] == '{') {
                    containsStructuralBrace = true;
                    if (depth == 0) {
                        String name = line.substring(0, index).strip();
                        if (!name.isEmpty()) {
                            blocks.add(name);
                        }
                    }
                    depth++;
                } else if (structure[index] == '}') {
                    containsStructuralBrace = true;
                    depth--;
                }
            }
            assertThat(depth).as("Caddy block depth after %s", line).isGreaterThanOrEqualTo(0);
            if (startingDepth == 0 && !containsStructuralBrace
                    && !new String(structure).isBlank()) {
                throw new IllegalArgumentException("Uninventoried top-level Caddy syntax: " + line.strip());
            }
        }
        assertThat(depth).as("final Caddy block depth").isZero();
        return blocks;
    }

    private static char[] caddyStructure(String line) {
        char[] structure = line.toCharArray();
        boolean quoted = false;
        boolean escaped = false;
        for (int index = 0; index < structure.length; index++) {
            char current = structure[index];
            if (!quoted && current == '#') {
                Arrays.fill(structure, index, structure.length, ' ');
                break;
            }
            if (current == '"' && !escaped) {
                quoted = !quoted;
                structure[index] = ' ';
            } else if (quoted) {
                structure[index] = ' ';
            }
            escaped = current == '\\' && !escaped;
            if (current != '\\') {
                escaped = false;
            }
        }
        for (int start = 0; start < structure.length; start++) {
            if (structure[start] != '{' || start + 1 >= structure.length
                    || !(structure[start + 1] == '$' || Character.isLetter(structure[start + 1]))) {
                continue;
            }
            int end = start + 2;
            while (end < structure.length && structure[end] != '}' && !Character.isWhitespace(structure[end])) {
                end++;
            }
            if (end < structure.length && structure[end] == '}') {
                structure[start] = ' ';
                structure[end] = ' ';
                start = end;
            }
        }
        return structure;
    }

    // An upstream that imported the snippet and then added a header_up of its own would put the
    // client's value back, and an equal number of imports and upstreams would not notice.
    private static List<String> upstreamBodies(String caddyfile) {
        List<String> bodies = new ArrayList<>();
        Matcher upstream = UPSTREAM.matcher(caddyfile);
        while (upstream.find()) {
            int depth = 0;
            for (int cursor = upstream.end() - 1; cursor < caddyfile.length(); cursor++) {
                char character = caddyfile.charAt(cursor);
                depth += character == '{' ? 1 : character == '}' ? -1 : 0;
                if (depth == 0) {
                    bodies.add(caddyfile.substring(upstream.end(), cursor));
                    break;
                }
            }
        }
        return bodies;
    }

    @Test
    void whenReadingSecurityCaddyfile_thenProductionProxyTrustBoundaryIsPreserved() throws IOException {
        // given
        String production = Files.readString(Path.of("deploy/Caddyfile"));
        String security = Files.readString(Path.of("deploy/Caddyfile.security"));
        Matcher productionProxy = REVERSE_PROXY_BLOCK.matcher(production);
        Matcher securityProxy = REVERSE_PROXY_BLOCK.matcher(security);

        // when / then
        assertThat(productionProxy.find()).isTrue();
        assertThat(securityProxy.find()).isTrue();
        assertThat(securityProxy.group("directives").lines().map(String::strip).toList())
                .containsExactly("header_up Host localhost",
                        "header_up -Forwarded",
                        "header_up -X-Forwarded-Port",
                        "header_up -X-Forwarded-Prefix",
                        "header_up -X-Forwarded-Ssl",
                        "header_up X-Forwarded-For {remote_host}",
                        "header_up X-Forwarded-Host localhost",
                        "header_up X-Forwarded-Proto {scheme}");
        assertThat(security)
                .contains("X-Content-Type-Options nosniff", "X-Frame-Options DENY",
                        "Referrer-Policy strict-origin-when-cross-origin",
                        "Permissions-Policy \"geolocation=(), camera=(), microphone=()\"")
                .doesNotContain("Strict-Transport-Security");
    }

    @Test
    void whenReadingCaddyfile_thenRequestBodiesHaveABoundedSize() throws IOException {
        // when
        String caddyfile = Files.readString(Path.of("deploy/Caddyfile"));
        String uatCaddyfile = Files.readString(Path.of("deploy/Caddyfile.uat"));

        // then
        assertThat(caddyfile).contains("request_body {\n\t\tmax_size 2MB\n\t}");
        assertThat(uatCaddyfile.lines().filter(line -> line.strip().equals("max_size 2MB")).count())
                .isEqualTo(2);
    }

    @Test
    void givenTheApiHasNoTraceOperation_whenReadingProxiedDeployments_thenUnknownMethodsUseTheDisabledTraceMethod()
            throws IOException {
        // given
        String api = Files.readString(Path.of("src/main/resources/api/openapi.yaml"));

        // when / then
        assertThat(api).doesNotContain("    trace:");
        for (String name : List.of(
                "Caddyfile", "Caddyfile.dev", "Caddyfile.perf", "Caddyfile.security", "Caddyfile.uat")) {
            assertThat(Files.readString(Path.of("deploy", name)))
                    .as(name)
                    .contains("@unknownMethod {", "method QUERY", "path /api/*", "method @unknownMethod TRACE");
        }
    }

    @Test
    void whenReadingCaddyfile_thenTheApplicationContentSecurityPolicyIsNotReplaced() throws IOException {
        // when
        String caddyfile = Files.readString(Path.of("deploy/Caddyfile"));

        // then
        assertThat(caddyfile)
                .contains("+Content-Security-Policy \"base-uri 'none'; frame-ancestors 'none'\"")
                .doesNotContain("Content-Security-Policy \"default-src");
    }

    @Test
    void givenProductionTraffic_whenReadingEdgeHeaders_thenBrowserPoliciesAreGlobalAndExact()
            throws IOException {
        // given
        String caddyfile = Files.readString(Path.of("deploy/Caddyfile"));

        // when
        List<String> headers = headerDirectives(caddyfile, PRODUCTION_SITE_BLOCK);

        // then
        assertThat(headers).contains(
                "Strict-Transport-Security \"max-age=31536000; includeSubDomains\"",
                "X-Content-Type-Options nosniff",
                "Referrer-Policy strict-origin-when-cross-origin");
    }

    @Test
    void whenReadingPublicPlaintextListeners_thenOnlyKnownSafeNavigationsRedirect() throws IOException {
        // given
        String production = Files.readString(Path.of("deploy/Caddyfile"));
        String uat = Files.readString(Path.of("deploy/Caddyfile.uat"));

        // when / then
        for (var source : List.of(
                new PlaintextSource(production, PRODUCTION_PLAINTEXT_SITE_BLOCK,
                        "https://{$COURTSIDE_DOMAIN}{uri}"),
                new PlaintextSource(uat, UAT_PLAINTEXT_SITE_BLOCK,
                        "https://localhost:{$COURTSIDE_UAT_HTTPS_PORT:8443}{uri}"))) {
            Matcher site = source.pattern().matcher(source.caddyfile());
            assertThat(site.find()).isTrue();
            assertThat(site.group("body"))
                    .contains("method GET HEAD", "path / /courts /login", source.redirectTarget(),
                            "respond \"Plain HTTP is not accepted.\" 400",
                            "Content-Security-Policy \"base-uri 'none'; frame-ancestors 'none'\"",
                            "-Location", "-Set-Cookie", "-Server", "-Via")
                    .doesNotContain("reverse_proxy", "{host}", "header Accept", "header User-Agent",
                            "header Sec-Fetch");
            assertThat(source.caddyfile())
                    .startsWith("{\n\tauto_https disable_redirects\n")
                    .doesNotContain("auto_https off", "auto_https disable_certs");
        }
        assertThat(production).contains(SITE_IMPORT).doesNotContain("COURTSIDE_MAIL_HOSTNAME");
        assertThat(Files.readString(Path.of("deploy/Caddyfile.stalwart")))
                .contains("http://{$COURTSIDE_MAIL_HOSTNAME} {")
                .contains("\n{$COURTSIDE_MAIL_HOSTNAME} {");
    }

    @Test
    void givenTheProductionHostname_whenReadingCaddyfile_thenPublicCertificateAutomationRemainsEnabled()
            throws IOException {
        // when
        String caddyfile = Files.readString(Path.of("deploy/Caddyfile"));
        String publicMode = Files.readString(Path.of("deploy/compose.caddy-public.yaml"));

        // then
        assertThat(caddyfile)
                .contains("{$COURTSIDE_SITE_ADDRESS} {")
                .doesNotContain("tls internal", "tls self_signed", "issuer internal", "local_certs",
                        "auto_https off", "auto_https disable_certs");
        assertThat(publicMode)
                .contains("COURTSIDE_SITE_ADDRESS: ${COURTSIDE_DOMAIN:?set COURTSIDE_DOMAIN in .env}")
                .contains("80:80", "443:443");
    }

    private record PlaintextSource(String caddyfile, Pattern pattern, String redirectTarget) {
    }

    @Test
    void whenReadingSecurityHeaderDocumentation_thenApplicationAndProxyResponsibilitiesStayDistinct()
            throws IOException {
        // given
        String deploymentGuide = normalized(Files.readString(Path.of("deploy/README.md"))
                + Files.readString(Path.of("deploy/guides/operations.md")));
        String design = normalized(Files.readString(Path.of("docs/design.md")));

        // when / then
        for (String document : List.of(deploymentGuide, design)) {
            assertThat(document)
                    .contains("application sets `Content-Security-Policy`, "
                            + "`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and "
                            + "`Referrer-Policy: strict-origin-when-cross-origin` on its own responses")
                    .contains("Spring Security also sets `Strict-Transport-Security`")
                    .contains("Caddy repeats nosniff, frame denial and the referrer policy at the edge")
                    .contains("`Permissions-Policy` is the only response policy here that comes only from Caddy");
        }
        assertThat(deploymentGuide)
                .contains("Funnel forwards to Caddy's loopback listener")
                .contains("Caddy remains the only route to the application")
                .doesNotContain("Without the proxy there is no HSTS");
    }

    private static String normalized(String document) {
        return document.replaceAll("\\s+", " ").strip();
    }

    @Test
    void whenReadingEveryCaddyfile_thenProxyImplementationDisclosureIsRemoved() throws IOException {
        // given
        List<Path> caddyfiles;
        try (var deploymentFiles = Files.list(Path.of("deploy"))) {
            caddyfiles = deploymentFiles
                    .filter(path -> path.getFileName().toString().startsWith("Caddyfile"))
                    .sorted()
                    .toList();
        }

        // when / then
        for (Path caddyfile : caddyfiles) {
            assertThat(Files.readString(caddyfile))
                    .as("%s removes proxy implementation disclosure", caddyfile)
                    .contains("-Via");
        }
    }

    @Test
    void whenReadingEveryCaddyfile_thenTheSecurityHeadersAgree() throws IOException {
        assertEveryCaddyfileFramesResponses();
        // when
        String production = Files.readString(Path.of("deploy/Caddyfile"));
        String uat = Files.readString(Path.of("deploy/Caddyfile.uat"));
        List<String> productionHeaders = headerDirectives(production, PRODUCTION_SITE_BLOCK);
        List<String> uatHeaders = headerDirectives(uat, UAT_PUBLIC_SITE_BLOCK);
        List<String> expectedUatHeaders = productionHeaders.stream()
                .filter(directive -> !fieldName(directive).equals("Strict-Transport-Security"))
                .toList();

        // then
        assertThat(uatHeaders)
                .as("Caddyfile.uat's public https://localhost block omits Strict-Transport-Security "
                        + "because HSTS is host- not port-scoped: setting it there would force every "
                        + "other localhost port in the same browser into HTTPS for the max-age duration")
                .containsExactlyInAnyOrderElementsOf(expectedUatHeaders);
    }

    public static void assertEveryCaddyfileFramesResponses() throws IOException {
        List<String> policies;
        try (var deploymentFiles = Files.list(Path.of("deploy"))) {
            policies = deploymentFiles
                    .filter(path -> path.getFileName().toString().startsWith("Caddyfile"))
                    .flatMap(path -> {
                        try {
                            return Files.readAllLines(path).stream();
                        } catch (IOException exception) {
                            throw new java.io.UncheckedIOException(exception);
                        }
                    })
                    .map(String::strip)
                    .filter(line -> line.startsWith("Content-Security-Policy ")
                            || line.startsWith("+Content-Security-Policy "))
                    .toList();
        }
        assertThat(policies).isNotEmpty().allSatisfy(policy -> assertThat(policy)
                .contains("frame-ancestors 'none'"));
    }

    private static List<String> headerDirectives(String caddyfile, Pattern siteBlock) {
        Matcher site = siteBlock.matcher(caddyfile);
        assertThat(site.find()).isTrue();
        Matcher header = HEADER_BLOCK.matcher(site.group("body"));
        assertThat(header.find()).isTrue();
        return header.group("fields").lines()
                .map(String::strip)
                .toList();
    }

    private static String fieldName(String directive) {
        String token = directive.split("\\s+", 2)[0];
        return token.startsWith("-") ? token.substring(1) : token;
    }
}
