package org.courtside.identity.internal;

import lombok.RequiredArgsConstructor;
import org.courtside.shared.DatabaseDeadlines;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.ZoneOffset;

@Component
@RequiredArgsConstructor
class LoginAttemptCleanup {

    private final DatabaseDeadlines deadlines;
    private final JdbcClient jdbc;
    private final LoginProtectionProperties properties;
    private final PasswordResetMailProperties recoveryMail;
    private final Clock clock;

    @Transactional
    public void deleteExpiredAttempts() {
        deadlines.allowMaintenanceStatements();
        Duration reminders = recoveryMail.window().multipliedBy(2);
        Duration retention = properties.retention().compareTo(reminders) > 0 ? properties.retention() : reminders;
        jdbc.sql("DELETE FROM login_attempt_limit WHERE scope <> 'FACTOR' AND window_started_at < :cutoff")
                .param("cutoff", clock.instant().minus(retention).atOffset(ZoneOffset.UTC))
                .update();
        jdbc.sql("""
                        DELETE FROM login_attempt_limit
                        WHERE scope = 'FACTOR' AND window_started_at < :cutoff
                            AND (blocked_until IS NULL OR blocked_until < :now)
                        """)
                .param("cutoff", clock.instant().minus(properties.factor().retention()).atOffset(ZoneOffset.UTC))
                .param("now", clock.instant().atOffset(ZoneOffset.UTC))
                .update();
    }
}
