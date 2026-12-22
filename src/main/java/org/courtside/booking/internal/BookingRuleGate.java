package org.courtside.booking.internal;

import org.courtside.booking.Booking;
import org.courtside.booking.BookingRuleCheck;
import org.courtside.booking.BookingRulesViolatedException;
import org.courtside.booking.CourtAllocation;
import org.courtside.booking.BookingStatus;
import org.courtside.identity.Role;
import org.courtside.identity.UserAccountRepository;
import org.courtside.config.ClubTimeZone;
import org.courtside.member.MemberService;
import org.courtside.rules.BookingDurationLimit;
import org.courtside.rules.BookingHoursLimit;
import org.courtside.rules.BookingWindow;
import org.courtside.rules.CancellationDeadline;
import org.courtside.rules.RuleContext;
import org.courtside.rules.CourtBookingPermission;
import org.courtside.rules.RuleEngine;
import org.courtside.rules.RuleViolation;
import org.courtside.rules.WeeklyHoursLimit;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;

@Component
@RequiredArgsConstructor
public class BookingRuleGate {

    private final RuleEngine ruleEngine;
    private final CourtBookingPermission bookingPermission;
    private final BookingDurationLimit durationLimit;
    private final BookingHoursLimit hoursLimit;
    private final WeeklyHoursLimit weeklyHoursLimit;
    private final CancellationDeadline cancellationDeadline;
    private final MemberService members;
    private final UserAccountRepository accounts;
    private final ClubTimeZone clubTimeZone;

    public List<RuleViolation> violationsFor(BookingRuleCheck check) {
        RuleContext context = contextOf(check);
        return restrictionsApplyTo(check)
                ? ruleEngine.evaluate(context)
                : ruleEngine.evaluateNonOverridable(context);
    }

    public List<List<RuleViolation>> violationsFor(List<BookingRuleCheck> checks) {
        if (checks.isEmpty()) {
            return List.of();
        }
        boolean restrictionsApply = restrictionsApplyTo(checks.getFirst());
        if (checks.stream().anyMatch(check -> restrictionsApplyTo(check) != restrictionsApply)) {
            throw new IllegalStateException("A rule evaluation batch must use one restriction mode");
        }
        Map<UUID, Function<LocalDate, Optional<UUID>>> membershipTypes = new HashMap<>();
        List<RuleContext> contexts = checks.stream()
                .map(check -> contextOf(check, membershipTypes))
                .toList();
        return restrictionsApply
                ? ruleEngine.evaluate(contexts)
                : ruleEngine.evaluateNonOverridable(contexts);
    }

    // A move is measured against the person who holds the booking, with the caller's roles deciding
    // the override: an administrator moving somebody's court is doing their job, the holder is not.
    public List<List<RuleViolation>> moveViolationsFor(List<BookingRuleCheck> checks) {
        if (checks.isEmpty()) {
            return List.of();
        }
        Map<UUID, Function<LocalDate, Optional<UUID>>> membershipTypes = new HashMap<>();
        List<RuleContext> contexts = checks.stream()
                .map(check -> contextOf(check, membershipTypes))
                .toList();
        return restrictionsApplyTo(checks.getFirst())
                ? ruleEngine.evaluateForAMove(contexts)
                : ruleEngine.evaluateNonOverridable(contexts);
    }

    public void requireExtensionAllowed(BookingRuleCheck check) {
        requireEmpty(startedViolationsFor(check));
    }

    /** What the rules say about a booking whose start has passed already. */
    public List<RuleViolation> startedViolationsFor(BookingRuleCheck check) {
        return ruleEngine.evaluateForAnExtension(contextOf(check), restrictionsApplyTo(check));
    }

    public UUID personBehind(UUID accountId) {
        if (accountId == null) {
            return null;
        }
        return accounts.findById(accountId)
                .map(account -> account.getPerson().getId())
                .orElse(null);
    }

