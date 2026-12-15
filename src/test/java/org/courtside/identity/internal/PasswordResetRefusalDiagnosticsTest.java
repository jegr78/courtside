package org.courtside.identity.internal;

import org.courtside.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

@ExtendWith(OutputCaptureExtension.class)
class PasswordResetRefusalDiagnosticsTest extends AbstractIntegrationTest {

    private static final String PASSWORD = "an-unguessable-replacement-for-the-test";

    @Autowired
    private PasswordResetTokenService tokens;

    @MockitoBean
    private BreachedPasswordLookup breachedPasswords;

    @Autowired
    private JdbcClient jdbc;

    @Test
    void givenNoOutstandingCode_whenItIsRedeemed_thenTheRefusalSaysSo(CapturedOutput output) {
        // when / then
        assertThatThrownBy(() -> tokens.redeem("ABCD-EFGH-JKLM", PASSWORD))
                .isInstanceOf(ResetCodeInvalidException.class);
        assertThat(output.getOut()).contains("Password reset code refused: no outstanding code matches");
    }

    @Test
    void givenADisabledAccount_whenItsCodeIsRedeemed_thenTheRefusalNamesTheAccountAndTheReason(CapturedOutput output) {
        // given
        UUID account = account();
        String code = tokens.issueFor(account, () -> { }).code();
        jdbc.sql("UPDATE user_account SET enabled = false WHERE id = :id").param("id", account).update();

        // when / then
        assertRefused(code, output, account, "the account is disabled");
    }

    @Test
    void givenASecurityChangeAfterMailing_whenTheCodeIsRedeemed_thenTheRefusalNamesBothEpochs(CapturedOutput output) {
        // given
        UUID account = account();
        String code = tokens.issueFor(account, () -> { }).code();
        long issued = epochOf(account);
        jdbc.sql("UPDATE user_account SET security_epoch = security_epoch + 1 WHERE id = :id")
                .param("id", account).update();

        // when / then
        assertRefused(code, output, account,
                "the security epoch moved from " + issued + " to " + (issued + 1) + " since the code was mailed");
    }

    @Test
    void givenACorrectedAddress_whenTheCodeIsRedeemed_thenTheRefusalSaysTheAddressChanged(CapturedOutput output) {
        // given
        UUID account = account();
        String code = tokens.issueFor(account, () -> { }).code();
        jdbc.sql("UPDATE person SET email = :email WHERE id = :id")
                .param("id", account).param("email", "corrected." + account + "@example.org").update();

        // when / then
        assertRefused(code, output, account, "the address changed since the code was mailed");
    }

    @Test
    void givenAPendingMfaRecovery_whenTheCodeIsRedeemed_thenTheRefusalNamesIt(CapturedOutput output) {
        // given
        UUID account = account();
        String code = tokens.issueFor(account, () -> { }).code();
        jdbc.sql("INSERT INTO account_mfa (account_id, recovery_pending) VALUES (:id, true)")
                .param("id", account).update();

        // when / then
        assertRefused(code, output, account, "an MFA recovery is pending");
    }

    @Test
    void givenASecurityChangeDuringTheRedemption_whenThePasswordIsReplaced_thenTheRefusalNamesTheRace(
            CapturedOutput output) {
        // given
        UUID account = account();
        String code = tokens.issueFor(account, () -> { }).code();
        long issued = epochOf(account);
        when(breachedPasswords.isBreached(anyString())).thenAnswer(invocation -> {
            jdbc.sql("UPDATE user_account SET security_epoch = security_epoch + 1 WHERE id = :id")
                    .param("id", account).update();
            return false;
        });

        // when / then
        assertRefused(code, output, account, "the account changed while its password was being replaced (enabled true, "
                + "security epoch " + (issued + 1) + ", code epoch " + issued + ")");
    }

    @Test
    void givenAnExpiredCode_whenItIsRedeemed_thenTheRefusalSaysWhenItExpired(CapturedOutput output) {
        // given
        UUID account = account();
        String code = tokens.issueFor(account, () -> { }).code();
        jdbc.sql("""
                        UPDATE password_reset_token
                        SET created_at = TIMESTAMPTZ '2020-01-01 10:00:00Z', expires_at = TIMESTAMPTZ '2020-01-01 10:15:00Z'
                        WHERE account_id = :id
                        """)
                .param("id", account).update();

        // when / then
        assertThatThrownBy(() -> tokens.redeem(code, PASSWORD)).isInstanceOf(ResetCodeExpiredException.class);
        assertThat(output.getOut())
                .as("an expired code leaves when it expired")
                .contains("Password reset code refused for account " + account + ": the code expired at 2020-01-01T10:15:00Z");
    }

    private void assertRefused(String code, CapturedOutput output, UUID account, String reason) {
        assertThatThrownBy(() -> tokens.redeem(code, PASSWORD)).isInstanceOf(ResetCodeInvalidException.class);
        assertThat(output.getOut())
                .as("a refused code leaves which check refused it and for which account")
                .contains("Password reset code refused for account " + account + ": " + reason);
    }

    private long epochOf(UUID account) {
        return jdbc.sql("SELECT security_epoch FROM user_account WHERE id = :id")
                .param("id", account).query(Long.class).single();
    }

    private UUID account() {
        UUID accountId = UUID.randomUUID();
        jdbc.sql("""
                        INSERT INTO person (id, first_name, last_name, email)
                        VALUES (:id, 'Jane', 'Doe', :email)
                        """)
                .param("id", accountId).param("email", accountId + "@example.org").update();
        jdbc.sql("""
                        INSERT INTO user_account (id, person_id, username, locale, enabled,
                            password_change_required)
                        VALUES (:id, :id, :username, 'de', true, true)
                        """)
                .param("id", accountId).param("username", "doe." + accountId).update();
        return accountId;
    }
}
