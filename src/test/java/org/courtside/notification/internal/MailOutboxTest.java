package org.courtside.notification.internal;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import org.courtside.AbstractIntegrationTest;
import org.courtside.identity.Role;
import org.courtside.identity.testfixture.IdentityTestFixture;
import org.courtside.notification.MessageKind;
import org.courtside.notification.MessageStatistics;
import org.courtside.shared.UsernameReminderRequested;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.core.task.TaskExecutor;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.MailSendException;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

@ExtendWith(OutputCaptureExtension.class)
class MailOutboxTest extends AbstractIntegrationTest {

    private static final Instant NOW = Instant.parse("2026-05-12T10:00:00Z");

    @MockitoSpyBean
    private MessageRecordRepository records;

    @MockitoBean(name = "mailOutboxExecutor")
    private TaskExecutor executor;

    @MockitoSpyBean
    private MailPace pace;

    @MockitoSpyBean
    private java.time.Clock clock;

    @Autowired
    private MailOutbox outbox;

    @Autowired
    private ApplicationEventPublisher events;

    @Autowired
    private IdentityTestFixture identity;

    @Autowired
    private TransactionTemplate transactions;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private MessageStatistics statistics;

    private ThreadPoolTaskExecutor productionPool;

    @AfterEach
    void stopTheProductionPool() {
        if (productionPool != null) {
            productionPool.shutdown();
        }
    }

    @Test
    void givenARelayThatHoldsEveryMessage_whenEventsArePublished_thenThePublisherReturnsWithTheMessagesQueued() {
        // given
        runWakeUpsOnTheProductionPool();
        CountDownLatch relayAnswers = new CountDownLatch(1);
        List<String> handingOverThreads = new CopyOnWriteArrayList<>();
        doAnswer(invocation -> {
            handingOverThreads.add(Thread.currentThread().getName());
            relayAnswers.await(30, TimeUnit.SECONDS);
            return null;
        }).when(sender).send(any(MimeMessage.class));
        List<UUID> accountIds = new ArrayList<>();
        for (int member = 0; member < 6; member++) {
            accountIds.add(member("member" + member));
        }
        String publishingThread = Thread.currentThread().getName();

        // when — more messages than two workers and one pending pass can hold
        accountIds.forEach(accountId -> transactions.executeWithoutResult(status ->
                events.publishEvent(new UsernameReminderRequested(accountId))));

        // then — had the publisher handed one over itself, it would still be waiting on the relay
        assertThat(states(accountIds))
                .as("the publisher returns while the relay holds every message, so none was its own work")
                .containsOnly("QUEUED");
        relayAnswers.countDown();
        await().atMost(Duration.ofSeconds(30)).untilAsserted(() -> assertThat(states(accountIds))
                .as("a wake-up the saturated pool discarded still reaches its row")
                .containsOnly("HANDED_OVER"));
        assertThat(handingOverThreads)
                .as("no message is handed over on the thread that published its event")
                .doesNotContain(publishingThread)
                .allSatisfy(thread -> assertThat(thread).startsWith("mail-outbox-"));
    }

    @Test
    void givenRowsAStoppedInstanceLeftQueued_whenThePassRuns_thenTheyAreHandedOverUnderTheirOwnIds()
            throws MessagingException {
        // given — nothing in memory knows about them, only the table does
        UUID accountId = member("resumed");
        String messageId = "<left-queued@example.org>";
        queuedRow(accountId, MessageKind.ACCOUNT_USERNAME_REMINDER, messageId, "{}");

        // when
        outbox.deliverDue();

        // then
        org.mockito.ArgumentCaptor<MimeMessage> sent = org.mockito.ArgumentCaptor.forClass(MimeMessage.class);
        verify(sender).send(sent.capture());
        assertThat(sent.getValue().getHeader("Message-ID")).containsExactly(messageId);
        assertThat(states(List.of(accountId))).containsExactly("HANDED_OVER");
    }

