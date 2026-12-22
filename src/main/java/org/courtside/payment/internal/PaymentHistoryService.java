package org.courtside.payment.internal;

import lombok.RequiredArgsConstructor;
import org.courtside.payment.PayPalEnvironment;
import org.courtside.payment.PersonPaymentHistory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
class PaymentHistoryService implements PersonPaymentHistory {

    private final JdbcClient jdbc;

    @Override
    public List<Order> ordersOf(UUID accountId) {
        requireAccount(accountId);
        return jdbc.sql("""
                        SELECT order_id, booking_id, environment, amount_minor, currency, status, capture_id, created_at
                        FROM paypal_order WHERE account_id = :account ORDER BY created_at, order_id
                        """)
                .param("account", accountId)
                .query((rs, row) -> new Order(rs.getString("order_id"), rs.getObject("booking_id", UUID.class),
                        PayPalEnvironment.valueOf(rs.getString("environment")), rs.getInt("amount_minor"),
                        rs.getString("currency"), rs.getString("status"), rs.getString("capture_id"),
                        rs.getTimestamp("created_at").toInstant()))
                .list();
    }

    @Override
    public List<Refund> refundsOf(UUID accountId) {
        requireAccount(accountId);
        return jdbc.sql("""
                        SELECT order_id, amount_minor, currency, status, refund_id, failure_reason, requested_at
                        FROM paypal_refund WHERE account_id = :account ORDER BY requested_at, id
                        """)
                .param("account", accountId)
                .query((rs, row) -> new Refund(rs.getString("order_id"), rs.getInt("amount_minor"),
                        rs.getString("currency"), rs.getString("status"), rs.getString("refund_id"),
                        rs.getString("failure_reason"), rs.getTimestamp("requested_at").toInstant()))
                .list();
    }

    private static void requireAccount(UUID accountId) {
        if (accountId == null) {
            throw new IllegalStateException("A payment history needs an account id");
        }
    }
}
