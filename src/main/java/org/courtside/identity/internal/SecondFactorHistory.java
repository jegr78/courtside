package org.courtside.identity.internal;

import lombok.RequiredArgsConstructor;
import org.courtside.identity.AccountSecondFactors;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
class SecondFactorHistory implements AccountSecondFactors {

    private final MfaTotpRepository totp;
    private final JdbcClient jdbc;

    @Override
    @Transactional(readOnly = true)
    public List<Factor> factorsOf(UUID accountId) {
        if (accountId == null) {
            throw new IllegalStateException("The second factors need an account id");
        }
        List<Factor> factors = new ArrayList<>();
        if (totp.enabled(accountId)) {
            factors.add(new Factor(Kind.TOTP, null, null, totp.lastUsedAt(accountId).orElse(null)));
        }
        factors.addAll(jdbc.sql("""
                        SELECT credential.label, credential.created, credential.last_used
                        FROM user_credentials credential
                        JOIN user_entities holder ON holder.id = credential.user_entity_user_id
                        WHERE holder.account_id = :account ORDER BY credential.created, credential.credential_id
                        """)
                .param("account", accountId)
                .query((rs, row) -> new Factor(Kind.WEBAUTHN, rs.getString("label"),
                        rs.getTimestamp("created").toInstant(), rs.getTimestamp("last_used").toInstant()))
                .list());
        return List.copyOf(factors);
    }
}
