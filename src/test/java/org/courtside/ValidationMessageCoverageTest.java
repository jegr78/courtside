package org.courtside;

import jakarta.validation.Constraint;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.lang.annotation.Annotation;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

class ValidationMessageCoverageTest {

    private static final List<Path> ADVICE_SOURCES = List.of(
            Path.of("src/main/java/org/courtside/shared/web/SharedExceptionHandler.java"),
            Path.of("src/main/java/org/courtside/shared/web/DomainFailureHandler.java"));

    // What toMap's "validation." + AnnotationSimpleName can produce today.
    private static final List<String> KNOWN_CONSTRAINT_ANNOTATION_SIMPLE_NAMES =
            List.of("DecimalMax", "DecimalMin", "DurationMax", "DurationMin", "Email", "Max", "Min", "NotBlank", "NotNull",
                    "Pattern", "Size");

    private static final Pattern ADVICE_MINTED_CODE = Pattern.compile("\"(validation\\.\\w+)\"");

    @Test
    void everyConstraintAnnotationUsedInMainHasATextInBothLanguages() throws IOException, URISyntaxException {
        // given
        TreeSet<String> constraintNames = new TreeSet<>();
        Path classesRoot = classesDirectory();
        try (Stream<Path> files = Files.walk(classesRoot)) {
            files.filter(path -> path.toString().endsWith(".class"))
                    .forEach(path -> collectConstraintNames(classesRoot, path, constraintNames));
        }

        // when / then
        assertThat(constraintNames).isNotEmpty();
        assertThat(constraintNames).allSatisfy(name -> assertBothLanguagesName("validation." + name, "used in src/main"));
    }

    @Test
    void everyConstraintAnnotationUsedInMainIsInTheKnownSet() throws IOException, URISyntaxException {
        // given
        TreeSet<String> constraintNames = new TreeSet<>();
        Path classesRoot = classesDirectory();
        try (Stream<Path> files = Files.walk(classesRoot)) {
            files.filter(path -> path.toString().endsWith(".class"))
                    .forEach(path -> collectConstraintNames(classesRoot, path, constraintNames));
        }

        // when / then
        assertThat(constraintNames)
                .as("a new constraint annotation used in src/main must be added to "
                        + "KNOWN_CONSTRAINT_ANNOTATION_SIMPLE_NAMES, with a validation.<name> entry "
                        + "added to both client languages")
                .containsExactlyInAnyOrderElementsOf(KNOWN_CONSTRAINT_ANNOTATION_SIMPLE_NAMES);
    }

    @Test
    void everyCodeAnAdviceWritesAsALiteralHasATextInBothLanguages() throws IOException {
        // when / then
        assertThat(adviceMintedCodes()).isNotEmpty()
                .allSatisfy(code -> assertBothLanguagesName(code, "written as a literal by an advice"));
    }

    @Test
    void everyCodeASpringValidatorRejectsWithHasATextInBothLanguages()
            throws IOException, URISyntaxException {
        // given
        TreeSet<String> codes = new TreeSet<>();
        Pattern rejectValue = Pattern.compile("rejectValue\\(\\s*\"[^\"]+\",\\s*\"([^\"]+)\"");
        try (Stream<Path> sources = Files.walk(mainSourceDirectory())) {
            sources.filter(path -> path.toString().endsWith(".java")).forEach(path -> {
                try {
                    Matcher matcher = rejectValue.matcher(Files.readString(path));
                    matcher.results().forEach(result -> codes.add(result.group(1)));
                } catch (IOException e) {
                    throw new IllegalStateException("Cannot read " + path, e);
                }
            });
        }

        // when / then
        assertThat(codes)
                .as("at least one cross-field rule is expected to live in a Validator")
                .isNotEmpty();
        assertThat(codes).allSatisfy(code ->
                assertBothLanguagesName("validation." + code, "rejected by a Spring Validator in src/main"));
    }