    @Test
    void givenTwoPassesRunningAtOnce_whenTheyDrainTheSameRows_thenEveryMessageIsHandedOverExactlyOnce()
            throws Exception {
        // given
        List<String> sentIds = new CopyOnWriteArrayList<>();
        doAnswer(invocation -> {
            sentIds.add(((MimeMessage) invocation.getArgument(0)).getHeader("Message-ID")[0]);
            Thread.sleep(50);
            return null;
        }).when(sender).send(any(MimeMessage.class));
        List<UUID> accountIds = new ArrayList<>();
        for (int member = 0; member < 8; member++) {
            UUID accountId = member("parallel" + member);
            accountIds.add(accountId);
            queuedRow(accountId, MessageKind.ACCOUNT_USERNAME_REMINDER, "<parallel-" + member + "@example.org>", "{}");
        }
        ExecutorService passes = Executors.newFixedThreadPool(3);

        // when
        try {
            List<Future<?>> running = new ArrayList<>();
            for (int pass = 0; pass < 3; pass++) {
                running.add(passes.submit(outbox::deliverDue));
            }
            for (Future<?> pass : running) {
                pass.get(30, TimeUnit.SECONDS);
            }
        } finally {
            passes.shutdownNow();
        }
        outbox.deliverDue();

        // then
        assertThat(sentIds).as("a claimed row is skipped by every other pass, so nothing goes out twice")
                .hasSize(8)
                .doesNotHaveDuplicates();
        assertThat(states(accountIds)).containsOnly("HANDED_OVER");
    }

    @Test
    void givenARelayThatStaysAway_whenTheRetriesComeDue_thenTheyAreSpacedBoundedAndCounted() {
        // given
        doThrow(new MailSendException("nothing is listening")).when(sender).send(any(MimeMessage.class));
        UUID accountId = member("away");
        UUID recordId = queuedRow(accountId, MessageKind.ACCOUNT_USERNAME_REMINDER, "<away@example.org>", "{}");
        List<Duration> gaps = new ArrayList<>();

        // when
        for (int pass = 0; pass < MailOutbox.ATTEMPTS + 2; pass++) {
            outbox.deliverDue();
            Instant next = nextAttempt(recordId);
            if (next != null) {
                gaps.add(Duration.between(NOW, next));
                outbox.deliverDue();
                dueNow(recordId);
            }
        }

        // then
        verify(sender, times(MailOutbox.ATTEMPTS)).send(any(MimeMessage.class));
        assertThat(gaps)
                .as("a retry waits for its gap, and the gaps outlast a relay that is down for minutes")
                .containsExactly(Duration.ofSeconds(15), Duration.ofSeconds(45), Duration.ofSeconds(135),
                        Duration.ofSeconds(405), Duration.ofSeconds(1215));
        assertThat(states(List.of(accountId))).containsExactly("FAILED");
        assertThat(jdbc.sql("SELECT reason FROM message_record WHERE id = :id").param("id", recordId)
                .query(String.class).single())
                .as("a message given up on says why").isNotBlank();
        MessageStatistics.KindCount counted = statistics.queuedBetween(LocalDate.of(2026, 5, 12),
                        LocalDate.of(2026, 5, 12)).stream()
                .filter(kind -> kind.kind() == MessageKind.ACCOUNT_USERNAME_REMINDER)
                .findFirst().orElseThrow();
        assertThat(counted.failed()).isEqualTo(1);
        assertThat(counted.retried()).as("the statistics show that the message was tried again").isEqualTo(1);
    }

    @Test
    void givenABookingThatIsGone_whenItsMessageComesDue_thenTheRowFailsWithItsReasonAndNothingIsSent() {
        // given
        UUID accountId = member("gone");
        UUID recordId = queuedRow(accountId, MessageKind.BOOKING_CONFIRMED, "<gone@example.org>",
                "{\"bookingId\": \"" + UUID.randomUUID() + "\"}");

        // when
        outbox.deliverDue();

        // then
        verify(sender, never()).send(any(MimeMessage.class));
        assertThat(states(List.of(accountId))).containsExactly("FAILED");
        assertThat(jdbc.sql("SELECT reason FROM message_record WHERE id = :id").param("id", recordId)
                .query(String.class).single())
                .as("a message that cannot be written is retained with the reason, not dropped")
                .isEqualTo("BookingGone");
    }

