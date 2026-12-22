package org.courtside;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

class DataProtectionInventoryTest extends AbstractIntegrationTest {

    private static final Pattern NAMES_SOMEBODY_WHO_ACTED = Pattern.compile(".*_by(_account_id)?|actor_account_id|payload");

    private static final Path INVENTORY = Path.of("security/data-protection-inventory.json");

    private static final Pattern LOG_STATEMENT = Pattern.compile(
            "log\\.(trace|debug|info|warn|error)\\((?:[^;]|\\n)*?\\);", Pattern.MULTILINE);

    private static final Pattern CSV_HEADER = Pattern.compile(
            "HEADER =\\s*\\n?\\s*List\\.of\\(([^)]*)\\)", Pattern.MULTILINE);

    // A type carries a person when it declares a member named like a column the inventory calls
    // personal; a holder is then anything keeping a collection or array of such a type.
    private static final Pattern PERSON_MEMBER_TEMPLATE = Pattern.compile(
            "\\b(?:String|byte\\[\\]|Map<[^>]*>)\\s+(%s)\\b");

    private static final Pattern DECLARED_TYPE = Pattern.compile(
            "(?:record|class)\\s+(\\w+)[^{;]*?\\(([^)]*)\\)", Pattern.DOTALL);

    private static final String COLLECTIONS =
            "Map|Set|List|Collection|Queue|Deque|Cache|LoadingCache|ConcurrentMap|ConcurrentHashMap";

    @Autowired
    private JdbcClient jdbc;

    @Test
    void whenTheSchemaIsRead_thenEveryStoredFieldCarriesAProtectionLevelAndAnOwner() {
        // when
        TreeSet<String> stored = storedFields();

        // then
        assertThat(classified().keySet())
                .as("a stored field nobody classified is a field whose handling rules nothing"
                        + " derives. Give it a level and the lifecycle that ends it.")
                .isEqualTo(stored);
    }

    @Test
    void whenTheInventoryIsRead_thenEveryLevelAndOwnerIsOneTheDocumentDefines() {
        // given
        JsonNode inventory = inventory();
        Set<String> levels = names(inventory.get("levels"));
        Set<String> owners = names(inventory.get("lifecycles"));

        // when / then
        classified().forEach((field, entry) -> {
            assertThat(levels)
                    .as("%s carries the level %s, which the inventory does not define", field,
                            entry.get("level").asText())
                    .contains(entry.get("level").asText());
            assertThat(owners)
                    .as("%s names the lifecycle %s, which the inventory does not define", field,
                            entry.get("lifecycle").asText())
                    .contains(entry.get("lifecycle").asText());
        });
    }

    @Test
    void whenAFieldIsClassifiedAsASecret_thenNoResponseSchemaCarriesItsName() {
        // given
        String contract = read(Path.of("src/main/resources/api/openapi.yaml"));
        TreeSet<String> exposed = new TreeSet<>();

        // when
        classified().forEach((field, entry) -> {
            if (!"secret".equals(entry.get("level").asText())) {
                return;
            }
            String property = camelCase(field.substring(field.indexOf('.') + 1));
            if (contract.contains(property + ":") || contract.contains(property + ",")) {
                exposed.add(field + " as " + property);
            }
        });

        // then
        assertThat(exposed)
                .as("a column classified as a secret must not be a name the published contract"
                        + " carries, because that is the contract offering to hand it out")
                .isEmpty();
    }

    @Test
    void whenAFileLeavesTheInstance_thenEveryColumnInItNamesTheFieldItCameFrom() {
        // given
        Set<String> stored = classified().keySet();
        JsonNode exports = inventory().get("exportedFields");

        // when / then
        exports.properties().forEach(export -> {
            List<String> written = headerOf(Path.of(export.getValue().get("writtenBy").asText()));
            JsonNode columns = export.getValue().get("columns");
            assertThat(names(columns))
                    .as("%s writes a column the inventory does not account for, or accounts for one"
                            + " it no longer writes", export.getKey())
                    .isEqualTo(new TreeSet<>(written));
            columns.properties().forEach(column -> assertThat(stored)
                    .as("%s.%s says it comes from %s, which is not a field this schema holds",
                            export.getKey(), column.getKey(), column.getValue().asText())
                    .contains(column.getValue().asText()));
        });
    }

