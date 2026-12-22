package org.courtside.identity;

import org.jspecify.annotations.NullMarked;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@NullMarked
public interface AccountSecondFactors {

    enum Kind {
        TOTP,
        WEBAUTHN
    }

    /** An authenticator app has neither a name nor a time of creation. */
    record Factor(Kind kind, @Nullable String label, @Nullable Instant createdAt, @Nullable Instant lastUsedAt) {
    }

    List<Factor> factorsOf(UUID accountId);
}