    @Test
    void givenAQueuedRowThatIsNotYetDue_whenThePassRuns_thenItIsLeftForItsTime() {
        // given
        UUID accountId = member("later");
        UUID recordId = queuedRow(accountId, MessageKind.ACCOUNT_USERNAME_REMINDER, "<later@example.org>", "{}");
        jdbc.sql("UPDATE message_record SET next_attempt_at = :at WHERE id = :id")
                .param("at", java.sql.Timestamp.from(NOW.plusSeconds(5))).param("id", recordId).update();

        // when
        outbox.deliverDue();

        // then
        verify(sender, never()).send(any(MimeMessage.class));
        assertThat(states(List.of(accountId))).containsExactly("QUEUED");
    }

    @Test
    void givenARowWhoseLeaseRanOut_whenThePassRuns_thenItIsTakenOverWithoutCountingAsARetry() {
        // given — a pass that claimed it died: one attempt counted, its lease already over
        UUID accountId = member("takenover");
        UUID recordId = queuedRow(accountId, MessageKind.ACCOUNT_USERNAME_REMINDER, "<takenover@example.org>", "{}");
        jdbc.sql("UPDATE message_record SET attempts = 1, next_attempt_at = :at WHERE id = :id")
                .param("at", java.sql.Timestamp.from(NOW.minusSeconds(1))).param("id", recordId).update();

        // when
        outbox.deliverDue();

        // then
        verify(sender, times(1)).send(any(MimeMessage.class));
        assertThat(states(List.of(accountId))).containsExactly("HANDED_OVER");
        assertThat(jdbc.sql("SELECT retries FROM message_record WHERE id = :id").param("id", recordId)
                .query(Integer.class).single())
                .as("a pass that died is not a failed handover").isZero();
    }

    @Test
    void givenAPassThatWasOvertakenAfterItsClaim_whenItReachesTheRow_thenItNeitherSendsNorWrites() {
        // given — between this pass's claim and its handover another pass has taken the row over
        UUID accountId = member("overtaken");
        UUID recordId = queuedRow(accountId, MessageKind.ACCOUNT_USERNAME_REMINDER, "<overtaken@example.org>", "{}");
        jdbc.sql("UPDATE message_record SET attempts = 2 WHERE id = :id").param("id", recordId).update();
        MailOutbox.Claimed stale = new MailOutbox.Claimed(recordId, accountId,
                MessageKind.ACCOUNT_USERNAME_REMINDER.name(), java.util.Map.of(), "<overtaken@example.org>", 1);

        // when
        outbox.deliver(stale);

        // then
        verify(sender, never()).send(any(MimeMessage.class));
        assertThat(states(List.of(accountId)))
                .as("only the pass holding the current attempt hands over and writes the outcome")
                .containsExactly("QUEUED");
        assertThat(jdbc.sql("SELECT reason FROM message_record WHERE id = :id").param("id", recordId)
                .query(String.class).optional())
                .as("the overtaken pass writes no outcome either").isEmpty();
    }

    @Test
    void givenARowThatUsedUpItsAttemptsInPassesThatDied_whenItIsClaimed_thenItFailsWithoutAnotherSend() {
        // given
        UUID accountId = member("exhausted");
        UUID recordId = queuedRow(accountId, MessageKind.ACCOUNT_USERNAME_REMINDER, "<exhausted@example.org>", "{}");
        jdbc.sql("UPDATE message_record SET attempts = :attempts WHERE id = :id")
                .param("attempts", MailOutbox.ATTEMPTS).param("id", recordId).update();

        // when
        outbox.deliverDue();

        // then
        verify(sender, never()).send(any(MimeMessage.class));
        assertThat(states(List.of(accountId))).containsExactly("FAILED");
        assertThat(jdbc.sql("SELECT reason FROM message_record WHERE id = :id").param("id", recordId)
                .query(String.class).single())
                .as("a row that keeps killing its pass cannot be claimed forever").isEqualTo("AttemptsExhausted");
    }

