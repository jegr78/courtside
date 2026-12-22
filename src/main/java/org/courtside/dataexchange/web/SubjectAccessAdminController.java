package org.courtside.dataexchange.web;

import lombok.RequiredArgsConstructor;
import org.courtside.api.ApiCancellationReason;
import org.courtside.api.AdminSubjectAccessApi;
import org.courtside.api.ApiBookingStatus;
import org.courtside.api.ApiMessageChannel;
import org.courtside.api.ApiMessageKind;
import org.courtside.api.ApiMessageState;
import org.courtside.api.ApiRole;
import org.courtside.api.ApiCreditEntryKind;
import org.courtside.api.ApiPayPalEnvironment;
import org.courtside.api.ApiPayPalRefundStatus;
import org.courtside.api.ApiSubjectAccessAccount;
import org.courtside.api.ApiSubjectAccessAttendance;
import org.courtside.api.ApiSubjectAccessCreditEntry;
import org.courtside.api.ApiSubjectAccessDoorHold;
import org.courtside.api.ApiSubjectAccessPayPalOrder;
import org.courtside.api.ApiSubjectAccessPayPalRefund;
import org.courtside.api.ApiSubjectAccessSecondFactor;
import org.courtside.credit.PersonCreditHistory;
import org.courtside.identity.AccountSecondFactors;
import org.courtside.payment.PersonPaymentHistory;
import org.courtside.api.ApiSubjectAccessAction;
import org.courtside.api.ApiSubjectAccessBooking;
import org.courtside.api.ApiSubjectAccessChange;
import org.courtside.api.ApiSubjectAccessDeclinedChannel;
import org.courtside.api.ApiSubjectAccessDeclinedMessage;
import org.courtside.api.ApiSubjectAccessExport;
import org.courtside.api.ApiSubjectAccessExternalReference;
import org.courtside.api.ApiGuardianGrant;
import org.courtside.api.ApiSubjectAccessGuardianship;
import org.courtside.api.ApiSubjectAccessMembership;
import org.courtside.api.ApiSubjectAccessMessage;
import org.courtside.api.ApiNotificationClosure;
import org.courtside.api.ApiSubjectAccessNotification;
import org.courtside.api.ApiSubjectAccessActedForBooking;
import org.courtside.api.ApiSubjectAccessParticipation;
import org.courtside.api.ApiSubjectAccessNamedInWaitlist;
import org.courtside.api.ApiSubjectAccessWaitlistEntry;
import org.courtside.api.ApiWaitlistEntryState;
import org.courtside.api.ApiSubjectAccessReservation;
import org.courtside.api.ApiSubjectAccessSeries;
import org.courtside.audit.PersonAuditTrail;
import org.courtside.booking.PersonBookingHistory;
import org.courtside.identity.Role;
import org.courtside.notification.PersonMessageHistory;
import org.courtside.dataexchange.internal.SubjectAccessRecord;
import org.courtside.dataexchange.internal.SubjectAccessService;
import org.courtside.shared.WireTypes;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

import java.time.DayOfWeek;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@RestController
@RequiredArgsConstructor
class SubjectAccessAdminController implements AdminSubjectAccessApi {

    private final SubjectAccessService subjectAccess;

    @Override
    public ResponseEntity<ApiSubjectAccessExport> exportPersonData(UUID personId) {
        return ResponseEntity.ok(toResponse(subjectAccess.answerFor(personId)));
    }

