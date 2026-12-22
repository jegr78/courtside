package org.courtside.booking.web;

import org.courtside.api.ApiBookingCorrection;
import org.courtside.api.ApiCorrectableBooking;
import org.courtside.api.ApiCorrectableGuest;
import org.courtside.booking.correction.BookingCorrection;
import org.courtside.booking.correction.BookingCorrectionService;
import org.courtside.booking.series.CancelScope;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

final class Corrections {

    private Corrections() {
    }

    static BookingCorrection of(ApiBookingCorrection request) {
        Map<UUID, String> guestNames = new LinkedHashMap<>();
        if (request.getGuests() != null) {
            request.getGuests().forEach(guest -> guestNames.put(guest.getParticipantId(), guest.getGuestName()));
        }
        return new BookingCorrection(request.getScope() == null ? CancelScope.THIS
                : CancelScope.valueOf(request.getScope().getValue()), request.getNote(), guestNames, request.getCardId());
    }

    static ApiCorrectableBooking toResponse(BookingCorrectionService.CorrectableBooking booking) {
        return new ApiCorrectableBooking(booking.bookingId(), booking.guests().stream()
                .map(guest -> new ApiCorrectableGuest(guest.participantId(), guest.name()))
                .toList(), booking.guestNamesOpen(), booking.cardId(), booking.cardLabel(), booking.cardOpen())
                .seriesId(booking.seriesId())
                .note(booking.note());
    }
}
