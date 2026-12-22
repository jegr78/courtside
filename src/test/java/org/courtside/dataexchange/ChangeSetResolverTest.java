package org.courtside.dataexchange;

import org.courtside.dataexchange.internal.ChangeSetResolver;
import org.courtside.dataexchange.internal.CsvSnapshot;
import org.courtside.dataexchange.internal.CurrentRoster;
import org.courtside.dataexchange.internal.SnapshotBlockedException;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ChangeSetResolverTest {

    private static final UUID SOURCE = UUID.randomUUID();
    private static final UUID ACTIVE_TYPE = UUID.randomUUID();
    private static final UUID RETIRED_TYPE = UUID.randomUUID();
    private static final UUID JANE = UUID.randomUUID();
    private static final UUID GRANTING_TYPE = UUID.randomUUID();

    @Test
    void givenAMemberNumberThisSourceDoesNotKnow_whenResolving_thenItBecomesACreation() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe"));

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, emptyRoster());

        // then
        assertThat(resolved.changes()).singleElement().satisfies(change -> {
            assertThat(change.kind()).isEqualTo(ResolvedChangeSet.ChangeKind.CREATE);
            assertThat(change.externalId()).isEqualTo("4711");
            assertThat(change.personId()).isNull();
            assertThat(change.values()).containsEntry(CanonicalField.FIRST_NAME, "Jane");
        });
        assertThat(resolved.duplicates()).isEmpty();
    }

    @Test
    void givenAKnownRecordWhoseOwnedFieldsDiffer_whenResolving_thenExactlyThoseFieldsAreUpdated() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Roe"));

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT,
                rosterHolding(JANE, "4711", "Jane", "Doe"));

        // then
        assertThat(resolved.changes()).singleElement().satisfies(change -> {
            assertThat(change.kind()).isEqualTo(ResolvedChangeSet.ChangeKind.UPDATE);
            assertThat(change.personId()).isEqualTo(JANE);
            assertThat(change.values()).containsExactly(
                    Map.entry(CanonicalField.LAST_NAME, "Roe"));
        });
    }

    @Test
    void givenACreationWhoseAddressThisSourceDoesNotOwn_whenResolving_thenTheFileWritesItAnyway() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Mary", "Major",
                Map.of(CanonicalField.EMAIL, "mary.major@example.com")));

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, emptyRoster());

        // then — a creation takes nothing away from the club, so ownership does not filter it and
        // the file writes every mapped column, the address a credential is sent to included
        assertThat(resolved.changes()).singleElement().satisfies(change -> {
            assertThat(change.kind()).isEqualTo(ResolvedChangeSet.ChangeKind.CREATE);
            assertThat(change.values())
                    .containsEntry(CanonicalField.EMAIL, "mary.major@example.com");
        });
    }

    @Test
    void givenAKnownRecordWhoseUnownedFieldsDiffer_whenResolving_thenTheClubsOwnValueStands() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe",
                Map.of(CanonicalField.EMAIL, "jane.doe@example.com")));

        // when — the source owns names only, so the address it carries is not its to write, and
        // the roster's own jane.doe@example.org has to survive a file that disagrees with it
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT,
                rosterHolding(JANE, "4711", "Jane", "Doe"));

        // then
        assertThat(resolved.changes()).isEmpty();
    }

    @Test
    void givenACreationWhoseCategoryCellIsEmpty_whenResolving_thenItTakesTheSourcesDefault() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe"));

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, emptyRoster());

        // then
        assertThat(resolved.changes()).singleElement()
                .satisfies(change -> assertThat(change.membershipTypeId()).isEqualTo(ACTIVE_TYPE));
    }

    @Test
    void givenAKnownRecordWhoseCategoryCellIsEmpty_whenResolving_thenItsTypeIsLeftAlone() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe"));

        // when
        ResolvedChangeSet resolved = ChangeSetResolver.resolve(snapshot, owningMembershipType(),
                SnapshotMode.FULL_SNAPSHOT, rosterHoldingType(RETIRED_TYPE));

        // then
        assertThat(resolved.changes()).isEmpty();
    }

    @Test
    void givenAKnownRecordWhoseCategoryCellNamesAType_whenResolving_thenItIsWritten() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe",
                Map.of(CanonicalField.MEMBERSHIP_TYPE, "A")));

        // when
        ResolvedChangeSet resolved = ChangeSetResolver.resolve(snapshot, owningMembershipType(),
                SnapshotMode.FULL_SNAPSHOT, rosterHoldingType(RETIRED_TYPE));

        // then
        assertThat(resolved.changes()).singleElement()
                .satisfies(change -> assertThat(change.membershipTypeId()).isEqualTo(ACTIVE_TYPE));
    }

    @Test
    void givenAKnownRecordAbsentFromAFullSnapshot_whenResolving_thenItsMembershipEnds() {
        // given
        CsvSnapshot snapshot = snapshotOf();

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT,
                rosterHolding(JANE, "4711", "Jane", "Doe"));

        // then
        assertThat(resolved.changes()).singleElement().satisfies(change -> {
            assertThat(change.kind()).isEqualTo(ResolvedChangeSet.ChangeKind.END_MEMBERSHIP);
            assertThat(change.personId()).isEqualTo(JANE);
        });
        assertThat(resolved.removals().count()).isEqualTo(1);
        assertThat(resolved.removals().percent()).isEqualTo(100);
    }

    @Test
    void givenAShareJustAboveTheThreshold_whenResolving_thenItIsNotRoundedBackOntoIt() {
        // given
        CurrentRoster roster = rosterOfThree();

        // when
        ResolvedChangeSet resolved = resolve(snapshotOf(row(1, "4712", "John", "Roe"),
                row(2, "4713", "Mary", "Major")), SnapshotMode.FULL_SNAPSHOT, roster);

        // then
        assertThat(resolved.removals().count()).isEqualTo(1);
        assertThat(resolved.removals().percent()).isEqualTo(34);
    }

    @Test
    void givenAKnownRecordAbsentFromAnUpdateOnlyUpload_whenResolving_thenNothingHappensToIt() {
        // given
        CsvSnapshot snapshot = snapshotOf();

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.UPDATE_ONLY,
                rosterHolding(JANE, "4711", "Jane", "Doe"));

        // then
        assertThat(resolved.changes()).isEmpty();
        assertThat(resolved.removals().count()).isZero();
        assertThat(resolved.removals().percent()).isZero();
    }

    @Test
    void givenAMembershipTypeValueTheSourceDoesNotMap_whenResolving_thenTheWholeFileIsBlocked() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe",
                Map.of(CanonicalField.MEMBERSHIP_TYPE, "Honorary")));

        // when / then
        assertThatThrownBy(() -> resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, emptyRoster()))
                .isInstanceOf(SnapshotBlockedException.class)
                .extracting("code").isEqualTo("import.snapshot.membershipType.unmapped");
    }

    @Test
    void givenAMappedMembershipTypeThatIsNoLongerOffered_whenResolving_thenTheWholeFileIsBlocked() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe",
                Map.of(CanonicalField.MEMBERSHIP_TYPE, "B")));

        // when / then
        assertThatThrownBy(() -> resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, emptyRoster()))
                .isInstanceOf(SnapshotBlockedException.class)
                .extracting("code").isEqualTo("import.snapshot.membershipType.inactive");
    }

    @Test
    void givenRowsNamingNoCategory_whenTheSourceDefaultIsNoLongerOffered_thenTheRunIsBlocked() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe"),
                row(2, "4712", "John", "Roe"));

        // when / then — nothing is wrong with the file, so the refusal names the source's own default
        assertThatThrownBy(() -> resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, emptyRoster(),
                defaultingToARetiredType()))
                .isInstanceOf(SnapshotBlockedException.class)
                .extracting("code").isEqualTo("import.snapshot.membershipType.defaultInactive");
    }

    @Test
    void givenASourceNamingNoDefaultAtAll_whenARowWouldFallBackToIt_thenTheRunIsBlocked() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe"));
        SourceConfiguration base = defaultingToARetiredType();
        SourceConfiguration nameless = new SourceConfiguration(base.sourceId(), base.sourceKey(),
                base.displayName(), base.separator(), base.encoding(), base.columns(),
                base.membershipTypes(), null, base.ownedFields(), base.removalWarningPercent());

        // when / then
        assertThatThrownBy(() -> resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, emptyRoster(), nameless))
                .isInstanceOf(SnapshotBlockedException.class)
                .extracting("code").isEqualTo("import.snapshot.membershipType.defaultInactive");
    }

    @Test
    void givenNoRowWouldFallBackToTheDefault_whenItIsNoLongerOffered_thenTheRunIsNotBlocked() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Roe"));

        // when — an update leaves a blank category alone, so the retired default is never reached
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT,
                rosterHolding(JANE, "4711", "Jane", "Doe"), defaultingToARetiredType());

        // then
        assertThat(resolved.changes()).singleElement()
                .extracting(ResolvedChangeSet.PersonChange::kind)
                .isEqualTo(ResolvedChangeSet.ChangeKind.UPDATE);
    }

    @Test
    void givenACreationNamingSomebodyTheRosterAlreadyHolds_whenResolving_thenItIsStillACreation() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe"));
        CurrentRoster roster = new CurrentRoster(Map.of(), Map.of(), Set.of(ACTIVE_TYPE),
                Map.of("jane doe", List.of(JANE)), Set.of(), Set.of(), Map.of());

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, roster);

        // then
        assertThat(resolved.changes()).singleElement()
                .satisfies(change -> assertThat(change.kind())
                        .isEqualTo(ResolvedChangeSet.ChangeKind.CREATE));
        assertThat(resolved.duplicates()).singleElement().satisfies(duplicate -> {
            assertThat(duplicate.externalId()).isEqualTo("4711");
            assertThat(duplicate.personId()).isEqualTo(JANE);
        });
    }

    @Test
    void givenARowTheParserCouldNotRead_whenResolving_thenItIsCarriedThroughUntouched() {
        // given
        CsvSnapshot snapshot = new CsvSnapshot(List.of(),
                List.of(new CsvSnapshot.RowError(3, "import.snapshot.row.cellsMissing", Map.of())),
                List.of(), Map.of());

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, emptyRoster());

        // then
        assertThat(resolved.errors()).singleElement()
                .satisfies(error -> assertThat(error.rowNumber()).isEqualTo(3));
    }

    @Test
    void givenAPersonWhoseOnlyMembershipIsScheduled_whenTheyAreAbsentFromAFullSnapshot_thenTheyDepart() {
        // given
        CsvSnapshot snapshot = snapshotOf();
        CurrentRoster roster = new CurrentRoster(Map.of("4711", JANE),
                Map.of(JANE, new CurrentRoster.RosterPerson(JANE, "Jane", "Doe",
                        "jane.doe@example.org", ACTIVE_TYPE, false, true)),
                Set.of(ACTIVE_TYPE), Map.of(), Set.of(), Set.of(), Map.of());

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, roster);

        // then
        assertThat(resolved.changes())
                .as("a membership scheduled to begin is withdrawn like a running one")
                .singleElement()
                .satisfies(change -> {
                    assertThat(change.kind()).isEqualTo(ResolvedChangeSet.ChangeKind.END_MEMBERSHIP);
                    assertThat(change.personId()).isEqualTo(JANE);
                });
    }

    @Test
    void givenAMemberWhoseMembershipAlreadyEnded_whenTheyAreAbsentAgain_thenNothingEndsTwice() {
        // given
        CsvSnapshot snapshot = snapshotOf();
        CurrentRoster roster = new CurrentRoster(Map.of("4711", JANE),
                Map.of(JANE, new CurrentRoster.RosterPerson(JANE, "Jane", "Doe",
                        "jane.doe@example.org", ACTIVE_TYPE, false, false)),
                Set.of(ACTIVE_TYPE), Map.of(), Set.of(), Set.of(), Map.of());

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, roster);

        // then
        assertThat(resolved.changes()).isEmpty();
        assertThat(resolved.removals().count()).isZero();
    }

    private static ResolvedChangeSet resolve(CsvSnapshot snapshot, SnapshotMode mode,
                                             CurrentRoster roster) {
        return resolve(snapshot, mode, roster, configuration());
    }

    private static ResolvedChangeSet resolve(CsvSnapshot snapshot, SnapshotMode mode,
                                             CurrentRoster roster, SourceConfiguration source) {
        return ChangeSetResolver.resolve(snapshot, source, mode, roster);
    }

    @Test
    void givenAnOwnedAddressCellLeftEmpty_whenResolving_thenTheStoredAddressIsNotCleared() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe",
                Map.of(CanonicalField.EMAIL, "")));

        // when — the source owns the address, so an empty cell would otherwise be written through
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT,
                rosterHolding(JANE, "4711", "Jane", "Doe"), owningAddress());

        // then
        assertThat(resolved.changes()).isEmpty();
    }

    @Test
    void givenAnOwnedAddressCellCarryingANewAddress_whenResolving_thenItIsStillWritten() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe",
                Map.of(CanonicalField.EMAIL, "jane.major@example.org")));

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT,
                rosterHolding(JANE, "4711", "Jane", "Doe"), owningAddress());

        // then
        assertThat(resolved.changes()).singleElement().satisfies(change ->
                assertThat(change.values()).containsExactly(
                        Map.entry(CanonicalField.EMAIL, "jane.major@example.org")));
    }

    private static SourceConfiguration owningAddress() {
        SourceConfiguration base = configuration();
        return new SourceConfiguration(base.sourceId(), base.sourceKey(), base.displayName(),
                base.separator(), base.encoding(), base.columns(), base.membershipTypes(),
                base.defaultMembershipTypeId(),
                Set.of(CanonicalField.EMAIL), base.removalWarningPercent());
    }

    private static SourceConfiguration configuration() {
        return new SourceConfiguration(SOURCE, "roster-system", "Membership system", ',', "UTF-8",
                Map.of("Member number", CanonicalField.EXTERNAL_ID,
                        "First name", CanonicalField.FIRST_NAME,
                        "Last name", CanonicalField.LAST_NAME,
                        "Email", CanonicalField.EMAIL,
                        "Category", CanonicalField.MEMBERSHIP_TYPE),
                Map.of("A", ACTIVE_TYPE, "B", RETIRED_TYPE), ACTIVE_TYPE,
                Set.of(CanonicalField.FIRST_NAME, CanonicalField.LAST_NAME), 10);
    }

    private static CsvSnapshot snapshotOf(CsvSnapshot.SnapshotRow... rows) {
        return new CsvSnapshot(List.of(rows), List.of(), List.of(), Map.of());
    }

    private static CsvSnapshot.SnapshotRow row(int rowNumber, String externalId, String firstName,
                                               String lastName) {
        return row(rowNumber, externalId, firstName, lastName, Map.of());
    }

    @Test
    void givenAMembershipTypeThatGrantsAnAccount_whenResolvingACreation_thenOneWouldBeCreated() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe"));

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, granting());

        // then
        assertThat(resolved.changes()).singleElement()
                .extracting(ResolvedChangeSet.PersonChange::account)
                .isEqualTo(ResolvedChangeSet.AccountOutcome.CREATE);
    }

    @Test
    void givenAMembershipTypeThatGrantsNone_whenResolvingACreation_thenTheReasonIsTheType() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe"));

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, emptyRoster());

        // then
        assertThat(resolved.changes()).singleElement()
                .extracting(ResolvedChangeSet.PersonChange::account)
                .isEqualTo(ResolvedChangeSet.AccountOutcome.MEMBERSHIP_TYPE_GRANTS_NONE);
    }

    @Test
    void givenNoAddress_whenResolvingACreation_thenTheReasonIsTheAddress() {
        // given
        CsvSnapshot snapshot = snapshotOf(
                row(1, "4711", "Jane", "Doe", Map.of(CanonicalField.EMAIL, "")));

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, granting());

        // then — an account without an address can never receive the credential it needs
        assertThat(resolved.changes()).singleElement()
                .extracting(ResolvedChangeSet.PersonChange::account)
                .isEqualTo(ResolvedChangeSet.AccountOutcome.NO_ADDRESS);
    }

    @Test
    void givenAPossibleDuplicate_whenResolvingACreation_thenTheReasonIsTheDuplicate() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe"));

        // when — the person is still created; only the account waits for somebody to look
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT,
                grantingWithANameKeyFor("jane doe"));

        // then
        assertThat(resolved.duplicates()).hasSize(1);
        assertThat(resolved.changes()).singleElement()
                .extracting(ResolvedChangeSet.PersonChange::account)
                .isEqualTo(ResolvedChangeSet.AccountOutcome.POSSIBLE_DUPLICATE);
    }

    @Test
    void givenSomebodyWhoAlreadyHoldsAnAccount_whenResolvingAnUpdate_thenNothingIsPlanned() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Roe"));

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT,
                grantingRosterHolding(JANE, "4711", "Jane", "Doe", true));

        // then
        assertThat(resolved.changes()).singleElement()
                .extracting(ResolvedChangeSet.PersonChange::account)
                .isEqualTo(ResolvedChangeSet.AccountOutcome.ALREADY_HELD);
    }

    @Test
    void givenSomebodyTheClubHasBeenMissingAnAccountFor_whenResolvingAnUpdate_thenOneWouldBeCreated() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Roe"));

        // when — accounts a club has been missing appear on the next run, not only for new people
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT,
                grantingRosterHolding(JANE, "4711", "Jane", "Doe", false));

        // then
        assertThat(resolved.changes()).singleElement()
                .extracting(ResolvedChangeSet.PersonChange::account)
                .isEqualTo(ResolvedChangeSet.AccountOutcome.CREATE);
    }

    @Test
    void givenAMemberWhoseMembershipHasLapsed_whenTheSourceWritesNoType_thenNoAccountIsPlanned() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Roe"));
        UUID personId = JANE;
        CurrentRoster roster = new CurrentRoster(Map.of("4711", personId),
                Map.of(personId, new CurrentRoster.RosterPerson(personId, "Jane", "Doe",
                        "jane.doe@example.org", ACTIVE_TYPE, false, false)),
                Set.of(ACTIVE_TYPE), Map.of(), Set.of(ACTIVE_TYPE), Set.of(), Map.of());

        // when — an account is a membership's benefit, and this run gives them no membership
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.UPDATE_ONLY, roster);

        // then
        assertThat(resolved.changes()).singleElement()
                .extracting(ResolvedChangeSet.PersonChange::account)
                .isEqualTo(ResolvedChangeSet.AccountOutcome.MEMBERSHIP_TYPE_GRANTS_NONE);
    }

    @Test
    void givenTwoRowsOnOneAddress_whenBothWouldGetAnAccount_thenBothAreReportedAsSharing() {
        // given
        CsvSnapshot snapshot = snapshotOf(
                row(1, "4711", "Jane", "Doe", Map.of(CanonicalField.EMAIL, "house@example.org")),
                row(2, "4712", "John", "Roe", Map.of(CanonicalField.EMAIL, "house@example.org")));

        // when — one mailbox would receive two one-time passwords from this single run
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, granting());

        // then
        assertThat(resolved.sharedAddresses())
                .extracting(ResolvedChangeSet.SharedAddress::externalId,
                        ResolvedChangeSet.SharedAddress::sharedBy)
                .containsExactlyInAnyOrder(tuple("4711", 2), tuple("4712", 2));
    }

    @Test
    void givenAnAddressTheRosterAlreadyHolds_whenOneRowWouldGetAnAccount_thenTheCountIncludesThem() {
        // given
        CsvSnapshot snapshot = snapshotOf(
                row(1, "4711", "Jane", "Doe", Map.of(CanonicalField.EMAIL, "house@example.org")));
        CurrentRoster roster = new CurrentRoster(Map.of(), Map.of(), Set.of(ACTIVE_TYPE), Map.of(),
                Set.of(ACTIVE_TYPE), Set.of(), Map.of("house@example.org", 3));

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, roster);

        // then — three people read that mailbox already, and this run adds a fourth
        assertThat(resolved.sharedAddresses()).singleElement()
                .extracting(ResolvedChangeSet.SharedAddress::sharedBy).isEqualTo(4);
    }

    @Test
    void givenAnAddressNobodyElseHolds_whenTheRowWouldGetAnAccount_thenNothingIsReported() {
        // given
        CsvSnapshot snapshot = snapshotOf(row(1, "4711", "Jane", "Doe"));

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, granting());

        // then
        assertThat(resolved.changes()).singleElement()
                .extracting(ResolvedChangeSet.PersonChange::account)
                .isEqualTo(ResolvedChangeSet.AccountOutcome.CREATE);
        assertThat(resolved.sharedAddresses()).isEmpty();
    }

    @Test
    void givenTwoRowsOnOneAddress_whenTheirTypeGrantsNoAccount_thenNothingIsReported() {
        // given
        CsvSnapshot snapshot = snapshotOf(
                row(1, "4711", "Jane", "Doe", Map.of(CanonicalField.EMAIL, "house@example.org")),
                row(2, "4712", "John", "Roe", Map.of(CanonicalField.EMAIL, "house@example.org")));

        // when — no credential is sent, so there is nothing for a board to weigh
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, emptyRoster());

        // then
        assertThat(resolved.sharedAddresses()).isEmpty();
    }

    @Test
    void givenTwoSpellingsOfOneAddress_whenBothWouldGetAnAccount_thenTheyShareTheMailbox() {
        // given
        CsvSnapshot snapshot = snapshotOf(
                row(1, "4711", "Jane", "Doe", Map.of(CanonicalField.EMAIL, "House@example.org")),
                row(2, "4712", "John", "Roe", Map.of(CanonicalField.EMAIL, "house@Example.org")));

        // when
        ResolvedChangeSet resolved = resolve(snapshot, SnapshotMode.FULL_SNAPSHOT, granting());

        // then
        assertThat(resolved.sharedAddresses()).extracting(ResolvedChangeSet.SharedAddress::sharedBy)
                .containsExactly(2, 2);
    }

    private static CurrentRoster granting() {
        return new CurrentRoster(Map.of(), Map.of(), Set.of(ACTIVE_TYPE), Map.of(),
                Set.of(ACTIVE_TYPE), Set.of(), Map.of());
    }

    private static CurrentRoster grantingWithANameKeyFor(String nameKey) {
        return new CurrentRoster(Map.of(), Map.of(), Set.of(ACTIVE_TYPE),
                Map.of(nameKey, List.of(UUID.randomUUID())), Set.of(ACTIVE_TYPE), Set.of(), Map.of());
    }

    private static CurrentRoster grantingRosterHolding(UUID personId, String externalId,
                                                       String firstName, String lastName,
                                                       boolean holdsAnAccount) {
        return new CurrentRoster(Map.of(externalId, personId),
                Map.of(personId, new CurrentRoster.RosterPerson(personId, firstName, lastName,
                        "jane.doe@example.org", ACTIVE_TYPE, true, false)),
                Set.of(ACTIVE_TYPE), Map.of(), Set.of(ACTIVE_TYPE),
                holdsAnAccount ? Set.of(personId) : Set.of(), Map.of());
    }

    private static CsvSnapshot.SnapshotRow row(int rowNumber, String externalId, String firstName,
                                               String lastName,
                                               Map<CanonicalField, String> extra) {
        Map<CanonicalField, String> values = new java.util.EnumMap<>(CanonicalField.class);
        values.put(CanonicalField.FIRST_NAME, firstName);
        values.put(CanonicalField.LAST_NAME, lastName);
        values.put(CanonicalField.EMAIL, "jane.doe@example.org");
        values.putAll(extra);
        return new CsvSnapshot.SnapshotRow(rowNumber, externalId, values);
    }

    private static CurrentRoster emptyRoster() {
        return new CurrentRoster(Map.of(), Map.of(), Set.of(ACTIVE_TYPE), Map.of(), Set.of(), Set.of(), Map.of());
    }

    private static SourceConfiguration owningMembershipType() {
        SourceConfiguration base = configuration();
        return new SourceConfiguration(base.sourceId(), base.sourceKey(), base.displayName(),
                base.separator(), base.encoding(), base.columns(), base.membershipTypes(),
                base.defaultMembershipTypeId(),
                Set.of(CanonicalField.MEMBERSHIP_TYPE), base.removalWarningPercent());
    }

    private static SourceConfiguration defaultingToARetiredType() {
        SourceConfiguration base = configuration();
        return new SourceConfiguration(base.sourceId(), base.sourceKey(), base.displayName(),
                base.separator(), base.encoding(), base.columns(), base.membershipTypes(),
                RETIRED_TYPE, base.ownedFields(), base.removalWarningPercent());
    }

    private static CurrentRoster rosterHoldingType(UUID membershipTypeId) {
        return new CurrentRoster(Map.of("4711", JANE),
                Map.of(JANE, new CurrentRoster.RosterPerson(JANE, "Jane", "Doe",
                        "jane.doe@example.org", membershipTypeId, true, false)),
                Set.of(ACTIVE_TYPE, RETIRED_TYPE), Map.of(), Set.of(), Set.of(), Map.of());
    }

    private static CurrentRoster rosterOfThree() {
        UUID john = UUID.fromString("dddddddd-0000-0000-0000-000000000002");
        UUID mary = UUID.fromString("dddddddd-0000-0000-0000-000000000003");
        return new CurrentRoster(
                Map.of("4711", JANE, "4712", john, "4713", mary),
                Map.of(JANE, person(JANE, "Jane", "Doe"),
                        john, person(john, "John", "Roe"),
                        mary, person(mary, "Mary", "Major")),
                Set.of(ACTIVE_TYPE), Map.of(), Set.of(), Set.of(), Map.of());
    }

    private static CurrentRoster.RosterPerson person(UUID personId, String firstName, String lastName) {
        return new CurrentRoster.RosterPerson(personId, firstName, lastName,
                firstName.toLowerCase(java.util.Locale.ROOT) + "@example.org", ACTIVE_TYPE, true, false);
    }

    private static CurrentRoster rosterHolding(UUID personId, String externalId, String firstName,
                                               String lastName) {
        return new CurrentRoster(Map.of(externalId, personId),
                Map.of(personId, new CurrentRoster.RosterPerson(personId, firstName, lastName,
                        "jane.doe@example.org", ACTIVE_TYPE, true, false)),
                Set.of(ACTIVE_TYPE), Map.of(), Set.of(), Set.of(), Map.of());
    }
}
