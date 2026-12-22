package org.courtside.facility.testfixture;

import lombok.RequiredArgsConstructor;
import org.courtside.facility.FacilityService;
import org.courtside.facility.OpeningPeriod;
import org.courtside.facility.internal.WeeklyOpeningHours;
import org.courtside.shared.OpeningWindow;
import org.springframework.jdbc.core.simple.JdbcClient;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@RequiredArgsConstructor
public class FacilityTestFixture {

    private final FacilityService facilityService;
    private final JdbcClient jdbc;

    public UUID createCourt(int number, String name) {
        return facilityService.createCourt(number, name).getId();
    }

    public UUID createAccessPoint(String name, List<UUID> courtIds, String staticCode) {
        return createAccessPoint(name, courtIds, staticCode, false);
    }

    public UUID createAccessPoint(String name, List<UUID> courtIds, String staticCode, boolean openToMembers) {
        return facilityService.createAccessPoint(name, courtIds, staticCode, null, openToMembers, null).getId();
    }

    public UUID createAccessPointWithLoxoneGroup(String name, String loxoneGroup) {
        return facilityService.createAccessPoint(name, List.of(), null, null, false, loxoneGroup).getId();
    }

    public void mapLoxoneGroup(UUID accessPointId, String loxoneGroup) {
        var stored = facilityService.requireAccessPoint(accessPointId);
        facilityService.changeAccessPoint(accessPointId, stored.getName(), List.copyOf(stored.getCourtIds()),
                stored.getStaticCode(), stored.getEmergencyCode(), stored.isOpenToMembers(), loxoneGroup);
    }

    public UUID createAccessPointWithEmergencyCode(String name, List<UUID> courtIds, String emergencyCode) {
        return facilityService.createAccessPoint(name, courtIds, null, emergencyCode, false, null).getId();
    }

    public void changeAccessPoint(UUID accessPointId, String name, List<UUID> courtIds, String staticCode) {
        changeAccessPoint(accessPointId, name, courtIds, staticCode, false);
    }

    public void changeAccessPoint(UUID accessPointId, String name, List<UUID> courtIds, String staticCode,
                                  boolean openToMembers) {
        facilityService.changeAccessPoint(accessPointId, name, courtIds, staticCode, null, openToMembers,
                facilityService.requireAccessPoint(accessPointId).getLoxoneGroup());
    }

    public void activateAccessPoint(UUID accessPointId) {
        facilityService.setAccessPointActive(accessPointId, true);
    }

    public void deactivateAccessPoint(UUID accessPointId) {
        facilityService.setAccessPointActive(accessPointId, false);
    }

    public UUID createInactiveCourt(int number, String name) {
        UUID courtId = createCourt(number, name);
        deactivateCourt(courtId);
        return courtId;
    }

    public void deactivateCourt(UUID courtId) {
        facilityService.setCourtActive(courtId, false);
    }

    /** Saves today's week with one changed day, as a board does; days before today keep their hours. */
    public void setOpeningHours(DayOfWeek day, OpeningWindow window) {
        saveTodaysWeekWith(new WeeklyOpeningHours(day, window.opensAt(), window.closesAt()));
    }

    public void closeOn(DayOfWeek day) {
        saveTodaysWeekWith(new WeeklyOpeningHours(day, null, null));
    }

    private void saveTodaysWeekWith(WeeklyOpeningHours changed) {
        facilityService.scheduleOpeningHours(null, facilityService.weeklyOpeningHours().stream()
                .map(stored -> stored.dayOfWeek() == changed.dayOfWeek() ? changed : stored)
                .toList());
    }

    /** Hours of the version that has governed since the beginning, for tests about past days. */
    public void openSinceTheBeginning(DayOfWeek day, OpeningWindow window) {
        jdbc.sql("""
                        INSERT INTO opening_hours (id, version_id, day_of_week, opens_at, closes_at)
                        SELECT gen_random_uuid(), id, :day, :opensAt, :closesAt
                        FROM opening_hours_version WHERE effective_from IS NULL
                        ON CONFLICT (version_id, day_of_week)
                        DO UPDATE SET opens_at = EXCLUDED.opens_at, closes_at = EXCLUDED.closes_at
                        """)
                .param("day", day.getValue()).param("opensAt", window.opensAt())
                .param("closesAt", window.closesAt()).update();
    }

    /** Schedules a week from {@code effectiveFrom}; weekdays missing from {@code open} are closed. */
    public void scheduleOpeningHours(LocalDate effectiveFrom, Map<DayOfWeek, OpeningWindow> open) {
        facilityService.scheduleOpeningHours(effectiveFrom, Arrays.stream(DayOfWeek.values())
                .map(day -> Optional.ofNullable(open.get(day))
                        .map(window -> new WeeklyOpeningHours(day, window.opensAt(), window.closesAt()))
                        .orElseGet(() -> new WeeklyOpeningHours(day, null, null)))
                .toList());
    }

    /** A season from {@code startsOn} to {@code endsOn}; weekdays missing from {@code open} are closed. */
    public UUID addSeason(LocalDate startsOn, LocalDate endsOn, Map<DayOfWeek, OpeningWindow> open) {
        return facilityService.createOpeningPeriod(OpeningPeriod.Kind.SEASON, "Season", startsOn, endsOn,
                week(open)).id();
    }

    public void changeSeason(UUID seasonId, LocalDate startsOn, LocalDate endsOn, Map<DayOfWeek, OpeningWindow> open) {
        facilityService.changeOpeningPeriod(seasonId, OpeningPeriod.Kind.SEASON, "Season", startsOn, endsOn, week(open));
    }

    /** A holiday on {@code date} open within {@code window}, or closed without one. */
    public UUID addHoliday(LocalDate date, OpeningWindow window) {
        return facilityService.createOpeningPeriod(OpeningPeriod.Kind.HOLIDAY, "Holiday", date, date,
                week(window == null ? Map.of() : Arrays.stream(DayOfWeek.values())
                        .collect(Collectors.toMap(Function.identity(), day -> window)))).id();
    }

    public UUID closeCourt(UUID courtId, LocalDate startsOn, LocalDate endsOn) {
        return facilityService.createCourtClosure(courtId, "Closure", startsOn, endsOn).id();
    }

    private static List<WeeklyOpeningHours> week(Map<DayOfWeek, OpeningWindow> open) {
        return Arrays.stream(DayOfWeek.values())
                .map(day -> Optional.ofNullable(open.get(day))
                        .map(window -> new WeeklyOpeningHours(day, window.opensAt(), window.closesAt()))
                        .orElseGet(() -> new WeeklyOpeningHours(day, null, null)))
                .toList();
    }

    public long countCourts() {
        return facilityService.allCourts().size();
    }
}
