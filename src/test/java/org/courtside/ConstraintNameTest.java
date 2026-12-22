package org.courtside;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.TreeSet;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

class ConstraintNameTest extends AbstractIntegrationTest {

    private static final Pattern NAME = Pattern.compile("static final String \\w+\\s*=\\s*\"([a-z0-9]+(?:_[a-z0-9]+)+)\"");

    @Autowired
    private JdbcClient jdbc;

    @Test
    void givenTheMigratedSchema_whenReadingEveryConstraintNameTheCodeMatchesOn_thenTheSchemaHoldsIt() throws IOException {
        // given
        List<String> held = jdbc.sql("SELECT conname FROM pg_constraint UNION SELECT indexname FROM pg_indexes")
                .query(String.class).list();

        // when
        TreeSet<String> named = new TreeSet<>();
        try (Stream<Path> sources = Files.walk(Path.of("src/main/java"))) {
            for (Path source : sources.filter(path -> path.toString().endsWith(".java")).toList()) {
                String content = Files.readString(source);
                if (content.contains("SqlConstraintViolation.matches(")) {
                    NAME.matcher(content).results().forEach(result -> named.add(result.group(1)));
                }
            }
        }

        // then
        assertThat(named).as("the constants are read whole").contains("court_allocation_no_overlap",
                "user_account_unique_username", "waitlist_entry_one_open_per_account",
                "opening_period_no_overlap", "court_closure_no_overlap");
        assertThat(held).as("a renamed or dropped constraint turns the typed failure into a generic answer")
                .containsAll(named);
    }
}
