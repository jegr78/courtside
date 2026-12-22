package org.courtside.dataexchange.internal;

import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVParser;
import org.apache.commons.csv.CSVRecord;
import org.apache.commons.csv.DuplicateHeaderMode;
import org.courtside.dataexchange.CanonicalField;
import org.courtside.dataexchange.SnapshotUploadUnsupportedException;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.io.StringReader;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.stream.IntStream;

public final class SnapshotParser {

    private static final Set<CanonicalField> REQUIRED_FIELDS = EnumSet.of(
            CanonicalField.EXTERNAL_ID, CanonicalField.FIRST_NAME, CanonicalField.LAST_NAME);
    private static final byte[] UTF_8_MARK = {(byte) 0xEF, (byte) 0xBB, (byte) 0xBF};
    private static final byte[] UTF_16_LITTLE_ENDIAN_MARK = {(byte) 0xFF, (byte) 0xFE};
    private static final byte[] UTF_16_BIG_ENDIAN_MARK = {(byte) 0xFE, (byte) 0xFF};

    private SnapshotParser() {
    }

    public static CsvSnapshot parse(byte[] content, Map<String, CanonicalField> columns,
                                    Charset chosen, char separator, Set<String> leftOutCategories) {
        return parse(content, columns, chosen, separator, leftOutCategories, AgeBanding.NONE);
    }

    public static CsvSnapshot parse(byte[] content, Map<String, CanonicalField> columns,
                                    Charset chosen, char separator, Set<String> leftOutCategories,
                                    AgeBanding banding) {
        String text = decoded(content, chosen);
        try (CSVParser parser = format(separator).parse(new StringReader(text))) {
            List<String> headerNames = parser.getHeaderNames();
            Map<String, CanonicalField> header = headerOf(headerNames, columns, requiredFields(banding));
            String categoryColumn = keyOf(header, CanonicalField.MEMBERSHIP_TYPE);
            return read(parser, header, headerNames, ignoredColumns(headerNames, columns),
                    categoryColumn == null ? -1 : headerNames.indexOf(categoryColumn), leftOutCategories, banding);
        } catch (IOException | UncheckedIOException e) {
            throw new SnapshotHeaderInvalidException("import.snapshot.unreadable", Map.of());
        }
    }

    public static CsvSnapshot parsePositions(byte[] content, Map<Integer, CanonicalField> positions,
                                             int columnCount, Charset chosen, char separator,
                                             Set<String> leftOutCategories) {
        return parsePositions(content, positions, columnCount, chosen, separator, leftOutCategories,
                AgeBanding.NONE);
    }

    public static CsvSnapshot parsePositions(byte[] content, Map<Integer, CanonicalField> positions,
                                             int columnCount, Charset chosen, char separator,
                                             Set<String> leftOutCategories, AgeBanding banding) {
        String text = decoded(content, chosen);
        try (CSVParser parser = headerless(separator).parse(new StringReader(text))) {
            List<CSVRecord> records = parser.getRecords();
            int found = records.isEmpty() ? 0 : records.getFirst().size();
            if (found != columnCount) {
                throw new SnapshotHeaderInvalidException("import.snapshot.columns.countChanged",
                        Map.of("expected", columnCount, "found", found));
            }
            return readPositions(records, positions, columnCount, leftOutCategories, banding);
        } catch (IOException | UncheckedIOException e) {
            throw new SnapshotHeaderInvalidException("import.snapshot.unreadable", Map.of());
        }
    }