    private static ApiSubjectAccessExport toResponse(SubjectAccessRecord answer) {
        return new ApiSubjectAccessExport(WireTypes.toOffsetDateTime(answer.producedAt()),
                answer.personId(), answer.firstName(), answer.lastName(),
                answer.accounts().stream().map(SubjectAccessAdminController::toAccount).toList(),
                answer.memberships().stream().map(SubjectAccessAdminController::toMembership).toList(),
                answer.guardianships().stream().map(SubjectAccessAdminController::toGuardianship).toList(),
                answer.bookingsMade().stream().map(SubjectAccessAdminController::toBooking).toList(),
                answer.bookingsActedFor().stream().map(SubjectAccessAdminController::toActedFor).toList(),
                answer.bookingsRecordedIn().stream()
                        .map(SubjectAccessAdminController::toParticipation).toList(),
                answer.bookingSeries().stream().map(SubjectAccessAdminController::toSeries).toList(),
                answer.waitlistEntries().stream().map(SubjectAccessAdminController::toWaiting).toList(),
                answer.waitlistsNamedIn().stream().map(SubjectAccessAdminController::toNamedIn).toList(),
                answer.doorHolds().stream().map(SubjectAccessAdminController::toDoorHold).toList(),
                answer.creditEntries().stream().map(SubjectAccessAdminController::toCreditEntry).toList(),
                answer.payPalOrders().stream().map(SubjectAccessAdminController::toPayPalOrder).toList(),
                answer.payPalRefunds().stream().map(SubjectAccessAdminController::toPayPalRefund).toList(),
                answer.messages().stream().map(SubjectAccessAdminController::toMessage).toList(),
                answer.declinedMessages().stream()
                        .map(SubjectAccessAdminController::toDeclined).toList(),
                answer.notifications().stream().map(SubjectAccessAdminController::toNotification).toList(),
                answer.declinedChannels().stream()
                        .map(SubjectAccessAdminController::toDeclinedChannel).toList(),
                answer.externalReferences().stream()
                        .map(SubjectAccessAdminController::toReference).toList(),
                answer.changesAsSubject().stream().map(SubjectAccessAdminController::toChange).toList(),
                answer.changesAsActor().stream().map(SubjectAccessAdminController::toAction).toList())
                .email(address(answer.email()));
    }

    private static ApiSubjectAccessWaitlistEntry toWaiting(PersonBookingHistory.Waiting entry) {
        return new ApiSubjectAccessWaitlistEntry(entry.entryId(), entry.courtId(),
                WireTypes.toOffsetDateTime(entry.startsAt()), WireTypes.toOffsetDateTime(entry.endsAt()),
                ApiWaitlistEntryState.fromValue(entry.state()), WireTypes.toOffsetDateTime(entry.joinedAt()))
                .offerExpiresAt(WireTypes.toOffsetDateTime(entry.offerExpiresAt()))
                .note(entry.note());
    }

    private static ApiSubjectAccessNamedInWaitlist toNamedIn(PersonBookingHistory.NamedInWaitlist entry) {
        return new ApiSubjectAccessNamedInWaitlist(entry.entryId(), entry.courtId(),
                WireTypes.toOffsetDateTime(entry.startsAt()), WireTypes.toOffsetDateTime(entry.endsAt()));
    }

    // A person the club has no address for carries an empty one, and the document promises an
    // address or nothing.
    private static String address(String email) {
        return email == null || email.isEmpty() ? null : email;
    }

    private static ApiSubjectAccessSeries toSeries(PersonBookingHistory.Series series) {
        return new ApiSubjectAccessSeries(series.seriesId(),
                WireTypes.toOffsetDateTime(series.createdAt()), series.startsOn(),
                series.startTime().toString(), series.durationMinutes(), series.intervalWeeks(),
                series.weekdays().stream().map(DayOfWeek::getValue).sorted().toList())
                .endsOn(series.endsOn())
                .occurrenceCount(series.occurrenceCount())
                .note(series.note());
    }

    private static ApiSubjectAccessMessage toMessage(PersonMessageHistory.Message message) {
        return new ApiSubjectAccessMessage(WireTypes.toOffsetDateTime(message.queuedAt()),
                ApiMessageKind.fromValue(message.kind().name()),
                ApiMessageState.fromValue(message.state().name()))
                .settledAt(WireTypes.toOffsetDateTime(message.settledAt()))
                .reason(message.reason())
                .statusCode(message.statusCode())
                .messageId(message.messageId());
    }

    private static ApiSubjectAccessDeclinedMessage toDeclined(PersonMessageHistory.Declined declined) {
        return new ApiSubjectAccessDeclinedMessage(ApiMessageKind.fromValue(declined.kind().name()),
                WireTypes.toOffsetDateTime(declined.declinedAt()));
    }

