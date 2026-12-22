package org.courtside.booking.internal;

import org.courtside.shared.CodedDomainFailure;
import org.courtside.shared.ProblemType;
import org.springframework.http.HttpStatus;

import java.util.Map;

public class BookingCorrectionRefusedException extends CodedDomainFailure {

    public static final ProblemType PROBLEM_TYPE = new ProblemType(
            "booking-correction-refused", HttpStatus.CONFLICT,
            "Booking correction refused", "This booking cannot be corrected as requested");

    private BookingCorrectionRefusedException(String code) {
        super(code, Map.of());
    }

    public static BookingCorrectionRefusedException pseudonymised() {
        return new BookingCorrectionRefusedException("booking.correction.pseudonymised");
    }

    public static BookingCorrectionRefusedException started() {
        return new BookingCorrectionRefusedException("booking.correction.started");
    }

    public static BookingCorrectionRefusedException notConfirmed() {
        return new BookingCorrectionRefusedException("booking.correction.notConfirmed");
    }

    public static BookingCorrectionRefusedException nothingAhead() {
        return new BookingCorrectionRefusedException("booking.correction.nothingAhead");
    }

    public static BookingCorrectionRefusedException noSeries() {
        return new BookingCorrectionRefusedException("booking.correction.noSeries");
    }

    public static BookingCorrectionRefusedException running() {
        return new BookingCorrectionRefusedException("booking.correction.running");
    }

    public static BookingCorrectionRefusedException charged() {
        return new BookingCorrectionRefusedException("booking.correction.charged");
    }

    public static BookingCorrectionRefusedException guestUnknown() {
        return new BookingCorrectionRefusedException("booking.correction.guestUnknown");
    }

    @Override
    public ProblemType problemType() {
        return PROBLEM_TYPE;
    }
}