    @Test
    void whenAFieldDescribesOrNamesAPerson_thenTheSubjectAccessAnswerCarriesItOrTheInventorySaysWhyNot() {
        // given
        JsonNode answered = inventory().get("subjectAccess");
        JsonNode schemas = contractSchemas();
        TreeSet<String> tables = new TreeSet<>();
        TreeSet<String> unanswered = new TreeSet<>();

        // when
        classified().forEach((field, entry) -> {
            String level = entry.get("level").asText();
            if (!Set.of("personal", "pseudonymous").contains(level)) {
                return;
            }
            String table = field.substring(0, field.indexOf('.'));
            String column = field.substring(field.indexOf('.') + 1);
            tables.add(table);
            JsonNode answer = answered.path(table);
            if (!answer.path("leftOut").asText("").isBlank()) {
                return;
            }
            boolean carried = isProperty(schemas, answer.path("answeredIn").asText(""));
            boolean named = "pseudonymous".equals(level) && !NAMES_SOMEBODY_WHO_ACTED.matcher(column).matches()
                    || !answer.path("columnsLeftOut").path(column).asText("").isBlank()
                    || isProperty(schemas, answer.path("columns").path(column).asText(""));
            if (!carried || !named) {
                unanswered.add(field);
            }
        });

        // then
        assertThat(unanswered)
                .as("the answer to a subject access request promises everything about the person, so each"
                        + " field names the response property that carries it or a reason to leave it out")
                .isEmpty();
        assertThat(names(answered)).as("an entry for a table that holds nothing about a person").isEqualTo(tables);
    }

    private static JsonNode contractSchemas() {
        return new ObjectMapper().valueToTree(new org.yaml.snakeyaml.Yaml().<java.util.Map<String, Object>>load(
                read(Path.of("src/main/resources/api/openapi.yaml")))).path("components").path("schemas");
    }

    private static boolean isProperty(JsonNode schemas, String path) {
        int dot = path.indexOf('.');
        return dot > 0 && schemas.path(path.substring(0, dot)).path("properties").has(path.substring(dot + 1));
    }

    private static List<String> headerOf(Path writer) {
        Matcher header = CSV_HEADER.matcher(read(writer));
        assertThat(header.find()).as("%s declares no CSV header any more", writer).isTrue();
        return Arrays.stream(header.group(1).split(","))
                .map(column -> column.replaceAll("[\"\\s]", "")).filter(column -> !column.isEmpty())
                .toList();
    }

    @Test
    void whenAPersonalFieldIsRead_thenNoLogStatementIsHandedItsValue() {
        // given
        Set<String> accessors = personalAccessors();

        // when
        TreeSet<String> handed = new TreeSet<>();
        sourceFiles().forEach(file -> {
            String source = read(file);
            Matcher statement = LOG_STATEMENT.matcher(source);
            while (statement.find()) {
                accessors.stream().filter(statement.group()::contains)
                        .forEach(accessor -> handed.add(file + " logs " + accessor));
            }
        });

        // then
        assertThat(handed)
                .as("a log line carrying a name, an address or a member number puts it into a"
                        + " retention the operator owns and this instance cannot reach. Log the"
                        + " account id instead.")
                .isEmpty();
    }

