package org.courtside.booking.correction;

import org.courtside.booking.series.CancelScope;
import org.jspecify.annotations.NullMarked;
import org.jspecify.annotations.Nullable;

import java.util.Map;
import java.util.UUID;

/** What changes on a booking; a null note or card and an absent guest stay as they are, a blank note is removed. */
@NullMarked
public record BookingCorrection(CancelScope scope, @Nullable String note, Map<UUID, String> guestNames,
                                @Nullable UUID cardId) {

    public BookingCorrection {
        guestNames = Map.copyOf(guestNames);
    }
}
