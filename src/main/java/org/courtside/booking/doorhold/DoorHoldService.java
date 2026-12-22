package org.courtside.booking.doorhold;

import lombok.RequiredArgsConstructor;
import org.courtside.booking.Booking;
import org.courtside.booking.BookingRepository;
import org.courtside.booking.BookingParticipant;
import org.courtside.booking.BookingStatus;
import org.courtside.booking.CourtAllocation;
import org.courtside.booking.doorhold.DoorHoldRows.Hold;
import org.courtside.booking.doorhold.DoorHoldRows.Window;
import org.courtside.booking.internal.BookingAccessControl;
import org.courtside.booking.internal.BookingExtension;
import org.courtside.booking.internal.BookingExtensionRefusedException;
import org.courtside.booking.internal.BookingNotFoundException;
import org.courtside.card.BookingCard;
import org.courtside.card.CardEvent;
import org.courtside.card.CardService;
import org.courtside.config.AccessPolicy;
import org.courtside.config.BookingGridCoordination;
import org.courtside.config.BookingGridSettings;
import org.courtside.config.ClubTimeZone;
import org.courtside.facility.AccessPoint;
import org.courtside.facility.CourtClosure;
import org.courtside.facility.FacilityService;
import org.courtside.identity.Outsiders;
import org.courtside.identity.Person;
import org.courtside.identity.Role;
import org.courtside.identity.UserAccount;
import org.courtside.identity.UserAccountRepository;
import org.courtside.member.RosterEvent;
import org.courtside.shared.AccountClosed;
import org.courtside.shared.BookingCancelled;
import org.courtside.shared.BookingCorrected;
import org.courtside.shared.BookingDisplaced;
import org.courtside.shared.BookingReleased;
import org.courtside.shared.ParticipantWithdrew;
import org.courtside.shared.SeriesCancelled;
import org.courtside.shared.SeriesCorrected;
import org.courtside.shared.SeriesMoved;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Holds a booking's doors open while somebody on it is checked in: its booker, a named player or a manager. */
@Service
@RequiredArgsConstructor
@Transactional
public class DoorHoldService {

    private static final int EXTENSION_MINUTES = 30;
    private static final Duration SIGNAL_VALIDITY = Duration.ofMinutes(2);

    private final DoorHoldRows rows;
    private final BookingRepository bookings;
    private final BookingAccessControl accessControl;
    private final CardService cards;
    private final AccessPolicy accessPolicy;
    private final ApplicationEventPublisher events;
    private final Clock clock;
    private final BookingExtension extension;
    private final BookingGridCoordination bookingGridCoordination;
    private final BookingGridSettings bookingGrid;
    private final FacilityService facility;
    private final Outsiders outsiders;
    private final UserAccountRepository accounts;
    private final ClubTimeZone timeZone;

    public DoorHold start(UUID bookingId, UUID actor, Set<Role> actorRoles) {
        Booking booking = lockedBooking(bookingId);
        requireHoldAccess(booking, actor, actorRoles);
        BookingCard card = cards.requireCard(booking.getCardId());
        if (!card.isHoldsDoorsOpen() || !card.isActive()) {
            throw new DoorHoldNotOfferedException();
        }
        Window window = windowOf(booking);
        Instant now = clock.instant();
        if (booking.getStatus() != BookingStatus.CONFIRMED || now.isBefore(window.opensAt())
                || !now.isBefore(window.closesAt())) {
            throw new DoorHoldClosedException(lead().toMinutes());
        }
        if (courtClosed(booking)) {
            throw new DoorHoldCourtClosedException();
        }
        Optional<Hold> running = rows.unendedSince(window);
        if (running.isPresent()) {
            if (running.get().heldBy() != null && running.get().heldBy().equals(actor)) {
                return toDoorHold(window, running, actor, extensible(actor, actorRoles));
            }
            throw new DoorHoldAlreadyRunningException();
        }
        UUID holdId = UUID.randomUUID();
        rows.start(holdId, bookingId, actor, now);
        events.publishEvent(new DoorHoldEvent.Started(bookingId, holdId));
        return toDoorHold(window, Optional.of(new Hold(holdId, bookingId, now, actor)), actor,
                extensible(actor, actorRoles));
    }

