package org.courtside.credit.internal;

import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import lombok.RequiredArgsConstructor;
import org.courtside.config.ClubCurrency;
import org.courtside.credit.BookingPayments;
import org.courtside.credit.CreditEntryKind;
import org.courtside.credit.CreditEvent;
import org.courtside.identity.AccountAnonymisedException;
import org.courtside.identity.CurrentUser;
import org.courtside.identity.RecentAuthentication;
import org.courtside.identity.Role;
import org.courtside.identity.UserAccount;
import org.courtside.shared.Characters;
import org.courtside.shared.SqlConstraintViolation;
import org.jspecify.annotations.Nullable;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Currency;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class CreditLedger implements BookingPayments {

    public static final int MAX_AMOUNT_MINOR = 1_000_000;
    public static final int MAX_NOTE_LENGTH = 200;
    private static final int HOLDER_SEARCH_LIMIT = 20;
    private static final String IDEMPOTENCY_INDEX = "credit_entry_idempotency_by_recorder";

    private static final String ENTRIES = """
            SELECT e.id, e.position, e.kind, e.amount_minor, e.currency, e.recorded_at, e.booking_id, e.paypal_order_id,
                   n.reason_text,
                   sum(e.amount_minor) OVER (PARTITION BY e.currency ORDER BY e.position) AS balance_after
            FROM credit_entry e LEFT JOIN credit_entry_note n ON n.entry_id = e.id
            WHERE e.account_id = :account
            """;

    private final JdbcClient jdbc;
    private final EntityManager entities;
    private final ClubCurrency clubCurrency;
    private final CurrentUser currentUser;
    private final RecentAuthentication recentAuthentication;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    @Transactional
    public LedgerEntry record(UUID accountId, CreditEntryKind kind, int amountMinor, String note,
                              @Nullable String idempotencyKey) {
        if (idempotencyKey != null && (idempotencyKey.isEmpty() || idempotencyKey.length() > 128
                || idempotencyKey.chars().anyMatch(character -> character < '!' || character > '~'))) {
            throw new IllegalStateException("The idempotency key must be 1 to 128 visible ASCII characters");
        }
        recentAuthentication.requireRecent();
        if (idempotencyKey == null) {
            return appendEntry(accountId, kind, amountMinor, note, null);
        }
        UUID actor = currentUser.accountId().orElseThrow(() -> new IllegalStateException(
                "A credit entry is recorded by a signed-in account"));
        return appendEntry(accountId, kind, amountMinor, note, new Request(actor, idempotencyKey));
    }

    @Transactional
    public LedgerEntry append(UUID accountId, CreditEntryKind kind, int amountMinor, String note) {
        return appendEntry(accountId, kind, amountMinor, note, null);
    }

    private LedgerEntry appendEntry(UUID accountId, CreditEntryKind kind, int amountMinor, String note,
                                    @Nullable Request request) {
        if (accountId == null || kind == null || kind.forBooking()) {
            throw new IllegalStateException("An account and a kind not tied to a booking are required");
        }
        if (amountMinor < 1 || amountMinor > MAX_AMOUNT_MINOR) {
            throw new IllegalStateException("A credit entry amount must lie between 1 and " + MAX_AMOUNT_MINOR);
        }
        String reason = note == null ? "" : note.strip();
        if (reason.isEmpty() || Characters.countOf(reason) > MAX_NOTE_LENGTH) {
            throw new IllegalStateException("A credit entry needs a reason of at most " + MAX_NOTE_LENGTH + " characters");
        }
        UserAccount account = entities.find(UserAccount.class, accountId, LockModeType.PESSIMISTIC_READ);
        if (account == null) {
            throw new CreditAccountNotFoundException();
        }
        if (account.isAnonymised()) {
            throw new AccountAnonymisedException();
        }
        if (kind == CreditEntryKind.CREDIT && !account.getRoles().contains(Role.EXTERNAL)) {
            throw new CreditAccountNotExternalException();
        }
        lock(accountId);
        String fingerprint = fingerprint(accountId, kind, amountMinor, reason);
        if (request != null) {
            Optional<LedgerEntry> earlier = earlier(request, fingerprint);
            if (earlier.isPresent()) {
                return earlier.get();
            }
        }
        String currency = clubCurrency.currency().getCurrencyCode();
        long balance = balance(accountId, currency);
        int signed = kind == CreditEntryKind.CREDIT ? amountMinor : -amountMinor;
        if (balance + signed < 0) {
            throw new CreditInsufficientException(balance, currency);
        }
        Recorded recorded;
        try {
            recorded = insertEntry(accountId, kind, signed, currency, null, reason, null,
                    request == null ? null : request.key(), request == null ? null : fingerprint);
        } catch (DataIntegrityViolationException reused) {
            if (SqlConstraintViolation.matches(reused, SqlConstraintViolation.UNIQUE_VIOLATION, IDEMPOTENCY_INDEX)) {
                throw new CreditIdempotencyKeyReusedException();
            }
            throw reused;
        }
        return new LedgerEntry(recorded.id(), kind, signed, currency, balance + signed, recorded.at(), reason, null,
                null);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public BookingDebit debit(UUID accountId, UUID bookingId, int amountMinor, Currency currency) {
        if (accountId == null || bookingId == null || currency == null || amountMinor < 1) {
            throw new IllegalStateException("A booking debit needs an account, a booking and a positive amount");
        }
        String code = currency.getCurrencyCode();
        if (!lockExisting(accountId)) {
            return new BookingDebit(false, 0, code);
        }
        long balance = balance(accountId, code);
        if (balance < amountMinor) {
            return new BookingDebit(false, balance, code);
        }
        insert(accountId, CreditEntryKind.BOOKING_DEBIT, -amountMinor, code, bookingId, null, null);
        return new BookingDebit(true, balance - amountMinor, code);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void payByPayPal(UUID accountId, UUID bookingId, String orderId, int amountMinor, Currency currency) {
        requirePayPalCapture(accountId, bookingId, orderId, amountMinor, currency);
        lock(accountId);
        String code = currency.getCurrencyCode();
        insert(accountId, CreditEntryKind.PAYPAL_PAYMENT, amountMinor, code, bookingId, null, orderId);
        insert(accountId, CreditEntryKind.BOOKING_DEBIT, -amountMinor, code, bookingId, null, null);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean creditLateCapture(UUID accountId, UUID bookingId, String orderId, int amountMinor,
                                     Currency currency) {
        requirePayPalCapture(accountId, bookingId, orderId, amountMinor, currency);
        if (anonymised(accountId)) {
            return false;
        }
        lock(accountId);
        insert(accountId, CreditEntryKind.PAYPAL_LATE_CAPTURE, amountMinor, currency.getCurrencyCode(), bookingId,
                null, orderId);
        return true;
    }

    private void requirePayPalCapture(UUID accountId, UUID bookingId, String orderId, int amountMinor,
                                      Currency currency) {
        if (accountId == null || bookingId == null || orderId == null || orderId.isBlank() || currency == null
                || amountMinor < 1) {
            throw new IllegalStateException("A PayPal capture needs an account, a booking, an order and a positive amount");
        }
        if (!currency.equals(clubCurrency.currency())) {
            throw new IllegalStateException("A PayPal capture must be in the club currency");
        }
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void refund(UUID bookingId) {
        if (bookingId == null) {
            throw new IllegalStateException("A refund needs a booking");
        }
        Optional<Debit> debit = jdbc.sql("""
                        SELECT account_id, amount_minor, currency FROM credit_entry
                        WHERE booking_id = :booking AND kind = 'BOOKING_DEBIT'
                        """)
                .param("booking", bookingId)
                .query((rs, row) -> new Debit(rs.getObject("account_id", UUID.class), rs.getInt("amount_minor"),
                        rs.getString("currency")))
                .optional();
        if (debit.isEmpty() || anonymised(debit.get().accountId())) {
            return;
        }
        lock(debit.get().accountId());
        boolean refunded = jdbc.sql("""
                        SELECT EXISTS (SELECT 1 FROM credit_entry
                                       WHERE booking_id = :booking AND kind = 'BOOKING_REFUND')
                        """)
                .param("booking", bookingId).query(Boolean.class).single();
        if (!refunded) {
            insert(debit.get().accountId(), CreditEntryKind.BOOKING_REFUND, -debit.get().amountMinor(),
                    debit.get().currency(), bookingId, null, null);
        }
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Payment> paymentOf(UUID bookingId) {
        if (bookingId == null) {
            throw new IllegalStateException("A payment belongs to a booking");
        }
        return jdbc.sql("""
                        SELECT d.amount_minor, d.currency,
                               EXISTS (SELECT 1 FROM credit_entry p
                                       WHERE p.booking_id = d.booking_id AND p.kind = 'PAYPAL_PAYMENT') AS paypal,
                               EXISTS (SELECT 1 FROM credit_entry r
                                       WHERE r.booking_id = d.booking_id AND r.kind = 'BOOKING_REFUND') AS refunded
                        FROM credit_entry d WHERE d.booking_id = :booking AND d.kind = 'BOOKING_DEBIT'
                        """)
                .param("booking", bookingId)
                .query((rs, row) -> new Payment(-rs.getInt("amount_minor"), rs.getString("currency"),
                        rs.getBoolean("paypal") ? PaymentMethod.PAYPAL : PaymentMethod.CREDIT,
                        rs.getBoolean("refunded")))
                .optional();
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<PayPalCredit> payPalCreditOf(String orderId) {
        if (orderId == null || orderId.isBlank()) {
            throw new IllegalStateException("A PayPal credit belongs to an order");
        }
        return jdbc.sql("""
                        SELECT e.account_id, e.booking_id, e.amount_minor, e.currency,
                               e.kind = 'PAYPAL_LATE_CAPTURE'
                               OR EXISTS (SELECT 1 FROM credit_entry r
                                          WHERE r.booking_id = e.booking_id AND r.kind = 'BOOKING_REFUND')
                                   AS credited_back
                        FROM credit_entry e
                        WHERE e.paypal_order_id = :order AND e.kind IN ('PAYPAL_PAYMENT', 'PAYPAL_LATE_CAPTURE')
                        """)
                .param("order", orderId)
                .query((rs, row) -> new PayPalCredit(rs.getObject("account_id", UUID.class),
                        rs.getObject("booking_id", UUID.class), rs.getInt("amount_minor"), rs.getString("currency"),
                        rs.getBoolean("credited_back")))
                .optional();
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public RefundReservation takeForPayPalRefund(UUID accountId, UUID bookingId, String orderId, int amountMinor,
                                                 Currency currency) {
        requirePayPalRefund(accountId, bookingId, orderId, amountMinor, currency);
        lock(accountId);
        String code = currency.getCurrencyCode();
        long balance = balance(accountId, code);
        if (balance < amountMinor) {
            return new RefundReservation(false, balance, code);
        }
        insert(accountId, CreditEntryKind.PAYPAL_REFUND, -amountMinor, code, bookingId, null, orderId);
        return new RefundReservation(true, balance - amountMinor, code);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void restoreAfterPayPalRefund(UUID accountId, UUID bookingId, String orderId, int amountMinor,
                                         Currency currency) {
        requirePayPalRefund(accountId, bookingId, orderId, amountMinor, currency);
        lock(accountId);
        insert(accountId, CreditEntryKind.PAYPAL_REFUND_REVERSED, amountMinor, currency.getCurrencyCode(), bookingId,
                null, orderId);
    }

    @Override
    @Transactional(readOnly = true)
    public long balanceMinor(UUID accountId, Currency currency) {
        if (accountId == null || currency == null) {
            throw new IllegalStateException("A balance belongs to an account and a currency");
        }
        return balance(accountId, currency.getCurrencyCode());
    }

    private static void requirePayPalRefund(UUID accountId, UUID bookingId, String orderId, int amountMinor,
                                            Currency currency) {
        if (accountId == null || bookingId == null || orderId == null || orderId.isBlank() || currency == null
                || amountMinor < 1) {
            throw new IllegalStateException("A PayPal refund needs an account, a booking, an order and a positive amount");
        }
    }

    // Shares the account row, so a closure underway finishes first and its anonymisation is seen.
    private boolean anonymised(UUID accountId) {
        return jdbc.sql("SELECT anonymised_at IS NOT NULL FROM user_account WHERE id = :account FOR SHARE")
                .param("account", accountId).query(Boolean.class).optional().orElse(true);
    }

    private Recorded insert(UUID accountId, CreditEntryKind kind, int signed, String currency,
                            @Nullable UUID bookingId, @Nullable String reason, @Nullable String orderId) {
        return insertEntry(accountId, kind, signed, currency, bookingId, reason, orderId, null, null);
    }

    // The same key under the same lock returns what the first request recorded; another request is refused.
    private Optional<LedgerEntry> earlier(Request request, String fingerprint) {
        return jdbc.sql("""
                        SELECT account_id, request_fingerprint, id FROM credit_entry
                        WHERE recorded_by = :actor AND idempotency_key = :key
                        """)
                .param("actor", request.actor()).param("key", request.key())
                .query((rs, row) -> {
                    if (!fingerprint.equals(rs.getString("request_fingerprint"))) {
                        throw new CreditIdempotencyKeyReusedException();
                    }
                    return jdbc.sql("SELECT * FROM (" + ENTRIES + ") t WHERE t.id = :id")
                            .param("account", rs.getObject("account_id", UUID.class))
                            .param("id", rs.getObject("id", UUID.class))
                            .query(CreditLedger::entry).single();
                })
                .optional();
    }

    private static String fingerprint(UUID accountId, CreditEntryKind kind, int amountMinor, String reason) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(
                    (accountId + "\n" + kind + "\n" + amountMinor + "\n" + reason).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException missing) {
            throw new IllegalStateException("SHA-256 is part of every Java platform", missing);
        }
    }

    private Recorded insertEntry(UUID accountId, CreditEntryKind kind, int signed, String currency,
                                 @Nullable UUID bookingId, @Nullable String reason, @Nullable String orderId,
                                 @Nullable String idempotencyKey, @Nullable String fingerprint) {
        UUID entryId = UUID.randomUUID();
        Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        jdbc.sql("""
                        INSERT INTO credit_entry (id, account_id, kind, amount_minor, currency, recorded_at, recorded_by,
                                                  booking_id, paypal_order_id, idempotency_key, request_fingerprint)
                        VALUES (:id, :account, :kind, :amount, :currency, :at, :by, :booking, :order, :key,
                                :fingerprint)
                        """)
                .param("id", entryId)
                .param("account", accountId)
                .param("kind", kind.name())
                .param("amount", signed)
                .param("currency", currency)
                .param("at", Timestamp.from(now))
                .param("by", currentUser.accountId().orElse(null))
                .param("booking", bookingId)
                .param("order", orderId)
                .param("key", idempotencyKey)
                .param("fingerprint", fingerprint)
                .update();
        if (reason != null) {
            jdbc.sql("INSERT INTO credit_entry_note (entry_id, reason_text) VALUES (:id, :note)")
                    .param("id", entryId).param("note", reason).update();
        }
        events.publishEvent(new CreditEvent.EntryRecorded(accountId, entryId, kind, signed, currency, bookingId));
        return new Recorded(entryId, now);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public LedgerPage pageOfAccount(UUID accountId, @Nullable UUID cursor, int limit) {
        if (accountId == null || entities.find(UserAccount.class, accountId) == null) {
            throw new CreditAccountNotFoundException();
        }
        return page(accountId, cursor, limit);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public LedgerPage page(UUID accountId, @Nullable UUID cursor, int limit) {
        if (accountId == null || limit < 1) {
            throw new IllegalStateException("An account and a positive limit are required for a ledger page");
        }
        String currency = clubCurrency.currency().getCurrencyCode();
        String after = cursor == null ? "" : """
                WHERE t.position < (SELECT c.position FROM credit_entry c
                                    WHERE c.id = :cursor AND c.account_id = :account)
                """;
        var query = jdbc.sql("SELECT * FROM (" + ENTRIES + ") t " + after
                        + " ORDER BY t.position DESC LIMIT :limit")
                .param("account", accountId)
                .param("limit", Math.addExact(limit, 1));
        if (cursor != null) {
            query = query.param("cursor", cursor);
        }
        List<LedgerEntry> found = query.query(CreditLedger::entry).list();
        List<LedgerEntry> items = found.stream().limit(limit).toList();
        UUID next = found.size() > limit ? items.getLast().id() : null;
        return new LedgerPage(balance(accountId, currency), currency, items, next);
    }

    @Transactional(readOnly = true)
    public List<CreditHolder> holders(@Nullable String search) {
        String currency = clubCurrency.currency().getCurrencyCode();
        String fragment = search == null ? "" : search.strip().toLowerCase();
        String select = """
                SELECT u.id, p.first_name, p.last_name, p.email,
                       COALESCE((SELECT sum(e.amount_minor) FROM credit_entry e
                                 WHERE e.account_id = u.id AND e.currency = :currency), 0) AS balance
                FROM user_account u JOIN person p ON p.id = u.person_id
                WHERE u.anonymised_at IS NULL
                """;
        var query = fragment.isEmpty()
                ? jdbc.sql("SELECT * FROM (" + select + ") h WHERE h.balance <> 0"
                        + " ORDER BY lower(h.last_name), lower(h.first_name), h.id")
                : jdbc.sql(select + """
                          AND (EXISTS (SELECT 1 FROM user_account_role r
                                       WHERE r.user_account_id = u.id AND r.role = 'EXTERNAL')
                               OR EXISTS (SELECT 1 FROM credit_account a WHERE a.account_id = u.id))
                          AND (lower(concat(p.first_name, ' ', p.last_name)) LIKE concat('%', :fragment, '%') ESCAPE '!'
                               OR lower(p.email) LIKE concat('%', :fragment, '%') ESCAPE '!'
                               OR lower(u.username) LIKE concat('%', :fragment, '%') ESCAPE '!')
                        ORDER BY lower(p.last_name), lower(p.first_name), u.id
                        LIMIT :limit
                        """)
                .param("fragment", escaped(fragment))
                .param("limit", HOLDER_SEARCH_LIMIT);
        return query.param("currency", currency)
                .query((rs, row) -> new CreditHolder(rs.getObject("id", UUID.class), rs.getString("first_name"),
                        rs.getString("last_name"), rs.getString("email"), rs.getLong("balance"), currency))
                .list();
    }

    private void lock(UUID accountId) {
        shareClubConfiguration();
        jdbc.sql("INSERT INTO credit_account (account_id) VALUES (:account) ON CONFLICT DO NOTHING")
                .param("account", accountId).update();
        jdbc.sql("SELECT account_id FROM credit_account WHERE account_id = :account FOR UPDATE")
                .param("account", accountId).query(UUID.class).single();
    }

    // Without a ledger the balance is zero, so a write that could only be refused creates none.
    private boolean lockExisting(UUID accountId) {
        shareClubConfiguration();
        return !jdbc.sql("SELECT account_id FROM credit_account WHERE account_id = :account FOR UPDATE")
                .param("account", accountId).query(UUID.class).list().isEmpty();
    }

    private void shareClubConfiguration() {
        // Shares the club configuration lock, so a currency change waits for this entry and then sees it.
        jdbc.sql("SELECT 1 FROM club_config FOR SHARE").query(Integer.class).list();
    }

    private long balance(UUID accountId, String currency) {
        return jdbc.sql("""
                        SELECT COALESCE(sum(amount_minor), 0) FROM credit_entry
                        WHERE account_id = :account AND currency = :currency
                        """)
                .param("account", accountId).param("currency", currency).query(Long.class).single();
    }

    private static LedgerEntry entry(ResultSet rs, int row) throws SQLException {
        return new LedgerEntry(rs.getObject("id", UUID.class), CreditEntryKind.valueOf(rs.getString("kind")),
                rs.getInt("amount_minor"), rs.getString("currency"), rs.getLong("balance_after"),
                rs.getTimestamp("recorded_at").toInstant(), rs.getString("reason_text"),
                rs.getObject("booking_id", UUID.class), rs.getString("paypal_order_id"));
    }

    private static String escaped(String value) {
        return value.replace("!", "!!").replace("%", "!%").replace("_", "!_");
    }

    private record Recorded(UUID id, Instant at) {
    }

    private record Request(UUID actor, String key) {
    }

    private record Debit(UUID accountId, int amountMinor, String currency) {
    }

    public record LedgerEntry(UUID id, CreditEntryKind kind, int amountMinor, String currency, long balanceAfterMinor,
                        Instant recordedAt, @Nullable String note, @Nullable UUID bookingId,
                        @Nullable String paypalOrderId) {
    }

    public record LedgerPage(long balanceMinor, String currency, List<LedgerEntry> items, @Nullable UUID nextCursor) {

        public LedgerPage {
            items = List.copyOf(items);
        }
    }

    public record CreditHolder(UUID accountId, String firstName, String lastName, String email, long balanceMinor,
                         String currency) {
    }
}
