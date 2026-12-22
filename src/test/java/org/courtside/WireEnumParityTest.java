package org.courtside;

import org.courtside.payment.internal.PayPalRefunds;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.DayOfWeek;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

class WireEnumParityTest {

    private static final String GENERATED = "org.courtside.api.";

    // Fixed by another standard, or a choice only the document names.
    private static final Set<String> WITHOUT_A_DOMAIN_ENUM = Set.of("ApiBrowserFamily", "ApiCreditEntryRequestKind",
            "ApiMessageTemplateLanguage", "ApiRegistrationRequest$LanguageEnum",
            "ApiSourceOffer$EnvironmentEnum", "ApiSubjectAccessGuardianship$RoleEnum", "ApiWebManifest$DisplayEnum",
            "ApiWebManifestIcon$PurposeEnum");

    @Test
    void whenReadingEveryEnumTheDocumentDeclares_thenADomainEnumHasExactlyItsConstants() throws Exception {
        // given
        List<Class<?>> enums = enums();
        Set<Set<String>> domain = Stream.concat(Stream.of(DayOfWeek.class),
                        enums.stream().filter(type -> !type.getName().startsWith(GENERATED)))
                .map(type -> names(type)).collect(Collectors.toSet());
        domain.add(refundBlocks());
        List<Class<?>> documented = enums.stream().filter(type -> type.getName().startsWith(GENERATED)).toList();

        // when
        TreeSet<String> unmatched = new TreeSet<>();
        for (Class<?> type : documented) {
            Set<String> onTheWire = new TreeSet<>();
            for (Object constant : type.getEnumConstants()) {
                onTheWire.add(String.valueOf(type.getMethod("getValue").invoke(constant)));
            }
            String name = type.getName().substring(GENERATED.length());
            if (!name.startsWith("ApiWebAuthn") && !domain.contains(onTheWire)) {
                unmatched.add(name);
            }
        }

        // then
        assertThat(documented).as("the generated enums are read whole").hasSizeGreaterThan(40);
        assertThat(unmatched).as("a value only the document knows is a 500 waiting to happen, and one only the domain"
                + " knows cannot be reached through the API").containsExactlyInAnyOrderElementsOf(WITHOUT_A_DOMAIN_ENUM);
    }

    private static Set<String> refundBlocks() throws IllegalAccessException {
        Set<String> blocks = new TreeSet<>();
        for (Field field : PayPalRefunds.class.getDeclaredFields()) {
            if (field.getType() == String.class && Modifier.isStatic(field.getModifiers())) {
                field.setAccessible(true);
                blocks.add((String) field.get(null));
            }
        }
        return blocks;
    }

    private static Set<String> names(Class<?> type) {
        return Arrays.stream(type.getEnumConstants()).map(constant -> ((Enum<?>) constant).name())
                .collect(Collectors.toSet());
    }

    private static List<Class<?>> enums() throws IOException, URISyntaxException {
        Path root = Path.of(CourtsideApplication.class.getProtectionDomain().getCodeSource().getLocation().toURI());
        List<Class<?>> found = new ArrayList<>();
        try (Stream<Path> files = Files.walk(root.resolve("org/courtside"))) {
            for (Path file : files.filter(path -> path.toString().endsWith(".class")).toList()) {
                String name = root.relativize(file).toString().replace(java.io.File.separatorChar, '.');
                try {
                    Class<?> type = Class.forName(name.substring(0, name.length() - ".class".length()), false,
                            WireEnumParityTest.class.getClassLoader());
                    if (type.isEnum()) {
                        found.add(type);
                    }
                } catch (LinkageError | ClassNotFoundException optionalDependencyMissing) {
                    continue;
                }
            }
        }
        return found;
    }
}
