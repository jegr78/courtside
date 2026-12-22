package org.courtside.payment;

import org.jspecify.annotations.NullMarked;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@NullMarked
public interface PersonPaymentHistory {

    record Order(String orderId, UUID bookingId, PayPalEnvironment environment, int amountMinor, String currency,
                 String status, @Nullable String captureId, Instant createdAt) {
    }

    record Refund(String orderId, int amountMinor, String currency, String status, @Nullable String refundId,
                  @Nullable String failureReason, Instant requestedAt) {
    }

    List<Order> ordersOf(UUID accountId);

    List<Refund> refundsOf(UUID accountId);
}
