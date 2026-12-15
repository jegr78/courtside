package org.courtside.identity.internal;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.courtside.config.PasswordResetTokenValidity;
import org.courtside.identity.AccountSessions;
import org.courtside.identity.UserAccount;
import org.courtside.identity.UserAccountRepository;
import org.courtside.shared.IssuedResetCode;
import org.courtside.shared.PasswordResetCodeIssuer;
import org.courtside.shared.PasswordResetRedeemed;
import org.courtside.shared.SecurityEventLog;
import org.courtside.shared.DatabaseDeadlines;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
class PasswordResetTokenService implements PasswordResetCodeIssuer {

    private final DatabaseDeadlines deadlines;
    private final PasswordResetTokenRepository tokens;
    private final UserAccountRepository accounts;
    private final PasswordResetTokenValidity validity;
    private final PasswordPolicy policy;
    private final PasswordEncoder passwordEncoder;
    private final AccountSessions sessions;
    private final SecurityEventLog securityEvents;
    private final ApplicationEventPublisher events;
    private final Clock clock;
    private final JdbcClient jdbc;
    private final RecoveryAccountGuard recoveryGuard;

    @Override
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public IssuedResetCode issueFor(UUID accountId, Runnable stillWanted) {
        recoveryGuard.lockAndRequireAvailable(accountId);
        stillWanted.run();
        UserAccount account = accounts.findById(accountId).orElseThrow(() ->
                new IllegalStateException("No account to mail a reset code for: " + accountId));
        String address = account.getPerson().getEmail();
        if (!account.isEnabled() || address == null || address.isBlank()) {
            throw new IllegalStateException(
                    "Account " + accountId + " cannot be reached with a reset code");
        }
        String code = ResetCodes.generate();
        Instant now = clock.instant();
        Instant expiresAt = now.plus(validity.resetCodeLifetime());
        lockIssuing(accountId);
        tokens.deleteForAccount(accountId);
        tokens.save(new PasswordResetToken(accountId, ResetCodes.fingerprint(code),
                ResetCodes.fingerprintOfAddress(address), account.getSecurityEpoch(),
                now, expiresAt));
        return new IssuedResetCode(address, account.getPerson().getFirstName(),
                account.getLocale(), account.getUsername(), code, expiresAt);
    }

    @Transactional
    void redeem(String code, String password) {
        PasswordResetToken token = tokens.findByCodeHash(ResetCodes.fingerprint(code)).orElseThrow(() -> {
            log.info("Password reset code refused: no outstanding code matches");
            return new ResetCodeInvalidException();
        });
        UUID accountId = token.getAccountId();
        if (token.hasExpiredBy(clock.instant())) {
            log.info("Password reset code refused for account {}: the code expired at {}", accountId,
                    token.getExpiresAt());
            throw new ResetCodeExpiredException();
        }
        UserAccount account = accounts.findById(accountId)
                .orElseThrow(() -> refused(accountId, "the account no longer exists"));
        if (!account.isEnabled()) {
            throw refused(accountId, "the account is disabled");
        }
        if (token.getSecurityEpoch() != account.getSecurityEpoch()) {
            throw refused(accountId, "the security epoch moved from " + token.getSecurityEpoch() + " to "
                    + account.getSecurityEpoch() + " since the code was mailed");
        }
        if (!token.stillDescribes(account)) {
            throw refused(accountId, "the address changed since the code was mailed");
        }
        requireAcceptable(password, account);
        try {
            recoveryGuard.lockAndRequireAvailable(accountId);
        } catch (ResetCodeInvalidException pending) {
            throw refused(accountId, "an MFA recovery is pending");
        }
        if (tokens.deleteByCodeHash(token.getCodeHash()) != 1) {
            throw refused(accountId, "the code was spent or replaced by a concurrent request");
        }
        if (accounts.replacePasswordAfterReset(accountId, token.getSecurityEpoch(),
                passwordEncoder.encode(password)) != 1) {
            throw refused(accountId, "the account changed while its password was being replaced ("
                    + jdbc.sql("SELECT 'enabled ' || enabled || ', security epoch ' || security_epoch"
                            + " FROM user_account WHERE id = :id").param("id", accountId).query(String.class).single()
                    + ", code epoch " + token.getSecurityEpoch() + ")");
        }
        sessions.endFor(account.getUsername());
        securityEvents.credentialChangedAfterCommit(account.getId(), null,
                SecurityEventLog.CredentialChange.PERMANENT_PASSWORD_REPLACED);
        events.publishEvent(new PasswordResetRedeemed(account.getId()));
    }

    private static ResetCodeInvalidException refused(UUID accountId, String reason) {
        log.info("Password reset code refused for account {}: {}", accountId, reason);
        return new ResetCodeInvalidException();
    }

    private void requireAcceptable(String password, UserAccount account) {
        try {
            policy.requireUnguessable(password, account);
        } catch (ReusedCredentialException reused) {
            throw new GuessablePasswordException();
        }
    }

    private void lockIssuing(UUID accountId) {
        jdbc.sql("SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))) lock")
                .param("key", "PASSWORD_RESET_TOKEN:" + accountId)
                .query(Long.class)
                .single();
    }

    @Transactional
    void deleteExpired() {
        deadlines.allowMaintenanceStatements();
        tokens.deleteExpired(clock.instant());
    }
}
