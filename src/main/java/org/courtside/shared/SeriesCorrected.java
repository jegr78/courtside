package org.courtside.shared;

import org.jspecify.annotations.NullMarked;

import java.util.List;
import java.util.UUID;

@NullMarked
public record SeriesCorrected(UUID seriesId, List<UUID> bookingIds, List<UUID> cardChangedBookingIds,
                              UUID correctedByAccountId, List<String> changedFields) implements DomainEventRecord {

    static final String TYPE = "booking.series.corrected";

    public SeriesCorrected {
        bookingIds = List.copyOf(bookingIds);
        cardChangedBookingIds = List.copyOf(cardChangedBookingIds);
        changedFields = List.copyOf(changedFields);
    }

    @Override
    public String eventType() {
        return TYPE;
    }

    @Override
    public UUID subjectId() {
        return seriesId;
    }
}
