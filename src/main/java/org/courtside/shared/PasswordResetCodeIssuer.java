package org.courtside.shared;

import java.util.UUID;

public interface PasswordResetCodeIssuer {

    // Commits the code before it returns; stillWanted runs under the account lock and throws to refuse it.
    IssuedResetCode issueFor(UUID accountId, Runnable stillWanted);
}
