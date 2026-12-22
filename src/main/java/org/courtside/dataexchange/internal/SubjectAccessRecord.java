package org.courtside.dataexchange.internal;

import org.courtside.audit.PersonAuditTrail;
import org.courtside.booking.PersonBookingHistory;
import org.courtside.credit.PersonCreditHistory;
import org.courtside.notification.PersonMessageHistory;
import org.courtside.payment.PersonPaymentHistory;
import org.courtside.identity.AccountSecondFactors;
import org.courtside.identity.CredentialState;
import org.courtside.identity.Role;
import org.courtside.member.GuardianGrant;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.UUID;

public record SubjectAccessRecord(Instant producedAt, UUID personId, String firstName,
                                  String lastName, @Nullable String email, List<Account> accounts,
                                  List<Membership> memberships,
                                  List<Guardianship> guardianships,
                                  List<PersonBookingHistory.Made> bookingsMade,
                                  List<PersonBookingHistory.ActedFor> bookingsActedFor,
                                  List<PersonBookingHistory.Recorded> bookingsRecordedIn,
                                  List<PersonBookingHistory.Series> bookingSeries,
                                  List<PersonBookingHistory.Waiting> waitlistEntries,
                                  List<PersonBookingHistory.NamedInWaitlist> waitlistsNamedIn,
                                  List<PersonBookingHistory.DoorHold> doorHolds,
                                  List<PersonCreditHistory.Entry> creditEntries,
                                  List<PersonPaymentHistory.Order> payPalOrders,
                                  List<PersonPaymentHistory.Refund> payPalRefunds,
                                  List<PersonMessageHistory.Message> messages,
                                  List<PersonMessageHistory.Declined> declinedMessages,
                                  List<PersonMessageHistory.Notification> notifications,
                                  List<PersonMessageHistory.DeclinedChannel> declinedChannels,
                                  List<Reference> externalReferences,
                                  List<PersonAuditTrail.SubjectEntry> changesAsSubject,
                                  List<PersonAuditTrail.ActorEntry> changesAsActor) {

    public record Account(UUID accountId, String username, String locale, boolean enabled,
                          Instant createdAt, boolean passwordChangeRequired,
                          @Nullable Instant credentialsExpireAt, @Nullable Instant lastLoginAt,
                          CredentialState credentialState, Set<Role> roles,
                          List<AccountSecondFactors.Factor> secondFactors) {
    }

    public record Membership(UUID membershipTypeId, @Nullable String membershipType,
                             @Nullable LocalDate startedOn, @Nullable LocalDate endedOn) {
    }

    public record Guardianship(UUID relationshipId, boolean guardian, UUID otherPersonId,
                               Set<GuardianGrant> grants, LocalDate startedOn, @Nullable LocalDate endedOn) {
    }

    public record Reference(UUID sourceId, String externalId, Instant linkedAt) {
    }
}
