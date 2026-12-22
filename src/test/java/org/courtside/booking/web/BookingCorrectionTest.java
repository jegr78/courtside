package org.courtside.booking.web;

import org.courtside.AbstractIntegrationTest;
import org.courtside.booking.testfixture.BookingTestFixture;
import org.courtside.card.testfixture.CardTestFixture;
import org.courtside.facility.testfixture.FacilityTestFixture;
import org.courtside.identity.AccountAnonymisation;
import org.courtside.identity.Role;
import org.courtside.identity.testfixture.IdentityTestFixture;
import org.courtside.member.GuardianGrant;
import org.courtside.member.testfixture.MemberTestFixture;
import org.courtside.rules.testfixture.RulesTestFixture;
import org.courtside.shared.OpeningWindow;
import org.courtside.shared.TimeSlot;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.WebApplicationContext;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class BookingCorrectionTest extends AbstractIntegrationTest {

    private static final UUID MEMBER_CARD = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final String DEPENDANT_BOOKING = "/api/my/dependants/{person}/bookings/{booking}";
    private static final Instant NOW = Instant.parse("2026-05-12T10:00:00Z");
    private static final Instant TOMORROW = Instant.parse("2026-05-13T16:00:00Z");
    private static final Instant TODAY_EARLIER = Instant.parse("2026-05-12T09:30:00Z");

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private BookingTestFixture bookings;

    @Autowired
    private CardTestFixture cards;

    @Autowired
    private FacilityTestFixture facility;

    @Autowired
    private IdentityTestFixture identity;

    @Autowired
    private MemberTestFixture members;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private AccountAnonymisation anonymisation;

    @Autowired
    private RulesTestFixture rules;

    @Autowired
    private TransactionTemplate transactions;

    private MockMvc mockMvc;
    private UUID court;
    private UUID janePerson;
    private UUID jane;
    private UUID johnPerson;
    private UUID john;
    private UUID trainingCard;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        court = facility.createCourt(1, "Court 1");
        for (DayOfWeek day : DayOfWeek.values()) {
            facility.setOpeningHours(day, new OpeningWindow(LocalTime.of(8, 0), LocalTime.of(22, 0)));
        }
        janePerson = identity.createPerson("Jane", "Doe", "jane@example.org");
        jane = identity.createEnabledAccount(janePerson, "doe.jane", Set.of(Role.MEMBER));
        johnPerson = identity.createPerson("John", "Roe", "john@example.org");
        john = identity.createEnabledAccount(johnPerson, "roe.john", Set.of(Role.TRAINER));
        identity.createEnabledAccount(identity.createPerson("Mary", "Major", "mary@example.org"), "major.mary",
                Set.of(Role.ADMIN));
        members.holdRunningMembership(janePerson);
        members.holdRunningMembership(johnPerson);
        trainingCard = cards.createBookingCard("Youth training", Set.of(Role.TRAINER), Set.of(Role.TRAINER));
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenAMistypedGuestAndNote_whenTheBookerCorrectsThem_thenBothChangeAndTheFeeStays() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        jdbc.sql("UPDATE booking_participant SET guest_fee_minor = 500 WHERE kind = 'GUEST'").update();
        UUID guest = guestOf(booking);

        // when
        correct(booking, "{\"note\": \" Bring balls \", \"guests\": [%s]}".formatted(named(guest, "Richard Miles")))
                .andExpect(status().isNoContent());

        // then
        mockMvc.perform(get("/api/bookings/{id}", booking))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.note").value("Bring balls"))
                .andExpect(jsonPath("$.guestNamesOpen").value(true))
                .andExpect(jsonPath("$.guests", hasSize(1)))
                .andExpect(jsonPath("$.guests[0].guestName").value("Richard Miles"));
        assertThat(jdbc.sql("SELECT guest_fee_minor FROM booking_participant WHERE id = :id").param("id", guest)
                .query(Integer.class).single()).isEqualTo(500);
        assertThat(correctionPayloads()).singleElement().asString()
                .as("the change log names the fields and never their content")
                .contains("guestNames", "note").doesNotContain("Miles", "balls");
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenANote_whenItIsCorrectedToNothing_thenItIsGoneAndALeftOutOneStays() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);

        // when
        correct(booking, "{}").andExpect(status().isNoContent());

        // then
        assertThat(noteOf(booking)).as("a field left out stays").isEqualTo("Old note");
        assertThat(correctionPayloads()).as("nothing changed, so nothing is recorded").isEmpty();

        // when
        correct(booking, "{\"note\": \"\"}").andExpect(status().isNoContent());

        // then
        assertThat(noteOf(booking)).isEmpty();
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenABookingThatHasStarted_whenItsBookerCorrectsIt_thenTheNoteChangesAndTheGuestDoesNot() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        startToday(booking);

        // when / then
        correct(booking, "{\"guests\": [%s]}".formatted(named(guestOf(booking), "Richard Miles")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:booking-correction-refused"))
                .andExpect(jsonPath("$.violations[0].code").value("booking.correction.started"));
        correct(booking, "{\"note\": \"Played\"}").andExpect(status().isNoContent());
        assertThat(noteOf(booking)).isEqualTo("Played");
        mockMvc.perform(get("/api/bookings/{id}", booking)).andExpect(jsonPath("$.guestNamesOpen").value(false));
    }

    @Test
    @WithMockUser(username = "major.mary", roles = "ADMIN")
    void givenABookingThatHasStarted_whenTheClubCorrectsAGuest_thenTheNameChanges() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        startToday(booking);

        // when
        correct(booking, "{\"guests\": [%s]}".formatted(named(guestOf(booking), "Richard Miles")))
                .andExpect(status().isNoContent());

        // then
        assertThat(jdbc.sql("SELECT guest_name FROM booking_participant WHERE id = :id")
                .param("id", guestOf(booking)).query(String.class).single()).isEqualTo("Richard Miles");
    }

    @Test
    @WithMockUser(username = "roe.john", roles = "TRAINER")
    void givenSomebodyElsesBooking_whenATrainerReadsOrCorrectsIt_thenItDoesNotExistForThem() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);

        // when / then
        mockMvc.perform(get("/api/bookings/{id}", booking))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:booking-not-found"));
        correct(booking, "{\"note\": \"Mine now\"}")
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:booking-not-found"));
        assertThat(noteOf(booking)).isEqualTo("Old note");
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenAMemberPlayer_whenTheirSlotIsRenamedAsAGuest_thenItIsRefusedAndABlankNameToo() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        UUID player = jdbc.sql("SELECT id FROM booking_participant WHERE booking_id = :id AND kind = 'MEMBER'")
                .param("id", booking).query(UUID.class).single();

        // when / then
        correct(booking, "{\"guests\": [%s]}".formatted(named(player, "Richard Miles")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.violations[0].code").value("booking.correction.guestUnknown"));
        correct(booking, "{\"guests\": [%s]}".formatted(named(guestOf(booking), " ")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.violations[0].code").value("booking.participants.invalid"));
        correct(booking, "{\"scope\": \"WHOLE_SERIES\", \"note\": \"All\"}")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.violations[0].code").value("booking.correction.noSeries"));
    }

    @Test
    @WithMockUser(username = "roe.john", roles = "TRAINER")
    void givenASeries_whenItsTrainerCorrectsTheNote_thenTheScopeDecidesWhichDatesChange() throws Exception {
        // given
        UUID series = johnsSeries();
        List<UUID> dates = datesOf(series);
        startToday(dates.get(0));

        // when
        correct(dates.get(2), "{\"scope\": \"THIS_AND_FOLLOWING\", \"note\": \"Indoor\"}").andExpect(status().isNoContent());

        // then
        assertThat(dates.stream().map(this::noteOf)).containsExactly("", "", "Indoor", "Indoor");

        // when
        correct(dates.get(3), "{\"scope\": \"WHOLE_SERIES\", \"note\": \"Bring shoes\"}").andExpect(status().isNoContent());
        correct(dates.get(3), "{\"note\": \"Final\"}").andExpect(status().isNoContent());

        // then
        assertThat(dates.stream().map(this::noteOf)).as("a date that has started stays as it was")
                .containsExactly("", "Bring shoes", "Bring shoes", "Final");
        assertThat(jdbc.sql("SELECT note FROM booking_series WHERE id = :id").param("id", series)
                .query(String.class).single()).isEqualTo("Bring shoes");
        assertThat(correctionPayloads()).hasSize(3);
    }

    @Test
    @WithMockUser(username = "roe.john", roles = "TRAINER")
    void givenASeriesWithNoDateAhead_whenItsNoteIsCorrectedAsAWhole_thenTheAnswerSaysSoAndNothingChanges() throws Exception {
        // given
        UUID series = johnsSeries();
        List<UUID> dates = datesOf(series);
        jdbc.sql("DELETE FROM booking WHERE series_id = :series AND id <> :kept").param("series", series)
                .param("kept", dates.get(0)).update();
        startToday(dates.get(0));

        // when / then
        correct(dates.get(0), "{\"scope\": \"WHOLE_SERIES\", \"note\": \"Too late\"}")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.violations[0].code").value("booking.correction.nothingAhead"));
        assertThat(noteOf(dates.get(0))).isEmpty();
        assertThat(jdbc.sql("SELECT COALESCE(note, '') FROM booking_series").query(String.class).single()).isEmpty();
    }

    @Test
    @WithMockUser(username = "roe.john", roles = "EXTERNAL")
    void givenATrainerWhoLeftTheClub_whenTheyCorrectTheirSeries_thenItIsRefusedAsForMovingIt() throws Exception {
        // given
        List<UUID> dates = datesOf(johnsSeries());
        members.endMembership(johnPerson);
        jdbc.sql("UPDATE user_account_role SET role = 'EXTERNAL' WHERE user_account_id = :john").param("john", john).update();

        // when / then
        correct(dates.get(1), "{\"scope\": \"WHOLE_SERIES\", \"note\": \"Still here\"}").andExpect(status().isForbidden());
        assertThat(dates.stream().map(this::noteOf)).containsOnly("");
    }

    @Test
    @WithMockUser(username = "roe.john", roles = "TRAINER")
    void givenACardATrainerManages_whenTheyCorrectSomebodyElsesStartedBooking_thenItActsForTheClub() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        cards.letManage(MEMBER_CARD, Set.of(Role.TRAINER));
        startToday(booking);

        // when
        correct(booking, "{\"note\": \"Seen\", \"guests\": [%s]}".formatted(named(guestOf(booking), "Richard Miles")))
                .andExpect(status().isNoContent());

        // then
        assertThat(noteOf(booking)).isEqualTo("Seen");
        assertThat(guestNameOf(booking)).isEqualTo("Richard Miles");
    }

    @Test
    @WithMockUser(username = "major.mary", roles = "ADMIN")
    void givenAClosedAccount_whenTheClubCorrectsItsBooking_thenNothingAboutThePersonComesBack() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        transactions.executeWithoutResult(status -> anonymisation.anonymise(jane));

        // when / then
        correct(booking, "{\"note\": \"Jane Doe\"}")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.violations[0].code").value("booking.correction.pseudonymised"));
        mockMvc.perform(get("/api/bookings/{id}", booking)).andExpect(status().isConflict());
        assertThat(noteOf(booking)).isEmpty();
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenACancelledBooking_whenItsBookerCorrectsIt_thenItIsRefused() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        bookings.cancelBooking(booking, jane, Set.of(Role.MEMBER));

        // when / then
        correct(booking, "{\"note\": \"Never mind\"}")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.violations[0].code").value("booking.correction.notConfirmed"));
        assertThat(noteOf(booking)).isEqualTo("Old note");
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenATooLongNoteOrAGuestWithoutAName_whenCorrecting_thenTheFieldIsNamed() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);

        // when / then
        correct(booking, "{\"note\": \"%s\"}".formatted("x".repeat(501)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("note"));
        correct(booking, "{\"guests\": [{\"participantId\": \"%s\"}]}".formatted(guestOf(booking)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("guests[0].guestName"));
    }

    @Test
    @WithMockUser(username = "major.mary", roles = "ADMIN")
    void givenAPseudonymisedBooking_whenTheClubAddsANote_thenItStaysEmpty() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        bookings.pseudonymise(booking);

        // when / then
        correct(booking, "{\"note\": \"Jane Doe played here\"}")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.violations[0].code").value("booking.correction.pseudonymised"));
        assertThat(noteOf(booking)).isEmpty();
    }

    @Test
    @WithMockUser(username = "roe.john", roles = "TRAINER")
    void givenAGuardian_whenCorrectingTheDependantsBooking_thenItTakesTheGrantsToViewAndToBook() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);

        // when / then
        for (GuardianGrant alone : List.of(GuardianGrant.VIEW_BOOKINGS, GuardianGrant.BOOK)) {
            jdbc.sql("DELETE FROM guardian_relationship").update();
            members.linkGuardian(johnPerson, janePerson, Set.of(alone));
            String missing = alone == GuardianGrant.BOOK ? "VIEW_BOOKINGS" : "BOOK";
            correctFor(janePerson, booking, "{\"note\": \"Pick up at 7\"}")
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.violations[0].params.action").value(missing));
            mockMvc.perform(get(DEPENDANT_BOOKING, janePerson, booking))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.violations[0].params.action").value(missing));
        }
        assertThat(noteOf(booking)).isEqualTo("Old note");

        // given
        jdbc.sql("DELETE FROM guardian_relationship").update();
        members.linkGuardian(johnPerson, janePerson, Set.of(GuardianGrant.VIEW_BOOKINGS, GuardianGrant.BOOK));

        // when / then
        correctFor(janePerson, booking, "{\"note\": \"Pick up at 7\"}").andExpect(status().isNoContent());
        mockMvc.perform(get(DEPENDANT_BOOKING, janePerson, booking))
                .andExpect(jsonPath("$.note").value("Pick up at 7"));
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenADependantWhoManagesTheCard_whenTheGuardianCorrects_thenTheyNeverActForTheClub() throws Exception {
        // given
        cards.letManage(MEMBER_CARD, Set.of(Role.TRAINER));
        members.linkGuardian(janePerson, johnPerson, Set.of(GuardianGrant.VIEW_BOOKINGS, GuardianGrant.BOOK));
        UUID somebodyElses = janesBooking(TOMORROW);
        UUID held = bookings.createBookingWithGuest(facility.createCourt(2, "Court 2"), MEMBER_CARD,
                new TimeSlot(TOMORROW, TOMORROW.plusSeconds(3600)), john, johnPerson, Set.of(Role.TRAINER), "Old note", "Mary Mjor");
        startToday(held);

        // when / then
        correctFor(johnPerson, somebodyElses, "{\"note\": \"Not theirs\"}")
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:booking-not-found"));
        assertThat(noteOf(somebodyElses)).isEqualTo("Old note");
        correctFor(johnPerson, held, "{\"guests\": [%s]}".formatted(named(guestOf(held), "Mary Major")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.violations[0].code").value("booking.correction.started"));
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenAnotherCard_whenTheBookerChoosesIt_thenTheirGuestsOweItsFee() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        UUID doubles = cards.createDoublesCardForGuests("Ladder match", Set.of());
        cards.chargeGuests(doubles, 700);

        // when
        correct(booking, change(doubles, "THIS")).andExpect(status().isNoContent());

        // then
        mockMvc.perform(get("/api/bookings/{id}", booking))
                .andExpect(jsonPath("$.cardId").value(doubles.toString()))
                .andExpect(jsonPath("$.cardLabel").value("Ladder match"))
                .andExpect(jsonPath("$.cardOpen").value(true));
        assertThat(jdbc.sql("SELECT guest_fee_minor FROM booking_participant WHERE id = :id").param("id", guestOf(booking))
                .query(Integer.class).single()).isEqualTo(700);
        assertThat(correctionPayloads()).singleElement().asString().contains("\"card\"").doesNotContain("Ladder");
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenCardsThatDoNotFit_whenTheBookerChoosesThem_thenEachIsRefusedForItsReasonAndNothingChanges() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        UUID retired = cards.createDoublesCardForGuests("Retired", Set.of());
        cards.deactivateBookingCard(retired);

        // when / then
        correct(booking, change(trainingCard, "THIS")).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:card-role-required"));
        correct(booking, change(retired, "THIS")).andExpect(jsonPath("$.violations[0].code").value("card.inactive"));
        correct(booking, change(cards.createBookingCard("Four players", Set.of(), Set.of(), (short) 4), "THIS"))
                .andExpect(jsonPath("$.violations[0].code").value("booking.participants.slotCount"));
        correct(booking, change(cards.createBookingCard("Members only", Set.of(), Set.of(), (short) 2), "THIS"))
                .andExpect(jsonPath("$.violations[0].code").value("booking.participants.guestNotAllowed"));
        correct(booking, change(cards.createBookingCard("No names", Set.of(), Set.of()), "THIS"))
                .andExpect(jsonPath("$.violations[0].code").value("booking.participants.notTracked"));
        assertThat(cardOf(booking)).isEqualTo(MEMBER_CARD);
        assertThat(correctionPayloads()).isEmpty();
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenLimitsTheNewCardCountsAgainst_whenTheBookerChoosesIt_thenEachRuleOfANewBookingHolds() throws Exception {
        // given
        UUID free = cards.createDoublesCardForGuests("Free play", Set.of());
        janesBooking(TOMORROW);
        Instant dayAfter = TOMORROW.plusSeconds(86_400);
        UUID booking = bookings.createBookingWithGuest(court, free, new TimeSlot(dayAfter, dayAfter.plusSeconds(3600)),
                jane, janePerson, Set.of(Role.MEMBER), null, "Richard Miles");

        // when / then
        measureEverybodyBy(rules.ruleSetLimitingWeeklyHours("One hour", 1));
        correct(booking, change(MEMBER_CARD, "THIS"))
                .andExpect(jsonPath("$.violations[0].code").value("booking.rule.weeklyBookedHours.exceeded"));
        measureEverybodyBy(rules.ruleSetLimitingOpenBookings("One open", 1));
        correct(booking, change(MEMBER_CARD, "THIS"))
                .andExpect(jsonPath("$.violations[0].code").value("booking.rule.maxOpenBookings.exceeded"));
        assertThat(cardOf(booking)).isEqualTo(free);
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenABookingThatHasStarted_whenItsBookerChoosesAnotherCard_thenItIsRefused() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        startToday(booking);

        // when / then
        correct(booking, change(cards.createDoublesCardForGuests("Ladder match", Set.of()), "THIS"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.violations[0].code").value("booking.correction.started"));
        mockMvc.perform(get("/api/bookings/{id}", booking)).andExpect(jsonPath("$.cardOpen").value(false));
    }

    @Test
    @WithMockUser(username = "major.mary", roles = "ADMIN")
    void givenABookingWithAPrice_whenTheClubChoosesAnotherCard_thenItKeepsTheOneThatWasCharged() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        jdbc.sql("UPDATE booking SET amount_minor = 1200, amount_currency = 'EUR' WHERE id = :id").param("id", booking).update();

        // when / then
        correct(booking, change(cards.createDoublesCardForGuests("Ladder match", Set.of()), "THIS"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.violations[0].code").value("booking.correction.charged"));
        mockMvc.perform(get("/api/bookings/{id}", booking)).andExpect(jsonPath("$.cardOpen").value(false));
        assertThat(cardOf(booking)).isEqualTo(MEMBER_CARD);
    }

    @Test
    @WithMockUser(username = "roe.john", roles = "TRAINER")
    void givenASeries_whenItsTrainerChoosesAnotherCard_thenTheScopeDecidesAndOneRefusalStopsAll() throws Exception {
        // given
        UUID series = johnsSeries();
        List<UUID> dates = datesOf(series);
        UUID camp = cards.createBookingCard("Holiday camp", Set.of(Role.TRAINER), Set.of(Role.TRAINER));

        // when
        correct(dates.get(2), change(camp, "THIS_AND_FOLLOWING")).andExpect(status().isNoContent());

        // then
        assertThat(dates.stream().map(this::cardOf)).containsExactly(trainingCard, trainingCard, camp, camp);
        assertThat(ruleCardOf(series)).isEqualTo(trainingCard);

        // when
        correct(dates.get(2), change(camp, "WHOLE_SERIES")).andExpect(status().isNoContent());

        // then
        assertThat(dates.stream().map(this::cardOf)).containsOnly(camp);
        assertThat(ruleCardOf(series)).isEqualTo(camp);

        // given
        jdbc.sql("UPDATE booking SET amount_minor = 1200, amount_currency = 'EUR' WHERE id = :id").param("id", dates.get(3)).update();

        // when / then
        correct(dates.get(0), change(trainingCard, "WHOLE_SERIES"))
                .andExpect(jsonPath("$.violations[0].code").value("booking.correction.charged"));
        assertThat(dates.stream().map(this::cardOf)).as("all dates change or none").containsOnly(camp);
    }

    @Test
    @WithMockUser(username = "roe.john", roles = "TRAINER")
    void givenDoorsHeldOpen_whenTheNewCardOffersNoHold_thenTheHoldEnds() throws Exception {
        // given
        cards.letBookingsHoldDoorsOpen(trainingCard, true);
        UUID kept = cards.createBookingCard("Holiday camp", Set.of(Role.TRAINER), Set.of(Role.TRAINER));
        cards.letBookingsHoldDoorsOpen(kept, true);
        UUID plain = cards.createBookingCard("Quiet hour", Set.of(Role.TRAINER), Set.of(Role.TRAINER));
        UUID booking = bookings.createBookingOnCourts(List.of(court), trainingCard,
                new TimeSlot(NOW.plusSeconds(3600), NOW.plusSeconds(7200)), johnPerson, Set.of(Role.TRAINER));
        jdbc.sql("UPDATE booking SET booked_by = :john WHERE id = :id").param("john", john).param("id", booking).update();
        jdbc.sql("INSERT INTO door_hold (id, booking_id, held_at, held_by) VALUES (gen_random_uuid(), :id, :at, :john)")
                .param("id", booking).param("at", java.sql.Timestamp.from(NOW)).param("john", john).update();

        // when / then
        correct(booking, change(kept, "THIS")).andExpect(status().isNoContent());
        assertThat(runningHoldsOf(booking)).isOne();
        correct(booking, change(plain, "THIS")).andExpect(status().isNoContent());
        assertThat(runningHoldsOf(booking)).isZero();
    }

    @Test
    @WithMockUser(username = "major.mary", roles = "ADMIN")
    void givenAStartedBooking_whenTheClubChangesItsCard_thenItChangesUnlessItWouldBeReleasedForNoCheckIn() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        startToday(booking);
        UUID free = cards.createDoublesCardForGuests("Free play", Set.of());

        // when / then
        mockMvc.perform(get("/api/bookings/{id}", booking)).andExpect(jsonPath("$.cardOpen").value(true));
        correct(booking, change(free, "THIS")).andExpect(status().isNoContent());
        assertThat(cardOf(booking)).isEqualTo(free);
        correct(booking, change(MEMBER_CARD, "THIS"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.violations[0].code").value("booking.correction.running"));

        // given
        jdbc.sql("UPDATE court_allocation SET ends_at = :end WHERE booking_id = :id")
                .param("end", java.sql.Timestamp.from(NOW)).param("id", booking).update();

        // when / then
        correct(booking, change(MEMBER_CARD, "THIS")).andExpect(status().isNoContent());
        assertThat(cardOf(booking)).as("a booking that is over is never released").isEqualTo(MEMBER_CARD);
    }

    @Test
    @WithMockUser(username = "miles.richard", roles = "TRAINER")
    void givenASeriesOnTwoCards_whenATrainerManagesOnlyOne_thenTheWholeSeriesStaysAsItIs() throws Exception {
        // given
        identity.createEnabledAccount(identity.createPerson("Richard", "Miles", "richard@example.org"), "miles.richard",
                Set.of(Role.TRAINER));
        UUID series = johnsSeries();
        List<UUID> dates = datesOf(series);
        UUID boardOnly = cards.createBookingCard("Board meeting", Set.of(Role.ADMIN), Set.of());
        jdbc.sql("UPDATE booking SET card_id = :card WHERE id = :id").param("card", boardOnly).param("id", dates.get(2)).update();

        // when / then
        correct(dates.get(0), "{\"scope\": \"WHOLE_SERIES\", \"note\": \"Mine\"}")
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:booking-not-found"));
        assertThat(dates.stream().map(this::noteOf)).containsOnly("");
        correct(dates.get(0), "{\"note\": \"This one\"}").andExpect(status().isNoContent());
    }

    @Test
    @WithMockUser(username = "roe.john", roles = "TRAINER")
    void givenARuleOnlyALaterDateBreaks_whenTheWholeSeriesChangesItsCard_thenNoDateChanges() throws Exception {
        // given
        UUID series = johnsSeries();
        List<UUID> dates = datesOf(series);
        UUID counting = cards.createCardCountingAgainstLimits("Practice", Set.of(Role.TRAINER));
        measureEverybodyBy(rules.ruleSetLimitingOpenBookings("Two open", 2));

        // when / then
        correct(dates.get(0), change(counting, "WHOLE_SERIES"))
                .andExpect(jsonPath("$.violations[0].code").value("booking.rule.maxOpenBookings.exceeded"));
        assertThat(dates.stream().map(this::cardOf)).as("the first two fit the limit and still stay").containsOnly(trainingCard);
        assertThat(ruleCardOf(series)).isEqualTo(trainingCard);
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenACardWithAccessCodes_whenTheBookingGainsIt_thenItsPlayersAreToldTheCode() throws Exception {
        // given
        facility.createAccessPoint("North gate", List.of(court), "123456");
        UUID booking = janesBooking(TOMORROW);
        UUID plain = cards.createDoublesCardForGuests("Ladder match", Set.of());
        UUID withCode = cards.createDoublesCardForGuests("Evening match", Set.of());
        cards.letBookingsReceiveAccessCodes(withCode, true);
        correct(booking, change(plain, "THIS")).andExpect(status().isNoContent());
        assertThat(codeMessages()).isZero();

        // when
        correct(booking, change(withCode, "THIS")).andExpect(status().isNoContent());

        // then
        assertThat(codeMessages()).isOne();
    }

    @Test
    @WithMockUser(username = "roe.john", roles = "TRAINER")
    void givenADependantWhoseAccountIsDisabled_whenTheGuardianCorrects_thenItIsRefusedAsBookingIs() throws Exception {
        // given
        UUID booking = janesBooking(TOMORROW);
        members.linkGuardian(johnPerson, janePerson, Set.of(GuardianGrant.VIEW_BOOKINGS, GuardianGrant.BOOK));
        jdbc.sql("UPDATE user_account SET enabled = false WHERE id = :id").param("id", jane).update();

        // when / then
        correctFor(janePerson, booking, "{\"note\": \"No\"}")
                .andExpect(status().is4xxClientError())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:dependant-account-disabled"));
        assertThat(noteOf(booking)).isEqualTo("Old note");
    }

    private int codeMessages() {
        return jdbc.sql("SELECT count(*) FROM message_record WHERE kind = 'ACCESS_CODE_CHANGED' AND account_id = :jane")
                .param("jane", jane).query(Integer.class).single();
    }

    private void measureEverybodyBy(UUID ruleSet) {
        jdbc.sql("UPDATE membership_type SET rule_set_id = :rules").param("rules", ruleSet).update();
    }

    private int runningHoldsOf(UUID booking) {
        return jdbc.sql("SELECT count(*) FROM door_hold WHERE booking_id = :id AND ended_at IS NULL").param("id", booking)
                .query(Integer.class).single();
    }

    private UUID cardOf(UUID booking) {
        return jdbc.sql("SELECT card_id FROM booking WHERE id = :id").param("id", booking).query(UUID.class).single();
    }

    private UUID ruleCardOf(UUID series) {
        return jdbc.sql("SELECT card_id FROM booking_series WHERE id = :id").param("id", series).query(UUID.class).single();
    }

    private static String change(UUID card, String scope) {
        return "{\"scope\": \"%s\", \"cardId\": \"%s\"}".formatted(scope, card);
    }

    private UUID johnsSeries() {
        return bookings.createSeries(court, trainingCard, LocalDate.of(2026, 5, 13), LocalTime.of(18, 0), 60, 4,
                john, johnPerson, Set.of(Role.TRAINER));
    }

    private List<UUID> datesOf(UUID series) {
        return jdbc.sql("""
                        SELECT b.id FROM booking b JOIN court_allocation a ON a.booking_id = b.id
                        WHERE b.series_id = :series ORDER BY a.starts_at
                        """).param("series", series).query(UUID.class).list();
    }

    private ResultActions correctFor(UUID dependant, UUID booking, String body) throws Exception {
        return mockMvc.perform(patch(DEPENDANT_BOOKING, dependant, booking).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private String guestNameOf(UUID booking) {
        return jdbc.sql("SELECT guest_name FROM booking_participant WHERE id = :id").param("id", guestOf(booking))
                .query(String.class).single();
    }

    private ResultActions correct(UUID booking, String body) throws Exception {
        return mockMvc.perform(patch("/api/bookings/{id}", booking).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private UUID janesBooking(Instant start) {
        return bookings.createBookingWithGuest(court, MEMBER_CARD, new TimeSlot(start, start.plusSeconds(3600)), jane,
                janePerson, Set.of(Role.MEMBER), "Old note", "Richrad Mles");
    }

    private void startToday(UUID booking) {
        jdbc.sql("UPDATE court_allocation SET starts_at = :start, ends_at = :end WHERE booking_id = :id")
                .param("start", java.sql.Timestamp.from(TODAY_EARLIER))
                .param("end", java.sql.Timestamp.from(TODAY_EARLIER.plusSeconds(3600))).param("id", booking).update();
    }

    private UUID guestOf(UUID booking) {
        return jdbc.sql("SELECT id FROM booking_participant WHERE booking_id = :id AND kind = 'GUEST'")
                .param("id", booking).query(UUID.class).single();
    }

    private String noteOf(UUID booking) {
        return jdbc.sql("SELECT COALESCE(note, '') FROM booking WHERE id = :id").param("id", booking)
                .query(String.class).single();
    }

    private List<String> correctionPayloads() {
        return jdbc.sql("SELECT payload::text FROM domain_event WHERE event_type LIKE 'booking.%.corrected'")
                .query(String.class).list();
    }

    private static String named(UUID participant, String name) {
        return "{\"participantId\": \"%s\", \"guestName\": \"%s\"}".formatted(participant, name);
    }
}
