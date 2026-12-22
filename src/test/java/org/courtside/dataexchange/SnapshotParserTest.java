package org.courtside.dataexchange;

import org.courtside.dataexchange.internal.CsvSnapshot;
import org.courtside.dataexchange.internal.MemberNumber;
import org.courtside.dataexchange.internal.SnapshotHeaderInvalidException;
import org.courtside.dataexchange.internal.SnapshotParser;
import org.courtside.dataexchange.SnapshotUploadUnsupportedException;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SnapshotParserTest {

    private static final Map<String, CanonicalField> COLUMNS = columns();

    @Test
    void givenThePublishedAcceptanceRoster_whenParsing_thenEverySyntheticMemberIsAccepted() {
        // given
        byte[] content = repositoryFixture("site/public/examples/roster-import-example.csv");
        byte[] update = repositoryFixture("site/public/examples/roster-import-example-update.csv");

        // when
        CsvSnapshot snapshot = SnapshotParser.parse(content, COLUMNS, StandardCharsets.UTF_8, ';', Set.of());
        CsvSnapshot updatedSnapshot = SnapshotParser.parse(update, COLUMNS, StandardCharsets.UTF_8, ';', Set.of());

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.ignoredColumns()).isEmpty();
        assertThat(snapshot.rows()).hasSize(24);
        assertThat(snapshot.rows())
                .filteredOn(row -> "Adult".equals(row.values().get(CanonicalField.MEMBERSHIP_TYPE)))
                .hasSize(18);
        assertThat(snapshot.rows())
                .filteredOn(row -> "Junior".equals(row.values().get(CanonicalField.MEMBERSHIP_TYPE)))
                .hasSize(6);
        assertThat(updatedSnapshot.errors()).isEmpty();
        assertThat(updatedSnapshot.ignoredColumns()).isEmpty();
        assertThat(updatedSnapshot.rows()).hasSize(23);
    }

    @Test
    void givenAFileWrittenWithAByteOrderMark_whenParsing_thenTheFirstHeaderIsStillRecognised() {
        // given
        String content = "﻿Member number,First name,Last name,Email\n4711,Jane,Doe,jane.doe@example.org\n";

        // when
        CsvSnapshot snapshot = parse(content);

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.externalId()).isEqualTo("4711"));
    }

    @Test
    void givenQuotedCellsHoldingACommaAndANewline_whenParsing_thenBothArriveWhole() {
        // given
        String content = """
                Member number,First name,Last name,Email
                4711,"Jane, the elder","Doe
                Roe",jane.doe@example.org
                """;

        // when
        CsvSnapshot snapshot = parse(content);

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.rows()).singleElement().satisfies(row -> {
            assertThat(row.values()).containsEntry(CanonicalField.FIRST_NAME, "Jane, the elder");
            assertThat(row.values()).containsEntry(CanonicalField.LAST_NAME, "Doe\nRoe");
        });
    }

    @Test
    void givenAColumnTheMappingDoesNotName_whenParsing_thenItIsReportedRatherThanSilentlyDropped() {
        // given
        String content = "Member number,First name,Last name,Email,IBAN\n4711,Jane,Doe,jane.doe@example.org,XX00\n";

        // when
        CsvSnapshot snapshot = parse(content);

        // then
        assertThat(snapshot.ignoredColumns()).containsExactly("IBAN");
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.values())
                        .containsOnlyKeys(CanonicalField.FIRST_NAME, CanonicalField.LAST_NAME,
                                CanonicalField.EMAIL));
    }

    @Test
    void givenAHeaderWithoutARequiredField_whenParsing_thenTheWholeFileIsRefused() {
        // given
        String content = "Member number,First name\n4711,Jane\n";

        // when / then
        assertThatThrownBy(() -> parse(content))
                .isInstanceOf(SnapshotHeaderInvalidException.class)
                .extracting("code").isEqualTo("import.snapshot.header.missingField");
    }

    @Test
    void givenAHeaderNamingTheSameColumnTwice_whenParsing_thenTheWholeFileIsRefused() {
        // given
        String content = "Member number,First name,Last name,Email,First name\n4711,Jane,Doe,jane.doe@example.org,Jane\n";

        // when / then
        assertThatThrownBy(() -> parse(content))
                .isInstanceOf(SnapshotHeaderInvalidException.class)
                .extracting("code").isEqualTo("import.snapshot.header.duplicateColumn");
    }

    @Test
    void givenAnEmptyFile_whenParsing_thenTheWholeFileIsRefused() {
        // when / then
        assertThatThrownBy(() -> parse(""))
                .isInstanceOf(SnapshotHeaderInvalidException.class)
                .extracting("code").isEqualTo("import.snapshot.header.missing");
    }

    @Test
    void givenARowWithFewerCellsThanTheHeader_whenParsing_thenOnlyThatRowFails() {
        // given
        String content = """
                Member number,First name,Last name,Email
                4711,Jane
                4712,John,Roe,john.roe@example.org
                """;

        // when
        CsvSnapshot snapshot = parse(content);

        // then
        assertThat(snapshot.errors()).singleElement().satisfies(error -> {
            assertThat(error.rowNumber()).isEqualTo(1);
            assertThat(error.code()).isEqualTo("import.snapshot.row.cellsMissing");
        });
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.externalId()).isEqualTo("4712"));
    }

    @Test
    void givenTheSameMemberNumberTwiceInOneFile_whenParsing_thenTheSecondRowFails() {
        // given
        String content = """
                Member number,First name,Last name,Email
                4711,Jane,Doe,jane.doe@example.org
                4711,John,Roe,john.roe@example.org
                """;

        // when
        CsvSnapshot snapshot = parse(content);

        // then
        assertThat(snapshot.errors()).singleElement().satisfies(error -> {
            assertThat(error.rowNumber()).isEqualTo(2);
            assertThat(error.code()).isEqualTo("import.snapshot.row.duplicateExternalId");
            assertThat(error.params()).containsEntry("externalId", "4711");
        });
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.values())
                        .containsEntry(CanonicalField.FIRST_NAME, "Jane"));
    }

    @Test
    void givenARowWithoutAMemberNumber_whenParsing_thenOnlyThatRowFails() {
        // given
        String content = """
                Member number,First name,Last name,Email
                   ,Jane,Doe,jane.doe@example.org
                4712,John,Roe,john.roe@example.org
                """;

        // when
        CsvSnapshot snapshot = parse(content);

        // then
        assertThat(snapshot.errors()).singleElement()
                .satisfies(error -> assertThat(error.code())
                        .isEqualTo("import.snapshot.row.externalIdUnusable"));
        assertThat(snapshot.rows()).hasSize(1);
    }

    @Test
    void givenAMemberNumberLongerThanTheReferenceHolds_whenParsing_thenOnlyThatRowFails() {
        // given
        String content = """
                Member number,First name,Last name,Email
                %s,Jane,Doe,jane.doe@example.org
                4712,John,Roe,john.roe@example.org
                """.formatted("4".repeat(MemberNumber.MAX_LENGTH + 1));

        // when
        CsvSnapshot snapshot = parse(content);

        // then
        assertThat(snapshot.errors()).singleElement()
                .satisfies(error -> assertThat(error.code())
                        .isEqualTo("import.snapshot.row.externalIdUnusable"));
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.externalId()).isEqualTo("4712"));
    }

    @Test
    void givenAMemberNumberWithAnEmojiAtTheLimit_whenParsing_thenTheEmojiCountsAsOneCharacter() {
        // given
        String atTheLimit = "4".repeat(MemberNumber.MAX_LENGTH - 1) + "\uD83C\uDFBE";

        // when
        CsvSnapshot snapshot = parse("Member number,First name,Last name,Email\n%s,Jane,Doe,jane.doe@example.org\n"
                .formatted(atTheLimit));

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.externalId()).isEqualTo(atTheLimit));
    }

    @Test
    void whenParsing_thenEveryValueArrivesWithoutItsSurroundingWhitespace() {
        // given
        String content = "Member number,First name,Last name,Email\n  4711 , Jane , Doe , jane.doe@example.org \n";

        // when
        CsvSnapshot snapshot = parse(content);

        // then
        assertThat(snapshot.rows()).singleElement().satisfies(row -> {
            assertThat(row.externalId()).isEqualTo("4711");
            assertThat(row.values()).containsEntry(CanonicalField.FIRST_NAME, "Jane");
            assertThat(row.values()).containsEntry(CanonicalField.LAST_NAME, "Doe");
        });
    }

    @Test
    void givenPercentEncodedText_whenParsing_thenItIsNotDecodedAsAnotherInputLayer() {
        // given
        String content = "Member number,First name,Last name,Email\n"
                + "47%2531,Jane%2520Ann,Doe,jane.doe@example.org\n";

        // when
        CsvSnapshot snapshot = parse(content);

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.rows()).singleElement().satisfies(row -> {
            assertThat(row.externalId()).isEqualTo("47%2531");
            assertThat(row.values()).containsEntry(CanonicalField.FIRST_NAME, "Jane%2520Ann");
        });
    }

    @Test
    void givenAFileWrittenInWindows1252_whenThatEncodingIsChosen_thenItsUmlautsArriveIntact() {
        // given
        byte[] windows1252 = "Member number,First name,Last name,Email\n4711,Janè,Doe,jane.doe@example.org\n"
                .getBytes(Charset.forName("windows-1252"));

        // when
        CsvSnapshot snapshot = SnapshotParser.parse(windows1252, COLUMNS, Charset.forName("windows-1252"), ',', Set.of());

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.values())
                        .containsEntry(CanonicalField.FIRST_NAME, "Janè"));
    }

    @Test
    void givenAFileWithATabBetweenItsCells_whenTheSourceSaysSo_thenItIsReadWithoutCountingColumns() {
        // given
        Map<String, CanonicalField> columns = columns();

        // when
        CsvSnapshot snapshot = SnapshotParser.parse(fixture("tab-export.csv"), columns,
                StandardCharsets.UTF_8, '\t', Set.of());

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.externalId()).isEqualTo("4711"));
    }

    @Test
    void givenACellHoldingTheSeparator_whenItIsQuoted_thenItStaysOneCell() {
        // given
        Map<String, CanonicalField> columns = columns();

        // when
        CsvSnapshot snapshot = SnapshotParser.parse(fixture("comma-in-a-quoted-cell-export.csv"),
                columns, StandardCharsets.UTF_8, ',', Set.of());

        // then
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.values())
                        .containsEntry(CanonicalField.FIRST_NAME, "Doe, Jane"));
    }

    @Test
    void givenAFileReadWithTheWrongSeparator_whenParsing_thenTheHeaderFailsRatherThanTheRows() {
        // given — the club said comma and the file is semicolon-separated
        Map<String, CanonicalField> columns = columns();

        // when / then — one enormous column names none of the required fields, and a header that
        // cannot be trusted fails the whole file instead of producing a row of nonsense
        assertThatThrownBy(() -> SnapshotParser.parse(fixture("quoted-semicolon-export.csv"),
                columns, StandardCharsets.UTF_8, ',', Set.of()))
                .isInstanceOf(SnapshotHeaderInvalidException.class)
                .hasFieldOrPropertyWithValue("code", "import.snapshot.header.missingField");
    }

    @Test
    void givenAFileThatIsNotUtf8_whenNoOtherEncodingIsChosen_thenItIsRefusedRatherThanGuessedAt() {
        // given
        byte[] windows1252 = "Member number,First name,Last name,Email\n4711,Janè,Doe,jane.doe@example.org\n"
                .getBytes(Charset.forName("windows-1252"));

        // when / then — which 8-bit encoding a file uses cannot be read off its bytes, and a guess
        // that lands on the wrong one imports mangled names without anybody being told
        assertThatThrownBy(() -> SnapshotParser.parse(windows1252, COLUMNS, StandardCharsets.UTF_8, ',', Set.of()))
                .isInstanceOf(SnapshotHeaderInvalidException.class)
                .hasFieldOrPropertyWithValue("code", "import.snapshot.notEncoding");
    }

    @Test
    void givenAFileWithAByteOrderMark_whenAnotherEncodingIsChosen_thenTheMarkStillWins() {
        // given
        byte[] utf8 = "Member number,First name,Last name,Email\n4711,Janè,Doe,jane.doe@example.org\n"
                .getBytes(StandardCharsets.UTF_8);
        byte[] withMark = new byte[utf8.length + 3];
        withMark[0] = (byte) 0xEF;
        withMark[1] = (byte) 0xBB;
        withMark[2] = (byte) 0xBF;
        System.arraycopy(utf8, 0, withMark, 3, utf8.length);

        // when — a mark is a fact about the bytes, the choice is only what to do without one
        CsvSnapshot snapshot = SnapshotParser.parse(withMark, COLUMNS, Charset.forName("windows-1252"), ',', Set.of());

        // then
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.values())
                        .containsEntry(CanonicalField.FIRST_NAME, "Janè"));
    }

    @Test
    void givenAFileWrittenInUtf16WithAByteOrderMark_whenParsing_thenItIsReadRatherThanMangled() {
        // given
        byte[] utf16 = "Member number,First name,Last name,Email\n4711,Jane,Doe,jane.doe@example.org\n"
                .getBytes(StandardCharsets.UTF_16LE);
        byte[] withMark = new byte[utf16.length + 2];
        withMark[0] = (byte) 0xFF;
        withMark[1] = (byte) 0xFE;
        System.arraycopy(utf16, 0, withMark, 2, utf16.length);

        // when
        CsvSnapshot snapshot = SnapshotParser.parse(withMark, COLUMNS, StandardCharsets.UTF_8, ',', Set.of());

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.externalId()).isEqualTo("4711"));
    }

    @Test
    void givenASemicolonSeparatedFile_whenTheSourceSaysSemicolon_thenItIsRead() {
        // given
        String content = "Member number;First name;Last name;Email\n4711;Jane;Doe;jane.doe@example.org\n";

        // when
        CsvSnapshot snapshot = parseWith(content, ';');

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.values())
                        .containsEntry(CanonicalField.FIRST_NAME, "Jane"));
    }

    @Test
    void givenACommaSeparatedFileWhoseCellsHoldSemicolons_whenParsing_thenTheCommaStillSeparates() {
        // given
        String content = """
                Member number,First name,Last name,Email
                4711,"Jane;the elder","Doe;Roe",jane.doe@example.org
                """;

        // when
        CsvSnapshot snapshot = parse(content);

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.rows()).singleElement().satisfies(row -> {
            assertThat(row.values()).containsEntry(CanonicalField.FIRST_NAME, "Jane;the elder");
            assertThat(row.values()).containsEntry(CanonicalField.LAST_NAME, "Doe;Roe");
        });
    }

    @Test
    void givenAHeaderEndingOnItsSeparator_whenParsing_thenTheEmptyTrailingColumnIsNotReportedAsIgnored() {
        // given
        String content = "Member number;First name;Last name;Email;\n4711;Jane;Doe;jane.doe@example.org;\n";

        // when
        CsvSnapshot snapshot = parseWith(content, ';');

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.ignoredColumns()).isEmpty();
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.values())
                        .containsEntry(CanonicalField.EMAIL, "jane.doe@example.org"));
    }

    @Test
    void givenTheExportOfAClubBookingSystem_whenParsing_thenEveryRowArrivesWithoutItsQuotes() {
        // given
        Map<String, CanonicalField> columns = new LinkedHashMap<>();
        columns.put("Benutzerkonto - Benutzername", CanonicalField.EXTERNAL_ID);
        columns.put("Person - Vorname", CanonicalField.FIRST_NAME);
        columns.put("Person - Nachname", CanonicalField.LAST_NAME);
        columns.put("Kontakt - E-Mail", CanonicalField.EMAIL);
        columns.put("Benutzerkonto - Typ", CanonicalField.MEMBERSHIP_TYPE);

        // when
        CsvSnapshot snapshot = SnapshotParser.parse(fixture("quoted-semicolon-export.csv"), columns,
                StandardCharsets.UTF_8, ';', Set.of());

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.rows()).hasSize(4).first().satisfies(row -> {
            assertThat(row.externalId()).isEqualTo("doejane");
            assertThat(row.values()).containsEntry(CanonicalField.FIRST_NAME, "Jane");
            assertThat(row.values()).containsEntry(CanonicalField.MEMBERSHIP_TYPE, "Benutzer");
        });
    }

    @Test
    void givenTheExportOfAClubAdministrationSystem_whenParsing_thenItsWindows1252ColumnIsNamedIntact() {
        // given
        Map<String, CanonicalField> columns = new LinkedHashMap<>();
        columns.put("ID", CanonicalField.EXTERNAL_ID);
        columns.put("Vorname", CanonicalField.FIRST_NAME);
        columns.put("Nachname", CanonicalField.LAST_NAME);
        columns.put("EMail Privat", CanonicalField.EMAIL);
        columns.put("Status", CanonicalField.MEMBERSHIP_TYPE);

        // when
        CsvSnapshot snapshot = SnapshotParser.parse(fixture("windows-1252-semicolon-export.csv"), columns,
                Charset.forName("windows-1252"), ';', Set.of());

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.ignoredColumns()).contains("Straße").doesNotContain("");
        assertThat(snapshot.rows()).hasSize(4);
        assertThat(snapshot.rows()).last().satisfies(row -> {
            assertThat(row.externalId()).isEqualTo("1000281");
            assertThat(row.values()).containsEntry(CanonicalField.MEMBERSHIP_TYPE, "Ehrenmitglied");
        });
    }

    @Test
    void givenAHeaderWithoutAnEmailColumn_whenParsing_thenTheFileIsStillRead() {
        // given
        String content = "Member number,First name,Last name\n4711,Jane,Doe\n";

        // when
        CsvSnapshot snapshot = parse(content);

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.values())
                        .doesNotContainKey(CanonicalField.EMAIL));
    }

    @Test
    void givenARowWithNoAddress_whenParsing_thenItIsNotAnError() {
        // given
        String content = "Member number,First name,Last name,Email\n4711,Jane,Doe,\n";

        // when
        CsvSnapshot snapshot = parse(content);

        // then
        assertThat(snapshot.errors()).isEmpty();
        assertThat(snapshot.rows()).singleElement()
                .satisfies(row -> assertThat(row.values()).containsEntry(CanonicalField.EMAIL, ""));
    }

    private static byte[] fixture(String name) {
        try (InputStream stream = SnapshotParserTest.class
                .getResourceAsStream("/dataexchange/" + name)) {
            assertThat(stream).as(name).isNotNull();
            return stream.readAllBytes();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static byte[] repositoryFixture(String path) {
        try {
            return Files.readAllBytes(Path.of(path));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @Test
    void givenBytesThatAreNotTextUnderTheClubsEncoding_whenParsing_thenTheyAreRefusedRatherThanRead() {
        // given — ISO-8859-1 maps every byte, so a binary file decodes into control characters
        byte[] binary = {0x4e, 0x72, 0x0a, 0x00, 0x01, 0x02, 0x31, 0x0a};

        // when / then
        assertThatThrownBy(() -> SnapshotParser.parse(binary, COLUMNS,
                StandardCharsets.ISO_8859_1, ',', Set.of()))
                .isInstanceOf(SnapshotUploadUnsupportedException.class)
                .extracting("code").isEqualTo("import.snapshot.notText");
    }

    // A club configured ISO-8859-1 whose export is really Windows-1252 decodes its typographic
    // quotes into C1, and refusing those would cost that club its import.
    @Test
    void givenAnExportWhoseEncodingIsOffByOneCodePage_whenParsing_thenItStillReadsIt() {
        // given
        byte[] content = ("Member number,First name,Last name\n4711,Jane,\u0093Doe\u0094\n")
                .getBytes(StandardCharsets.ISO_8859_1);

        // when
        CsvSnapshot snapshot = SnapshotParser.parse(content, COLUMNS, StandardCharsets.ISO_8859_1, ',', Set.of());

        // then
        assertThat(snapshot.rows()).hasSize(1);
    }

    @Test
    void givenRowsWhoseCategoryIsLeftOut_whenParsing_thenTheyAreOnlyCounted() {
        // given
        String content = """
                Member number,First name,Last name,Email,Category
                4711,Mary,Major,,deceased
                4711,Jane,Doe,jane.doe@example.org,active
                ,John,Roe,,resigned
                4712,Richard,Miles,not an address, resigned\s
                """;

        // when
        CsvSnapshot snapshot = SnapshotParser.parse(content.getBytes(StandardCharsets.UTF_8), COLUMNS,
                StandardCharsets.UTF_8, ',', Set.of("resigned", "deceased"));

        // then
        assertThat(snapshot.errors()).as("a left-out row is not checked for its number or its repetition")
                .isEmpty();
        assertThat(snapshot.rows()).singleElement().satisfies(row -> {
            assertThat(row.externalId()).isEqualTo("4711");
            assertThat(row.values()).containsEntry(CanonicalField.FIRST_NAME, "Jane");
        });
        assertThat(snapshot.leftOutRows()).isEqualTo(Map.of("resigned", 2, "deceased", 1));
    }

    @Test
    void givenMalformedRowsWhoseCategoryIsLeftOut_whenParsing_thenTheyAreCountedInsteadOfFailing() {
        // given
        String content = """
                Member number,First name,Last name,Email,Category
                4711,Jane,Doe,jane.doe@example.org,active
                4712,Mary,Major,Main Street, 1,resigned
                4713,Richard,Miles,deceased
                4714,John,Roe,,active,surplus
                """;

        // when
        CsvSnapshot snapshot = SnapshotParser.parse(content.getBytes(StandardCharsets.UTF_8), COLUMNS,
                StandardCharsets.UTF_8, ',', Set.of("resigned", "deceased"));

        // then
        assertThat(snapshot.leftOutRows()).as("a stray separator or a missing cell does not hide a left-out category")
                .isEqualTo(Map.of("resigned", 1, "deceased", 1));
        assertThat(snapshot.errors()).as("a malformed row whose category is kept still fails as a row")
                .singleElement().satisfies(error -> {
                    assertThat(error.rowNumber()).isEqualTo(4);
                    assertThat(error.code()).isEqualTo("import.snapshot.row.cellsUnexpected");
                });
        assertThat(snapshot.rows()).extracting(CsvSnapshot.SnapshotRow::externalId).containsExactly("4711");
        assertThat(snapshot.undecidedNumbers()).as("the left-out value may stand in another column than the category")
                .containsExactlyInAnyOrder("4712", "Mary", "4713");
    }

    @Test
    void givenStrayQuotesJoiningTwoMembers_whenParsing_thenTheFileIsRefusedInsteadOfLosingOne() {
        // given
        String joined = """
                Member number,First name,Last name,Email
                4711,"Jane,Doe,jane.doe@example.org
                4712,John,Roe",john.roe@example.org
                """;
        String unclosed = """
                Member number,First name,Last name,Email
                4711,"Jane,Doe,jane.doe@example.org
                """;

        // when / then
        for (String content : List.of(joined, unclosed)) {
            assertThatThrownBy(() -> SnapshotParser.parse(content.getBytes(StandardCharsets.UTF_8), COLUMNS,
                    StandardCharsets.UTF_8, ',', Set.of()))
                    .isInstanceOfSatisfying(SnapshotHeaderInvalidException.class, refusal ->
                            assertThat(refusal.getCode()).isEqualTo("import.snapshot.unreadable"));
        }
    }

    @Test
    void givenACategoryNobodyLeftOut_whenParsing_thenItsRowIsReadAndNothingIsCounted() {
        // given
        String content = """
                Member number,First name,Last name,Email,Category
                4711,Jane,Doe,jane.doe@example.org,active
                4712,John,Roe,,honorary
                """;

        // when
        CsvSnapshot snapshot = SnapshotParser.parse(content.getBytes(StandardCharsets.UTF_8), COLUMNS,
                StandardCharsets.UTF_8, ',', Set.of("resigned"));

        // then
        assertThat(snapshot.rows()).extracting(CsvSnapshot.SnapshotRow::externalId)
                .containsExactly("4711", "4712");
        assertThat(snapshot.leftOutRows()).as("a value no row carries is not reported").isEmpty();
    }

    @Test
    void givenRowsWithLostOrAddedCells_whenParsing_thenEveryPlaceTheMemberNumberMayStandIsReported() {
        // given
        Map<Integer, CanonicalField> numberLast = Map.of(1, CanonicalField.FIRST_NAME,
                2, CanonicalField.LAST_NAME, 3, CanonicalField.EXTERNAL_ID);

        // when
        CsvSnapshot snapshot = SnapshotParser.parsePositions("""
                Jane,Doe,4711
                John,4712
                Mary,Ann,Major,4713
                Richard
                """.getBytes(StandardCharsets.UTF_8), numberLast, 3, StandardCharsets.UTF_8, ',', Set.of());

        // then
        assertThat(snapshot.errors()).extracting(CsvSnapshot.RowError::memberNumbers).containsExactly(
                List.of("4712"), List.of("Major", "4713"), List.of("Richard"));
    }

    private static CsvSnapshot parse(String content) {
        return parseWith(content, ',');
    }

    private static CsvSnapshot parseWith(String content, char separator) {
        return SnapshotParser.parse(content.getBytes(StandardCharsets.UTF_8), COLUMNS,
                StandardCharsets.UTF_8, separator, Set.of());
    }

    private static Map<String, CanonicalField> columns() {
        Map<String, CanonicalField> columns = new LinkedHashMap<>();
        columns.put("Member number", CanonicalField.EXTERNAL_ID);
        columns.put("First name", CanonicalField.FIRST_NAME);
        columns.put("Last name", CanonicalField.LAST_NAME);
        columns.put("Email", CanonicalField.EMAIL);
        columns.put("Category", CanonicalField.MEMBERSHIP_TYPE);
        return columns;
    }
}
