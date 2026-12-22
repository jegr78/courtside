package org.courtside.booking.correction;

import lombok.RequiredArgsConstructor;
import org.courtside.booking.Booking;
import org.courtside.booking.BookingRepository;
import org.courtside.booking.CourtAllocation;
import org.courtside.booking.GuestFee;
import org.courtside.booking.internal.BookingCorrectionRefusedException;
import org.courtside.booking.BookingRuleCheck;
import org.courtside.booking.internal.BookingRuleGate;
import org.courtside.booking.BookingRulesViolatedException;
import org.courtside.booking.internal.CardEligibilityPolicy;
import org.courtside.booking.internal.ParticipantKind;
import org.courtside.booking.internal.ParticipantsInvalidException;
import org.courtside.card.BookingCard;
import org.courtside.card.CardService;
import org.courtside.config.ClubCurrency;
import org.courtside.identity.Outsiders;
import org.courtside.identity.Role;
import org.courtside.rules.RuleViolation;
import org.courtside.shared.BookingAccessCodeChanged;
import org.courtside.shared.TimeSlot;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

@Component
@RequiredArgsConstructor
class CardChange {

    private final BookingRepository bookings;
    private final CardService cards;
    private final CardEligibilityPolicy cardEligibility;
    private final BookingRuleGate ruleGate;
    private final Outsiders outsiders;
    private final ClubCurrency currency;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    boolean offeredFor(Booking booking) {
        return booking.amount().isEmpty() && !outsiders.isOutsiderAccount(booking.getBookedBy());
    }

    /** Puts every booking not yet on the card on it, all or none, and answers those it changed. */
    List<UUID> apply(List<Booking> chosen, UUID cardId, UUID actor, Set<Role> roles) {
        List<Booking> affected = chosen.stream().filter(booking -> !cardId.equals(booking.getCardId())).toList();
        if (affected.isEmpty()) {
            return List.of();
        }
        if (!affected.stream().allMatch(this::offeredFor)) {
            throw BookingCorrectionRefusedException.charged();
        }
        BookingCard card = cardEligibility.requireEligible(cardId, actor, roles);
        GuestFee guestFee = new GuestFee(card.getGuestFeeMinor(), currency.currency());
        UUID holder = affected.getFirst().getBookedBy();
        UUID holderPerson = ruleGate.personBehind(holder);
        // One after the other, so that each date already on the new card counts for the next one's limits.
        for (Booking booking : affected) {
            requirePlayersFit(booking, card);
            requireRulesAllow(booking, card, new BookingRuleCheck(
                    booking.getAllocations().stream().map(CourtAllocation::getCourtId).toList(), cardId,
                    slotOf(booking), holder, holderPerson, roles, Set.of(booking.getId())));
            boolean gainsAccess = card.isGrantsAccess() && !cards.requireCard(booking.getCardId()).isGrantsAccess();
            booking.changeCard(cardId, guestFee);
            bookings.flush();
            if (gainsAccess && handsCodesOut(booking)) {
                events.publishEvent(new BookingAccessCodeChanged(booking.getId()));
            }
        }
        return affected.stream().map(Booking::getId).toList();
    }

    // A date of a series hands its codes out with its reminder, so one still ahead of that needs no message.
    private boolean handsCodesOut(Booking booking) {
        return (booking.getSeriesId() == null || booking.getRemindedAt() != null)
                && slotOf(booking).end().isAfter(clock.instant());
    }

    // A move adds no booking to the limits, but a change to a card that counts against them does.
    private void requireRulesAllow(Booking booking, BookingCard card, BookingRuleCheck check) {
        Instant now = clock.instant();
        boolean started = !check.slot().start().isAfter(now);
        boolean addsToLimits = card.isCountsAgainstLimits()
                && !cards.requireCard(booking.getCardId()).isCountsAgainstLimits();
        // The release of unattended courts would cancel it within minutes, because nobody could check in before.
        if (started && addsToLimits && check.slot().end().isAfter(now)) {
            throw BookingCorrectionRefusedException.running();
        }
        List<RuleViolation> violations = started ? ruleGate.startedViolationsFor(check)
                : addsToLimits ? ruleGate.violationsFor(check)
                : ruleGate.moveViolationsFor(List.of(check)).getFirst();
        if (!violations.isEmpty()) {
            throw new BookingRulesViolatedException(violations);
        }
    }

    private static void requirePlayersFit(Booking booking, BookingCard card) {
        int players = booking.getParticipants().size();
        if (!card.tracksPlayers()) {
            if (players > 0) {
                throw new ParticipantsInvalidException("booking.participants.notTracked",
                        Map.of("cardLabel", card.getLabel()));
            }
            return;
        }
        if (!card.allows(players)) {
            throw new ParticipantsInvalidException("booking.participants.slotCount",
                    Map.of("cardLabel", card.getLabel(), "actual", players, "allowed", allowedAsText(card)));
        }
        if (!card.isGuestAllowed() && booking.getParticipants().stream()
                .anyMatch(participant -> participant.getKind() == ParticipantKind.GUEST)) {
            throw new ParticipantsInvalidException("booking.participants.guestNotAllowed",
                    Map.of("cardLabel", card.getLabel()));
        }
    }

    private static String allowedAsText(BookingCard card) {
        short[] counts = card.getAllowedPlayerCounts();
        return IntStream.range(0, counts.length).mapToObj(index -> String.valueOf(counts[index]))
                .collect(Collectors.joining(" / "));
    }

    private static TimeSlot slotOf(Booking booking) {
        List<CourtAllocation> allocations = booking.getAllocations();
        Instant start = allocations.stream().map(CourtAllocation::getStartsAt).min(Instant::compareTo).orElseThrow();
        Instant end = allocations.stream().map(CourtAllocation::getEndsAt).max(Instant::compareTo).orElseThrow();
        return new TimeSlot(start, end);
    }
}