    public List<RuleViolation> bookingEligibilityFor(UUID personId, Set<Role> roles) {
        if (roles.contains(Role.ADMIN)) {
            return List.of();
        }
        return bookingPermission.violationsFor(membershipTypeOf(personId));
    }

    // An ADMIN overrides the bound, so reporting one to them would be a length the server accepts
    // past anyway.
    public Integer maxBookingMinutesFor(UUID personId, Set<Role> roles) {
        if (roles.contains(Role.ADMIN)) {
            return null;
        }
        return durationLimit.maxMinutesFor(membershipTypeOf(personId)).orElse(null);
    }

    public Integer minBookingMinutesFor(UUID personId, Set<Role> roles) {
        if (roles.contains(Role.ADMIN)) {
            return null;
        }
        return durationLimit.minMinutesFor(membershipTypeOf(personId)).orElse(null);
    }

    public Integer maxWeeklyBookedHoursFor(UUID personId, Set<Role> roles) {
        if (roles.contains(Role.ADMIN)) {
            return null;
        }
        return weeklyHoursLimit.maxHoursFor(membershipTypeOf(personId)).orElse(null);
    }

    public Optional<BookingWindow> bookingWindowFor(UUID personId, Set<Role> roles) {
        if (roles.contains(Role.ADMIN)) {
            return Optional.empty();
        }
        return hoursLimit.windowFor(membershipTypeOf(personId));
    }

    public void requireNoViolations(BookingRuleCheck check) {
        requireEmpty(violationsFor(check));
    }

    public void requireCancellationAllowed(Booking booking, Set<Role> roles, Instant cancelledAt) {
        if (roles.contains(Role.ADMIN) || booking.getStatus() == BookingStatus.CANCELLED) {
            return;
        }
        Instant startsAt = booking.getAllocations().stream()
                .map(CourtAllocation::getStartsAt)
                .min(Instant::compareTo)
                .orElseThrow(() -> new IllegalStateException("A confirmed booking must occupy a court"));
        cancellationDeadline.violationFor(
                        membershipTypeOn(personBehind(booking.getBookedBy()), startsAt), startsAt, cancelledAt)
                .ifPresent(violation -> requireEmpty(List.of(violation)));
    }

    // An ADMIN overrides every restriction; only opening hours and the slot grid bind them too.
    private boolean restrictionsApplyTo(BookingRuleCheck check) {
        return !check.callerRoles().contains(Role.ADMIN);
    }

    private UUID membershipTypeOf(UUID personId) {
        return personId == null ? null : members.membershipTypeIdOf(personId).orElse(null);
    }

    private UUID membershipTypeOn(UUID personId, Instant startsAt) {
        return personId == null ? null : members.membershipTypeIdFor(personId, dayOf(startsAt)).orElse(null);
    }

    private LocalDate dayOf(Instant instant) {
        return LocalDate.ofInstant(instant, clubTimeZone.zoneId());
    }

    private RuleContext contextOf(BookingRuleCheck check) {
        return new RuleContext(check.courtIds().getFirst(), check.cardId(), check.slot(),
                check.bookedBy(), membershipTypeOn(check.bookedByPersonId(), check.slot().start()),
                check.movedBookingIds(), check.courtIds());
    }

    private RuleContext contextOf(BookingRuleCheck check,
                                  Map<UUID, Function<LocalDate, Optional<UUID>>> membershipTypes) {
        UUID membershipTypeId = check.bookedByPersonId() == null
                ? null
                : membershipTypes.computeIfAbsent(check.bookedByPersonId(), members::membershipTypesOf)
                        .apply(dayOf(check.slot().start())).orElse(null);
        return new RuleContext(check.courtIds().getFirst(), check.cardId(), check.slot(),
                check.bookedBy(), membershipTypeId, check.movedBookingIds(), check.courtIds());
    }

    private static void requireEmpty(List<RuleViolation> violations) {
        if (!violations.isEmpty()) {
            throw new BookingRulesViolatedException(violations);
        }
    }
}
