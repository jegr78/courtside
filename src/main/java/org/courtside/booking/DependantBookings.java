package org.courtside.booking;

import lombok.RequiredArgsConstructor;
import org.courtside.booking.correction.BookingCorrection;
import org.courtside.booking.correction.BookingCorrectionService;
import org.courtside.booking.internal.DependantBookingNotHeldException;
import org.courtside.card.BookingCard;
import org.courtside.card.CardService;
import org.courtside.member.GuardianDelegation;
import org.courtside.member.GuardianGrant;
import org.courtside.shared.TimeSlot;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.UUID;

/** A guardian's bookings for a dependant: held by the dependant's account and measured against the dependant. */
@Service
@RequiredArgsConstructor
public class DependantBookings {

    private final GuardianDelegation delegation;
    private final BookingService bookings;
    private final BookingRepository repository;
    private final CardService cards;
    private final BookingCorrectionService corrections;

    public PersonalBookingPage bookingsOf(UUID dependantPersonId, PersonalBookingView view, UUID cursor, int limit) {
        GuardianDelegation.Delegation granted = delegation.require(dependantPersonId, GuardianGrant.VIEW_BOOKINGS);
        return bookings.personalBookings(granted.dependant().getId(), view, cursor, limit);
    }

    public List<BookingCard> cardsFor(UUID dependantPersonId) {
        GuardianDelegation.Delegation granted = delegation.requireBookable(dependantPersonId, GuardianGrant.BOOK);
        return cards.bookableCards(granted.dependant().getId(), granted.dependantRoles());
    }

    public UUID bookFor(UUID dependantPersonId, List<UUID> courtIds, UUID cardId, TimeSlot slot, String note,
                        List<ParticipantSpec> participants, String idempotencyKey) {
        GuardianDelegation.Delegation granted = delegation.requireBookable(dependantPersonId, GuardianGrant.BOOK);
        return bookings.create(new CreateBookingCommand(courtIds, cardId, slot, granted.dependant().getId(),
                dependantPersonId, granted.dependantRoles(), note, participants, null,
                granted.guardian().getId()), idempotencyKey);
    }

    // Cancelled in the holder's name, so the holder's deadline applies; the change log records the guardian.
    public void cancelFor(UUID dependantPersonId, UUID bookingId) {
        GuardianDelegation.Delegation granted = delegation.require(dependantPersonId, GuardianGrant.CANCEL_BOOKINGS);
        requireHeld(granted, dependantPersonId, bookingId);
        bookings.cancel(bookingId, granted.dependant().getId(), granted.dependantRoles(), null);
    }

    public BookingCorrectionService.CorrectableBooking correctableFor(UUID dependantPersonId, UUID bookingId) {
        delegation.require(dependantPersonId, GuardianGrant.VIEW_BOOKINGS);
        GuardianDelegation.Delegation granted = delegation.requireBookable(dependantPersonId, GuardianGrant.BOOK);
        requireHeld(granted, dependantPersonId, bookingId);
        return corrections.correctableAsBooker(bookingId, granted.dependant().getId(), granted.dependantRoles());
    }

    public void correctFor(UUID dependantPersonId, UUID bookingId, BookingCorrection correction) {
        delegation.require(dependantPersonId, GuardianGrant.VIEW_BOOKINGS);
        GuardianDelegation.Delegation granted = delegation.requireBookable(dependantPersonId, GuardianGrant.BOOK);
        requireHeld(granted, dependantPersonId, bookingId);
        corrections.correctAsBooker(bookingId, correction, granted.dependant().getId(), granted.dependantRoles());
    }

    private void requireHeld(GuardianDelegation.Delegation granted, UUID dependantPersonId, UUID bookingId) {
        boolean held = bookingId != null && repository.findById(bookingId)
                .map(booking -> granted.dependant().getId().equals(booking.getBookedBy()))
                .orElse(false);
        if (!held) {
            throw new DependantBookingNotHeldException(
                    "Person %s holds no booking %s".formatted(dependantPersonId, bookingId));
        }
    }
}