    @Test
    void givenAPacedRelay_whenSeveralMessagesAreDue_thenOneIsHandedOverAndTheRestWaitWithoutSpendingAnAttempt() {
        // given
        doReturn(Optional.of(Duration.ofSeconds(24))).when(pace).interval();
        List<UUID> accountIds = new ArrayList<>();
        for (int member = 0; member < 3; member++) {
            UUID accountId = member("paced" + member);
            accountIds.add(accountId);
            queuedRow(accountId, MessageKind.ACCOUNT_USERNAME_REMINDER, "<paced-" + member + "@example.org>", "{}");
        }

        // when
        outbox.deliverDue();
        outbox.deliverDue();

        // then
        verify(sender, times(1)).send(any(MimeMessage.class));
        assertThat(states(accountIds)).containsExactlyInAnyOrder("HANDED_OVER", "QUEUED", "QUEUED");
        assertThat(jdbc.sql("SELECT attempts FROM message_record WHERE state = 'QUEUED'").query(Integer.class).list())
                .as("waiting for the pace is not an attempt, so it can never use up a message's retries")
                .containsOnly(0);
        assertThat(nextSlot()).as("the next handover waits one interval").isEqualTo(NOW.plusSeconds(24));
    }

    @Test
    void givenThePacedIntervalHasPassed_whenThePassRuns_thenTheNextMessageIsHandedOver() {
        // given
        doReturn(Optional.of(Duration.ofSeconds(24))).when(pace).interval();
        UUID first = member("pacedfirst");
        UUID second = member("pacedsecond");
        queuedRow(first, MessageKind.ACCOUNT_USERNAME_REMINDER, "<paced-first@example.org>", "{}");
        queuedRow(second, MessageKind.ACCOUNT_USERNAME_REMINDER, "<paced-second@example.org>", "{}");
        outbox.deliverDue();

        // when
        jdbc.sql("UPDATE mail_relay_pace SET next_slot_at = :at").param("at", java.sql.Timestamp.from(NOW)).update();
        outbox.deliverDue();

        // then
        verify(sender, times(2)).send(any(MimeMessage.class));
        assertThat(states(List.of(first, second))).containsOnly("HANDED_OVER");
    }

    @Test
    void givenADatabaseThatLostThePaceRow_whenPacedPassesRun_thenTheRowIsRestoredAndThePaceHolds() {
        // given
        doReturn(Optional.of(Duration.ofSeconds(24))).when(pace).interval();
        jdbc.sql("DELETE FROM mail_relay_pace").update();
        UUID first = member("lostfirst");
        UUID second = member("lostsecond");
        queuedRow(first, MessageKind.ACCOUNT_USERNAME_REMINDER, "<lost-first@example.org>", "{}");
        queuedRow(second, MessageKind.ACCOUNT_USERNAME_REMINDER, "<lost-second@example.org>", "{}");

        // when
        outbox.deliverDue();
        outbox.deliverDue();

        // then
        verify(sender, times(1)).send(any(MimeMessage.class));
        assertThat(nextSlot()).as("a missing row must not switch the pace off").isEqualTo(NOW.plusSeconds(24));
    }

    @Test
    void givenAnImportFilledThePacedQueue_whenAMemberAsksForTheirUsername_thenTheReminderTakesTheNextSlot() {
        // given
        doReturn(Optional.of(Duration.ofSeconds(24))).when(pace).interval();
        List<UUID> welcomes = new ArrayList<>();
        for (int member = 0; member < 3; member++) {
            welcomes.add(queuedRow(member("imported" + member), MessageKind.ACCOUNT_WELCOME,
                    "<imported-" + member + "@example.org>", "{}"));
        }
        UUID reminder = queuedRow(member("waiting"), MessageKind.ACCOUNT_USERNAME_REMINDER,
                "<waiting@example.org>", "{}");

        // when
        outbox.deliverDue();

        // then
        verify(records).lockById(reminder);
        welcomes.forEach(welcome -> verify(records, never()).lockById(welcome));
    }

    @Test
    void givenAWelcomeQueuedBeforeABookingMessage_whenThePassRuns_thenTheBookingMessageGoesFirst() {
        // given
        UUID welcome = queuedRow(member("onboarding"), MessageKind.ACCOUNT_WELCOME, "<welcome-first@example.org>", "{}");
        UUID booking = queuedRow(member("playing"), MessageKind.BOOKING_CONFIRMED, "<booking-later@example.org>",
                "{\"bookingId\": \"" + UUID.randomUUID() + "\"}");
        InOrder order = inOrder(records);

        // when
        outbox.deliverDue();

        // then — an import's onboarding never holds up the club's everyday mail
        order.verify(records, atLeastOnce()).lockById(booking);
        order.verify(records, atLeastOnce()).lockById(welcome);
    }

