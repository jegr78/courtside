package org.courtside.notification.internal;

import lombok.extern.slf4j.Slf4j;
import org.courtside.notification.MessageKind;
import org.courtside.shared.CredentialSupersededException;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import java.util.stream.Collectors;

@Slf4j
@Component
class MailOutbox {

    // Six attempts spread over about half an hour outlast a relay restart, upgrade or host reboot.
    static final int ATTEMPTS = 6;
    private static final Duration FIRST_GAP = Duration.ofSeconds(15);
    private static final int GROWTH = 3;

    // Far longer than one handover can take under the relay timeouts, so only a pass that died
    // mid-delivery lets another one take its row.
    static final Duration LEASE = Duration.ofMinutes(5);

    private static final List<String> TIME_CRITICAL = kindsOf(Precedence.TIME_CRITICAL);
    private static final List<String> ONBOARDING = kindsOf(Precedence.ONBOARDING);

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final TypeReference<Map<String, String>> PARAMETERS = new TypeReference<>() {
    };

    private final TaskExecutor executor;
    private final TransactionTemplate transactions;
    private final JdbcClient jdbc;
    private final MessageRecordRepository records;
    private final ObjectProvider<MessageComposer> composers;
    private final MailDispatch dispatch;
    private final MailHandover handover;
    private final MessageLog messages;
    private final MailPace pace;
    private final CredentialRecoveryBoundary recoveryBoundary;
    private final Clock clock;

    MailOutbox(@Qualifier("mailOutboxExecutor") TaskExecutor executor,
               PlatformTransactionManager transactionManager, JdbcClient jdbc, MessageRecordRepository records,
               ObjectProvider<MessageComposer> composers, MailDispatch dispatch, MailHandover handover,
               MessageLog messages, MailPace pace, CredentialRecoveryBoundary recoveryBoundary, Clock clock) {
        this.executor = executor;
        this.transactions = new TransactionTemplate(transactionManager);
        this.transactions.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.jdbc = jdbc;
        this.records = records;
        this.composers = composers;
        this.dispatch = dispatch;
        this.handover = handover;
        this.messages = messages;
        this.pace = pace;
        this.recoveryBoundary = recoveryBoundary;
        this.clock = clock;
    }

    // Never on the caller: a full queue already holds a pass that will see the new row.
    void wake() {
        executor.execute(this::deliverDue);
    }

    // What a restart left queued, and every retry that has come due, is found here.
    @Scheduled(initialDelay = 5, fixedDelay = 5, timeUnit = TimeUnit.SECONDS)
    void poll() {
        wake();
    }

    void deliverDue() {
        Optional<Claimed> claimed = Optional.empty();
        try {
            claimed = claimNext();
            while (claimed.isPresent()) {
                deliver(claimed.get());
                claimed = claimNext();
            }
        } catch (RuntimeException failure) {
            log.warn("Delivering queued messages stopped at {} until the next pass: {}",
                    claimed.map(Claimed::messageId).orElse("a claim"), chainOf(failure));
        }
    }

    // A row another pass holds is skipped rather than waited for, and the lease it commits keeps
    // every later pass off it until a pass that died with it has certainly stopped.
    private Optional<Claimed> claimNext() {
        Optional<Duration> interval = pace.interval();
        return transactions.execute(status -> {
            if (interval.isPresent()) {
                lockPace();
            }
            // Read under the lock: an instant from before it would take the slot just spent for a stale one.
            Instant now = clock.instant();
            if (interval.isPresent() && slotAhead(now, interval.get())) {
                return Optional.<Claimed>empty();
            }
            Optional<Claimed> claimed = claim(now);
            if (interval.isPresent() && claimed.isPresent()) {
                spendSlot(now.plus(interval.get()));
            }
            return claimed;
        });
    }

    // The upsert locks the row even where it went missing, so every claim queues behind the one before it.
    private void lockPace() {
        jdbc.sql("INSERT INTO mail_relay_pace (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id")
                .update();
    }

