package org.courtside.operations.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;

class OperationalLogParserTest {

    private final OperationalLogParser parser = new OperationalLogParser(
            Clock.fixed(Instant.parse("2026-09-19T15:00:00Z"), ZoneOffset.UTC));

    @Test
    void givenAnApplicationEcsRecord_whenParsing_thenItsTraceAndSeverityArePreserved() {
        String payload = "<14>1 2026-09-19T14:00:00.123Z host courtside-application 1 - - "
                + "{\"@timestamp\":\"2026-09-19T14:00:00.120Z\",\"log\":{\"level\":\"ERROR\"},"
                + "\"message\":\"Role update failed\",\"traceId\":\"0123456789abcdef0123456789abcdef\"}";

        OperationalLogRecord record = parse(payload);

        assertThat(record.source()).isEqualTo(OperationalLogSource.APPLICATION);
        assertThat(record.severity()).isEqualTo(OperationalLogSeverity.ERROR);
        assertThat(record.message()).isEqualTo("Role update failed");
        assertThat(record.traceId()).isEqualTo("0123456789abcdef0123456789abcdef");
        assertThat(record.occurredAt()).hasToString("2026-09-19T15:00:00Z");
    }

    @Test
    void givenPlainDatabaseOutput_whenParsing_thenTheClosedSourceTagIsUsed() {
        OperationalLogRecord record = parse(
                "<11>1 2026-09-19T14:01:00Z host courtside-database 42 - - database unavailable");

        assertThat(record.source()).isEqualTo(OperationalLogSource.DATABASE);
        assertThat(record.severity()).isEqualTo(OperationalLogSeverity.ERROR);
        assertThat(record.message()).isEqualTo("database unavailable");
        assertThat(record.traceId()).isNull();
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "Picked up JAVA_TOOL_OPTIONS: -Djavax.net.ssl.trustStoreType=PKCS12",
            "NOTE: Picked up JDK_JAVA_OPTIONS: -Xss1m",
            "Picked up _JAVA_OPTIONS: -Xss1m"
    })
    void givenTheJvmLaunchersOptionsNotice_whenParsing_thenItIsInformationNotAnError(String notice) {
        // given
        String datagram = "<11>1 2026-09-19T14:00:00Z host courtside-application 1 - - " + notice + "\n";

        // when
        OperationalLogRecord record = parse(datagram);

        // then
        assertThat(record.severity())
                .as("the launcher reports which options it read, nothing failed")
                .isEqualTo(OperationalLogSeverity.INFO);
    }

    @Test
    void givenTheTrustStorePasswordInTheJvmNotice_whenParsing_thenItsValueIsRedacted() {
        // when
        OperationalLogRecord record = parse("<11>1 2026-09-19T14:00:00Z host courtside-application 1 - - "
                + "Picked up JAVA_TOOL_OPTIONS: -Djavax.net.ssl.trustStorePassword=private-store-value -Dother=1");

        // then
        assertThat(record.message())
                .as("a secret named by a compound option keeps its name and loses its value")
                .contains("trustStorePassword=[REDACTED]")
                .doesNotContain("private-store-value");
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "APPLICATION|Exception in thread \"main\" java.lang.IllegalStateException: no context",
            "APPLICATION|Error: Picked up JAVA_TOOL_OPTIONS: -Xmx4g",
            "APPLICATION|Picked up MAVEN_OPTS: -Xmx4g",
            "APPLICATION|Picked up JAVA_TOOL_OPTIONS -Xmx4g",
            "PROXY|Picked up JAVA_TOOL_OPTIONS: -Xmx4g"
    })
    void givenOtherStandardErrorOutput_whenParsing_thenTheEnvelopeSeverityStands(String source, String line) {
        // given
        String tag = source.equals("APPLICATION") ? "courtside-application" : "courtside-proxy";

        // when
        OperationalLogRecord record = parse("<11>1 2026-09-19T14:00:00Z host " + tag + " 1 - - " + line);

        // then
        assertThat(record.severity())
                .as("only the launcher's own notice from the application is downgraded")
                .isEqualTo(OperationalLogSeverity.ERROR);
    }

    @ParameterizedTest
    @CsvSource({
            "LOG,  checkpoint complete: wrote 3 buffers, INFO",
            "NOTICE, relation already exists - skipping, INFO",
            "WARNING, there is no transaction in progress, WARN",
            "ERROR, duplicate key value violates unique constraint, ERROR",
            "FATAL, password authentication failed for user, ERROR",
            "PANIC, could not locate a valid checkpoint record, ERROR",
            "DEBUG1, autovacuum launcher started, DEBUG"
    })
    void givenADatabaseLineOnStandardError_whenParsing_thenPostgresqlsOwnLevelDecides(
            String level, String text, OperationalLogSeverity expected) {
        // given
        String payload = database("2026-09-19 14:01:00.123 UTC [57] " + level + ":  " + text);

        // when
        OperationalLogRecord record = parse(payload);

        // then
        assertThat(record.severity()).as("the level PostgreSQL wrote, not the stream it wrote to").isEqualTo(expected);
    }

    @ParameterizedTest
    @CsvSource({
            "LOG, DETAIL, INFO",
            "WARNING, HINT, WARN",
            "ERROR, STATEMENT, ERROR"
    })
    void givenAContinuationOfTheSameProcess_whenParsing_thenItTakesTheLevelOfTheMessageItBelongsTo(
            String level, String continuation, OperationalLogSeverity expected) {
        // given
        parse(database("2026-09-19 14:01:00.123 UTC [57] " + level + ":  the message"));

        // when
        OperationalLogRecord record = parse(database("2026-09-19 14:01:00.123 UTC [57] " + continuation + ":  more"));

        // then
        assertThat(record.severity()).as("a continuation line is part of the message before it").isEqualTo(expected);
    }

    @Test
    void givenAContinuationOfAnotherProcess_whenParsing_thenTheEnvelopeSeverityStands() {
        // given
        parse(database("2026-09-19 14:01:00.123 UTC [57] LOG:  the message"));

        // when
        OperationalLogRecord record = parse(database("2026-09-19 14:01:00.123 UTC [58] DETAIL:  more"));

        // then
        assertThat(record.severity()).as("nothing is known about process 58").isEqualTo(OperationalLogSeverity.ERROR);
    }

    @Test
    void givenAnIndentedLineAfterALogMessage_whenParsing_thenItContinuesThatMessage() {
        // given
        parse(database("2026-09-19 14:01:00.123 UTC [57] LOG:  automatic vacuum of table \"courtside.booking\""));

        // when
        OperationalLogRecord record = parse(database("\tpages: 0 removed, 12 remain"));

        // then
        assertThat(record.severity()).as("Docker splits a multi-line message into one record per line").isEqualTo(OperationalLogSeverity.INFO);
    }

    @Test
    void givenAnotherSourcesLineThatLooksLikePostgresql_whenParsing_thenOnlyTheEnvelopeDecides() {
        // given
        String payload = "<11>1 2026-09-19T14:01:00Z host courtside-proxy 42 - - "
                + "2026-09-19 14:01:00.123 UTC [57] LOG:  upstream reset";

        // when
        OperationalLogRecord record = parse(payload);

        // then
        assertThat(record.severity()).as("only the database writes PostgreSQL's prefix").isEqualTo(OperationalLogSeverity.ERROR);
    }

    @Test
    void givenSensitiveValues_whenParsing_thenTheyAreRedactedBeforeTheRecordExists() {
        OperationalLogRecord record = parse("<14>1 2026-09-19T14:02:00Z host courtside-proxy 1 - - "
                + "Authorization: Bearer secret-token password=hunter2 user=member@example.org "
                + "url=https://club.example/admin/roster?person=42 opaque=abcdefghijklmnopqrstuvwxyz012345 "
                + "person=11111111-2222-3333-4444-555555555555 client=2001:db8:85a3::8a2e:370:7334");

        assertThat(record.message())
                .doesNotContain("secret-token", "hunter2", "member@example.org", "/admin/roster", "abcdefghijklmnopqrstuvwxyz",
                        "11111111-2222-3333-4444-555555555555", "2001:db8:85a3::8a2e:370:7334")
                .contains("[REDACTED]", "https://club.example/<redacted>");
    }

    @ParameterizedTest
    @CsvSource({
            "debug, DEBUG",
            "info, INFO",
            "warn, WARN",
            "error, ERROR",
            "dpanic, ERROR",
            "panic, ERROR",
            "fatal, ERROR"
    })
    void givenAProxyJsonLine_whenParsing_thenCaddysOwnLevelDecides(String level, OperationalLogSeverity expected) {
        // given
        String priority = expected == OperationalLogSeverity.ERROR ? "<14>" : "<11>";
        String line = "{\"level\":\"" + level + "\",\"ts\":1764777180.1,\"logger\":\"http.log\","
                + "\"msg\":\"server running\",\"name\":\"srv0\"}\n";

        // when
        OperationalLogRecord record = parse(priority + "1 2026-09-19T14:00:00Z host courtside-proxy 1 - - " + line);

        // then
        assertThat(record.severity()).as("Caddy level %s, whatever stream it was written to", level)
                .isEqualTo(expected);
        assertThat(record.message()).isEqualTo(line);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "{\"ts\":1764777180.1,\"msg\":\"no level\"}",
            "{\"level\":3,\"msg\":\"numeric level\"}",
            "{\"level\":\"custom\",\"msg\":\"unknown level\"}",
            "{\"level\":\"info\",\"msg\":\"cut off",
            "[\"level\",\"info\"]"
    })
    void givenAProxyLineWithoutAReadableLevel_whenParsing_thenTheEnvelopeSeverityStandsAndTheLineIsKept(String line) {
        // when
        OperationalLogRecord record = parse("<11>1 2026-09-19T14:00:00Z host courtside-proxy 1 - - " + line);

        // then
        assertThat(record.severity()).isEqualTo(OperationalLogSeverity.ERROR);
        assertThat(record.message()).as("an unreadable proxy line is still evidence").isEqualTo(line);
    }

    @Test
    void givenAProxyLineWithTheOccupancyKey_whenParsing_thenTheKeyIsRedactedAndTheRestOfTheQueryKept() {
        // given
        String payload = "<14>1 2026-09-19T14:01:00Z host courtside-proxy 42 - - "
                + "GET /api/public/occupancy?key=short-key&probe=1 200";

        // when
        OperationalLogRecord record = parse(payload);

        // then
        assertThat(record.message()).as("a key too short for the opaque-token rule is still masked")
                .doesNotContain("short-key")
                .contains("/api/public/occupancy?key=[REDACTED]&probe=1");
    }

    @Test
    void givenARequestBodyWithDirectIdentifiers_whenParsing_thenItsValuesAreRedacted() {
        OperationalLogRecord record = parse("<14>1 2026-09-19T14:02:00Z host courtside-application 1 - - "
                + "requestBody={\"firstName\":\"Jane\",\"lastName\":\"Doe\","
                + "\"phone\":\"+49 30 123456\",\"memberNumber\":\"ABC-42\"} "
                + "iban=DE89370400440532013000 session=YWNjZXB0YW5jZS1zZWNyZXQ=");

        assertThat(record.message())
                .doesNotContain("Jane", "Doe", "+49 30 123456", "ABC-42", "DE89370400440532013000",
                        "YWNjZXB0YW5jZS1zZWNyZXQ=")
                .contains("[REDACTED]");
    }

    @Test
    void givenDatabaseConstraintDetailWithAName_whenParsing_thenTheValueIsRedacted() {
        OperationalLogRecord record = parse("<11>1 2026-09-19T14:02:00Z host courtside-database 1 - - "
                + "DETAIL: Key (first_name)=(Jane) already exists");

        assertThat(record.message())
                .doesNotContain("Jane")
                .contains("first_name", "[REDACTED]");
    }

    @Test
    void givenUrlUserInfoAndAMultilineBody_whenParsing_thenNeitherSecretCanReachTheRecord() {
        OperationalLogRecord record = parse("<14>1 2026-09-19T14:02:00Z host courtside-proxy 1 - - "
                + "target=https://alice:pw@db.example/private requestBody=pin 1234\nmedical=asthma");

        assertThat(record.message())
                .doesNotContain("alice", "pw", "pin 1234", "medical", "asthma")
                .contains("https://db.example/<redacted>", "requestBody=[REDACTED]");
    }

    @Test
    void givenAnUnknownSourceOrMalformedEnvelope_whenParsing_thenItFailsClosed() {
        assertThat(parser.parse(bytes("not syslog"), bytes("not syslog").length)).isEmpty();
        String foreign = "<14>1 2026-09-19T14:03:00Z host another-container 1 - - raw secret";
        assertThat(parser.parse(bytes(foreign), bytes(foreign).length)).isEmpty();
    }

    @Test
    void givenANonW3cTraceValue_whenParsing_thenItIsNotExposedAsAFilterableIdentifier() {
        OperationalLogRecord record = parse("<14>1 2026-09-19T14:03:00Z host courtside-application 1 - - "
                + "{\"log\":{\"level\":\"ERROR\"},\"message\":\"request failed\","
                + "\"traceId\":\"secret-token-value-that-is-not-a-trace\"}");

        assertThat(record.traceId()).isNull();
    }

    @Test
    void givenAnOversizedDatagram_whenParsing_thenItFailsClosed() {
        byte[] oversized = bytes("<14>1 2026-09-19T14:04:00Z host courtside-application 1 - - " + "x".repeat(16_385));

        assertThat(parser.parse(oversized, oversized.length)).isEmpty();
    }

    @Test
    void givenInvalidEnvelopeBoundsAndFields_whenParsing_thenTheyFailClosed() {
        byte[] valid = bytes("<14>1 2026-09-19T14:04:00Z host courtside-proxy 1 - - ok");
        byte[] structuredData = bytes("<14>1 2026-09-19T14:04:00Z host courtside-proxy 1 - value ok");

        assertThat(parser.parse(valid, 0)).isEmpty();
        assertThat(parser.parse(valid, valid.length + 1)).isEmpty();
        assertThat(parser.parse(structuredData, structuredData.length)).isEmpty();
        assertThat(parseOptional("<192>1 2026-09-19T14:04:00Z host courtside-proxy 1 - - ok")).isEmpty();
        assertThat(parseOptional("<14>1 yesterday host courtside-proxy 1 - - ok")).isEmpty();
    }

    @Test
    void givenInvalidApplicationJsonOrMessage_whenParsing_thenItFailsClosed() {
        assertThat(parseOptional("<14>1 2026-09-19T14:04:00Z host courtside-application 1 - - {")).isEmpty();
        assertThat(parseOptional("<14>1 2026-09-19T14:04:00Z host courtside-application 1 - - {}"))
                .isEmpty();
        assertThat(parseOptional("<14>1 2026-09-19T14:04:00Z host courtside-application 1 - - "
                + "{\"message\":42}"))
                .isEmpty();
        assertThat(parseOptional("<14>1 2026-09-19T14:04:00Z host courtside-proxy 1 - - "
                + "x".repeat(8_193)))
                .isEmpty();
    }

    @Test
    void givenTheNestedTraceShape_whenParsing_thenItsSafeTraceIsPreserved() {
        OperationalLogRecord record = parse("<14>1 2026-09-19T14:04:00Z host courtside-application 1 - - "
                + "{\"log\":{\"level\":\"INFO\"},\"message\":\"ready\","
                + "\"trace\":{\"id\":\"ABCDEF0123456789ABCDEF0123456789\"}}");

        assertThat(record.traceId()).isEqualTo("abcdef0123456789abcdef0123456789");
    }

    @Test
    void severityMappingsCoverEveryAcceptedLevelAndTheirFallbacks() {
        assertThat(OperationalLogSeverity.fromSyslogPriority(4)).isEqualTo(OperationalLogSeverity.WARN);
        assertThat(OperationalLogSeverity.fromSyslogPriority(7)).isEqualTo(OperationalLogSeverity.DEBUG);
        assertThat(OperationalLogSeverity.fromText(null, OperationalLogSeverity.UNKNOWN))
                .isEqualTo(OperationalLogSeverity.UNKNOWN);
        assertThat(OperationalLogSeverity.fromText("fatal", OperationalLogSeverity.UNKNOWN))
                .isEqualTo(OperationalLogSeverity.ERROR);
        assertThat(OperationalLogSeverity.fromText("warning", OperationalLogSeverity.UNKNOWN))
                .isEqualTo(OperationalLogSeverity.WARN);
        assertThat(OperationalLogSeverity.fromText("notice", OperationalLogSeverity.UNKNOWN))
                .isEqualTo(OperationalLogSeverity.INFO);
        assertThat(OperationalLogSeverity.fromText("trace", OperationalLogSeverity.UNKNOWN))
                .isEqualTo(OperationalLogSeverity.DEBUG);
        assertThat(OperationalLogSeverity.fromText("custom", OperationalLogSeverity.UNKNOWN))
                .isEqualTo(OperationalLogSeverity.UNKNOWN);
    }

    private static String database(String message) {
        return "<11>1 2026-09-19T14:01:00Z host courtside-database 42 - - " + message;
    }

    private OperationalLogRecord parse(String payload) {
        byte[] bytes = bytes(payload);
        return parser.parse(bytes, bytes.length).orElseThrow();
    }

    private java.util.Optional<OperationalLogRecord> parseOptional(String payload) {
        byte[] bytes = bytes(payload);
        return parser.parse(bytes, bytes.length);
    }

    private static byte[] bytes(String value) {
        return value.getBytes(StandardCharsets.UTF_8);
    }
}