    private static ApiSubjectAccessNotification toNotification(PersonMessageHistory.Notification notification) {
        return new ApiSubjectAccessNotification(ApiMessageKind.fromValue(notification.kind().name()),
                WireTypes.toOffsetDateTime(notification.createdAt()))
                .readAt(WireTypes.toOffsetDateTime(notification.readAt()))
                .bookingId(notification.bookingId())
                .waitlistEntryId(notification.waitlistEntryId())
                .closure(notification.closure() == null ? null
                        : ApiNotificationClosure.fromValue(notification.closure().name()))
                .cancellationReason(notification.cancellationReason() == null ? null
                        : ApiCancellationReason.fromValue(notification.cancellationReason().name()));
    }

    private static ApiSubjectAccessDeclinedChannel toDeclinedChannel(PersonMessageHistory.DeclinedChannel declined) {
        return new ApiSubjectAccessDeclinedChannel(ApiMessageChannel.fromValue(declined.channel().name()),
                WireTypes.toOffsetDateTime(declined.declinedAt()));
    }

    private static ApiSubjectAccessAccount toAccount(SubjectAccessRecord.Account account) {
        return new ApiSubjectAccessAccount(account.accountId(), account.username(), account.locale(),
                account.enabled(), WireTypes.toOffsetDateTime(account.createdAt()),
                ApiSubjectAccessAccount.CredentialStateEnum.fromValue(account.credentialState().name()),
                account.roles().stream().map(Role::name).sorted().map(ApiRole::fromValue).toList(),
                account.secondFactors().stream().map(SubjectAccessAdminController::toSecondFactor).toList())
                .passwordChangeRequired(account.passwordChangeRequired())
                .credentialsExpireAt(WireTypes.toOffsetDateTime(account.credentialsExpireAt()))
                .lastLoginAt(WireTypes.toOffsetDateTime(account.lastLoginAt()));
    }

    private static ApiSubjectAccessSecondFactor toSecondFactor(AccountSecondFactors.Factor factor) {
        return new ApiSubjectAccessSecondFactor(
                ApiSubjectAccessSecondFactor.KindEnum.fromValue(factor.kind().name()))
                .label(factor.label())
                .createdAt(WireTypes.toOffsetDateTime(factor.createdAt()))
                .lastUsedAt(WireTypes.toOffsetDateTime(factor.lastUsedAt()));
    }

    private static ApiSubjectAccessAttendance toAttendance(PersonBookingHistory.Attendance attendance) {
        return attendance == null ? null : new ApiSubjectAccessAttendance(
                ApiSubjectAccessAttendance.OutcomeEnum.fromValue(attendance.outcome()),
                WireTypes.toOffsetDateTime(attendance.recordedAt()))
                .liftedAt(WireTypes.toOffsetDateTime(attendance.liftedAt()));
    }

    private static ApiSubjectAccessDoorHold toDoorHold(PersonBookingHistory.DoorHold hold) {
        return new ApiSubjectAccessDoorHold(hold.bookingId(), WireTypes.toOffsetDateTime(hold.heldAt()))
                .endedAt(WireTypes.toOffsetDateTime(hold.endedAt()));
    }

    private static ApiSubjectAccessCreditEntry toCreditEntry(PersonCreditHistory.Entry entry) {
        return new ApiSubjectAccessCreditEntry(entry.entryId(), ApiCreditEntryKind.fromValue(entry.kind().name()),
                entry.amountMinor(), entry.currency(), WireTypes.toOffsetDateTime(entry.recordedAt()))
                .reason(entry.reason())
                .bookingId(entry.bookingId())
                .paypalOrderId(entry.payPalOrderId());
    }

    private static ApiSubjectAccessPayPalOrder toPayPalOrder(PersonPaymentHistory.Order order) {
        return new ApiSubjectAccessPayPalOrder(order.orderId(), order.bookingId(),
                ApiPayPalEnvironment.fromValue(order.environment().name()), order.amountMinor(), order.currency(),
                ApiSubjectAccessPayPalOrder.StatusEnum.fromValue(order.status()),
                WireTypes.toOffsetDateTime(order.createdAt()))
                .captureId(order.captureId());
    }

