package org.courtside.credit.internal;

import lombok.RequiredArgsConstructor;
import org.courtside.credit.CreditEntryKind;
import org.courtside.credit.PersonCreditHistory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
class CreditHistoryService implements PersonCreditHistory {

    private final JdbcClient jdbc;

    @Override
    @Transactional(readOnly = true)
    public List<Entry> entriesOf(UUID accountId) {
        if (accountId == null) {
            throw new IllegalStateException("A credit history needs an account id");
        }
        return jdbc.sql("""
                        SELECT e.id, e.kind, e.amount_minor, e.currency, e.recorded_at, n.reason_text, e.booking_id,
                               e.paypal_order_id
                        FROM credit_entry e LEFT JOIN credit_entry_note n ON n.entry_id = e.id
                        WHERE e.account_id = :account ORDER BY e.position
                        """)
                .param("account", accountId)
                .query((rs, row) -> new Entry(rs.getObject("id", UUID.class),
                        CreditEntryKind.valueOf(rs.getString("kind")), rs.getInt("amount_minor"),
                        rs.getString("currency"), rs.getTimestamp("recorded_at").toInstant(),
                        rs.getString("reason_text"), rs.getObject("booking_id", UUID.class),
                        rs.getString("paypal_order_id")))
                .list();
    }
}
