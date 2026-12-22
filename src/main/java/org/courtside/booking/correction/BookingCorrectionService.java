package org.courtside.booking.correction;

import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.courtside.booking.Booking;
import org.courtside.booking.BookingParticipant;
import org.courtside.booking.BookingRepository;
import org.courtside.booking.BookingStatus;
import org.courtside.booking.CourtAllocation;
import org.courtside.booking.internal.BookingAccessControl;
import org.courtside.booking.internal.BookingCorrectionRefusedException;
import org.courtside.booking.internal.BookingNotFoundException;
import org.courtside.booking.internal.ParticipantKind;
import org.courtside.booking.internal.ParticipantsInvalidException;
import org.courtside.booking.series.BookingSeries;
import org.courtside.booking.series.BookingSeriesRepository;
import org.courtside.booking.series.CancelScope;
import org.courtside.card.BookingCard;
import org.courtside.card.CardService;
import org.courtside.config.BookingGridCoordination;
import org.courtside.identity.Outsiders;
import org.courtside.identity.Role;
import org.courtside.identity.UserAccount;
import org.courtside.identity.UserAccountRepository;
import org.courtside.shared.BookingCorrected;
import org.courtside.shared.Characters;
import org.courtside.shared.SeriesCorrected;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional
public class BookingCorrectionService {

    private static final int NOTE_LENGTH = 500;

    private final BookingRepository bookings;
    private final BookingSeriesRepository series;
    private final BookingAccessControl accessControl;
    private final UserAccountRepository accounts;
    private final Outsiders outsiders;
    private final CardService cards;
    private final CardChange cardChange;
    private final BookingGridCoordination bookingGridCoordination;
    private final EntityManager entityManager;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    @Transactional(readOnly = true)
    public CorrectableBooking correctable(UUID bookingId, UUID actor, Set<Role> roles) {
        return correctable(bookingId, actor, roles, true);
    }

    /** What somebody standing in for the booker may correct; the booker's managing roles do not count. */
    @Transactional(readOnly = true)
    public CorrectableBooking correctableAsBooker(UUID bookingId, UUID booker, Set<Role> bookerRoles) {
        return correctable(bookingId, booker, bookerRoles, false);
    }

    private CorrectableBooking correctable(UUID bookingId, UUID actor, Set<Role> roles, boolean mayActForTheClub) {
        Booking booking = managed(bookingId, actor, roles);
        requireOpen(booking, booking.getBookedBy() == null
                || accounts.findById(booking.getBookedBy()).map(UserAccount::isAnonymised).orElse(true));
        List<Guest> guests = withParticipants(bookingId).getParticipants().stream()
                .filter(participant -> participant.getKind() == ParticipantKind.GUEST)
                .map(guest -> new Guest(guest.getId(), guest.getGuestName()))
                .toList();
        boolean open = !hasStarted(booking)
                || mayActForTheClub && accessControl.managesForTheClub(booking, roles);
        BookingCard card = cards.requireCard(booking.getCardId());
        return new CorrectableBooking(bookingId, booking.getSeriesId(), booking.getNote(), guests, open,
                card.getId(), card.getLabel(), open && cardChange.offeredFor(booking));
    }

    /** Corrects the booking, or the coming bookings of its series the scope names. */
    public void correct(UUID bookingId, BookingCorrection correction, UUID actor, Set<Role> roles) {
        correct(bookingId, correction, actor, roles, true);
    }

    public void correctAsBooker(UUID bookingId, BookingCorrection correction, UUID booker, Set<Role> bookerRoles) {
        correct(bookingId, correction, booker, bookerRoles, false);
    }

