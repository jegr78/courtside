package org.courtside.booking.web;

import lombok.RequiredArgsConstructor;
import org.courtside.api.ApiBookingCorrection;
import org.courtside.api.ApiBookingCreated;
import org.courtside.api.ApiCorrectableBooking;
import org.courtside.booking.BookingService;
import org.courtside.api.ApiCreateBookingRequest;
import org.courtside.api.ApiPersonalBookingPage;
import org.courtside.api.ApiPersonalBookingView;
import org.courtside.api.ApiPublicBookingCard;
import org.courtside.api.DependantBookingsApi;
import org.courtside.booking.DependantBookings;
import org.courtside.booking.ParticipantSpec;
import org.courtside.booking.PersonalBookingView;
import org.courtside.shared.TimeSlot;
import org.courtside.shared.WireTypes;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.WebDataBinder;
import org.springframework.web.bind.annotation.InitBinder;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@RestController
@RequiredArgsConstructor
class DependantBookingController implements DependantBookingsApi {

    private final DependantBookings dependantBookings;
    private final BookingService bookings;
    private final PersonalBookingPages personalBookingPages;
    private final BookingRequestValidator crossFieldRules;

    @InitBinder("apiCreateBookingRequest")
    void registerCrossFieldRules(WebDataBinder binder) {
        binder.addValidators(crossFieldRules);
    }

    @Override
    public ResponseEntity<ApiPersonalBookingPage> listDependantBookings(UUID personId, ApiPersonalBookingView view,
                                                                        UUID cursor, Integer limit) {
        return ResponseEntity.ok(personalBookingPages.render(dependantBookings.bookingsOf(personId,
                PersonalBookingView.valueOf(view.getValue()), cursor, limit), view, false));
    }

    @Override
    public ResponseEntity<List<ApiPublicBookingCard>> listDependantBookingCards(UUID personId) {
        return ResponseEntity.ok(dependantBookings.cardsFor(personId).stream()
                .map(card -> new ApiPublicBookingCard(card.getId(), card.getLabel(), card.getColor(),
                        playerCounts(card.getAllowedPlayerCounts()), card.isGuestAllowed(), card.getGuestFeeMinor(),
                        card.getExternalPriceMinor()))
                .toList());
    }

    @Override
    public ResponseEntity<ApiBookingCreated> createDependantBooking(UUID personId, String idempotencyKey,
                                                                    ApiCreateBookingRequest request) {
        List<ParticipantSpec> participants = request.getParticipants() == null
                ? List.of()
                : request.getParticipants().stream()
                        .map(p -> ParticipantSpec.from(p.getPersonId(), p.getGuestName(), p.getCardId()))
                        .toList();
        UUID id = dependantBookings.bookFor(personId, List.copyOf(request.getCourtIds()), request.getCardId(),
                new TimeSlot(WireTypes.toInstant(request.getStartsAt()), WireTypes.toInstant(request.getEndsAt())),
                request.getNote(), participants, idempotencyKey);
        return ResponseEntity.created(URI.create("/api/my/dependants/" + personId + "/bookings/" + id))
                .body(BookingCreatedResponses.of(bookings.booking(id)));
    }

    @Override
    public ResponseEntity<Void> cancelDependantBooking(UUID personId, UUID bookingId) {
        dependantBookings.cancelFor(personId, bookingId);
        return ResponseEntity.noContent().build();
    }

    @Override
    public ResponseEntity<ApiCorrectableBooking> getCorrectableDependantBooking(UUID personId, UUID bookingId) {
        return ResponseEntity.ok(Corrections.toResponse(dependantBookings.correctableFor(personId, bookingId)));
    }

    @Override
    public ResponseEntity<Void> correctDependantBooking(UUID personId, UUID bookingId, ApiBookingCorrection request) {
        dependantBookings.correctFor(personId, bookingId, Corrections.of(request));
        return ResponseEntity.noContent().build();
    }

    private static List<Integer> playerCounts(short[] counts) {
        List<Integer> result = new ArrayList<>(counts.length);
        for (short count : counts) {
            result.add((int) count);
        }
        return result;
    }
}