    @Test
    void givenAnImportQueued_whenAnAddressChangeWarningFollows_thenTheWarningGoesFirst() {
        // given
        UUID welcome = queuedRow(member("importedfirst"), MessageKind.ACCOUNT_WELCOME, "<imported-first@example.org>", "{}");
        UUID booking = queuedRow(member("bookedfirst"), MessageKind.BOOKING_CONFIRMED, "<booked-first@example.org>",
                "{\"bookingId\": \"" + UUID.randomUUID() + "\"}");
        UUID warning = queuedRow(member("addresschanged"), MessageKind.ACCOUNT_ADDRESS_CHANGED,
                "<address-changed@example.org>", "{}");
        InOrder order = inOrder(records);

        // when
        outbox.deliverDue();

        // then
        order.verify(records, atLeastOnce()).lockById(warning);
        order.verify(records, atLeastOnce()).lockById(booking);
        order.verify(records, atLeastOnce()).lockById(welcome);
    }

    @Test
    void givenAnAccountWhoseFirstPasswordStillWaits_whenItsOwnResetCodeIsQueued_thenTheFirstPasswordGoesFirst() {
        // given
        UUID otherWelcome = queuedRow(member("importedearlier"), MessageKind.ACCOUNT_WELCOME,
                "<imported-earlier@example.org>", "{}");
        UUID accountId = member("resetduringimport");
        UUID welcome = queuedRow(accountId, MessageKind.ACCOUNT_WELCOME, "<own-welcome@example.org>", "{}");
        UUID firstPassword = queuedRow(accountId, MessageKind.CREDENTIALS_NEW_ACCOUNT, "<own-password@example.org>", "{}");
        UUID resetCode = queuedRow(accountId, MessageKind.ACCOUNT_PASSWORD_RESET_CODE, "<own-reset@example.org>", "{}");
        InOrder order = inOrder(records);

        // when
        outbox.deliverDue();

        // then — a first password sent after the member chose their own would overwrite it
        order.verify(records, atLeastOnce()).lockById(welcome);
        order.verify(records, atLeastOnce()).lockById(firstPassword);
        order.verify(records, atLeastOnce()).lockById(resetCode);
        order.verify(records, atLeastOnce()).lockById(otherWelcome);
    }

    @Test
    void givenANextSlotFurtherAheadThanOneInterval_whenAPacedPassRuns_thenTheSlotIsStaleAndAMessageGoesOut() {
        // given
        doReturn(Optional.of(Duration.ofSeconds(24))).when(pace).interval();
        jdbc.sql("UPDATE mail_relay_pace SET next_slot_at = :at").param("at", java.sql.Timestamp.from(NOW.plusSeconds(7200)))
                .update();
        UUID accountId = member("staleslot");
        queuedRow(accountId, MessageKind.ACCOUNT_USERNAME_REMINDER, "<stale-slot@example.org>", "{}");

        // when
        outbox.deliverDue();

        // then
        assertThat(states(List.of(accountId)))
                .as("a clock that once ran ahead or a slower former pace must not stop mail for hours")
                .containsExactly("HANDED_OVER");
        assertThat(nextSlot()).isEqualTo(NOW.plusSeconds(24));
    }