    public void end(UUID bookingId, UUID actor, Set<Role> actorRoles) {
        Booking booking = lockedBooking(bookingId);
        Optional<Hold> running = running(booking);
        boolean holder = actor != null && running.map(Hold::heldBy).filter(actor::equals).isPresent();
        if (!holder) {
            requireHoldAccess(booking, actor, actorRoles);
        }
        Hold hold = running.orElseThrow(DoorHoldNotRunningException::new);
        if (!holder && !actorRoles.contains(Role.ADMIN)) {
            throw new DoorHoldNotHolderException();
        }
        rows.end(hold.id(), actor, clock.instant());
        events.publishEvent(new DoorHoldEvent.Ended(bookingId, hold.id()));
    }

    /** Extends the booking whose doors {@code actor} holds open to {@code endsAt}, one extension step past its end. */
    public DoorHold extend(UUID bookingId, Instant endsAt, UUID actor, Set<Role> actorRoles) {
        bookingGridCoordination.lock();
        Booking booking = lockedBooking(bookingId);
        requireHoldAccess(booking, actor, actorRoles);
        if (!cards.requireCard(booking.getCardId()).isHoldsDoorsOpen()) {
            throw new DoorHoldNotOfferedException();
        }
        Hold hold = running(booking).orElseThrow(DoorHoldNotRunningException::new);
        if (!actor.equals(hold.heldBy())) {
            throw new DoorHoldNotHolderException();
        }
        Instant currentEnd = windowOf(booking).closesAt();
        if (!endsAt.equals(currentEnd)) {
            if (!endsAt.equals(currentEnd.plus(extensionStep()))) {
                throw BookingExtensionRefusedException.stale(currentEnd);
            }
            extension.extend(bookingId, endsAt, actor, actorRoles);
        }
        return toDoorHold(windowOf(lockedBooking(bookingId)), Optional.of(hold), actor, extensible(actor, actorRoles));
    }

    @EventListener
    public void on(BookingCancelled cancelled) {
        endAll(List.of(cancelled.bookingId()), cancelled.cancelledByAccountId());
    }

    @EventListener
    public void on(BookingReleased released) {
        endAll(List.of(released.bookingId()), null);
    }

    // A displaced booking may stay confirmed, but the court or card it held is out of service.
    @EventListener
    public void on(BookingDisplaced displaced) {
        endAll(List.of(displaced.bookingId()), null);
    }

    @EventListener
    public void on(AccountClosed closed) {
        endHeldBy(closed.accountId());
    }

    @EventListener
    public void on(RosterEvent.AccountAvailabilityChanged changed) {
        if (!changed.enabled()) {
            endHeldBy(changed.accountId());
        }
    }

    // Ending the rows keeps a card switched back on from reopening doors nobody checked in to.
    @EventListener
    public void on(CardEvent.BookingCardAvailabilityChanged changed) {
        if (!changed.active()) {
            endOnCard(changed.cardId());
        }
    }

    @EventListener
    public void on(CardEvent.BookingCardChanged changed) {
        if (!changed.holdsDoorsOpen()) {
            endOnCard(changed.cardId());
        }
    }

    @EventListener
    public void on(ParticipantWithdrew withdrew) {
        Booking booking = lockedBooking(withdrew.bookingId());
        running(booking).filter(hold -> hold.heldBy() != null && accounts.findById(hold.heldBy())
                        .map(UserAccount::getPerson).map(Person::getId).filter(withdrew.personId()::equals).isPresent())
                .ifPresent(hold -> {
                    rows.end(hold.id(), hold.heldBy(), clock.instant());
                    events.publishEvent(new DoorHoldEvent.Ended(booking.getId(), hold.id()));
                });
    }

    @EventListener
    public void on(SeriesCancelled cancelled) {
        endAll(cancelled.bookingIds(), cancelled.cancelledByAccountId());
    }

    // A moved booking may keep a window the old hold began in, on doors that are no longer its own.
    @EventListener
    public void on(SeriesMoved moved) {
        endAll(moved.bookingIds(), moved.movedByAccountId());
    }

