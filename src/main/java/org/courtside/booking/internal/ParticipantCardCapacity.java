package org.courtside.booking.internal;

import org.courtside.booking.BookingParticipant;
import org.courtside.booking.BookingRepository;
import org.courtside.booking.ParticipantSpec;
import org.courtside.card.CardService;
import org.courtside.card.ParticipantCard;
import org.courtside.rules.RuleViolation;
import org.courtside.shared.TimeSlot;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

@Component
@RequiredArgsConstructor
public class ParticipantCardCapacity {

    private static final UUID NO_BOOKING = new UUID(0, 0);
    private static final String UNAVAILABLE = "booking.participants.cardUnavailable";

    private final BookingRepository bookings;
    private final CardService cards;

    public void requireAvailableForSpecs(List<ParticipantSpec> participants, TimeSlot slot) {
        requireAvailable(cardCounts(participants, ParticipantSpec::cardId, ParticipantSpec::kind),
                slot, Set.of(), List.of());
    }

    public void requireAvailableForParticipants(List<BookingParticipant> participants, TimeSlot slot,
                                                UUID bookingId, Collection<UUID> excludedBookingIds,
                                                List<Target> targets) {
        requireAvailable(cardCounts(participants, BookingParticipant::getCardId,
                BookingParticipant::getKind), slot, excludedBookingIds,
                others(bookingId, targets));
    }

    public List<RuleViolation> violationsFor(List<BookingParticipant> participants, TimeSlot slot,
                                             UUID bookingId, Collection<UUID> excludedBookingIds,
                                             List<Target> targets) {
        return violations(cardCounts(participants, BookingParticipant::getCardId,
                BookingParticipant::getKind), slot, excludedBookingIds,
                others(bookingId, targets), false);
    }

    public record Target(UUID bookingId, List<BookingParticipant> participants, TimeSlot slot) {
    }

    private void requireAvailable(Map<UUID, Long> requested, TimeSlot slot,
                                  Collection<UUID> excludedBookingIds,
                                  List<Target> others) {
        violations(requested, slot, excludedBookingIds, others, true).stream().findFirst()
                .ifPresent(violation -> {
                    throw new ParticipantsInvalidException(violation.code(), violation.params());
                });
    }

    private List<RuleViolation> violations(Map<UUID, Long> requested, TimeSlot slot,
                                           Collection<UUID> excludedBookingIds,
                                           List<Target> others, boolean lockCards) {
        List<ParticipantCard> participantCards = lockCards
                ? cards.lockParticipantCards(requested.keySet())
                : requested.keySet().stream().map(cards::requireParticipantCard).toList();
        Map<UUID, ParticipantCard> cardsById = participantCards.stream()
                .collect(Collectors.toMap(ParticipantCard::getId, Function.identity()));
        return requested.entrySet().stream()
                .map(entry -> violation(entry, cardsById.get(entry.getKey()), slot, excludedBookingIds, others))
                .flatMap(Optional::stream)
                .toList();
    }

    private Optional<RuleViolation> violation(Map.Entry<UUID, Long> entry, ParticipantCard card, TimeSlot slot,
                                              Collection<UUID> excludedBookingIds, List<Target> others) {
        if (card == null) {
            throw new IllegalStateException("Participant card disappeared after validation");
        }
        if (!card.isLimited()) {
            return Optional.empty();
        }
        if (peakOf(usesOf(card.getId(), slot, excludedBookingIds, others), slot) + entry.getValue()
                <= card.getCapacity()) {
            return Optional.empty();
        }
        return Optional.of(new RuleViolation(UNAVAILABLE,
                Map.of("cardLabel", card.getLabel(), "capacity", card.getCapacity())));
    }

    private List<Use> usesOf(UUID cardId, TimeSlot slot, Collection<UUID> excludedBookingIds, List<Target> others) {
        Stream<Use> stored = bookings.cardUsesOverlapping(cardId, slot.start(), slot.end(),
                        excludedBookingIds.isEmpty() ? List.of(NO_BOOKING) : excludedBookingIds).stream()
                .map(use -> new Use(use.getStartsAt(), use.getEndsAt(), use.getUses()));
        Stream<Use> judgedTogether = others.stream()
                .filter(other -> other.slot().overlaps(slot))
                .map(other -> new Use(other.slot().start(), other.slot().end(), other.participants().stream()
                        .filter(participant -> participant.getKind() == ParticipantKind.CARD
                                && cardId.equals(participant.getCardId())).count()));
        return Stream.concat(stored, judgedTogether).toList();
    }

    // Concurrent use only rises where a use starts, so these instants and the slot's own start suffice.
    private static long peakOf(List<Use> uses, TimeSlot slot) {
        return Stream.concat(Stream.of(slot.start()), uses.stream().map(Use::startsAt))
                .filter(instant -> !instant.isBefore(slot.start()))
                .mapToLong(instant -> uses.stream()
                        .filter(use -> !use.startsAt().isAfter(instant) && use.endsAt().isAfter(instant))
                        .mapToLong(Use::count).sum())
                .max().orElse(0);
    }

    private static List<Target> others(UUID bookingId, List<Target> targets) {
        return targets.stream().filter(target -> !target.bookingId().equals(bookingId)).toList();
    }

    private record Use(Instant startsAt, Instant endsAt, long count) {
    }

    private <T> Map<UUID, Long> cardCounts(List<T> participants, Function<T, UUID> cardId,
                                           Function<T, ParticipantKind> kind) {
        return participants.stream()
                .filter(participant -> kind.apply(participant) == ParticipantKind.CARD)
                .collect(Collectors.groupingBy(cardId, Collectors.counting()));
    }
}
