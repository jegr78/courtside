package org.courtside.notification.internal;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import java.util.UUID;

@Component
@RequiredArgsConstructor
class CredentialRecoveryBoundary {

    private final JdbcClient jdbc;

    boolean crossed(UUID record, UUID account) {
        return jdbc.sql("""
                SELECT EXISTS (
                    SELECT 1 FROM message_record credential
                    JOIN message_record recovery ON recovery.account_id = credential.account_id
                    WHERE credential.id = :id AND credential.account_id = :account
                      AND recovery.kind = 'ACCOUNT_MFA_RECOVERY_CODE'
                      AND recovery.queued_seq > credential.queued_seq)
                """).param("id", record).param("account", account)
                .query(Boolean.class).single();
    }
}
