package org.courtside.dataexchange.web;

import org.courtside.dataexchange.ColumnLayout;
import org.courtside.AbstractIntegrationTest;
import org.courtside.audit.testfixture.AuditTestFixture;
import org.courtside.booking.testfixture.BookingTestFixture;
import org.courtside.credit.testfixture.CreditTestFixture;
import org.courtside.payment.testfixture.PaymentTestFixture;
import org.courtside.notification.testfixture.NotificationTestFixture;
import org.courtside.dataexchange.CanonicalField;
import org.courtside.dataexchange.ExternalReferenceService;
import org.courtside.dataexchange.ImportSourceService;
import org.courtside.facility.testfixture.FacilityTestFixture;
import org.courtside.identity.Role;
import org.courtside.identity.testfixture.IdentityTestFixture;
import org.courtside.member.GuardianGrant;
import org.courtside.member.testfixture.MemberTestFixture;
import org.courtside.shared.CancellationReason;
import org.courtside.shared.OpeningWindow;
import org.courtside.shared.TimeSlot;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class SubjectAccessAdminControllerTest extends AbstractIntegrationTest {

    private static final UUID MEMBER_BOOKING_CARD =
            UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID ACTIVE_TYPE =
            UUID.fromString("cccccccc-0000-0000-0000-000000000001");
    private static final Instant SIX_PM = Instant.parse("2026-05-13T16:00:00Z");
    private static final Instant SEVEN_PM = Instant.parse("2026-05-13T17:00:00Z");
    private static final Instant EIGHT_PM = Instant.parse("2026-05-13T18:00:00Z");
    private static final String NOTE = "Doubles against the neighbours";
    private static final String GUEST = "Richard Miles";

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private IdentityTestFixture identity;

    @Autowired
    private MemberTestFixture roster;

    @Autowired
    private FacilityTestFixture facility;

    @Autowired
    private BookingTestFixture bookings;

    @Autowired
    private AuditTestFixture audit;

    @Autowired
    private NotificationTestFixture notifications;

    @Autowired
    private CreditTestFixture credit;

    @Autowired
    private PaymentTestFixture payments;

    @Autowired
    private ImportSourceService sources;

    @Autowired
    private ExternalReferenceService references;

    private MockMvc mockMvc;
    private UUID courtId;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        courtId = facility.createCourt(1, "Court 1");
        for (DayOfWeek day : DayOfWeek.values()) {
            facility.setOpeningHours(day, new OpeningWindow(LocalTime.of(8, 0), LocalTime.of(22, 0)));
        }
    }

    @AfterEach
    void signOut() {
        identity.signOut();
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnOfferedPlaceAndAWaitlistOffer_whenABoardAsks_thenTheFileCarriesBoth() throws Exception {
        // given
        UUID personId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");
        roster.giveAccount(personId, "jane.doe", Set.of(Role.MEMBER));
        roster.holdRunningMembership(personId);
        UUID accountId = identity.accountIdOf(personId);
        UUID bookingId = bookings.createBookingLookingForAPartner(courtId, MEMBER_BOOKING_CARD,
                new TimeSlot(SIX_PM, SEVEN_PM), accountId, personId);
        bookings.publishOpenPlace(bookingId, accountId);
        UUID entryId = UUID.randomUUID();
        notifications.notifyWaitlistOffered(accountId, entryId, SIX_PM);

        // when / then
        mockMvc.perform(export(personId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingsMade[0].partnerSearchPublishedAt").value("2026-05-12T10:00:00Z"))
                .andExpect(jsonPath("$.notifications[?(@.kind == 'WAITLIST_OFFER')].waitlistEntryId")
                        .value(entryId.toString()));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAPersonActingForOneAndActedForByAnother_whenABoardAsks_thenBothRelationshipsAreAnsweredByIdOnly()
            throws Exception {
        // given
        UUID personId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");
        UUID child = roster.addPerson("John", "Roe", "john.roe@example.org");
        UUID parent = roster.addPerson("Mary", "Major", "mary.major@example.org");
        roster.giveAccount(personId, "jane.doe", Set.of(Role.MEMBER));
        roster.giveAccount(child, "john.roe", Set.of(Role.MEMBER));
        roster.giveAccount(parent, "mary.major", Set.of(Role.MEMBER));
        roster.linkGuardian(personId, child, Set.of(GuardianGrant.BOOK, GuardianGrant.VIEW_BOOKINGS));
        roster.linkGuardian(parent, personId, Set.of(GuardianGrant.READ_MESSAGES));

        // when / then
        String body = mockMvc.perform(export(personId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.guardianships.length()").value(2))
                .andExpect(jsonPath("$.guardianships[?(@.role == 'GUARDIAN')].otherPersonId").value(child.toString()))
                .andExpect(jsonPath("$.guardianships[?(@.role == 'DEPENDANT')].otherPersonId")
                        .value(parent.toString()))
                .andExpect(jsonPath("$.guardianships[?(@.role == 'DEPENDANT')].grants[0]").value("READ_MESSAGES"))
                .andReturn().getResponse().getContentAsString();
        assertThat(body).as("the other people's names are theirs, not this person's")
                .doesNotContain("Roe").doesNotContain("Major");
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAGuardianWhoBookedForTheirDependant_whenABoardAsks_thenTheBookingIsAnsweredWithTheHolderByIdOnly()
            throws Exception {
        // given
        UUID personId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");
        UUID child = roster.addPerson("John", "Roe", "john.roe@example.org");
        roster.giveAccount(personId, "jane.doe", Set.of(Role.MEMBER));
        roster.giveAccount(child, "john.roe", Set.of(Role.MEMBER));
        roster.holdRunningMembership(child);
        UUID bookingId = bookings.createBookingForDependant(courtId, MEMBER_BOOKING_CARD,
                new TimeSlot(SIX_PM, SEVEN_PM), identity.accountIdOf(child), child, identity.accountIdOf(personId));

        // when / then
        String body = mockMvc.perform(export(personId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingsMade", hasSize(0)))
                .andExpect(jsonPath("$.bookingsActedFor.length()").value(1))
                .andExpect(jsonPath("$.bookingsActedFor[0].bookingId").value(bookingId.toString()))
                .andExpect(jsonPath("$.bookingsActedFor[0].holderPersonId").value(child.toString()))
                .andExpect(jsonPath("$.bookingsActedFor[0].status").value("CONFIRMED"))
                .andExpect(jsonPath("$.bookingsActedFor[0].reservations[0].courtId").value(courtId.toString()))
                .andExpect(jsonPath("$.bookingsActedFor[0].reservations[0].startsAt").value("2026-05-13T16:00:00Z"))
                .andReturn().getResponse().getContentAsString();
        assertThat(body).as("the dependant's name is theirs, not the guardian's").doesNotContain("Roe");
        mockMvc.perform(export(child))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingsMade[0].bookingId").value(bookingId.toString()))
                .andExpect(jsonPath("$.bookingsActedFor", hasSize(0)));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenPaymentsANoShowADoorHoldAndASecurityKey_whenABoardAsks_thenTheFileCarriesEachOfThem()
            throws Exception {
        // given
        UUID personId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");
        roster.giveAccount(personId, "jane.doe", Set.of(Role.EXTERNAL));
        UUID accountId = identity.accountIdOf(personId);
        UUID board = identity.createEnabledAccount(roster.addPerson("John", "Roe", "john.roe@example.org"),
                "john.roe", Set.of(Role.ADMIN));
        UUID bookingId = bookings.insertBookingThatHasStarted(courtId, MEMBER_BOOKING_CARD,
                new TimeSlot(Instant.parse("2026-05-12T08:00:00Z"), Instant.parse("2026-05-12T09:00:00Z")),
                accountId);
        bookings.trackAttendance(null);
        bookings.recordNoShow(bookingId, board);
        bookings.holdDoorsOpenAt(bookingId, accountId, Instant.parse("2026-05-12T08:05:00Z"));
        UUID entryId = credit.credit(accountId, 2500);
        String orderId = payments.pendingRefund(accountId, bookingId);
        identity.registerSecurityKey(accountId, "Jane's blue key", Instant.parse("2026-05-01T08:00:00Z"),
                Instant.parse("2026-05-10T08:00:00Z"));
        identity.registerAuthenticatorApp(accountId, Instant.parse("2026-05-11T09:00:12Z"));

        // when / then
        mockMvc.perform(export(personId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingsMade[0].attendance.outcome").value("NO_SHOW"))
                .andExpect(jsonPath("$.doorHolds", hasSize(1)))
                .andExpect(jsonPath("$.doorHolds[0].bookingId").value(bookingId.toString()))
                .andExpect(jsonPath("$.doorHolds[0].heldAt").value("2026-05-12T08:05:00Z"))
                .andExpect(jsonPath("$.creditEntries", hasSize(1)))
                .andExpect(jsonPath("$.creditEntries[0].entryId").value(entryId.toString()))
                .andExpect(jsonPath("$.creditEntries[0].amountMinor").value(2500))
                .andExpect(jsonPath("$.creditEntries[0].reason").value("Cash at the clubhouse"))
                .andExpect(jsonPath("$.paypalOrders", hasSize(1)))
                .andExpect(jsonPath("$.paypalOrders[0].orderId").value(orderId))
                .andExpect(jsonPath("$.paypalOrders[0].status").value("CAPTURED"))
                .andExpect(jsonPath("$.paypalRefunds", hasSize(1)))
                .andExpect(jsonPath("$.paypalRefunds[0].orderId").value(orderId))
                .andExpect(jsonPath("$.paypalRefunds[0].status").value("PENDING"))
                .andExpect(jsonPath("$.accounts[0].secondFactors", hasSize(2)))
                .andExpect(jsonPath("$.accounts[0].secondFactors[0].kind").value("TOTP"))
                .andExpect(jsonPath("$.accounts[0].secondFactors[0].lastUsedAt").value("2026-05-11T09:00:00Z"))
                .andExpect(jsonPath("$.accounts[0].secondFactors[1].kind").value("WEBAUTHN"))
                .andExpect(jsonPath("$.accounts[0].secondFactors[1].label").value("Jane's blue key"))
                .andExpect(jsonPath("$.accounts[0].secondFactors[1].lastUsedAt").value("2026-05-10T08:00:00Z"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenSomebodyElsesPayments_whenABoardAsks_thenTheFileCarriesNoneOfThem() throws Exception {
        // given
        UUID personId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");
        roster.giveAccount(personId, "jane.doe", Set.of(Role.EXTERNAL));
        UUID other = roster.addPerson("Mary", "Major", "mary.major@example.org");
        roster.giveAccount(other, "mary.major", Set.of(Role.EXTERNAL));
        UUID otherAccount = identity.accountIdOf(other);
        credit.credit(otherAccount, 2500);
        payments.pendingRefund(otherAccount, UUID.randomUUID());
        identity.registerSecurityKey(otherAccount, "Another key", SIX_PM, SIX_PM);
        bookings.holdDoorsOpenAt(UUID.randomUUID(), otherAccount, SIX_PM);

        // when / then
        mockMvc.perform(export(personId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.creditEntries", hasSize(0)))
                .andExpect(jsonPath("$.paypalOrders", hasSize(0)))
                .andExpect(jsonPath("$.paypalRefunds", hasSize(0)))
                .andExpect(jsonPath("$.doorHolds", hasSize(0)))
                .andExpect(jsonPath("$.accounts[0].secondFactors", hasSize(0)));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAPersonWithAPastAndAScheduledPeriod_whenABoardAsks_thenEveryPeriodIsAnswered() throws Exception {
        // given
        UUID personId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");
        UUID youth = roster.createMembershipType("Youth");
        UUID adult = roster.createMembershipType("Adult");
        roster.addMembershipPeriod(personId, youth, LocalDate.of(2018, 1, 1), LocalDate.of(2026, 1, 1));
        roster.addMembershipPeriod(personId, adult, LocalDate.of(2026, 7, 1), null);

        // when / then
        mockMvc.perform(export(personId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.memberships.length()").value(2))
                .andExpect(jsonPath("$.memberships[0].membershipType").value("Youth"))
                .andExpect(jsonPath("$.memberships[0].endedOn").value("2026-01-01"))
                .andExpect(jsonPath("$.memberships[1].membershipType").value("Adult"))
                .andExpect(jsonPath("$.memberships[1].startedOn").value("2026-07-01"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAPersonTheInstanceHoldsEverythingAbout_whenABoardAsks_thenEachOfThoseThingsIsAnswered()
            throws Exception {
        // given
        UUID personId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");
        roster.giveAccount(personId, "jane.doe", Set.of(Role.MEMBER));
        UUID membershipTypeId = roster.createMembershipType("Adult");
        roster.assignMembership(personId, membershipTypeId, LocalDate.of(2026, 1, 1));
        UUID accountId = identity.accountIdOf(personId);
        UUID bookingId = bookings.createBookingWithGuest(courtId, MEMBER_BOOKING_CARD,
                new TimeSlot(SIX_PM, SEVEN_PM), accountId, personId, Set.of(Role.MEMBER), NOTE, GUEST);
        references.link(importSource(), "4711", personId);

        // when / then
        mockMvc.perform(export(personId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.personId").value(personId.toString()))
                .andExpect(jsonPath("$.firstName").value("Jane"))
                .andExpect(jsonPath("$.email").value("jane.doe@example.org"))
                .andExpect(jsonPath("$.accounts[0].accountId").value(accountId.toString()))
                .andExpect(jsonPath("$.accounts[0].username").value("jane.doe"))
                .andExpect(jsonPath("$.accounts[0].roles[0]").value("MEMBER"))
                .andExpect(jsonPath("$.accounts[0].credentialState").value("CREDENTIAL_ISSUED"))
                .andExpect(jsonPath("$.memberships[0].membershipTypeId")
                        .value(membershipTypeId.toString()))
                .andExpect(jsonPath("$.memberships[0].membershipType").value("Adult"))
                .andExpect(jsonPath("$.memberships[0].startedOn").value("2026-01-01"))
                .andExpect(jsonPath("$.bookingsMade[0].bookingId").value(bookingId.toString()))
                .andExpect(jsonPath("$.bookingsMade[0].note").value(NOTE))
                .andExpect(jsonPath("$.bookingsMade[0].reservations[0].courtId")
                        .value(courtId.toString()))
                .andExpect(jsonPath("$.notifications[?(@.kind == 'BOOKING_CONFIRMED')].bookingId")
                        .value(hasItem(bookingId.toString())))
                .andExpect(jsonPath("$.externalReferences[0].externalId").value("4711"))
                .andExpect(jsonPath("$.changesAsSubject[?(@.eventType == 'roster.person.added')]")
                        .value(hasSize(1)))
                .andExpect(jsonPath(
                        "$.changesAsSubject[?(@.eventType == 'identity.account.credentialsRequested')]")
                        .value(hasSize(1)));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenOneAccountSignedInAndOneNever_whenABoardAsks_thenEachAnswersItsLastSignIn()
            throws Exception {
        // given
        UUID personId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");
        identity.createAccount(personId, "jane.doe.dormant", Set.of(Role.MEMBER));
        UUID signedInId = identity.createEnabledAccount(personId, "jane.doe", Set.of(Role.TRAINER));
        identity.recordSignIn(signedInId, SIX_PM);

        // when / then
        mockMvc.perform(export(personId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accounts[0].username").value("jane.doe"))
                .andExpect(jsonPath("$.accounts[0].lastLoginAt").value("2026-05-13T16:00:00Z"))
                .andExpect(jsonPath("$.accounts[1].username").value("jane.doe.dormant"))
                .andExpect(jsonPath("$.accounts[1].lastLoginAt").value(nullValue()));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAPersonWhoHoldsNoAccount_whenABoardAsks_thenTheAnswerIsCompleteWithoutOne()
            throws Exception {
        // given
        UUID personId = roster.addPerson("John", "Roe", "john.roe@example.org");

        // when / then
        mockMvc.perform(export(personId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accounts").value(hasSize(0)))
                .andExpect(jsonPath("$.bookingsMade").value(hasSize(0)))
                .andExpect(jsonPath("$.changesAsActor").value(hasSize(0)))
                .andExpect(jsonPath("$.changesAsSubject").value(hasSize(1)));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAPersonTheClubHasNoAddressFor_whenABoardAsks_thenTheAnswerSaysSoRatherThanEmpty()
            throws Exception {
        // given
        UUID personId = roster.addPerson("John", "Roe", null);

        // when / then
        mockMvc.perform(export(personId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value(nullValue()))
                .andExpect(jsonPath("$.messages").value(hasSize(0)))
                .andExpect(jsonPath("$.declinedMessages").value(hasSize(0)))
                .andExpect(jsonPath("$.notifications").value(hasSize(0)))
                .andExpect(jsonPath("$.declinedChannels").value(hasSize(0)))
                .andExpect(jsonPath("$.bookingSeries").value(hasSize(0)));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAPersonHoldingADormantAccountBesideACurrentOne_whenABoardAsks_thenBothAreAnswered()
            throws Exception {
        // given
        UUID personId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");
        identity.createAccount(personId, "jane.doe.dormant", Set.of(Role.MEMBER));
        identity.createEnabledAccount(personId, "jane.doe", Set.of(Role.TRAINER));

        // when / then
        mockMvc.perform(export(personId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accounts[*].username")
                        .value(contains("jane.doe", "jane.doe.dormant")));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenABookingNamingSomebodyElse_whenABoardAsksAboutTheMaker_thenNeitherCoPlayerNorGuestIsNamed()
            throws Exception {
        // given
        UUID makerId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");
        roster.giveAccount(makerId, "jane.doe", Set.of(Role.MEMBER));
        roster.holdRunningMembership(makerId);
        UUID makerAccountId = identity.accountIdOf(makerId);
        UUID namedId = roster.addPerson("John", "Roe", "john.roe@example.org");
        bookings.createBookingNamingMember(courtId, MEMBER_BOOKING_CARD,
                new TimeSlot(SIX_PM, SEVEN_PM), makerAccountId, makerId, Set.of(Role.MEMBER), NOTE,
                namedId);
        bookings.createBookingWithGuest(courtId, MEMBER_BOOKING_CARD,
                new TimeSlot(SEVEN_PM, EIGHT_PM), makerAccountId, makerId, Set.of(Role.MEMBER), NOTE,
                GUEST);

        // when
        String answer = mockMvc.perform(export(makerId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingsMade").value(hasSize(2)))
                .andReturn().getResponse().getContentAsString();

        // then
        assertThat(answer)
                .as("the people a member played with are answered about that member, not this one")
                .doesNotContain(namedId.toString(), GUEST, "John", "Roe");
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenABookingSomebodyElseMade_whenABoardAsksAboutTheNamedMember_thenNeitherMakerNorNoteIsNamed()
            throws Exception {
        // given
        UUID makerId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");
        roster.giveAccount(makerId, "jane.doe", Set.of(Role.MEMBER));
        roster.holdRunningMembership(makerId);
        UUID makerAccountId = identity.accountIdOf(makerId);
        UUID namedId = roster.addPerson("John", "Roe", "john.roe@example.org");
        UUID bookingId = bookings.createBookingNamingMember(courtId, MEMBER_BOOKING_CARD,
                new TimeSlot(SIX_PM, SEVEN_PM), makerAccountId, makerId, Set.of(Role.MEMBER), NOTE,
                namedId);

        // when
        String answer = mockMvc.perform(export(namedId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingsRecordedIn[0].bookingId").value(bookingId.toString()))
                .andReturn().getResponse().getContentAsString();

        // then
        assertThat(answer)
                .as("somebody else made this booking, so their words and their identity stay theirs")
                .doesNotContain(NOTE, makerId.toString(), makerAccountId.toString(), "Jane", "Doe");
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAPersonWhoCorrectedSomebodyElsesRecord_whenABoardAsks_thenTheChangeIsNamedAndNotItsSubject()
            throws Exception {
        // given
        UUID boardPersonId = roster.addPerson("Mary", "Major", "mary.major@example.org");
        identity.createEnabledAccount(boardPersonId, "mary.major", Set.of(Role.ADMIN));
        UUID otherPersonId = roster.addPerson("John", "Roe", "john.roe@example.org");
        identity.signInAs("mary.major");
        roster.changePerson(otherPersonId, "John", "Miles", "john.miles@example.org");

        // when
        String answer = mockMvc.perform(export(boardPersonId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.changesAsActor[?(@.eventType == 'roster.person.corrected')]")
                        .value(hasSize(1)))
                .andReturn().getResponse().getContentAsString();

        // then
        assertThat(answer)
                .as("the subject of a change this person made is somebody else's record")
                .doesNotContain(otherPersonId.toString(), "fields", "John", "Roe", "Miles");
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void whenTheAnswerIsProduced_thenTheChangeLogRecordsThatItWas() throws Exception {
        // given
        UUID personId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");

        // when
        mockMvc.perform(export(personId)).andExpect(status().isOk());

        // then
        assertThat(audit.eventsAbout(personId, "dataexchange.subjectAccess.answered"))
                .singleElement()
                .satisfies(event -> assertThat(event.payload())
                        .as("the record says an answer was produced, never what was in it")
                        .containsOnlyKeys("personId")
                        .containsEntry("personId", personId.toString()));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void whenAPersonNobodyHoldsIsAskedAbout_thenItIsRefusedAsUnknown() throws Exception {
        // when / then
        mockMvc.perform(export(UUID.randomUUID()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type")
                        .value("urn:courtside:error:subject-access-person-not-found"));
    }

    @Test
    @WithMockUser(username = "member", roles = "MEMBER")
    void givenAMemberRatherThanTheBoard_whenTheyAskWhatIsHeldAboutSomebody_thenItIsRefused()
            throws Exception {
        // given
        UUID personId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");

        // when / then
        mockMvc.perform(export(personId)).andExpect(status().isForbidden());
    }

    @Test
    void givenNobodyIsSignedIn_whenTheyAskWhatIsHeldAboutSomebody_thenItIsRefused() throws Exception {
        // when / then
        mockMvc.perform(export(UUID.randomUUID())).andExpect(status().isUnauthorized());
    }

    private static org.springframework.test.web.servlet.RequestBuilder export(UUID personId) {
        return post("/api/admin/export/person/" + personId).with(csrf());
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenABookingTheClubCancelledForAReason_whenABoardAsks_thenTheBookingAndTheEntryNameTheReason()
            throws Exception {
        // given
        UUID personId = roster.addPerson("Jane", "Doe", "jane.doe@example.org");
        roster.giveAccount(personId, "jane.doe", Set.of(Role.MEMBER));
        roster.holdRunningMembership(personId);
        UUID accountId = identity.accountIdOf(personId);
        UUID board = identity.createEnabledAccount(identity.createPerson("Richard", "Miles"), "miles.richard",
                Set.of(Role.ADMIN));
        UUID bookingId = bookings.createBookingWithGuest(courtId, MEMBER_BOOKING_CARD,
                new TimeSlot(SIX_PM, SEVEN_PM), accountId, personId, Set.of(Role.MEMBER), NOTE, GUEST);
        bookings.cancelForTheClub(bookingId, board, CancellationReason.WEATHER);

        // when / then
        mockMvc.perform(export(personId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingsMade[0].bookingId").value(bookingId.toString()))
                .andExpect(jsonPath("$.bookingsMade[0].cancellationReason").value("WEATHER"))
                .andExpect(jsonPath("$.notifications[?(@.kind == 'BOOKING_CANCELLED_BY_CLUB')].cancellationReason")
                        .value(hasItem("WEATHER")));
    }

    private UUID importSource() {
        return sources.create("roster-system", "Membership system", ",", "UTF-8",
                ColumnLayout.headers(Map.of("Member number", CanonicalField.EXTERNAL_ID,
                        "First name", CanonicalField.FIRST_NAME,
                        "Last name", CanonicalField.LAST_NAME,
                        "Email", CanonicalField.EMAIL)),
                Map.of(), List.of(), Map.of(), ACTIVE_TYPE, Set.of(), 10).sourceId();
    }
}