    @Test
    void givenAPacedRelayAndTwoPassesClaimingAtOnce_whenBothReachThePace_thenOnlyOneIsHandedOver(CapturedOutput output)
            throws Exception {
        // given
        doReturn(Optional.of(Duration.ofSeconds(24))).when(pace).interval();
        for (int member = 0; member < 2; member++) {
            queuedRow(member("pacedparallel" + member), MessageKind.ACCOUNT_USERNAME_REMINDER,
                    "<paced-parallel-" + member + "@example.org>", "{}");
        }
        CountDownLatch holding = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        ExecutorService threads = Executors.newFixedThreadPool(3);
        Future<?> holder = threads.submit(() -> transactions.executeWithoutResult(status -> {
            jdbc.sql("SELECT id FROM mail_relay_pace FOR UPDATE").query(Integer.class).list();
            holding.countDown();
            try {
                release.await(30, TimeUnit.SECONDS);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
        }));
        assertThat(holding.await(30, TimeUnit.SECONDS)).isTrue();

        // when
        try {
            List<Future<?>> passes = List.of(threads.submit(outbox::deliverDue), threads.submit(outbox::deliverDue));
            await().atMost(Duration.ofSeconds(30)).untilAsserted(() -> assertThat(waitingOnALock())
                    .as("both passes stand at the pace row before it is released").isGreaterThanOrEqualTo(2));
            release.countDown();
            holder.get(30, TimeUnit.SECONDS);
            for (Future<?> pass : passes) {
                pass.get(30, TimeUnit.SECONDS);
            }
        } finally {
            release.countDown();
            threads.shutdownNow();
        }

        // then
        verify(sender, times(1)).send(any(MimeMessage.class));
        assertThat(output).as("neither pass gave up on the lock, so both really met at the pace")
                .doesNotContain("Delivering queued messages stopped");
    }

    @Test
    void givenAnotherPassSpendsTheSlotWhileThisOneWaits_whenItReachesThePace_thenItReadsTheClockAgainAndWaits()
            throws Exception {
        // given
        doReturn(Optional.of(Duration.ofSeconds(24))).when(pace).interval();
        UUID accountId = member("pacedlate");
        queuedRow(accountId, MessageKind.ACCOUNT_USERNAME_REMINDER, "<paced-late@example.org>", "{}");
        CountDownLatch holding = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        ExecutorService threads = Executors.newFixedThreadPool(2);
        try {
            Future<?> holder = threads.submit(() -> transactions.executeWithoutResult(status -> {
                jdbc.sql("UPDATE mail_relay_pace SET next_slot_at = :at WHERE id = 1")
                        .param("at", java.sql.Timestamp.from(NOW.plusSeconds(24).plusMillis(1))).update();
                holding.countDown();
                try {
                    release.await(30, TimeUnit.SECONDS);
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                }
            }));
            assertThat(holding.await(30, TimeUnit.SECONDS)).isTrue();

            // when
            Future<?> pass = threads.submit(outbox::deliverDue);
            await().atMost(Duration.ofSeconds(30)).untilAsserted(() -> assertThat(waitingOnALock()).isPositive());
            doReturn(NOW.plusMillis(1)).when(clock).instant();
            release.countDown();
            holder.get(30, TimeUnit.SECONDS);
            pass.get(30, TimeUnit.SECONDS);
        } finally {
            release.countDown();
            threads.shutdownNow();
        }

        // then
        verify(sender, never()).send(any(MimeMessage.class));
        assertThat(states(List.of(accountId))).as("the slot the other pass spent still holds").containsExactly("QUEUED");
    }

    @Test
    void givenABookingMessageQueuedBeforeACredential_whenThePassRuns_thenTheCredentialGoesFirst() {
        // given
        UUID accountId = member("urgent");
        UUID booking = queuedRow(accountId, MessageKind.BOOKING_CONFIRMED, "<earlier@example.org>",
                "{\"bookingId\": \"" + UUID.randomUUID() + "\"}");
        UUID credential = queuedRow(accountId, MessageKind.ACCOUNT_USERNAME_REMINDER, "<later@example.org>", "{}");
        InOrder order = inOrder(records);

        // when
        outbox.deliverDue();

        // then — somebody waiting at the sign-in page is served before a busy evening
        order.verify(records).lockById(credential);
        order.verify(records, atLeastOnce()).lockById(booking);
    }

    @Test
    void givenAClaimOfAKindThisBuildDoesNotKnow_whenItIsDelivered_thenItFailsWithItsReasonAndNothingIsSent() {
        // given
        UUID accountId = member("unknownkind");
        UUID recordId = queuedRow(accountId, MessageKind.ACCOUNT_USERNAME_REMINDER, "<unknownkind@example.org>", "{}");
        jdbc.sql("UPDATE message_record SET attempts = 1 WHERE id = :id").param("id", recordId).update();
        MailOutbox.Claimed claimed = new MailOutbox.Claimed(recordId, accountId, "RETIRED_KIND",
                java.util.Map.of(), "<unknownkind@example.org>", 1);

        // when
        outbox.deliver(claimed);

        // then
        verify(sender, never()).send(any(MimeMessage.class));
        assertThat(jdbc.sql("SELECT state || ':' || coalesce(reason, '-') FROM message_record WHERE id = :id").param("id", recordId)
                .query(String.class).single())
                .as("a kind this build cannot compose is settled with its reason rather than claimed forever")
                .isEqualTo("FAILED:UnknownKind");
    }

    @Test
    void whenParametersThatAreNotNamedStringsAreStored_thenTheDatabaseRefusesThem() {
        // given
        UUID accountId = member("unreadable");

        // when / then
        for (String parameters : List.of("[1, 2]", "{\"bookingId\": 7}", "\"bookingId\"")) {
            org.assertj.core.api.Assertions.assertThatThrownBy(() -> queuedRow(accountId,
                            MessageKind.BOOKING_CONFIRMED, "<unreadable@example.org>", parameters))
                    .as("a row whose parameters no pass could read must never be stored: %s", parameters)
                    .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class)
                    .hasMessageContaining("message_record_parameters_named_strings");
        }
    }