    @Test
    void everyCodeAnAdviceWritesAsALiteralIsNamedInTheApiDocument() throws IOException {
        // given
        String document = Files.readString(Path.of("src/main/resources/api/openapi.yaml"));
        TreeSet<String> minted = adviceMintedCodes();

        // when
        List<String> undocumented = minted.stream()
                .filter(code -> !namedIn(document, code))
                .toList();

        // then
        assertThat(minted)
                .as("the advices must write codes as literals, or this check reads nothing")
                .isNotEmpty();
        assertThat(undocumented)
                .as("a code an advice writes itself is named by no field, so a client learns of it"
                        + " from the document or from nowhere. The codes are read out of the advice"
                        + " sources rather than listed here, because a list is only ever as"
                        + " complete as the last person to remember it.")
                .isEmpty();
    }

    // Only the literals: a code an advice composes from a Validator's own is covered by the check
    // above it, which reads those from the Validators.
    private static TreeSet<String> adviceMintedCodes() {
        TreeSet<String> codes = new TreeSet<>();
        for (Path advice : ADVICE_SOURCES) {
            Matcher literal = ADVICE_MINTED_CODE.matcher(readSource(advice));
            while (literal.find()) {
                codes.add(literal.group(1));
            }
        }
        return codes;
    }

    private static boolean namedIn(String document, String code) {
        return Pattern.compile("\\b" + Pattern.quote(code) + "\\b").matcher(errorSectionOf(document)).find();
    }

    // The codes belong to the error section; a mention anywhere else is not documentation of one.
    private static String errorSectionOf(String document) {
        int opens = document.indexOf("## Errors");
        int closes = document.indexOf("## Authentication");
        assertThat(opens).as("the document must carry an error section").isNotNegative();
        assertThat(closes).as("the error section must end somewhere").isGreaterThan(opens);
        return document.substring(opens, closes);
    }

    private static String readSource(Path source) {
        try {
            return Files.readString(source);
        } catch (IOException unreadable) {
            throw new UncheckedIOException(unreadable);
        }
    }

    private static void assertBothLanguagesName(String key, String reason) throws IOException {
        for (String language : List.of("de", "en")) {
            assertThat(Files.readString(Path.of("frontend/src/locales/" + language + ".ts")))
                    .as("the web client must word %s in %s (%s)", key, language, reason)
                    .contains("\n  \"" + key + "\":");
        }
    }

    private static Path classesDirectory() throws URISyntaxException {
        return Path.of(CourtsideApplication.class.getProtectionDomain().getCodeSource().getLocation().toURI());
    }

    private static Path mainSourceDirectory() throws URISyntaxException {
        return classesDirectory().getParent().getParent().resolve(Path.of("src", "main", "java"));
    }

    private static void collectConstraintNames(Path root, Path classFile, TreeSet<String> constraintNames) {
        String className = toClassName(root, classFile);
        Class<?> type;
        try {
            type = Class.forName(className, false, ValidationMessageCoverageTest.class.getClassLoader());
        } catch (Throwable ignored) {
            return;
        }
        collect(type.getAnnotations(), constraintNames);
        for (Field field : type.getDeclaredFields()) {
            collect(field.getAnnotations(), constraintNames);
        }
        // The generator annotates getters.
        for (Method method : type.getDeclaredMethods()) {
            collect(method.getAnnotations(), constraintNames);
        }
    }

    private static void collect(Annotation[] annotations, TreeSet<String> constraintNames) {
        for (Annotation annotation : annotations) {
            if (annotation.annotationType().isAnnotationPresent(Constraint.class)) {
                constraintNames.add(annotation.annotationType().getSimpleName());
            }
        }
    }

    private static String toClassName(Path root, Path classFile) {
        String relative = root.relativize(classFile).toString();
        return relative.substring(0, relative.length() - ".class".length()).replace(File.separatorChar, '.');
    }
}
