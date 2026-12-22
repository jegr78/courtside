package org.courtside.shared;

import org.jspecify.annotations.NullMarked;

import java.util.List;
import java.util.UUID;

@NullMarked
public record BookingCorrected(UUID bookingId, UUID correctedByAccountId, List<String> changedFields)
        implements DomainEventRecord {

    static final String TYPE = "booking.booking.corrected";

    public BookingCorrected {
        changedFields = List.copyOf(changedFields);
    }

    @Override
    public String eventType() {
        return TYPE;
    }

    @Override
    public UUID subjectId() {
        return bookingId;
    }
}