    @Test
    void givenADatabaseThatFailsWhileAPassSettles_whenThePassRuns_thenItStopsWithTheMessageAndCauseChainLogged(
            CapturedOutput output) {
        // given
        UUID accountId = member("stopped");
        UUID recordId = queuedRow(accountId, MessageKind.ACCOUNT_USERNAME_REMINDER, "<stopped@example.org>", "{}");
        doThrow(new QueryTimeoutException("statement cancelled", new java.sql.SQLException("cancelled")))
                .when(records).lockById(recordId);

        // when
        outbox.deliverDue();

        // then
        verify(sender, never()).send(any(MimeMessage.class));
        assertThat(states(List.of(accountId))).as("the row waits for the next pass").containsExactly("QUEUED");
        assertThat(output.getOut())
                .as("a pass that stops names the message and every cause type, not only a count")
                .contains("Delivering queued messages stopped at <stopped@example.org>")
                .contains(QueryTimeoutException.class.getName() + " <- " + java.sql.SQLException.class.getName());
    }

    private void runWakeUpsOnTheProductionPool() {
        productionPool = (ThreadPoolTaskExecutor) new NotificationConfiguration().mailOutboxExecutor();
        doAnswer(invocation -> {
            productionPool.execute(invocation.getArgument(0));
            return null;
        }).when(executor).execute(any(Runnable.class));
    }

    private UUID member(String name) {
        UUID personId = identity.createPerson("Jane", "Doe", "jane.doe." + name + "@example.org");
        return identity.createEnabledAccount(personId, "doe.jane." + name, Set.of(Role.MEMBER));
    }

    private UUID queuedRow(UUID accountId, MessageKind kind, String messageId, String parameters) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                        INSERT INTO message_record (id, account_id, kind, state, message_id, queued_at,
                                                    next_attempt_at, parameters)
                        VALUES (:id, :accountId, :kind, 'QUEUED', :messageId, :at, :at, CAST(:parameters AS jsonb))
                        """)
                .param("id", id)
                .param("accountId", accountId)
                .param("kind", kind.name())
                .param("messageId", messageId)
                .param("at", java.sql.Timestamp.from(NOW))
                .param("parameters", parameters)
                .update();
        return id;
    }

    private int waitingOnALock() {
        return jdbc.sql("""
                        SELECT count(*) FROM pg_stat_activity
                        WHERE wait_event_type = 'Lock' AND datname = current_database() AND query LIKE '%mail_relay_pace%'
                        """)
                .query(Integer.class).single();
    }

    private Instant nextSlot() {
        return jdbc.sql("SELECT next_slot_at FROM mail_relay_pace").query(java.sql.Timestamp.class).single().toInstant();
    }

    private Instant nextAttempt(UUID recordId) {
        return jdbc.sql("SELECT next_attempt_at FROM message_record WHERE id = :id").param("id", recordId)
                .query(java.sql.Timestamp.class).optional().map(java.sql.Timestamp::toInstant).orElse(null);
    }

    private void dueNow(UUID recordId) {
        jdbc.sql("UPDATE message_record SET next_attempt_at = queued_at WHERE id = :id AND state = 'QUEUED'")
                .param("id", recordId).update();
    }

    private List<String> states(List<UUID> accountIds) {
        return accountIds.stream()
                .flatMap(accountId -> jdbc.sql("SELECT state FROM message_record WHERE account_id = :id")
                        .param("id", accountId).query(String.class).list().stream())
                .toList();
    }
}