    private void correct(UUID bookingId, BookingCorrection correction, UUID actor, Set<Role> roles,
                         boolean mayActForTheClub) {
        requireValid(correction);
        Booking found = managed(bookingId, actor, roles);
        UUID seriesId = found.getSeriesId();
        boolean single = correction.scope() == CancelScope.THIS;
        if (!single) {
            outsiders.refuse(actor, roles);
        }
        if (!single && seriesId == null) {
            throw BookingCorrectionRefusedException.noSeries();
        }
        if (correction.cardId() != null) {
            bookingGridCoordination.lock();
        }
        // The account comes first, as in its closure, which then clears what was written here.
        boolean closed = found.getBookedBy() == null || accounts.lockClosedFlag(found.getBookedBy()).orElse(true);
        if (single) {
            bookings.lockById(bookingId);
        } else {
            series.findForUpdateById(seriesId);
            bookings.lockBySeriesId(seriesId);
        }
        entityManager.clear();
        Booking booking = managed(bookingId, actor, roles);
        requireOpen(booking, closed || booking.getBookedBy() == null);
        List<Booking> chosen = single ? List.of(booking) : coming(seriesId, booking, correction.scope());
        if (chosen.isEmpty()) {
            throw BookingCorrectionRefusedException.nothingAhead();
        }
        chosen.forEach(occurrence -> accessControl.requireManagementAccess(occurrence, actor, roles));
        boolean decidesFees = !correction.guestNames().isEmpty() || single && correction.cardId() != null;
        if (decidesFees && hasStarted(booking)
                && !(mayActForTheClub && accessControl.managesForTheClub(booking, roles))) {
            throw BookingCorrectionRefusedException.started();
        }

        Set<String> changed = new TreeSet<>();
        List<UUID> recarded = correction.cardId() == null ? List.of()
                : cardChange.apply(chosen, correction.cardId(), actor, roles);
        Set<UUID> touched = new LinkedHashSet<>(recarded);
        if (!recarded.isEmpty()) {
            changed.add("card");
        }
        if (!correction.guestNames().isEmpty() && renameGuests(bookingId, correction.guestNames())) {
            touched.add(bookingId);
            changed.add("guestNames");
        }
        List<UUID> reworded = chosen.stream().filter(occurrence -> reword(occurrence, correction.note()))
                .map(Booking::getId).toList();
        if (!reworded.isEmpty()) {
            touched.addAll(reworded);
            changed.add("note");
        }
        if (correction.scope() == CancelScope.WHOLE_SERIES) {
            correctRule(series.findById(seriesId).orElseThrow(), correction, changed);
        }
        if (changed.isEmpty()) {
            return;
        }
        events.publishEvent(single
                ? new BookingCorrected(bookingId, actor, List.copyOf(changed))
                : new SeriesCorrected(seriesId, List.copyOf(touched), recarded, actor, List.copyOf(changed)));
    }

    private static void correctRule(BookingSeries whole, BookingCorrection correction, Set<String> changed) {
        if (correction.note() != null && whole.reword(stored(correction.note()))) {
            changed.add("note");
        }
        if (correction.cardId() != null && whole.changeCard(correction.cardId())) {
            changed.add("card");
        }
    }

    private static void requireOpen(Booking booking, boolean closed) {
        if (closed) {
            throw BookingCorrectionRefusedException.pseudonymised();
        }
        if (booking.getStatus() != BookingStatus.CONFIRMED) {
            throw BookingCorrectionRefusedException.notConfirmed();
        }
    }

    private boolean renameGuests(UUID bookingId, Map<UUID, String> names) {
        List<BookingParticipant> participants = withParticipants(bookingId).getParticipants();
        boolean renamed = false;
        for (Map.Entry<UUID, String> name : names.entrySet()) {
            BookingParticipant guest = participants.stream()
                    .filter(participant -> participant.getId().equals(name.getKey())
                            && participant.getKind() == ParticipantKind.GUEST)
                    .findFirst().orElseThrow(BookingCorrectionRefusedException::guestUnknown);
            renamed |= guest.renameGuest(name.getValue().strip());
        }
        return renamed;
    }

    private List<Booking> coming(UUID seriesId, Booking from, CancelScope scope) {
        Instant now = clock.instant();
        return bookings.findConfirmedBySeriesOrderedByStart(seriesId).stream()
                .filter(occurrence -> startOf(occurrence).isAfter(now))
                .filter(occurrence -> scope == CancelScope.WHOLE_SERIES
                        || !startOf(occurrence).isBefore(startOf(from)))
                .toList();
    }

    private static boolean reword(Booking booking, String note) {
        return note != null && booking.reword(stored(note));
    }

    private static String stored(String note) {
        return note.isBlank() ? null : note.strip();
    }

    private static void requireValid(BookingCorrection correction) {
        if (correction.note() != null && Characters.countOf(correction.note()) > NOTE_LENGTH) {
            throw new IllegalStateException("A booking note holds at most " + NOTE_LENGTH + " characters");
        }
        if (correction.guestNames().values().stream().anyMatch(String::isBlank)) {
            throw new ParticipantsInvalidException("booking.participants.invalid", Map.of());
        }
    }

    private Booking managed(UUID bookingId, UUID actor, Set<Role> roles) {
        Booking booking = bookings.findWithAllocationsById(bookingId)
                .orElseThrow(() -> new BookingNotFoundException("No booking with id " + bookingId));
        accessControl.requireManagementAccess(booking, actor, roles);
        return booking;
    }

    private Booking withParticipants(UUID bookingId) {
        return bookings.findWithParticipantsById(bookingId)
                .orElseThrow(() -> new BookingNotFoundException("No booking with id " + bookingId));
    }

    private boolean hasStarted(Booking booking) {
        return !startOf(booking).isAfter(clock.instant());
    }

    private static Instant startOf(Booking booking) {
        return booking.getAllocations().stream().map(CourtAllocation::getStartsAt).min(Instant::compareTo)
                .orElseThrow(() -> new IllegalStateException("A booking must occupy a court"));
    }

    public record Guest(UUID participantId, String name) {
    }

    public record CorrectableBooking(UUID bookingId, UUID seriesId, String note, List<Guest> guests,
                                     boolean guestNamesOpen, UUID cardId, String cardLabel, boolean cardOpen) {

        public CorrectableBooking {
            guests = List.copyOf(guests);
        }
    }
}
