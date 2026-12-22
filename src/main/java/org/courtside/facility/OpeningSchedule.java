package org.courtside.facility;

import org.courtside.shared.OpeningWindow;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.stream.Stream;

/**
 * Weekly versions by start, and what replaces them: a holiday goes before a season before a version.
 */
public record OpeningSchedule(List<OpeningWeek> weeks, List<OpeningPeriod> periods) {

    private static final Comparator<OpeningWeek> BY_START = Comparator.comparing(
            OpeningWeek::effectiveFrom, Comparator.nullsFirst(Comparator.naturalOrder()));

    public OpeningSchedule {
        weeks = weeks == null ? List.of()
                : weeks.stream().filter(Objects::nonNull).sorted(BY_START).toList();
        periods = periods == null ? List.of()
                : periods.stream().filter(Objects::nonNull).sorted(Comparator.comparing(OpeningPeriod::startsOn)).toList();
    }

    public OpeningSchedule(List<OpeningWeek> weeks) {
        this(weeks, List.of());
    }

    public Optional<OpeningWeek> weekOn(LocalDate date) {
        return weeks.reversed().stream()
                .filter(week -> week.startsOnOrBefore(date))
                .findFirst();
    }

    public Optional<OpeningWindow> windowOn(LocalDate date) {
        return Optional.ofNullable(windowsGoverning(date).get(date.getDayOfWeek()));
    }

    /** The windows of the holiday, season or weekly version that governs {@code date}. */
    public Map<DayOfWeek, OpeningWindow> windowsGoverning(LocalDate date) {
        return periodOn(date, OpeningPeriod.Kind.HOLIDAY)
                .or(() -> periodOn(date, OpeningPeriod.Kind.SEASON))
                .map(OpeningPeriod::days)
                .orElseGet(() -> weekOn(date).map(OpeningWeek::days).orElse(Map.of()));
    }

    /** The first later day on which a weekly version, a season or a holiday starts or has just ended. */
    public Optional<LocalDate> nextBoundaryAfter(LocalDate date) {
        return Stream.concat(nextChangeAfter(date).stream(),
                        periods.stream().flatMap(period -> Stream.of(period.startsOn(), period.endsOn().plusDays(1))))
                .filter(boundary -> boundary.isAfter(date))
                .min(Comparator.naturalOrder());
    }

    private Optional<OpeningPeriod> periodOn(LocalDate date, OpeningPeriod.Kind kind) {
        return periods.stream().filter(period -> period.kind() == kind && period.covers(date)).findFirst();
    }

    public Optional<LocalDate> nextChangeAfter(LocalDate date) {
        return weeks.stream()
                .map(OpeningWeek::effectiveFrom)
                .filter(start -> start != null && start.isAfter(date))
                .findFirst();
    }

    /** The version in force on {@code date} followed by every version scheduled after it. */
    public List<OpeningWeek> inForceFrom(LocalDate date) {
        Optional<OpeningWeek> current = weekOn(date);
        return weeks.stream()
                .filter(week -> current.map(week::equals).orElse(false)
                        || (week.effectiveFrom() != null && week.effectiveFrom().isAfter(date)))
                .toList();
    }
}