    @Test
    void whenACollectionOfPeopleIsHeldOutsideTheSchema_thenTheInventoryNamesWhatBoundsIt() {
        // given
        Pattern personMember = Pattern.compile(PERSON_MEMBER_TEMPLATE.pattern()
                .formatted(String.join("|", personalProperties())));
        Pattern holder = Pattern.compile("(?:%s)<[^>]*\\b(?:%s)\\b[^>]*>|\\b(?:%s)\\[\\]"
                .formatted(COLLECTIONS, String.join("|", carrierTypes(personMember)),
                        String.join("|", carrierTypes(personMember))));

        // when
        TreeSet<String> found = new TreeSet<>();
        sourceFiles().forEach(file -> {
            String source = read(file);
            if (!source.contains("@Entity") && holder.matcher(source).find()) {
                found.add(file.getFileName().toString().replace(".java", ""));
            }
        });

        // then
        assertThat(found)
                .as("a collection of something that carries a person is a copy the schema's own"
                        + " sweeps never reach, so the inventory says what ends it. The set is"
                        + " derived twice over — the member names come from the columns this"
                        + " inventory calls personal, and the carrying types from whoever declares"
                        + " one — so a list of uuids or of roles never asks for an entry.")
                .isEqualTo(new TreeSet<>(names(inventory().get("inMemoryState"))));
    }

    private TreeSet<String> personalProperties() {
        TreeSet<String> properties = new TreeSet<>();
        classified().forEach((field, entry) -> {
            if ("personal".equals(entry.get("level").asText())) {
                properties.add(camelCase(field.substring(field.indexOf('.') + 1)));
            }
        });
        return properties;
    }

    private TreeSet<String> carrierTypes(Pattern personMember) {
        TreeSet<String> carriers = new TreeSet<>();
        sourceFiles().forEach(file -> {
            String source = read(file);
            Matcher declaration = DECLARED_TYPE.matcher(source);
            while (declaration.find()) {
                if (personMember.matcher(declaration.group(2)).find()) carriers.add(declaration.group(1));
            }
            if (!source.contains("@Entity") && personMember.matcher(source).find()) {
                carriers.add(file.getFileName().toString().replace(".java", ""));
            }
        });
        return carriers;
    }

    // A record reads `lastName()` where an entity reads `getLastName()`, and this codebase carries
    // both, so a guard that knows only the bean form is satisfied by the half it happens to see.
    private Set<String> personalAccessors() {
        TreeSet<String> accessors = new TreeSet<>();
        classified().forEach((field, entry) -> {
            if ("personal".equals(entry.get("level").asText())) {
                String property = camelCase(field.substring(field.indexOf('.') + 1));
                accessors.add(property + "()");
                accessors.add("get" + Character.toUpperCase(property.charAt(0))
                        + property.substring(1) + "()");
            }
        });
        return accessors;
    }

    private static Stream<Path> sourceFiles() {
        try (Stream<Path> files = Files.walk(Path.of("src/main/java"))) {
            return files.filter(path -> path.toString().endsWith(".java")).toList().stream();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private TreeMap<String, JsonNode> classified() {
        TreeMap<String, JsonNode> fields = new TreeMap<>();
        inventory().get("storedFields").properties().forEach(table ->
                table.getValue().properties().forEach(column ->
                        fields.put(table.getKey() + "." + column.getKey(), column.getValue())));
        return fields;
    }

    private TreeSet<String> storedFields() {
        TreeSet<String> fields = new TreeSet<>();
        publicTables(jdbc).forEach(table -> jdbc.sql("""
                        SELECT column_name
                        FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = :table
                        """).param("table", table).query(String.class).list()
                .forEach(column -> fields.add(table + "." + column)));
        return fields;
    }

    private static Set<String> names(JsonNode node) {
        TreeSet<String> found = new TreeSet<>();
        node.properties().forEach(property -> found.add(property.getKey()));
        return found;
    }

    private static String camelCase(String column) {
        StringBuilder camel = new StringBuilder();
        boolean capitalise = false;
        for (char character : column.toCharArray()) {
            if (character == '_') {
                capitalise = true;
            } else {
                camel.append(capitalise ? Character.toUpperCase(character) : character);
                capitalise = false;
            }
        }
        return camel.toString();
    }

    private JsonNode inventory() {
        return new ObjectMapper().readTree(read(INVENTORY));
    }

    private static String read(Path path) {
        try {
            return Files.readString(path);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
