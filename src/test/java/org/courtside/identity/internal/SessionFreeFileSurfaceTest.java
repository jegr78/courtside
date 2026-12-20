package org.courtside.identity.internal;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class SessionFreeFileSurfaceTest {

    @Test
    void whenTheSessionFreePathsAreRead_thenTheyAreExactlyTheInventoriedBuiltFiles() throws IOException {
        // given
        List<String> inventoried = new ObjectMapper()
                .readTree(Files.readString(Path.of("security/published-web-resources.json")))
                .get("anonymousStaticPaths").values().stream()
                .map(path -> path.asString())
                .toList();

        // when
        List<String> sessionFree = SecurityConfiguration.SESSION_FREE_FILES;

        // then
        assertThat(sessionFree)
                .as("a path served without the session filters must be a reviewed built file, and every"
                        + " built file must skip the session, or it queues behind the request holding the row")
                .containsExactlyInAnyOrderElementsOf(inventoried);
    }
}
