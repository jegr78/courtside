package org.courtside.credit;

import org.jspecify.annotations.NullMarked;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@NullMarked
public interface PersonCreditHistory {

    record Entry(UUID entryId, CreditEntryKind kind, int amountMinor, String currency, Instant recordedAt,
                 @Nullable String reason, @Nullable UUID bookingId, @Nullable String payPalOrderId) {
    }

    /** Every ledger entry of the account in the order it was recorded. */
    List<Entry> entriesOf(UUID accountId);
}