    private static ApiSubjectAccessPayPalRefund toPayPalRefund(PersonPaymentHistory.Refund refund) {
        return new ApiSubjectAccessPayPalRefund(refund.orderId(), refund.amountMinor(), refund.currency(),
                ApiPayPalRefundStatus.fromValue(refund.status()), WireTypes.toOffsetDateTime(refund.requestedAt()))
                .refundId(refund.refundId())
                .failureReason(refund.failureReason());
    }

    private static ApiSubjectAccessGuardianship toGuardianship(SubjectAccessRecord.Guardianship guardianship) {
        return new ApiSubjectAccessGuardianship(guardianship.relationshipId(),
                guardianship.guardian() ? ApiSubjectAccessGuardianship.RoleEnum.GUARDIAN
                        : ApiSubjectAccessGuardianship.RoleEnum.DEPENDANT,
                guardianship.otherPersonId(),
                guardianship.grants().stream().sorted()
                        .map(grant -> ApiGuardianGrant.fromValue(grant.name()))
                        .collect(Collectors.toCollection(LinkedHashSet::new)),
                guardianship.startedOn(), guardianship.endedOn());
    }

    private static ApiSubjectAccessMembership toMembership(SubjectAccessRecord.Membership membership) {
        return new ApiSubjectAccessMembership(membership.membershipTypeId(), membership.membershipType())
                .startedOn(membership.startedOn())
                .endedOn(membership.endedOn());
    }

    private static ApiSubjectAccessBooking toBooking(PersonBookingHistory.Made booking) {
        return new ApiSubjectAccessBooking(booking.bookingId(),
                WireTypes.toOffsetDateTime(booking.createdAt()),
                ApiBookingStatus.fromValue(booking.status().name()),
                toReservations(booking.reservations()))
                .cancelledAt(WireTypes.toOffsetDateTime(booking.cancelledAt()))
                .cancellationReason(booking.cancellationReason() == null ? null
                        : ApiCancellationReason.fromValue(booking.cancellationReason().name()))
                .note(booking.note())
                .partnerSearchPublishedAt(WireTypes.toOffsetDateTime(booking.partnerSearchPublishedAt()))
                .attendance(toAttendance(booking.attendance()));
    }

    private static ApiSubjectAccessActedForBooking toActedFor(PersonBookingHistory.ActedFor booking) {
        return new ApiSubjectAccessActedForBooking(booking.bookingId(), booking.holderPersonId(),
                WireTypes.toOffsetDateTime(booking.createdAt()),
                ApiBookingStatus.fromValue(booking.status().name()),
                toReservations(booking.reservations()));
    }

    private static ApiSubjectAccessParticipation toParticipation(PersonBookingHistory.Recorded booking) {
        return new ApiSubjectAccessParticipation(booking.bookingId(),
                ApiBookingStatus.fromValue(booking.status().name()),
                toReservations(booking.reservations()));
    }

    private static List<ApiSubjectAccessReservation> toReservations(
            List<PersonBookingHistory.Reservation> reservations) {
        return reservations.stream()
                .map(reservation -> new ApiSubjectAccessReservation(reservation.courtId(),
                        WireTypes.toOffsetDateTime(reservation.startsAt()),
                        WireTypes.toOffsetDateTime(reservation.endsAt())))
                .toList();
    }

    private static ApiSubjectAccessExternalReference toReference(SubjectAccessRecord.Reference reference) {
        return new ApiSubjectAccessExternalReference(reference.sourceId(), reference.externalId(),
                WireTypes.toOffsetDateTime(reference.linkedAt()));
    }

    private static ApiSubjectAccessChange toChange(PersonAuditTrail.SubjectEntry entry) {
        return new ApiSubjectAccessChange(WireTypes.toOffsetDateTime(entry.occurredAt()),
                entry.eventType(), entry.parameters());
    }

    private static ApiSubjectAccessAction toAction(PersonAuditTrail.ActorEntry entry) {
        return new ApiSubjectAccessAction(WireTypes.toOffsetDateTime(entry.occurredAt()),
                entry.eventType());
    }
}
