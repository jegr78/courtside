package org.courtside.dataexchange;

import lombok.RequiredArgsConstructor;
import org.courtside.dataexchange.internal.AgeBandEntry;
import org.courtside.dataexchange.internal.ExternalReferenceRepository;
import org.courtside.dataexchange.internal.ImportSource;
import org.courtside.dataexchange.internal.ImportRunRepository;
import org.courtside.dataexchange.internal.ImportSourceRepository;
import org.courtside.dataexchange.internal.ReportedValue;
import org.courtside.member.MemberService;
import org.courtside.shared.Characters;
import org.courtside.shared.SqlConstraintViolation;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.lang.reflect.RecordComponent;
import java.time.Clock;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ImportSourceService {

    private static final Set<CanonicalField> REQUIRED_COLUMNS =
            EnumSet.of(CanonicalField.EXTERNAL_ID, CanonicalField.FIRST_NAME,
                    CanonicalField.LAST_NAME);
    private static final String UNIQUE_KEY_CONSTRAINT = "import_source_unique_key";
    private static final int MAX_KEY_LENGTH = 40;
    private static final int MAX_DISPLAY_NAME_LENGTH = 80;
    private static final int MAX_ENTRY_LENGTH = 120;
    private static final int MAX_MEMBERSHIP_TYPE_MAPPINGS = 200;
    private static final int MAX_COLUMNS = 200;
    private static final int MAX_AGE_BOUND = 150;

    // Read off the record rather than listed, so a field added to the configuration is reported the
    // day it is added. The log names which part moved and never what it moved to.
    private static final List<RecordComponent> DESCRIBED_FIELDS =
            Arrays.stream(SourceConfiguration.class.getRecordComponents())
                    .filter(component -> !component.getName().equals("sourceId"))
                    .toList();

    private final ImportSourceRepository sources;
    private final ExternalReferenceRepository references;
    private final ImportRunRepository runs;
    private final MemberService memberships;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    public List<SourceConfiguration> all() {
        return sources.findAllByOrderBySourceKeyAsc().stream()
                .map(ImportSourceService::toConfiguration)
                .toList();
    }

    public SourceConfiguration configurationOf(UUID sourceId) {
        return toConfiguration(require(sourceId));
    }

    // Whoever holds this row decides alone what this source's previews look like, so two uploads
    // arriving together queue instead of both believing they superseded the other.
    @Transactional
    public SourceConfiguration configurationForUpdate(UUID sourceId) {
        if (sourceId == null) {
            throw new IllegalStateException("An import source must be named by an id");
        }
        return toConfiguration(sources.findWithLockById(sourceId).orElseThrow(() ->
                new ImportSourceNotFoundException("No import source with id " + sourceId)));
    }

    @Transactional
    public SourceConfiguration create(String sourceKey, String displayName, String separator,
                                      String encoding, ColumnLayout layout,
                                      Map<String, UUID> membershipTypes,
                                      Collection<String> leftOutCategories,
                                      Map<String, List<AgeBand>> ageBands,
                                      UUID defaultMembershipTypeId,
                                      Set<CanonicalField> ownedFields, int removalWarningPercent) {
        ColumnLayout storedLayout = usableLayout(layout);
        Map<String, UUID> storedTypes = strippedMembershipTypes(membershipTypes);
        Set<String> storedLeftOut = usableLeftOutCategories(leftOutCategories, storedTypes);
        requireUsable(storedTypes, defaultMembershipTypeId, ownedFields, removalWarningPercent);
        Map<String, List<AgeBand>> storedBands = usableAgeBands(ageBands, storedTypes, ownedFields, storedLayout);
        ImportSource source = new ImportSource(clock.instant());
        source.changeTo(requiredKey(sourceKey), requiredDisplayName(displayName),
                requiredSeparator(separator), requiredEncoding(encoding), storedLayout, storedTypes,
                storedLeftOut, storedBands, defaultMembershipTypeId, ownedFields, removalWarningPercent);
        SourceConfiguration described = toConfiguration(saveOrRejectTakenKey(source));
        events.publishEvent(
                new DataExchangeEvent.SourceDescribed(described.sourceId(), described.sourceKey()));
        return described;
    }

    @Transactional
    public SourceConfiguration change(UUID sourceId, String sourceKey, String displayName,
                                      String separator, String encoding, ColumnLayout layout,
                                      Map<String, UUID> membershipTypes,
                                      Collection<String> leftOutCategories,
                                      Map<String, List<AgeBand>> ageBands,
                                      UUID defaultMembershipTypeId,
                                      Set<CanonicalField> ownedFields, int removalWarningPercent,
                                      boolean columnModeChangeConfirmed) {
        ColumnLayout storedLayout = usableLayout(layout);
        Map<String, UUID> storedTypes = strippedMembershipTypes(membershipTypes);
        Set<String> storedLeftOut = usableLeftOutCategories(leftOutCategories, storedTypes);
        requireUsable(storedTypes, defaultMembershipTypeId, ownedFields, removalWarningPercent);
        Map<String, List<AgeBand>> storedBands = usableAgeBands(ageBands, storedTypes, ownedFields, storedLayout);
        ImportSource source = require(sourceId);
        SourceConfiguration before = toConfiguration(source);
        requireConfirmedModeChange(before.columnMode(), storedLayout.mode(), columnModeChangeConfirmed);
        source.changeTo(requiredKey(sourceKey), requiredDisplayName(displayName),
                requiredSeparator(separator), requiredEncoding(encoding), storedLayout, storedTypes,
                storedLeftOut, storedBands, defaultMembershipTypeId, ownedFields, removalWarningPercent);
        SourceConfiguration after = toConfiguration(saveOrRejectTakenKey(source));
        List<String> changedFields = differingFields(before, after);
        if (!changedFields.isEmpty()) {
            events.publishEvent(new DataExchangeEvent.SourceChanged(after.sourceId(),
                    after.sourceKey(), changedFields));
        }
        return after;
    }

    @Transactional
    public void delete(UUID sourceId) {
        ImportSource source = require(sourceId);
        if (references.existsBySourceId(source.getId())) {
            throw new ImportSourceInUseException(
                    "Import source " + source.getId() + " still holds external references");
        }
        if (runs.existsBySourceId(source.getId())) {
            throw new ImportSourceInUseException(
                    "Import source " + source.getId() + " has been executed against");
        }
        sources.delete(source);
        events.publishEvent(
                new DataExchangeEvent.SourceDeleted(source.getId(), source.getSourceKey()));
    }

    private static List<String> differingFields(SourceConfiguration before, SourceConfiguration after) {
        return DESCRIBED_FIELDS.stream()
                .filter(field -> !Objects.equals(valueOf(field, before), valueOf(field, after)))
                .map(RecordComponent::getName)
                .toList();
    }

    private static Object valueOf(RecordComponent field, SourceConfiguration configuration) {
        try {
            return field.getAccessor().invoke(configuration);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("Cannot read " + field.getName() + " of a source", e);
        }
    }

    private void requireUsable(Map<String, UUID> membershipTypes, UUID defaultMembershipTypeId,
                               Set<CanonicalField> ownedFields, int removalWarningPercent) {
        requireOwnableFields(ownedFields);
        requireKnownMembershipTypes(membershipTypes);
        requireKnownDefaultMembershipType(defaultMembershipTypeId);
        requirePercentage(removalWarningPercent);
    }

    private static ColumnLayout usableLayout(ColumnLayout layout) {
        ColumnLayout given = layout == null ? ColumnLayout.headers(Map.of()) : layout;
        if (given.mode() == ColumnMode.HEADER) {
            if (!given.positions().isEmpty() || given.columnCount() != null) {
                throw new ImportSourceInvalidException("import.source.positions.unexpected",
                        Map.of("field", "positions"));
            }
            Map<String, CanonicalField> headers = strippedColumns(given.headers());
            requireCompleteColumns(headers);
            requireUnambiguousColumns(headers);
            return ColumnLayout.headers(headers);
        }
        if (!given.headers().isEmpty()) {
            throw new ImportSourceInvalidException("import.source.columns.unexpected",
                    Map.of("field", "columns"));
        }
        int columnCount = requiredColumnCount(given.columnCount());
        requirePositionsWithin(given.positions(), columnCount);
        requireCompleteFields(given.positions().values(), "positions", "import.source.positions.incomplete");
        requireUnambiguousFields(given.positions().values(), "positions", "import.source.positions.ambiguous");
        return ColumnLayout.positions(Map.copyOf(given.positions()), columnCount);
    }

    private static int requiredColumnCount(Integer columnCount) {
        if (columnCount == null || columnCount < 1 || columnCount > MAX_COLUMNS) {
            throw new ImportSourceInvalidException("import.source.columnCount.outOfRange",
                    Map.of("field", "columnCount", "maxColumns", MAX_COLUMNS));
        }
        return columnCount;
    }

    private static void requirePositionsWithin(Map<Integer, CanonicalField> positions, int columnCount) {
        positions.forEach((position, field) -> {
            if (position == null || field == null || position < 1 || position > columnCount) {
                throw new ImportSourceInvalidException("import.source.positions.outOfRange",
                        Map.of("field", "positions", "position", position == null ? 0 : position,
                                "columnCount", columnCount));
            }
        });
    }

    // Switching how a file is read changes what every column of the next snapshot means.
    private static void requireConfirmedModeChange(ColumnMode stored, ColumnMode requested, boolean confirmed) {
        if (stored != requested && !confirmed) {
            throw new ImportSourceInvalidException("import.source.columnMode.changeUnconfirmed",
                    Map.of("field", "columnMode", "from", stored.name(), "to", requested.name()));
        }
    }

    private void requireKnownDefaultMembershipType(UUID defaultMembershipTypeId) {
        if (defaultMembershipTypeId == null || !memberships.knowsMembershipType(defaultMembershipTypeId)) {
            throw new ImportSourceInvalidException("import.source.defaultMembershipType.unknown",
                    Map.of("field", "defaultMembershipTypeId"));
        }
    }

    private static void requireCompleteColumns(Map<String, CanonicalField> columns) {
        requireCompleteFields(requiredColumns(columns).values(), "columns", "import.source.columns.incomplete");
    }

    private static void requireUnambiguousColumns(Map<String, CanonicalField> columns) {
        requireUnambiguousFields(columns.values(), "columns", "import.source.columns.ambiguous");
    }

    private static void requireCompleteFields(Collection<CanonicalField> fields, String field, String code) {
        Set<CanonicalField> missing = EnumSet.copyOf(REQUIRED_COLUMNS);
        missing.removeAll(fields);
        if (!missing.isEmpty()) {
            throw new ImportSourceInvalidException(code,
                    Map.of("field", field, "missing", missing.stream().map(Enum::name).sorted().toList()));
        }
    }

    private static void requireUnambiguousFields(Collection<CanonicalField> fields, String field, String code) {
        Set<CanonicalField> seen = EnumSet.noneOf(CanonicalField.class);
        fields.stream()
                .filter(candidate -> !seen.add(candidate))
                .findFirst()
                .ifPresent(duplicate -> {
                    throw new ImportSourceInvalidException(code,
                            Map.of("field", field, "canonicalField", duplicate.name()));
                });
    }

    private static void requireOwnableFields(Set<CanonicalField> ownedFields) {
        if (requiredOwnedFields(ownedFields).contains(CanonicalField.EXTERNAL_ID)) {
            throw new ImportSourceInvalidException("import.source.ownedFields.externalId",
                    Map.of("field", "ownedFields"));
        }
        if (requiredOwnedFields(ownedFields).contains(CanonicalField.BIRTH_DATE)) {
            throw new ImportSourceInvalidException("import.source.ownedFields.birthDate",
                    Map.of("field", "ownedFields"));
        }
    }

    // A split acts on every import, so it needs the source to keep the type current; otherwise it
    // would decide only when a person is created and then never again.
    private Map<String, List<AgeBand>> usableAgeBands(Map<String, List<AgeBand>> ageBands,
                                                      Map<String, UUID> membershipTypes,
                                                      Set<CanonicalField> ownedFields,
                                                      ColumnLayout layout) {
        Map<String, List<AgeBand>> given = ageBands == null ? Map.of() : ageBands;
        if (given.isEmpty()) {
            return Map.of();
        }
        requireBirthDateForAgeBands(given, layout.headers().values(), layout.positions().values());
        if (!requiredOwnedFields(ownedFields).contains(CanonicalField.MEMBERSHIP_TYPE)) {
            throw new ImportSourceInvalidException("import.source.ageBands.membershipTypeNotOwned",
                    Map.of("field", "ageBands"));
        }
        Map<String, List<AgeBand>> stripped = strippedKeys(given, "ageBands",
                "import.source.ageBands.valueUnusable", "import.source.ageBands.valueRepeated");
        if (stripped.values().stream().mapToInt(bands -> bands == null ? 0 : bands.size()).sum()
                > MAX_MEMBERSHIP_TYPE_MAPPINGS) {
            throw new ImportSourceInvalidException("import.source.ageBands.tooMany",
                    Map.of("field", "ageBands", "maxEntries", MAX_MEMBERSHIP_TYPE_MAPPINGS));
        }
        Map<String, List<AgeBand>> usable = new LinkedHashMap<>();
        stripped.forEach((value, bands) -> {
            Map<String, Object> where = Map.of("field", "ageBands", "value", value);
            if (!membershipTypes.containsKey(value)) {
                throw new ImportSourceInvalidException("import.source.ageBands.fallbackMissing", where);
            }
            List<AgeBand> ordered = (bands == null ? List.<AgeBand>of() : bands).stream()
                    .sorted(Comparator.comparingInt(AgeBand::fromAge)).toList();
            if (ordered.isEmpty() || ordered.getFirst().fromAge() != 0) {
                throw new ImportSourceInvalidException("import.source.ageBands.startsAtZero", where);
            }
            for (int index = 0; index < ordered.size(); index++) {
                AgeBand band = ordered.get(index);
                if (band.fromAge() > MAX_AGE_BOUND) {
                    throw new ImportSourceInvalidException("import.source.ageBands.boundOutOfRange",
                            Map.of("field", "ageBands", "value", value, "maxAge", MAX_AGE_BOUND));
                }
                if (index > 0 && ordered.get(index - 1).fromAge() == band.fromAge()) {
                    throw new ImportSourceInvalidException("import.source.ageBands.boundRepeated", where);
                }
                if (band.membershipTypeId() == null || !memberships.knowsMembershipType(band.membershipTypeId())) {
                    throw new ImportSourceInvalidException("import.source.ageBands.membershipTypeUnknown", where);
                }
            }
            usable.put(value, ordered);
        });
        return usable;
    }

    static void requireBirthDateForAgeBands(Map<String, List<AgeBand>> ageBands,
                                            Collection<CanonicalField> headers,
                                            Collection<CanonicalField> positions) {
        if (!ageBands.isEmpty() && !headers.contains(CanonicalField.BIRTH_DATE)
                && !positions.contains(CanonicalField.BIRTH_DATE)) {
            throw new ImportSourceInvalidException("import.source.ageBands.birthDateNotMapped",
                    Map.of("field", "ageBands"));
        }
    }

    private void requireKnownMembershipTypes(Map<String, UUID> membershipTypes) {
        Map<String, UUID> requested = requiredMembershipTypes(membershipTypes);
        if (requested.size() > MAX_MEMBERSHIP_TYPE_MAPPINGS) {
            throw new ImportSourceInvalidException("import.source.membershipTypes.tooMany",
                    Map.of("field", "membershipTypes", "maxEntries", MAX_MEMBERSHIP_TYPE_MAPPINGS));
        }
        requested.forEach((value, typeId) -> {
            if (typeId == null || !memberships.knowsMembershipType(typeId)) {
                throw new ImportSourceInvalidException("import.source.membershipType.unknown",
                        Map.of("field", "membershipTypes", "sourceValue", ReportedValue.printable(value)));
            }
        });
    }

    private static void requirePercentage(int removalWarningPercent) {
        if (removalWarningPercent < 0 || removalWarningPercent > 100) {
            throw new ImportSourceInvalidException("import.source.removalWarningPercent.outOfRange",
                    Map.of("field", "removalWarningPercent"));
        }
    }

    private ImportSource require(UUID sourceId) {
        if (sourceId == null) {
            throw new IllegalStateException("An import source must be named by an id");
        }
        return sources.findById(sourceId).orElseThrow(() ->
                new ImportSourceNotFoundException("No import source with id " + sourceId));
    }

    private ImportSource saveOrRejectTakenKey(ImportSource source) {
        try {
            return sources.saveAndFlush(source);
        } catch (DataIntegrityViolationException e) {
            if (SqlConstraintViolation.matches(
                    e, SqlConstraintViolation.UNIQUE_VIOLATION, UNIQUE_KEY_CONSTRAINT)) {
                throw new ImportSourceKeyTakenException(
                        "Import source key '" + source.getSourceKey() + "' is already taken", e);
            }
            throw e;
        }
    }

    private static Map<String, CanonicalField> requiredColumns(Map<String, CanonicalField> columns) {
        if (columns == null || columns.isEmpty()) {
            throw new ImportSourceInvalidException("import.source.columns.incomplete",
                    Map.of("field", "columns"));
        }
        return columns;
    }

    private static Map<String, UUID> requiredMembershipTypes(Map<String, UUID> membershipTypes) {
        return membershipTypes == null ? Map.of() : membershipTypes;
    }

    private static Set<CanonicalField> requiredOwnedFields(Set<CanonicalField> ownedFields) {
        return ownedFields == null ? Set.of() : ownedFields;
    }

    private static String requiredKey(String sourceKey) {
        return requiredText(sourceKey, MAX_KEY_LENGTH, "import.source.sourceKey.blank",
                "import.source.sourceKey.tooLong", "sourceKey");
    }

    private static String requiredDisplayName(String displayName) {
        return requiredText(displayName, MAX_DISPLAY_NAME_LENGTH, "import.source.displayName.blank",
                "import.source.displayName.tooLong", "displayName");
    }

    private static String requiredText(String value, int maxLength, String blankCode,
                                       String tooLongCode, String field) {
        if (value == null || value.isBlank()) {
            throw new ImportSourceInvalidException(blankCode, Map.of("field", field));
        }
        String stripped = value.strip();
        if (Characters.countOf(stripped) > maxLength) {
            throw new ImportSourceInvalidException(tooLongCode,
                    Map.of("field", field, "maxLength", maxLength));
        }
        return stripped;
    }

    // The file's headers arrive stripped, so a mapping stored with padding would silently never
    // match the column it names.
    private static Map<String, CanonicalField> strippedColumns(Map<String, CanonicalField> columns) {
        return strippedKeys(requiredColumns(columns), "columns",
                "import.source.columns.headerUnusable", "import.source.columns.headerRepeated");
    }

    private static Map<String, UUID> strippedMembershipTypes(Map<String, UUID> membershipTypes) {
        return strippedKeys(requiredMembershipTypes(membershipTypes), "membershipTypes",
                "import.source.membershipTypes.valueUnusable",
                "import.source.membershipTypes.valueRepeated");
    }

    // A value both mapped and left out would make the same row a member and absent at once.
    private static Set<String> usableLeftOutCategories(Collection<String> leftOutCategories,
                                                       Map<String, UUID> membershipTypes) {
        Collection<String> given = leftOutCategories == null ? List.of() : leftOutCategories;
        if (given.size() > MAX_MEMBERSHIP_TYPE_MAPPINGS) {
            throw new ImportSourceInvalidException("import.source.leftOutCategories.tooMany",
                    Map.of("field", "leftOutCategories", "maxEntries", MAX_MEMBERSHIP_TYPE_MAPPINGS));
        }
        Set<String> stripped = new LinkedHashSet<>();
        for (String value : given) {
            String usable = usableEntry(value, "import.source.leftOutCategories.valueUnusable",
                    "leftOutCategories");
            if (!stripped.add(usable)) {
                throw new ImportSourceInvalidException("import.source.leftOutCategories.valueRepeated",
                        Map.of("field", "leftOutCategories", "value", usable));
            }
            if (membershipTypes.containsKey(usable)) {
                throw new ImportSourceInvalidException("import.source.leftOutCategories.alsoMapped",
                        Map.of("field", "leftOutCategories", "value", usable));
            }
        }
        return stripped;
    }

    // Two keys that differ only in their padding are one key once stored, and taking the last of
    // them would drop a mapping the club sent and answer as though it had been kept.
    private static <T> Map<String, T> strippedKeys(Map<String, T> entries, String field,
                                                   String unusableCode, String repeatedCode) {
        Map<String, T> stripped = new LinkedHashMap<>();
        entries.forEach((key, value) -> {
            String usable = usableEntry(key, unusableCode, field);
            if (stripped.put(usable, value) != null) {
                throw new ImportSourceInvalidException(repeatedCode,
                        Map.of("field", field, "value", usable));
            }
        });
        return stripped;
    }

    private static String usableEntry(String value, String code, String field) {
        String stripped = value == null ? "" : value.strip();
        if (stripped.isEmpty() || Characters.countOf(stripped) > MAX_ENTRY_LENGTH
                || stripped.codePoints().anyMatch(Character::isISOControl)) {
            throw new ImportSourceInvalidException(code,
                    Map.of("field", field, "value", ReportedValue.printable(stripped),
                            "maxLength", MAX_ENTRY_LENGTH));
        }
        return stripped;
    }

    // Only what cannot work is refused: a line break ends a record and a quote opens a cell, so
    // neither can also divide one. Which of the rest a club's system writes is the club's to say.
    private static String requiredSeparator(String separator) {
        String given = separator == null ? "" : separator;
        if (given.length() != 1 || "\n\r\"".indexOf(given.charAt(0)) >= 0
                || Character.isSurrogate(given.charAt(0))) {
            throw new ImportSourceInvalidException("import.source.separatorUnusable",
                    Map.of("separator", ReportedValue.printable(given)));
        }
        return given;
    }

    // Resolving proves the platform has it; the canonical name is stored so a club's alias and
    // the name the instance reports are never two different-looking answers to one question.
    private static String requiredEncoding(String encoding) {
        return SupportedEncodings.resolve(encoding).name();
    }

    private static Map<String, List<AgeBand>> ageBandsOf(ImportSource source) {
        return source.getAgeBands().stream().collect(Collectors.groupingBy(AgeBandEntry::getSourceValue,
                Collectors.mapping(entry -> new AgeBand(entry.getLowerBound(), entry.getMembershipTypeId()),
                        Collectors.toList())));
    }

    private static SourceConfiguration toConfiguration(ImportSource source) {
        return new SourceConfiguration(source.getId(), source.getSourceKey(),
                source.getDisplayName(), source.getSeparator().charAt(0), source.getEncoding(),
                source.getColumnMode(), Map.copyOf(source.getColumns()),
                Map.copyOf(source.getPositions()), source.getColumnCount(),
                Map.copyOf(source.getMembershipTypes()), Set.copyOf(source.getLeftOutCategories()),
                ageBandsOf(source), source.getDefaultMembershipTypeId(),
                new HashSet<>(source.getOwnedFields()), source.getRemovalWarningPercent());
    }
}