    private static CsvSnapshot readPositions(List<CSVRecord> records, Map<Integer, CanonicalField> positions,
                                             int columnCount, Set<String> leftOutCategories, AgeBanding banding) {
        List<CsvSnapshot.SnapshotRow> rows = new ArrayList<>();
        Map<String, Integer> ageFallback = new TreeMap<>();
        List<CsvSnapshot.RowError> errors = new ArrayList<>();
        Map<String, Integer> leftOut = new TreeMap<>();
        Integer categoryPosition = keyOf(positions, CanonicalField.MEMBERSHIP_TYPE);
        int categoryIndex = categoryPosition == null ? -1 : categoryPosition - 1;
        Integer numberPosition = keyOf(positions, CanonicalField.EXTERNAL_ID);
        int numberIndex = numberPosition == null ? -1 : numberPosition - 1;
        Set<String> seen = new HashSet<>();
        Set<String> undecided = new HashSet<>();
        int rowNumber = 0;
        for (CSVRecord record : records) {
            rowNumber++;
            requireOneLine(record, columnCount);
            if (countedAsLeftOut(leftOut, leftOutCategories, record, categoryIndex, columnCount)) {
                undecided.addAll(memberNumbersOfMalformed(record, numberIndex, columnCount));
                continue;
            }
            if (record.size() != columnCount) {
                errors.add(new CsvSnapshot.RowError(rowNumber, record.size() < columnCount
                        ? "import.snapshot.row.columnsMissing" : "import.snapshot.row.columnsUnexpected",
                        Map.of("expected", columnCount, "found", record.size()),
                        memberNumbersIn(record, numberIndex, columnCount)));
                continue;
            }
            Map<CanonicalField, String> values = new EnumMap<>(CanonicalField.class);
            positions.forEach((position, field) -> values.put(field,
                    FormulaCharacters.withoutTheEscape(record.get(position - 1).strip())));
            addRow(rows, errors, seen, rowNumber, values, banding, ageFallback);
        }
        List<String> ignored = new ArrayList<>();
        for (int position = 1; position <= columnCount; position++) {
            if (!positions.containsKey(position)) {
                ignored.add(String.valueOf(position));
            }
        }
        return new CsvSnapshot(rows, errors, ignored, leftOut, ageFallback, undecided);
    }

    private static void addRow(List<CsvSnapshot.SnapshotRow> rows, List<CsvSnapshot.RowError> errors,
                               Set<String> seen, int rowNumber, Map<CanonicalField, String> values,
                               AgeBanding banding, Map<String, Integer> ageFallback) {
        String birthDate = values.remove(CanonicalField.BIRTH_DATE);
        String externalId = values.remove(CanonicalField.EXTERNAL_ID);
        if (!MemberNumber.isUsable(externalId)) {
            errors.add(new CsvSnapshot.RowError(rowNumber,
                    "import.snapshot.row.externalIdUnusable",
                    Map.of("maxLength", MemberNumber.MAX_LENGTH)));
        } else if (!seen.add(externalId)) {
            errors.add(new CsvSnapshot.RowError(rowNumber,
                    "import.snapshot.row.duplicateExternalId", Map.of("externalId", externalId)));
        } else {
            String category = values.get(CanonicalField.MEMBERSHIP_TYPE);
            UUID banded = banding.typeFor(category, birthDate);
            if (banded == null && banding.splits(category)) {
                ageFallback.merge(category, 1, Integer::sum);
            }
            rows.add(new CsvSnapshot.SnapshotRow(rowNumber, externalId, values, banded));
        }
    }

    private static CSVFormat headerless(char delimiter) {
        return CSVFormat.DEFAULT.builder()
                .setDelimiter(delimiter)
                .setIgnoreEmptyLines(true)
                .setTrim(true)
                .get();
    }

    private static CSVFormat format(char delimiter) {
        return CSVFormat.DEFAULT.builder()
                .setDelimiter(delimiter)
                .setHeader()
                .setSkipHeaderRecord(true)
                .setAllowMissingColumnNames(true)
                .setDuplicateHeaderMode(DuplicateHeaderMode.ALLOW_ALL)
                .setTrim(true)
                .get();
    }

    private static CsvSnapshot read(CSVParser parser, Map<String, CanonicalField> header,
                                    List<String> headerNames, List<String> ignoredColumns, int categoryIndex,
                                    Set<String> leftOutCategories, AgeBanding banding) {
        List<CsvSnapshot.SnapshotRow> rows = new ArrayList<>();
        Map<String, Integer> ageFallback = new TreeMap<>();
        List<CsvSnapshot.RowError> errors = new ArrayList<>();
        Map<String, Integer> leftOut = new TreeMap<>();
        Set<String> seen = new HashSet<>();
        Set<String> undecided = new HashSet<>();
        int cellsPerRow = headerNames.size();
        int numberIndex = headerNames.indexOf(keyOf(header, CanonicalField.EXTERNAL_ID));
        int rowNumber = 0;
        for (CSVRecord record : parser) {
            rowNumber++;
            requireOneLine(record, cellsPerRow);
            if (countedAsLeftOut(leftOut, leftOutCategories, record, categoryIndex, cellsPerRow)) {
                undecided.addAll(memberNumbersOfMalformed(record, numberIndex, cellsPerRow));
                continue;
            }
            CsvSnapshot.RowError shape = shapeErrorOf(record, rowNumber, cellsPerRow, numberIndex);
            if (shape != null) {
                errors.add(shape);
                continue;
            }
            addRow(rows, errors, seen, rowNumber, valuesOf(record, header), banding, ageFallback);
        }
        return new CsvSnapshot(rows, errors, ignoredColumns, leftOut, ageFallback, undecided);
    }