    @EventListener
    public void on(BookingCorrected corrected) {
        endWhereNoLongerOffered(List.of(corrected.bookingId()), corrected.correctedByAccountId());
    }

    @EventListener
    public void on(SeriesCorrected corrected) {
        endWhereNoLongerOffered(corrected.bookingIds(), corrected.correctedByAccountId());
    }

    private void endWhereNoLongerOffered(List<UUID> bookingIds, UUID endedBy) {
        endAll(bookings.findAllById(bookingIds).stream()
                .filter(booking -> !cards.requireCard(booking.getCardId()).isHoldsDoorsOpen())
                .map(Booking::getId).toList(), endedBy);
    }

    private void endAll(List<UUID> bookingIds, UUID endedBy) {
        announceEnded(rows.endAll(bookingIds, endedBy, clock.instant()));
    }

    private void endHeldBy(UUID accountId) {
        announceEnded(rows.endHeldBy(accountId, clock.instant()));
    }

    private void endOnCard(UUID cardId) {
        announceEnded(rows.endOnCard(cardId, clock.instant()));
    }

    private void announceEnded(List<Hold> ended) {
        ended.forEach(hold -> events.publishEvent(new DoorHoldEvent.Ended(hold.bookingId(), hold.id())));
    }

    /** The door hold state of each booking whose card offers one and {@code viewer} may hold, as they see it. */
    @Transactional(readOnly = true)
    public Map<UUID, DoorHold> doorHoldsOf(Collection<Booking> candidates, UUID viewer) {
        Set<UUID> holdingCards = cards.activeCards().stream().filter(BookingCard::isHoldsDoorsOpen)
                .map(BookingCard::getId).collect(Collectors.toSet());
        boolean outsider = outsiders.isOutsiderAccount(viewer);
        Instant now = clock.instant();
        Map<UUID, Window> windows = candidates.stream()
                .filter(booking -> !outsider || viewer.equals(booking.getBookedBy()))
                .filter(booking -> !booking.getAllocations().isEmpty())
                .filter(booking -> holdingCards.contains(booking.getCardId()))
                .filter(booking -> !(windowOf(booking).isOpenAt(now) && courtClosed(booking)))
                .collect(Collectors.toMap(Booking::getId, this::windowOf));
        Set<UUID> confirmed = candidates.stream().filter(booking -> booking.getStatus() == BookingStatus.CONFIRMED)
                .map(Booking::getId).collect(Collectors.toSet());
        Map<UUID, Hold> held = rows.unendedSince(windows.values()).stream()
                .filter(hold -> confirmed.contains(hold.bookingId()))
                .filter(hold -> now.isBefore(windows.get(hold.bookingId()).closesAt()))
                .filter(this::heldByAnEnabledAccount)
                .collect(Collectors.toMap(Hold::bookingId, Function.identity()));
        return windows.values().stream().collect(Collectors.toMap(Window::bookingId,
                window -> toDoorHold(window, Optional.ofNullable(held.get(window.bookingId())), viewer, !outsider)));
    }

    /** Every active access point and whether a running hold keeps it open, valid until {@code expiresAt}. */
    @Transactional(readOnly = true)
    public DoorSignals doorSignals() {
        Instant now = clock.instant();
        List<UUID> candidates = rows.unendedOnBookingsEndingAfter(now);
        List<Booking> held = candidates.isEmpty() ? List.of() : bookings.findAllByIdIn(candidates);
        Map<UUID, DoorHold> holds = doorHoldsOf(held, null);
        Set<UUID> heldCourts = held.stream()
                .filter(booking -> Optional.ofNullable(holds.get(booking.getId())).map(DoorHold::heldSince).isPresent())
                .flatMap(booking -> booking.getAllocations().stream().map(CourtAllocation::getCourtId))
                .collect(Collectors.toSet());
        List<DoorSignal> doors = facility.allAccessPoints().stream()
                .filter(AccessPoint::isActive)
                .sorted(Comparator.comparing(AccessPoint::getId))
                .map(accessPoint -> new DoorSignal(accessPoint.getId(),
                        accessPoint.isOpenToMembers() ? !heldCourts.isEmpty() : heldCourts.stream().anyMatch(accessPoint::serves)))
                .toList();
        return new DoorSignals(doors, now.plus(SIGNAL_VALIDITY));
    }

