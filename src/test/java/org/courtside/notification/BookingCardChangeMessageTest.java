package org.courtside.notification;

import jakarta.mail.internet.MimeMessage;
import org.courtside.AbstractIntegrationTest;
import org.courtside.booking.testfixture.BookingTestFixture;
import org.courtside.card.testfixture.CardTestFixture;
import org.courtside.facility.testfixture.FacilityTestFixture;
import org.courtside.identity.Role;
import org.courtside.identity.testfixture.IdentityTestFixture;
import org.courtside.notification.testfixture.NotificationTestFixture;
import org.courtside.shared.OpeningWindow;
import org.courtside.shared.TimeSlot;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doNothing;

class BookingCardChangeMessageTest extends AbstractIntegrationTest {

    private static final UUID MEMBER_BOOKING_CARD =
            UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final Instant NOW = Instant.parse("2026-05-12T10:00:00Z");

    private SentMail mail;

    @Autowired
    private BookingTestFixture bookings;

    @Autowired
    private FacilityTestFixture facility;

    @Autowired
    private IdentityTestFixture identity;

    @Autowired
    private NotificationTestFixture notifications;

    @Autowired
    private CardTestFixture cards;

    @Autowired
    private JdbcClient jdbc;

    private UUID courtId;
    private UUID bookerPersonId;
    private UUID bookerAccountId;
    private UUID playerPersonId;
    private UUID playerAccountId;
    private UUID boardAccountId;

    @BeforeEach
    void aClubWithTwoPlayers() {
        doNothing().when(sender).send(any(MimeMessage.class));
        mail = new SentMail(sender);
        courtId = facility.createCourt(1, "Court 1");
        for (DayOfWeek day : DayOfWeek.values()) {
            facility.setOpeningHours(day, new OpeningWindow(LocalTime.of(8, 0), LocalTime.of(22, 0)));
        }
        bookerPersonId = identity.createPerson("Jane", "Doe", "jane.doe@example.org");
        bookerAccountId = identity.createEnabledAccount(bookerPersonId, "doe.jane", Set.of(Role.MEMBER));
        playerPersonId = identity.createPerson("John", "Roe", "john.roe@example.org");
        playerAccountId = identity.createEnabledAccount(playerPersonId, "roe.john", Set.of(Role.MEMBER));
        boardAccountId = identity.createEnabledAccount(
                identity.createPerson("Richard", "Miles", "richard.miles@example.org"), "miles.richard",
                Set.of(Role.ADMIN));
    }

    @Test
    void givenTheClubChangesTheCard_whenItIsStored_thenBookerAndPlayerAreToldOnce() {
        // given
        UUID booking = bookingOfBoth();

        // when
        bookings.changeCard(booking, newCard(), boardAccountId, Set.of(Role.ADMIN));

        // then
        assertThat(notifications.notificationsFor(bookerAccountId)).containsExactly(MessageKind.BOOKING_CARD_CHANGED_BY_CLUB);
        assertThat(notifications.notificationsFor(playerAccountId)).containsExactly(MessageKind.BOOKING_CARD_CHANGED_BY_CLUB);
        assertThat(notifications.notificationsFor(boardAccountId)).as("whoever changed it knows already").isEmpty();
        assertThat(mail.bodiesTo("jane.doe@example.org")).singleElement().asString()
                .contains("Sie ist jetzt: Ladder match", "Court 1", "Geänderte Termine: 1");
        assertThat(mail.bodiesTo("john.roe@example.org")).hasSize(1);
    }

    @Test
    void givenACorrectedNoteOrTheBookersOwnCard_whenItIsStored_thenNobodyIsTold() {
        // given
        UUID booking = bookingOfBoth();

        // when
        bookings.correctNote(booking, "Bring balls", boardAccountId, Set.of(Role.ADMIN));
        bookings.changeCard(booking, newCard(), bookerAccountId, Set.of(Role.MEMBER));

        // then
        assertThat(notifications.notificationsFor(bookerAccountId)).isEmpty();
        assertThat(notifications.notificationsFor(playerAccountId)).isEmpty();
    }

    @Test
    void givenASeriesPartlyOnTheCard_whenTheClubChangesAllOfIt_thenItsHolderIsToldOnceOfTheDatesThatChanged() {
        // given
        UUID training = cards.createBookingCard("Club evening", Set.of(Role.MEMBER), Set.of());
        UUID camp = cards.createBookingCard("Holiday camp", Set.of(Role.MEMBER), Set.of());
        UUID series = bookings.createSeries(courtId, training, LocalDate.of(2026, 5, 13), LocalTime.of(18, 0), 60, 3,
                bookerAccountId, bookerPersonId, Set.of(Role.MEMBER));
        bookings.changeCard(bookings.firstOccurrenceOf(series), camp, bookerAccountId, Set.of(Role.MEMBER));

        // when
        bookings.changeCardAndNoteOfWholeSeries(series, camp, "New", boardAccountId, Set.of(Role.ADMIN));

        // then
        assertThat(mail.bodiesTo("jane.doe@example.org")).filteredOn(body -> body.toString().contains("Sie ist jetzt")).singleElement()
                .asString().contains("Holiday camp", "Geänderte Termine: 2", "20. Mai 2026");
    }

    private UUID newCard() {
        return cards.createDoublesCardForGuestsAllowing("Ladder match", Set.of(Role.MEMBER));
    }

    private UUID bookingOfBoth() {
        Instant start = NOW.plus(Duration.ofDays(1));
        UUID bookingId = bookings.insertBookingThatHasStarted(courtId, MEMBER_BOOKING_CARD,
                new TimeSlot(start, start.plus(Duration.ofHours(1))), bookerAccountId);
        addPlayer(bookingId, bookerPersonId, 0);
        addPlayer(bookingId, playerPersonId, 1);
        return bookingId;
    }

    private void addPlayer(UUID bookingId, UUID personId, int position) {
        jdbc.sql("""
                        INSERT INTO booking_participant (id, booking_id, kind, person_id, position)
                        VALUES (:id, :bookingId, 'MEMBER', :personId, :position)
                        """)
                .param("id", UUID.randomUUID()).param("bookingId", bookingId)
                .param("personId", personId).param("position", position)
                .update();
    }
}