    // Two stray quotes join several lines into one record, and the members in it would look absent.
    private static void requireOneLine(CSVRecord record, int cellsPerRow) {
        if (record.size() != cellsPerRow
                && record.stream().anyMatch(cell -> cell.indexOf('\n') >= 0 || cell.indexOf('\r') >= 0)) {
            throw new SnapshotHeaderInvalidException("import.snapshot.unreadable", Map.of());
        }
    }

    private static List<String> memberNumbersOfMalformed(CSVRecord record, int numberIndex, int cellsPerRow) {
        return record.size() == cellsPerRow ? List.of() : memberNumbersIn(record, numberIndex, cellsPerRow);
    }

    // A left-out row is absent from the snapshot: only its category cell is read, and only counted.
    // In a row with too many or too few cells the category may sit shifted by exactly that difference.
    private static boolean countedAsLeftOut(Map<String, Integer> leftOut, Set<String> leftOutCategories,
                                            CSVRecord record, int categoryIndex, int cellsPerRow) {
        if (categoryIndex < 0 || leftOutCategories.isEmpty()) {
            return false;
        }
        int shifted = categoryIndex + record.size() - cellsPerRow;
        return countedAt(leftOut, leftOutCategories, record, categoryIndex)
                || shifted != categoryIndex && countedAt(leftOut, leftOutCategories, record, shifted);
    }

    private static boolean countedAt(Map<String, Integer> leftOut, Set<String> leftOutCategories,
                                     CSVRecord record, int index) {
        if (index < 0 || index >= record.size()) {
            return false;
        }
        String value = FormulaCharacters.withoutTheEscape(record.get(index).strip());
        if (!leftOutCategories.contains(value)) {
            return false;
        }
        leftOut.merge(value, 1, Integer::sum);
        return true;
    }

    private static <K> K keyOf(Map<K, CanonicalField> mapping, CanonicalField field) {
        return mapping.entrySet().stream()
                .filter(entry -> entry.getValue() == field)
                .map(Map.Entry::getKey)
                .findFirst().orElse(null);
    }

    private static CsvSnapshot.RowError shapeErrorOf(CSVRecord record, int rowNumber, int headerSize,
                                                     int numberIndex) {
        if (record.size() < headerSize) {
            return new CsvSnapshot.RowError(rowNumber, "import.snapshot.row.cellsMissing",
                    Map.of("expected", headerSize, "found", record.size()),
                    memberNumbersIn(record, numberIndex, headerSize));
        }
        if (record.size() > headerSize) {
            return new CsvSnapshot.RowError(rowNumber, "import.snapshot.row.cellsUnexpected",
                    Map.of("expected", headerSize, "found", record.size()),
                    memberNumbersIn(record, numberIndex, headerSize));
        }
        return null;
    }

    // A cell lost or added before the member number shifts it by at most the difference in cells.
    private static List<String> memberNumbersIn(CSVRecord record, int numberIndex, int cellsPerRow) {
        if (numberIndex < 0) {
            return List.of();
        }
        int shifted = numberIndex + record.size() - cellsPerRow;
        return IntStream.rangeClosed(Math.min(numberIndex, shifted), Math.max(numberIndex, shifted))
                .filter(index -> index >= 0 && index < record.size())
                .mapToObj(index -> FormulaCharacters.withoutTheEscape(record.get(index).strip()))
                .filter(MemberNumber::isUsable)
                .distinct()
                .toList();
    }