    // A slot further ahead than one interval came from a clock that ran ahead or a slower pace, and is stale.
    private boolean slotAhead(Instant now, Duration interval) {
        return jdbc.sql("""
                        SELECT COALESCE(next_slot_at > :now AND next_slot_at <= :latest, false)
                        FROM mail_relay_pace WHERE id = 1
                        """)
                .param("now", Timestamp.from(now))
                .param("latest", Timestamp.from(now.plus(interval)))
                .query(Boolean.class).single();
    }

    private void spendSlot(Instant next) {
        jdbc.sql("UPDATE mail_relay_pace SET next_slot_at = :next WHERE id = 1")
                .param("next", Timestamp.from(next))
                .update();
    }

    private Optional<Claimed> claim(Instant now) {
        return jdbc.sql("""
                        UPDATE message_record SET attempts = attempts + 1, next_attempt_at = :leaseEnd
                        WHERE id = (
                            SELECT id FROM message_record candidate
                            WHERE state = 'QUEUED' AND next_attempt_at <= :now
                              -- a first password never overtakes the welcome that says where to use it
                              AND NOT (kind = 'CREDENTIALS_NEW_ACCOUNT' AND EXISTS (
                                  SELECT 1 FROM message_record welcome
                                  WHERE welcome.account_id = candidate.account_id
                                    AND welcome.kind = 'ACCOUNT_WELCOME' AND welcome.state = 'QUEUED'
                                    AND welcome.queued_seq < candidate.queued_seq))
                            ORDER BY CASE
                                         WHEN kind IN (:timeCritical) THEN 0
                                         -- an account's own first password never falls behind its later reset
                                         WHEN kind IN (:onboarding) AND EXISTS (
                                             SELECT 1 FROM message_record later
                                             WHERE later.account_id = candidate.account_id
                                               AND later.state = 'QUEUED' AND later.kind IN (:timeCritical)
                                               AND later.queued_seq > candidate.queued_seq) THEN 0
                                         WHEN kind IN (:onboarding) THEN 2
                                         ELSE 1 END,
                                     queued_seq
                            LIMIT 1
                            FOR UPDATE SKIP LOCKED)
                        RETURNING id, account_id, kind, message_id, parameters::text AS parameters, previous_address, attempts
                        """)
                .param("now", Timestamp.from(now))
                .param("leaseEnd", Timestamp.from(now.plus(LEASE)))
                .param("timeCritical", TIME_CRITICAL)
                .param("onboarding", ONBOARDING)
                .query((row, number) -> new Claimed(row.getObject("id", UUID.class),
                        row.getObject("account_id", UUID.class), row.getString("kind"),
                        parameters(row.getString("parameters")), row.getString("previous_address"),
                        row.getString("message_id"), row.getInt("attempts")))
                .optional();
    }