    public record DoorSignal(UUID accessPointId, boolean open) {
    }

    public record DoorSignals(List<DoorSignal> doors, Instant expiresAt) {
    }

    private boolean courtClosed(Booking booking) {
        List<CourtClosure> closures = facility.courtClosures();
        return booking.getAllocations().stream().anyMatch(allocation ->
                facility.findCourt(allocation.getCourtId()).map(court -> !court.isActive()).orElse(true)
                        || closures.stream().anyMatch(closure -> closure.courtId().equals(allocation.getCourtId())
                                && closure.covers(allocation.getStartsAt().atZone(timeZone.zoneId()).toLocalDate())));
    }

    private boolean heldByAnEnabledAccount(Hold hold) {
        return hold.heldBy() != null && accounts.findById(hold.heldBy()).map(UserAccount::isEnabled).orElse(false);
    }

    private Optional<Hold> running(Booking booking) {
        Window window = windowOf(booking);
        if (booking.getStatus() != BookingStatus.CONFIRMED || !clock.instant().isBefore(window.closesAt())) {
            return Optional.empty();
        }
        return rows.unendedSince(window);
    }

    private Booking lockedBooking(UUID bookingId) {
        bookings.lockById(bookingId)
                .orElseThrow(() -> new BookingNotFoundException("No booking with id " + bookingId));
        return bookings.findWithAllocationsById(bookingId)
                .orElseThrow(() -> new BookingNotFoundException("No booking with id " + bookingId));
    }

    private Window windowOf(Booking booking) {
        Instant startsAt = booking.getAllocations().stream().map(CourtAllocation::getStartsAt)
                .min(Comparator.naturalOrder())
                .orElseThrow(() -> new IllegalStateException("A booking without allocations has no door window"));
        Instant endsAt = booking.getAllocations().stream().map(CourtAllocation::getEndsAt)
                .max(Comparator.naturalOrder()).orElseThrow();
        return new Window(booking.getId(), startsAt.minus(lead()), endsAt);
    }

    private Duration lead() {
        return accessPolicy.accessLead().toDuration();
    }

    private DoorHold toDoorHold(Window window, Optional<Hold> hold, UUID viewer, boolean extensible) {
        boolean heldByMe = hold.map(Hold::heldBy).filter(heldBy -> heldBy.equals(viewer)).isPresent();
        return new DoorHold(window.opensAt(), window.closesAt(), hold.map(Hold::heldAt).orElse(null), heldByMe,
                heldByMe && extensible ? window.closesAt().plus(extensionStep()) : null);
    }

    // An outsider may hold the doors of their own booking open, but every extension refuses them.
    private boolean extensible(UUID actor, Set<Role> actorRoles) {
        return !outsiders.isOutsider(actor, actorRoles);
    }

    // A guest holds the doors of their own booking only, whatever role they also carry.
    private void requireHoldAccess(Booking booking, UUID actor, Set<Role> actorRoles) {
        if (actor == null || actorRoles == null) {
            throw new IllegalStateException("Holding doors open requires an authenticated actor");
        }
        boolean outsider = outsiders.isOutsider(actor, actorRoles);
        Optional<UUID> person = outsider ? Optional.empty()
                : accounts.findById(actor).map(UserAccount::getPerson).map(Person::getId);
        boolean namedPlayer = person.isPresent()
                && booking.getParticipants().stream().map(BookingParticipant::getPersonId).anyMatch(person.get()::equals);
        if (namedPlayer) {
            return;
        }
        accessControl.requireManagementAccess(booking, actor, actorRoles);
        if (outsider && !actor.equals(booking.getBookedBy())) {
            outsiders.refuse(actor, actorRoles);
        }
    }

    // The smallest whole number of booking slots that reaches half an hour, so the grid rule accepts it.
    private Duration extensionStep() {
        int slot = bookingGrid.slotDuration().minutes();
        return Duration.ofMinutes((long) Math.ceilDiv(EXTENSION_MINUTES, slot) * slot);
    }

    public record DoorHold(Instant opensAt, Instant closesAt, Instant heldSince, boolean heldByMe,
                           Instant extensionEndsAt) {
    }
}