    private static Map<CanonicalField, String> valuesOf(CSVRecord record,
                                                        Map<String, CanonicalField> header) {
        Map<CanonicalField, String> values = new EnumMap<>(CanonicalField.class);
        header.forEach((column, field) ->
                values.put(field, FormulaCharacters.withoutTheEscape(record.get(column).strip())));
        return values;
    }

    private static Set<CanonicalField> requiredFields(AgeBanding banding) {
        Set<CanonicalField> required = EnumSet.copyOf(REQUIRED_FIELDS);
        if (banding.splitsAny()) {
            required.add(CanonicalField.BIRTH_DATE);
        }
        return required;
    }

    private static Map<String, CanonicalField> headerOf(List<String> headerNames,
                                                        Map<String, CanonicalField> columns,
                                                        Set<CanonicalField> required) {
        if (headerNames.isEmpty()) {
            throw new SnapshotHeaderInvalidException("import.snapshot.header.missing", Map.of());
        }
        Map<String, CanonicalField> header = new LinkedHashMap<>();
        Set<CanonicalField> claimed = EnumSet.noneOf(CanonicalField.class);
        for (String name : headerNames) {
            if (name == null || name.isBlank()) {
                continue;
            }
            CanonicalField field = columns.get(name.strip());
            if (field == null) {
                continue;
            }
            if (!claimed.add(field)) {
                throw new SnapshotHeaderInvalidException("import.snapshot.header.duplicateColumn",
                        Map.of("column", ReportedValue.printable(name.strip())));
            }
            header.put(name, field);
        }
        Set<CanonicalField> missing = EnumSet.copyOf(required);
        missing.removeAll(claimed);
        if (!missing.isEmpty()) {
            throw new SnapshotHeaderInvalidException("import.snapshot.header.missingField",
                    Map.of("missing", missing.stream().map(Enum::name).sorted().toList()));
        }
        return header;
    }

    private static List<String> ignoredColumns(List<String> headerNames,
                                               Map<String, CanonicalField> columns) {
        return headerNames.stream()
                .filter(name -> name != null && !name.isBlank())
                .map(String::strip)
                .filter(name -> !columns.containsKey(name))
                .distinct()
                .toList();
    }

    // A byte order mark and valid UTF-8 are facts about the bytes and outrank the caller's choice.
    // Which 8-bit encoding a file uses is not knowable from its content, so that one is chosen.
    private static String decoded(byte[] content, Charset chosen) {
        return text(decodedWith(content, chosen));
    }

    // ISO-8859-1 maps every byte, so a file that is not text decodes without complaint into control
    // characters no export writes — that is the only signal left that the bytes are not a roster.
    private static String text(String decoded) {
        for (int index = 0; index < decoded.length(); index++) {
            char character = decoded.charAt(index);
            if (character < 0x20 && character != '\t' && character != '\r' && character != '\n') {
                throw new SnapshotUploadUnsupportedException("import.snapshot.notText", Map.of());
            }
        }
        return decoded;
    }

    private static String decodedWith(byte[] content, Charset chosen) {
        if (startsWith(content, UTF_8_MARK)) {
            return new String(content, UTF_8_MARK.length, content.length - UTF_8_MARK.length,
                    StandardCharsets.UTF_8);
        }
        if (startsWith(content, UTF_16_LITTLE_ENDIAN_MARK)) {
            return utf16(content, StandardCharsets.UTF_16LE);
        }
        if (startsWith(content, UTF_16_BIG_ENDIAN_MARK)) {
            return utf16(content, StandardCharsets.UTF_16BE);
        }
        try {
            CharBuffer decoded = StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(content));
            return decoded.toString();
        } catch (CharacterCodingException e) {
            if (chosen.equals(StandardCharsets.UTF_8)) {
                throw new SnapshotHeaderInvalidException("import.snapshot.notEncoding", Map.of());
            }
            return new String(content, chosen);
        }
    }

    private static String utf16(byte[] content, Charset charset) {
        int markLength = UTF_16_LITTLE_ENDIAN_MARK.length;
        return new String(content, markLength, content.length - markLength, charset);
    }

    private static boolean startsWith(byte[] content, byte[] mark) {
        return content.length >= mark.length
                && Arrays.equals(content, 0, mark.length, mark, 0, mark.length);
    }
}
