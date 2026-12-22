package org.courtside.notification;

import jakarta.mail.internet.MimeMessage;
import org.courtside.AbstractIntegrationTest;
import org.courtside.booking.BookingService;
import org.courtside.booking.CreateBookingCommand;
import org.courtside.booking.ParticipantSpec;
import org.courtside.card.CardService;
import org.courtside.card.testfixture.CardTestFixture;
import org.courtside.config.testfixture.ConfigTestFixture;
import org.courtside.credit.testfixture.CreditTestFixture;
import org.courtside.facility.FacilityService;
import org.courtside.facility.testfixture.FacilityTestFixture;
import org.courtside.identity.Role;
import org.courtside.identity.testfixture.IdentityTestFixture;
import org.courtside.member.testfixture.MemberTestFixture;
import org.courtside.shared.OpeningWindow;
import org.courtside.shared.TimeSlot;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentCaptor.forClass;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class ClosureMessageTest extends AbstractIntegrationTest {

    private static final UUID MEMBER_BOOKING_CARD =
            UUID.fromString("11111111-1111-1111-1111-111111111111");

    private static final LocalDate WEDNESDAY = LocalDate.of(2026, 5, 13);
    private static final OpeningWindow ALL_DAY = new OpeningWindow(LocalTime.of(8, 0), LocalTime.of(22, 0));
    private static final OpeningWindow UNTIL_FIVE = new OpeningWindow(LocalTime.of(8, 0), LocalTime.of(17, 0));

    private static final Instant SIX_PM = Instant.parse("2026-05-13T16:00:00Z");
    private static final Instant SEVEN_PM = Instant.parse("2026-05-13T17:00:00Z");

    @Autowired
    private BookingService bookings;

    @Autowired
    private FacilityService facility;

    @Autowired
    private CardService cards;

    @Autowired
    private FacilityTestFixture facilityFixture;

    @Autowired
    private IdentityTestFixture identity;

    @Autowired
    private MemberTestFixture members;

    @Autowired
    private CardTestFixture cardFixture;

    @Autowired
    private ConfigTestFixture config;

    @Autowired
    private CreditTestFixture credit;

    @Autowired
    private JdbcClient jdbc;

    private UUID courtId;
    private UUID bookerPersonId;
    private UUID bookerAccountId;
    private UUID playerPersonId;
    private UUID playerAccountId;

    @BeforeEach
    void aClubWithABookingOnWednesdayEvening() {
        doNothing().when(sender).send(any(MimeMessage.class));
        courtId = facilityFixture.createCourt(1, "Court 1");
        for (DayOfWeek day : DayOfWeek.values()) {
            facilityFixture.setOpeningHours(day, new OpeningWindow(LocalTime.of(8, 0), LocalTime.of(22, 0)));
        }
        bookerPersonId = identity.createPerson("Jane", "Doe", "jane.doe@example.org");
        bookerAccountId = identity.createEnabledAccount(bookerPersonId, "doe.jane", Set.of(Role.MEMBER));
        members.holdRunningMembership(bookerPersonId);
        playerPersonId = identity.createPerson("John", "Roe", "john.roe@example.org");
        playerAccountId = identity.createEnabledAccount(playerPersonId, "roe.john", Set.of(Role.MEMBER));
        book(courtId);
        clearInvocations(sender);
    }

    @Test
    void givenABookingOnACourt_whenTheCourtGoesOutOfService_thenEverybodyInItIsTold()
            throws Exception {
        // when
        facility.setCourtActive(courtId, false);

        // then — the board already sees which bookings sit on it; now so do the people in them
        assertThat(addressesWrittenTo())
                .containsExactlyInAnyOrder("jane.doe@example.org", "john.roe@example.org");
        assertThat(kindsRecorded()).contains("BOOKING_DISPLACED");
        assertThat(lastBodyTo("jane.doe@example.org"))
                .contains("Court 1", "13. Mai 2026", "18:00", "19:00");
    }

    @Test
    void givenABookingWithACard_whenThatCardGoesOutOfService_thenEverybodyInItIsTold()
            throws Exception {
        // when
        cards.setCardActive(MEMBER_BOOKING_CARD, false);

        // then
        assertThat(addressesWrittenTo()).contains("jane.doe@example.org");
        assertThat(lastBodyTo("jane.doe@example.org"))
                .contains(cards.requireCard(MEMBER_BOOKING_CARD).getLabel());
    }

    @Test
    void givenABookingOnAWeekday_whenTheClubCloses_thenEverybodyInItIsTold() throws Exception {
        // when — the booking is on a Wednesday evening
        facilityFixture.closeOn(DayOfWeek.WEDNESDAY);

        // then
        assertThat(addressesWrittenTo()).contains("jane.doe@example.org");
    }

    @Test
    void givenABookingInTheEvening_whenTheClubClosesEarlier_thenEverybodyInItIsTold()
            throws Exception {
        // when — the booking runs to 19:00 and the day now ends at 17:00
        facilityFixture.setOpeningHours(DayOfWeek.WEDNESDAY,
                new OpeningWindow(LocalTime.of(8, 0), LocalTime.of(17, 0)));

        // then
        assertThat(addressesWrittenTo()).contains("jane.doe@example.org");
        assertThat(lastBodyTo("jane.doe@example.org")).contains("13. Mai 2026");
    }

    @Test
    void givenABookingWithinTheHours_whenTheClubOpensLonger_thenNobodyIsTold() {
        // when
        facilityFixture.setOpeningHours(DayOfWeek.WEDNESDAY,
                new OpeningWindow(LocalTime.of(7, 0), LocalTime.of(23, 0)));

        // then — widening displaces nobody, and a message about it would be noise
        verify(sender, never()).send(any(MimeMessage.class));
    }

    @Test
    void givenAMemberWhoseAccountIsDeactivated_whenACourtGoesOutOfService_thenTheyAreNotWrittenTo()
            throws Exception {
        // given — somebody who has left the club keeps their bookings on the record
        identity.disableAccount(playerAccountId);

        // when
        facility.setCourtActive(courtId, false);

        // then
        assertThat(addressesWrittenTo()).containsExactly("jane.doe@example.org");
    }

    @Test
    void givenABookingOnAnotherCourt_whenACourtGoesOutOfService_thenNobodyIsTold() {
        // given
        UUID untouched = facilityFixture.createCourt(2, "Court 2");

        // when
        facility.setCourtActive(untouched, false);

        // then
        verify(sender, never()).send(any(MimeMessage.class));
    }

    @Test
    void givenACourtOutOfService_whenItComesBack_thenNothingIsSent() {
        // given
        facility.setCourtActive(courtId, false);
        clearInvocations(sender);

        // when
        facility.setCourtActive(courtId, true);

        // then
        verify(sender, never()).send(any(MimeMessage.class));
    }

    @Test
    void givenABookingOnADay_whenAHolidayClosesTheClubThen_thenEverybodyInItIsToldItIsAHoliday() throws Exception {
        // when
        facilityFixture.addHoliday(WEDNESDAY, null);

        // then
        assertThat(addressesWrittenTo())
                .containsExactlyInAnyOrder("jane.doe@example.org", "john.roe@example.org");
        assertThat(closuresInTheNotificationCentre()).containsOnly("HOLIDAY");
        assertThat(lastBodyTo("jane.doe@example.org"))
                .contains("Feiertag", "Court 1", "13. Mai 2026", "18:00", "19:00");
    }

    @Test
    void givenABookingInTheEvening_whenASeasonClosesEarlier_thenEverybodyInItIsToldItIsASeason() throws Exception {
        // when
        facilityFixture.addSeason(WEDNESDAY.minusDays(1), WEDNESDAY.plusDays(30), everyDay(UNTIL_FIVE));

        // then
        assertThat(addressesWrittenTo()).contains("jane.doe@example.org");
        assertThat(closuresInTheNotificationCentre()).containsOnly("SEASON");
        assertThat(lastBodyTo("jane.doe@example.org")).contains("Saison", "13. Mai 2026");
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void givenASeasonThatKeepsTheEveningOpen_whenItIsShortenedOrRemoved_thenEverybodyItUncoversIsTold(boolean removed) {
        // given
        UUID season = facilityFixture.addSeason(WEDNESDAY.minusDays(1), WEDNESDAY.plusDays(30), everyDay(ALL_DAY));
        facilityFixture.setOpeningHours(DayOfWeek.WEDNESDAY, UNTIL_FIVE);
        verify(sender, never()).send(any(MimeMessage.class));

        // when
        if (removed) {
            facility.removeOpeningPeriod(season);
        } else {
            facilityFixture.changeSeason(season, WEDNESDAY.minusDays(1), WEDNESDAY.minusDays(1), everyDay(ALL_DAY));
        }

        // then
        assertThat(addressesWrittenTo())
                .containsExactlyInAnyOrder("jane.doe@example.org", "john.roe@example.org");
        assertThat(closuresInTheNotificationCentre()).containsOnly(removed ? "HOURS_NARROWED" : "SEASON");
    }

    @Test
    void givenABookingOnACourt_whenTheBoardClosesThatCourtOnItsDay_thenEverybodyInItIsToldWithoutTheBoardsNote()
            throws Exception {
        // when
        facility.createCourtClosure(courtId, "Roof leak, contractor booked", WEDNESDAY, WEDNESDAY);

        // then
        assertThat(addressesWrittenTo())
                .containsExactlyInAnyOrder("jane.doe@example.org", "john.roe@example.org");
        assertThat(closuresInTheNotificationCentre()).containsOnly("COURT_CLOSED");
        assertThat(lastBodyTo("jane.doe@example.org"))
                .contains("gesperrt", "Court 1", "13. Mai 2026")
                .doesNotContain("Roof leak");
    }

    @Test
    void givenAClosureNextToTheBooking_whenItIsWidenedOverItAndThenFurther_thenEverybodyIsToldOnce() throws Exception {
        // given
        var closure = facility.createCourtClosure(courtId, "Resurfacing", WEDNESDAY.plusDays(1), WEDNESDAY.plusDays(2));
        verify(sender, never()).send(any(MimeMessage.class));

        // when
        facility.changeCourtClosure(closure.id(), courtId, "Resurfacing", WEDNESDAY, WEDNESDAY.plusDays(2));
        facility.changeCourtClosure(closure.id(), courtId, "Resurfacing", WEDNESDAY, WEDNESDAY.plusDays(4));

        // then
        assertThat(addressesWrittenTo())
                .as("the second widening covers nothing the first had not already told them about")
                .containsExactlyInAnyOrder("jane.doe@example.org", "john.roe@example.org");
    }

    @Test
    void givenABookingWithinTheHours_whenAHolidayKeepsThemOrAnotherCourtIsClosed_thenNobodyIsTold() {
        // given
        UUID otherCourt = facilityFixture.createCourt(2, "Court 2");

        // when
        facilityFixture.addHoliday(WEDNESDAY, new OpeningWindow(LocalTime.of(8, 0), LocalTime.of(22, 0)));
        facility.createCourtClosure(otherCourt, "Nets", WEDNESDAY, WEDNESDAY);

        // then
        verify(sender, never()).send(any(MimeMessage.class));
    }

    @Test
    void givenAnOutsidersPaidBooking_whenTheBoardClosesItsCourtAndThenTakesTheCourtOutOfService_thenItIsCancelledAndRefundedOnce()
            throws Exception {
        // given
        config.admitExternalBookings(true);
        UUID hall = cardFixture.createBookingCard("Winter hall", Set.of(Role.EXTERNAL, Role.MEMBER), Set.of());
        cardFixture.priceForExternals(hall, 1500);
        UUID richardPerson = identity.createPerson("Richard", "Miles", "richard.miles@example.org");
        UUID richard = identity.createEnabledAccount(richardPerson, "miles.richard", Set.of(Role.EXTERNAL));
        credit.credit(richard, 1500);
        UUID secondCourt = facilityFixture.createCourt(2, "Court 2");
        UUID paid = bookings.create(new CreateBookingCommand(List.of(secondCourt), hall,
                new TimeSlot(SIX_PM, SEVEN_PM), richard, richardPerson, Set.of(Role.EXTERNAL), null, List.of(),
                null));
        UUID unpaid = bookings.create(new CreateBookingCommand(List.of(secondCourt), MEMBER_BOOKING_CARD,
                new TimeSlot(SEVEN_PM, SEVEN_PM.plusSeconds(3600)), bookerAccountId, bookerPersonId,
                Set.of(Role.MEMBER), null, List.of(ParticipantSpec.member(playerPersonId)), null));
        clearInvocations(sender);

        // when
        facility.createCourtClosure(secondCourt, "Nets", WEDNESDAY, WEDNESDAY);
        facility.setCourtActive(secondCourt, false);

        // then
        assertThat(statusOf(paid)).as("the club cancels a booking it charged for").isEqualTo("CANCELLED");
        assertThat(statusOf(unpaid)).as("a booking nobody paid for stays").isEqualTo("CONFIRMED");
        assertThat(jdbc.sql("SELECT kind FROM credit_entry WHERE booking_id = :id ORDER BY position")
                .param("id", paid).query(String.class).list())
                .as("the charge goes back exactly once").containsExactly("BOOKING_DEBIT", "BOOKING_REFUND");
        assertThat(credit.balance(richard)).isEqualTo(1500);
        assertThat(lastBodyTo("richard.miles@example.org"))
                .contains("gesperrt", "Court 2", "13. Mai 2026", "Courtside hat diese Buchung", "storniert",
                        "wieder auf deinem Guthaben")
                .doesNotContain("nicht storniert");
        assertThat(lastBodyTo("jane.doe@example.org")).contains("Courtside hat die Buchung nicht storniert");
    }

    @Test
    void givenTheClubsOwnDisplacementWording_whenAPaidBookingIsCancelledByAClosure_thenTheBookerGetsTheCancellationWording()
            throws Exception {
        // given
        config.admitExternalBookings(true);
        UUID hall = cardFixture.createBookingCard("Winter hall", Set.of(Role.EXTERNAL, Role.MEMBER), Set.of());
        cardFixture.priceForExternals(hall, 1500);
        UUID richardPerson = identity.createPerson("Richard", "Miles", "richard.miles@example.org");
        UUID richard = identity.createEnabledAccount(richardPerson, "miles.richard", Set.of(Role.EXTERNAL));
        credit.credit(richard, 1500);
        UUID secondCourt = facilityFixture.createCourt(2, "Court 2");
        bookings.create(new CreateBookingCommand(List.of(secondCourt), hall, new TimeSlot(SIX_PM, SEVEN_PM), richard,
                richardPerson, Set.of(Role.EXTERNAL), null, List.of(), null));
        jdbc.sql("""
                INSERT INTO message_template_override (kind, language, subject, body, changed_at)
                VALUES ('BOOKING_DISPLACED', 'de', 'Platzsperre am {day}',
                        'Hallo {firstName}, deine Buchung bleibt bestehen.', now())
                """).update();
        clearInvocations(sender);

        // when
        facility.createCourtClosure(secondCourt, "Nets", WEDNESDAY, WEDNESDAY);

        // then
        assertThat(lastBodyTo("richard.miles@example.org"))
                .as("the club's wording promises a booking that no longer stands, so it is not used here")
                .doesNotContain("bleibt bestehen")
                .contains("Courtside hat diese Buchung", "wieder auf deinem Guthaben");
    }

    @Test
    void givenTheClubsOwnCancellationWordingForClosures_whenAPaidBookingIsCancelledByAClosure_thenTheBookerGetsIt()
            throws Exception {
        // given
        config.admitExternalBookings(true);
        UUID hall = cardFixture.createBookingCard("Winter hall", Set.of(Role.EXTERNAL, Role.MEMBER), Set.of());
        cardFixture.priceForExternals(hall, 1500);
        UUID richardPerson = identity.createPerson("Richard", "Miles", "richard.miles@example.org");
        UUID richard = identity.createEnabledAccount(richardPerson, "miles.richard", Set.of(Role.EXTERNAL));
        credit.credit(richard, 1500);
        UUID secondCourt = facilityFixture.createCourt(2, "Court 2");
        bookings.create(new CreateBookingCommand(List.of(secondCourt), hall, new TimeSlot(SIX_PM, SEVEN_PM), richard,
                richardPerson, Set.of(Role.EXTERNAL), null, List.of(), null));
        jdbc.sql("""
                INSERT INTO message_template_override (kind, language, subject, body, changed_at)
                VALUES ('BOOKING_DISPLACED_CANCELLED', 'de', 'Abgesagt am {day}',
                        'Hallo {firstName}, der Vorstand hat abgesagt.{refund}', now())
                """).update();
        clearInvocations(sender);

        // when
        facility.createCourtClosure(secondCourt, "Nets", WEDNESDAY, WEDNESDAY);

        // then
        assertThat(lastBodyTo("richard.miles@example.org")).as("the club words this message like every other")
                .contains("der Vorstand hat abgesagt", "wieder auf deinem Guthaben");
    }

    private String statusOf(UUID booking) {
        return jdbc.sql("SELECT status FROM booking WHERE id = :id").param("id", booking).query(String.class)
                .single();
    }

    private void book(UUID court) {
        bookings.create(new CreateBookingCommand(List.of(court), MEMBER_BOOKING_CARD,
                new TimeSlot(SIX_PM, SEVEN_PM), bookerAccountId, bookerPersonId, Set.of(Role.MEMBER),
                null, List.of(ParticipantSpec.member(playerPersonId)), null));
    }

    private List<String> addressesWrittenTo() {
        var captured = forClass(MimeMessage.class);
        verify(sender, atLeastOnce()).send(captured.capture());
        return captured.getAllValues().stream().map(ClosureMessageTest::recipientOf).toList();
    }

    private String lastBodyTo(String address) throws Exception {
        var captured = forClass(MimeMessage.class);
        verify(sender, atLeastOnce()).send(captured.capture());
        return captured.getAllValues().stream()
                .filter(message -> address.equals(recipientOf(message)))
                .reduce((earlier, later) -> later)
                .orElseThrow(() -> new AssertionError("Nothing reached " + address))
                .getContent().toString();
    }

    private List<String> closuresInTheNotificationCentre() {
        return jdbc.sql("SELECT parameters ->> 'closure' FROM notification WHERE parameters ->> 'closure' IS NOT NULL").query(String.class).list();
    }

    private static Map<DayOfWeek, OpeningWindow> everyDay(OpeningWindow window) {
        return Arrays.stream(DayOfWeek.values()).collect(Collectors.toMap(Function.identity(), day -> window));
    }

    private List<String> kindsRecorded() {
        return jdbc.sql("SELECT kind FROM message_record").query(String.class).list();
    }

    private static String recipientOf(MimeMessage message) {
        try {
            return message.getAllRecipients()[0].toString();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