    void deliver(Claimed claimed) {
        Optional<MessageKind> kind = Arrays.stream(MessageKind.values())
                .filter(known -> known.name().equals(claimed.kind()))
                .findFirst();
        if (kind.isEmpty()) {
            settle(claimed, record -> messages.failed(record, "UnknownKind"));
            return;
        }
        if (claimed.attempts() > ATTEMPTS) {
            settle(claimed, record -> messages.failed(record, "AttemptsExhausted"));
            return;
        }
        QueuedMessage message = new QueuedMessage(claimed.accountId(), kind.get(), claimed.parameters(),
                claimed.previousAddress(), claimed.id());
        try {
            transactions.executeWithoutResult(status -> handOverAndSettle(claimed, message));
        } catch (MessageUndeliverableException undeliverable) {
            log.info("A {} message for account {} cannot be written: {}", message.kind(), message.accountId(),
                    undeliverable.reason());
            settle(claimed, record -> messages.failed(record, undeliverable.reason()));
        } catch (MailRecipientRefusedException refusal) {
            settle(claimed, record -> messages.refused(record, refusal.diagnosis(), refusal.statusCode()));
            if (refusal.mailboxRefused()) {
                reportRefusal(message);
            }
        } catch (CredentialSupersededException superseded) {
            settle(claimed, record -> messages.failed(record, supersededCredential(claimed)
                    ? "CredentialSupersededByRecovery" : "CredentialSuperseded"));
        } catch (RuntimeException failure) {
            if (supersededCredential(claimed)) {
                settle(claimed, record -> messages.failed(record, "CredentialSupersededByRecovery"));
                return;
            }
            String diagnosis = diagnosisOf(failure);
            if (claimed.attempts() >= ATTEMPTS) {
                log.warn("Gave up handing over {} after {} attempts: {}", claimed.messageId(),
                        claimed.attempts(), diagnosis);
                settle(claimed, record -> messages.failed(record, diagnosis));
            } else {
                Instant next = clock.instant().plus(gapAfter(claimed.attempts()));
                settle(claimed, record -> messages.retry(record, diagnosis, next));
            }
        }
    }

    private void reportRefusal(QueuedMessage message) {
        try {
            composerFor(message.kind()).refused(message);
        } catch (RuntimeException failure) {
            log.warn("A refused {} message for account {} could not be reported back: {}", message.kind(),
                    message.accountId(), chainOf(failure));
        }
    }

    // One transaction holds the row and the outcome. A code the recipient types back commits before the
    // handover, while a generated credential is stored only once the relay accepted it.
    private void handOverAndSettle(Claimed claimed, QueuedMessage message) {
        Optional<MessageRecord> held = heldBy(claimed);
        if (held.isEmpty()) {
            return;
        }
        if (supersededCredential(claimed)) {
            throw new MessageUndeliverableException("CredentialSupersededByRecovery");
        }
        AtomicReference<OutgoingMail> handedOver = new AtomicReference<>();
        composerFor(message.kind()).compose(message, mail -> {
            handover.attempt(claimed.messageId(), () -> send(mail, claimed.messageId()));
            handedOver.set(mail);
        });
        if (supersededCredential(claimed)) {
            throw new CredentialSupersededException();
        }
        if (handedOver.get() != null) {
            if (handedOver.get().accessCodeFollows() != null) {
                held.get().promiseAccessCodeOf(handedOver.get().accessCodeFollows());
            }
            messages.handedOver(held.get());
            log.info("Handed over a {} message for account {}", message.kind(), message.accountId());
        } else {
            messages.failed(held.get(), "NothingComposed");
        }
    }

    private void settle(Claimed claimed, Consumer<MessageRecord> outcome) {
        transactions.executeWithoutResult(status -> heldBy(claimed).ifPresent(outcome));
    }

    private boolean supersededCredential(Claimed claimed) {
        if (!MessageKind.CREDENTIALS_NEW_ACCOUNT.name().equals(claimed.kind())
                && !MessageKind.CREDENTIALS_PASSWORD_RESET.name().equals(claimed.kind())
                && !MessageKind.ACCOUNT_PASSWORD_RESET_CODE.name().equals(claimed.kind())) {
            return false;
        }
        return recoveryBoundary.crossed(claimed.id(), claimed.accountId());
    }

    // A pass whose lease ran out may find its row taken over, and then it neither sends nor writes.
    private Optional<MessageRecord> heldBy(Claimed claimed) {
        Optional<MessageRecord> held = records.lockById(claimed.id())
                .filter(record -> record.getAttempts() == claimed.attempts());
        if (held.isEmpty()) {
            log.warn("Message {} was taken over by another pass", claimed.messageId());
        }
        return held;
    }

    private void send(OutgoingMail mail, String messageId) {
        mail.attachment().ifPresentOrElse(
                file -> dispatch.send(mail.address(), mail.subject(), mail.body(), messageId, file),
                () -> dispatch.send(mail.address(), mail.subject(), mail.body(), messageId));
    }

