package org.courtside.dataexchange.internal;

import org.courtside.dataexchange.CanonicalField;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** {@code undecidedNumbers} are the cells holding the member number of a malformed row that may be a left-out one. */
public record CsvSnapshot(List<SnapshotRow> rows, List<RowError> errors, List<String> ignoredColumns,
                          Map<String, Integer> leftOutRows, Map<String, Integer> ageFallbackRows,
                          Set<String> undecidedNumbers) {

    public CsvSnapshot {
        rows = List.copyOf(rows);
        errors = List.copyOf(errors);
        ignoredColumns = List.copyOf(ignoredColumns);
        leftOutRows = Map.copyOf(leftOutRows);
        ageFallbackRows = Map.copyOf(ageFallbackRows);
        undecidedNumbers = Set.copyOf(undecidedNumbers);
    }

    public CsvSnapshot(List<SnapshotRow> rows, List<RowError> errors, List<String> ignoredColumns,
                       Map<String, Integer> leftOutRows) {
        this(rows, errors, ignoredColumns, leftOutRows, Map.of(), Set.of());
    }

    public record SnapshotRow(int rowNumber, String externalId, Map<CanonicalField, String> values,
                              UUID bandedTypeId) {

        public SnapshotRow {
            values = Map.copyOf(values);
        }

        public SnapshotRow(int rowNumber, String externalId, Map<CanonicalField, String> values) {
            this(rowNumber, externalId, values, null);
        }
    }

    /** {@code memberNumbers} are the cells of an unreadable row in which its member number may stand. */
    public record RowError(int rowNumber, String code, Map<String, Object> params, List<String> memberNumbers) {

        public RowError {
            params = Map.copyOf(params);
            memberNumbers = List.copyOf(memberNumbers);
        }

        public RowError(int rowNumber, String code, Map<String, Object> params) {
            this(rowNumber, code, params, List.of());
        }
    }
}