    private MessageComposer composerFor(MessageKind kind) {
        return composers.orderedStream()
                .filter(composer -> composer.kinds().contains(kind))
                .findFirst()
                .orElseThrow(() -> new MessageUndeliverableException("NoComposer"));
    }

    private static Map<String, String> parameters(String stored) {
        return JSON.readValue(stored, PARAMETERS);
    }

    private static Duration gapAfter(int attempts) {
        Duration gap = FIRST_GAP;
        for (int attempt = 1; attempt < attempts; attempt++) {
            gap = gap.multipliedBy(GROWTH);
        }
        return gap;
    }

    // Every escape, not a list of types: an exception this class does not know about would
    // otherwise leave the row on queued without a word about why.
    private static String diagnosisOf(RuntimeException failure) {
        return failure instanceof MailHandoverFailedException handover
                ? handover.diagnosis()
                : failure.getClass().getSimpleName();
    }

    // Types only: a mail library's message can carry the address it was given.
    private static String chainOf(Throwable failure) {
        List<String> types = new ArrayList<>();
        for (Throwable cause = failure; cause != null && types.size() < 10; cause = cause.getCause()) {
            types.add(cause.getClass().getName());
        }
        return types.stream().collect(Collectors.joining(" <- "));
    }

    private enum Precedence { TIME_CRITICAL, ROUTINE, ONBOARDING }

    // Somebody waits for the first group or must learn of a change to their account at once; an
    // import's onboarding is the one bulk the club's everyday mail should not queue behind.
    private static Precedence precedenceOf(MessageKind kind) {
        return switch (kind) {
            case CREDENTIALS_PASSWORD_RESET, ACCOUNT_USERNAME_REMINDER, ACCOUNT_PASSWORD_RESET_CODE,
                 ACCOUNT_MFA_RECOVERY_CODE, REGISTRATION_VERIFICATION, REGISTRATION_NAME_TAKEN, WAITLIST_OFFER,
                 ACCOUNT_SECURITY_CHANGED, ACCOUNT_ADDRESS_CHANGED, ACCOUNT_FACTOR_GUESSING_BLOCKED ->
                    Precedence.TIME_CRITICAL;
            case BOOKING_CONFIRMED, BOOKING_PLAYER_RECORDED, BOOKING_PLAYER_WITHDREW, BOOKING_DISPLACED,
                 BOOKING_DISPLACED_CANCELLED, BOOKING_REMINDER, BOOKING_CANCELLED, BOOKING_CANCELLED_BY_CLUB,
                 BOOKING_RELEASED, BOOKING_SERIES_CREATED, BOOKING_SERIES_CANCELLED_BY_CLUB,
                 BOOKING_SERIES_MOVED_BY_CLUB, BOOKING_PARTNER_FOUND, BOOKING_PLACE_TAKEN, ACCESS_CODE_READY,
                 ACCESS_CODE_CHANGED, MEMBERS_DOOR_CODE_CHANGED, PAYPAL_REFUNDED,
                 BOOKING_CARD_CHANGED_BY_CLUB -> Precedence.ROUTINE;
            case ACCOUNT_WELCOME, CREDENTIALS_NEW_ACCOUNT -> Precedence.ONBOARDING;
        };
    }

    private static List<String> kindsOf(Precedence precedence) {
        return Arrays.stream(MessageKind.values())
                .filter(kind -> precedenceOf(kind) == precedence)
                .map(Enum::name)
                .toList();
    }

    record Claimed(UUID id, UUID accountId, String kind, Map<String, String> parameters,
                           String previousAddress, String messageId, int attempts) {

        Claimed(UUID id, UUID accountId, String kind, Map<String, String> parameters, String messageId, int attempts) {
            this(id, accountId, kind, parameters, null, messageId, attempts);
        }
    }
}
