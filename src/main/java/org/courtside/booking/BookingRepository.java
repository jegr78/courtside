package org.courtside.booking;

import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.data.domain.Pageable;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.Set;
import org.courtside.identity.Role;

public interface BookingRepository extends JpaRepository<Booking, UUID> {

    @EntityGraph(attributePaths = "allocations")
    Optional<Booking> findWithAllocationsById(UUID id);

    @Query(value = "SELECT id FROM booking WHERE id = :id FOR UPDATE", nativeQuery = true)
    Optional<UUID> lockById(@Param("id") UUID id);

    // Ordered by id, as the reminder sweep is, so the two writers that hold several booking rows
    // without a lock in common acquire them the same way round.
    @Query(value = "SELECT id FROM booking WHERE series_id = :seriesId ORDER BY id FOR UPDATE",
            nativeQuery = true)
    List<UUID> lockBySeriesId(@Param("seriesId") UUID seriesId);

    @EntityGraph(attributePaths = "participants")
    Optional<Booking> findWithParticipantsById(UUID id);

    // A booking made when it already stood inside its own lead time was announced by its
    // confirmation, so a reminder minutes later would only repeat it.
    @Query(value = """
            SELECT DISTINCT b.id FROM booking b
            JOIN court_allocation a ON a.booking_id = b.id
            WHERE b.status = 'CONFIRMED'
              AND b.reminded_at IS NULL
              AND a.status = 'CONFIRMED'
              AND a.starts_at >= :now
              AND a.starts_at <= cast(:now AS timestamptz) + make_interval(hours => :leadHours)
              AND b.created_at + make_interval(hours => :leadHours) <= a.starts_at
            ORDER BY b.id
            """, nativeQuery = true)
    List<UUID> findDueForReminder(@Param("now") Instant now, @Param("leadHours") int leadHours);

    @Query(value = """
            SELECT DISTINCT b.id FROM booking b
            JOIN court_allocation a ON a.booking_id = b.id
            JOIN booking_card c ON c.id = b.card_id
            WHERE b.status = 'CONFIRMED'
              AND a.status = 'CONFIRMED'
              AND c.grants_access
              AND a.court_id IN (:courtIds)
              AND a.starts_at < :before
              AND a.ends_at > :endsAfter
              AND b.id > :after
            ORDER BY b.id
            LIMIT :limit
            """, nativeQuery = true)
    List<UUID> findGrantingAccessOnCourtsStartingBefore(@Param("courtIds") Collection<UUID> courtIds,
                                                       @Param("before") Instant before,
                                                       @Param("endsAfter") Instant endsAfter,
                                                       @Param("after") UUID after, @Param("limit") int limit);

    // A series occurrence learns its codes from its reminder, so until that went out nobody holds one to replace.
    @Query(value = """
            SELECT DISTINCT b.id FROM booking b
            JOIN court_allocation a ON a.booking_id = b.id
            JOIN booking_card c ON c.id = b.card_id
            WHERE b.status = 'CONFIRMED'
              AND (b.series_id IS NULL OR b.reminded_at IS NOT NULL)
              AND a.status = 'CONFIRMED'
              AND c.grants_access
              AND a.court_id IN (:courtIds)
              AND a.ends_at > :endedBefore
              AND b.id > :after
            ORDER BY b.id
            LIMIT :limit
            """, nativeQuery = true)
    List<UUID> findGrantingAccessOnCourtsEndingAfter(@Param("courtIds") Collection<UUID> courtIds,
                                                     @Param("endedBefore") Instant endedBefore,
                                                     @Param("after") UUID after, @Param("limit") int limit);

    @Query(value = """
            SELECT EXISTS (SELECT 1 FROM booking b
            JOIN court_allocation a ON a.booking_id = b.id
            JOIN booking_card c ON c.id = b.card_id
            WHERE b.booked_by = :accountId
              AND b.status = 'CONFIRMED'
              AND a.status = 'CONFIRMED'
              AND c.grants_access
              AND a.ends_at > :endedBefore)
            """, nativeQuery = true)
    boolean existsOpeningDoorsBookedBy(@Param("accountId") UUID accountId, @Param("endedBefore") Instant endedBefore);

    @Query(value = """
            SELECT DISTINCT b.booked_by FROM booking b
            JOIN court_allocation a ON a.booking_id = b.id
            JOIN booking_card c ON c.id = b.card_id
            WHERE b.status = 'CONFIRMED'
              AND a.status = 'CONFIRMED'
              AND c.grants_access
              AND a.ends_at > :endedBefore
              AND b.booked_by > :after
            ORDER BY b.booked_by
            LIMIT :limit
            """, nativeQuery = true)
    List<UUID> findBookersOpeningDoorsAfter(@Param("endedBefore") Instant endedBefore, @Param("after") UUID after,
                                            @Param("limit") int limit);

    @Query(value = """
            SELECT EXISTS (SELECT 1 FROM booking b
            JOIN court_allocation a ON a.booking_id = b.id
            WHERE b.booked_by = :accountId
              AND b.status <> 'CANCELLED'
              AND a.status <> 'CANCELLED'
              AND a.ends_at > :now)
            """, nativeQuery = true)
    boolean existsUpcomingBookedBy(@Param("accountId") UUID accountId, @Param("now") Instant now);

    @Query(value = """
            SELECT EXISTS (SELECT 1 FROM booking b
            JOIN court_allocation a ON a.booking_id = b.id
            WHERE b.amount_minor > 0
              AND b.status <> 'CANCELLED'
              AND a.status <> 'CANCELLED'
              AND a.ends_at > :now)
            """, nativeQuery = true)
    boolean existsUpcomingCharged(@Param("now") Instant now);

    @Query(value = """
            SELECT DISTINCT b.id FROM booking b
            JOIN court_allocation a ON a.booking_id = b.id
            WHERE b.status = 'CONFIRMED'
              AND (b.series_id IS NULL OR b.reminded_at IS NOT NULL)
              AND a.status = 'CONFIRMED'
              AND b.card_id = :cardId
              AND a.court_id IN (:courtIds)
              AND a.ends_at > :endedBefore
              AND b.id > :after
            ORDER BY b.id
            LIMIT :limit
            """, nativeQuery = true)
    List<UUID> findOfCardOnCourtsEndingAfter(@Param("cardId") UUID cardId,
                                             @Param("courtIds") Collection<UUID> courtIds,
                                             @Param("endedBefore") Instant endedBefore,
                                             @Param("after") UUID after, @Param("limit") int limit);

    // The claim is the guard: whoever changes the row from null is the one that sends, so a second
    // sweep - or a second instance - finds nothing to do.
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
            UPDATE booking SET reminded_at = :at
            WHERE id = :id AND status = 'CONFIRMED' AND reminded_at IS NULL
            """,
            nativeQuery = true)
    int claimReminder(@Param("id") UUID id, @Param("at") Instant at);

    @Query("""
            SELECT count(b) FROM Booking b
            WHERE b.bookedBy = :bookedBy
              AND b.status <> org.courtside.booking.BookingStatus.CANCELLED
              AND EXISTS (SELECT 1 FROM CourtAllocation a
                          WHERE a.booking = b AND a.endsAt > :now)
              AND EXISTS (SELECT 1 FROM BookingCard c
                          WHERE c.id = b.cardId AND c.countsAgainstLimits = true)
            """)
    long countOpenBookings(@Param("bookedBy") UUID bookedBy, @Param("now") Instant now);

    @Query(value = "SELECT counts_against_limits FROM booking_card WHERE id = :cardId", nativeQuery = true)
    Optional<Boolean> cardCountsAgainstLimits(@Param("cardId") UUID cardId);

    @Query(value = """
            SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (span.ends_at - span.starts_at))), 0)::bigint
            FROM (SELECT min(a.starts_at) AS starts_at, max(a.ends_at) AS ends_at
                  FROM booking b
                  JOIN court_allocation a ON a.booking_id = b.id
                  JOIN booking_card c ON c.id = b.card_id
                  WHERE b.booked_by = :bookedBy
                    AND c.counts_against_limits
                  GROUP BY b.id
                  -- a booking its holder cancels once it has started was played or forfeited
                  HAVING b.status <> 'CANCELLED'
                      OR (b.cancelled_by = b.booked_by AND b.cancelled_at >= min(a.starts_at))) span
            WHERE span.starts_at >= :from AND span.starts_at < :until
            """,
            nativeQuery = true)
    long secondsBookedStartingBetween(@Param("bookedBy") UUID bookedBy, @Param("from") Instant from,
                                     @Param("until") Instant until);

    @Query(value = """
            SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (span.ends_at - span.starts_at))), 0)::bigint
            FROM (SELECT min(a.starts_at) AS starts_at, max(a.ends_at) AS ends_at
                  FROM booking b
                  JOIN court_allocation a ON a.booking_id = b.id
                  JOIN booking_card c ON c.id = b.card_id
                  WHERE b.booked_by = :bookedBy
                    AND c.counts_against_limits
                    AND b.id NOT IN (:excluded)
                  GROUP BY b.id
                  HAVING b.status <> 'CANCELLED'
                      OR (b.cancelled_by = b.booked_by AND b.cancelled_at >= min(a.starts_at))) span
            WHERE span.starts_at >= :from AND span.starts_at < :until
            """,
            nativeQuery = true)
    long secondsBookedStartingBetweenExcluding(@Param("bookedBy") UUID bookedBy, @Param("from") Instant from,
                                              @Param("until") Instant until,
                                              @Param("excluded") Collection<UUID> excluded);

    @Query("""
            SELECT p.booking.id, count(p) FROM BookingParticipant p
            WHERE p.booking.id IN :bookingIds
            GROUP BY p.booking.id
            """)
    List<Object[]> countParticipantsByBooking(@Param("bookingIds") Collection<UUID> bookingIds);

    @Query("""
            SELECT p.booking.id, p.personId FROM BookingParticipant p
            WHERE p.booking.id IN :bookingIds
              AND p.personId IS NOT NULL
            ORDER BY p.booking.id, p.position
            """)
    List<Object[]> findMemberParticipantIdsByBooking(@Param("bookingIds") Collection<UUID> bookingIds);

    @Query("""
            SELECT count(distinct p) FROM BookingParticipant p
            JOIN p.booking b
            JOIN b.allocations a
            WHERE p.cardId = :cardId
              AND b.status <> org.courtside.booking.BookingStatus.CANCELLED
              AND a.status <> org.courtside.booking.BookingStatus.CANCELLED
              AND a.startsAt < :endsAt
              AND a.endsAt > :startsAt
            """)
    long countCardUsageOverlapping(@Param("cardId") UUID cardId,
                                   @Param("startsAt") Instant startsAt,
                                   @Param("endsAt") Instant endsAt);

    @Query("""
            SELECT count(distinct p) FROM BookingParticipant p
            JOIN p.booking b
            JOIN b.allocations a
            WHERE p.cardId = :cardId
              AND b.id NOT IN :excludedBookingIds
              AND b.status <> org.courtside.booking.BookingStatus.CANCELLED
              AND a.status <> org.courtside.booking.BookingStatus.CANCELLED
              AND a.startsAt < :endsAt
              AND a.endsAt > :startsAt
            """)
    long countCardUsageOverlappingExcluding(@Param("cardId") UUID cardId,
                                            @Param("startsAt") Instant startsAt,
                                            @Param("endsAt") Instant endsAt,
                                            @Param("excludedBookingIds") Collection<UUID> excludedBookingIds);

    @EntityGraph(attributePaths = "allocations")
    @Query("""
            SELECT b FROM Booking b
            WHERE b.seriesId = :seriesId
              AND b.status = org.courtside.booking.BookingStatus.CONFIRMED
            ORDER BY (SELECT min(a.startsAt) FROM CourtAllocation a WHERE a.booking = b) ASC
            """)
    List<Booking> findConfirmedBySeriesOrderedByStart(@Param("seriesId") UUID seriesId);

    @Query("""
            SELECT b.id FROM Booking b
            WHERE b.bookedBy = :bookedBy
              AND b.status IN :statuses
              AND (SELECT max(a.endsAt) FROM CourtAllocation a WHERE a.booking = b) >= :now
              AND (:cursor IS NULL
                OR ((SELECT min(a.startsAt) FROM CourtAllocation a WHERE a.booking = b), b.id)
                    > ((SELECT min(ca.startsAt) FROM CourtAllocation ca
                        WHERE ca.booking.id = :cursor
                          AND ca.booking.bookedBy = :bookedBy), :cursor))
            ORDER BY (SELECT min(a.startsAt) FROM CourtAllocation a WHERE a.booking = b) ASC,
                     b.id ASC
            """)
    List<UUID> findUpcomingPersonalBookingIds(@Param("bookedBy") UUID bookedBy,
                                              @Param("statuses") Collection<BookingStatus> statuses,
                                              @Param("now") Instant now,
                                              @Param("cursor") UUID cursor,
                                              Pageable pageable);

    @Query("""
            SELECT b.id FROM Booking b
            WHERE b.bookedBy = :bookedBy
              AND (SELECT max(a.endsAt) FROM CourtAllocation a WHERE a.booking = b) < :now
              AND (:cursor IS NULL
                OR ((SELECT min(a.startsAt) FROM CourtAllocation a WHERE a.booking = b), b.id)
                    < ((SELECT min(ca.startsAt) FROM CourtAllocation ca
                        WHERE ca.booking.id = :cursor
                          AND ca.booking.bookedBy = :bookedBy), :cursor))
            ORDER BY (SELECT min(a.startsAt) FROM CourtAllocation a WHERE a.booking = b) DESC,
                     b.id DESC
            """)
    List<UUID> findPersonalBookingHistoryIds(@Param("bookedBy") UUID bookedBy,
                                             @Param("now") Instant now,
                                             @Param("cursor") UUID cursor,
                                             Pageable pageable);

    @Query("""
            SELECT b.id FROM Booking b
            WHERE (:administrator = true OR EXISTS (
                SELECT c.id FROM BookingCard c JOIN c.managingRoles role
                WHERE c.id = b.cardId AND role IN :roles
            ))
              AND b.status IN (org.courtside.booking.BookingStatus.CONFIRMED,
                               org.courtside.booking.BookingStatus.PENDING_PAYMENT)
              AND (SELECT max(a.endsAt) FROM CourtAllocation a WHERE a.booking = b) >= :now
              AND (:courtId IS NULL OR EXISTS (
                    SELECT selectedCourt.id FROM CourtAllocation selectedCourt
                    WHERE selectedCourt.booking = b AND selectedCourt.courtId = :courtId
              ))
              AND (:cardId IS NULL OR b.cardId = :cardId)
              AND (:cursor IS NULL
                OR ((SELECT min(a.startsAt) FROM CourtAllocation a WHERE a.booking = b), b.id)
                    > ((SELECT min(ca.startsAt) FROM CourtAllocation ca
                        WHERE ca.booking.id = :cursor
                          AND (:courtId IS NULL OR EXISTS (
                                SELECT cursorCourt.id FROM CourtAllocation cursorCourt
                                WHERE cursorCourt.booking = ca.booking
                                  AND cursorCourt.courtId = :courtId
                          ))
                          AND (:cardId IS NULL OR ca.booking.cardId = :cardId)
                          AND (:administrator = true OR EXISTS (
                            SELECT cc.id FROM BookingCard cc JOIN cc.managingRoles cursorRole
                            WHERE cc.id = ca.booking.cardId AND cursorRole IN :roles
                          ))), :cursor))
            ORDER BY (SELECT min(a.startsAt) FROM CourtAllocation a WHERE a.booking = b) ASC,
                     b.id ASC
            """)
    List<UUID> findUpcomingManagedBookingIds(@Param("roles") Set<Role> roles,
                                             @Param("administrator") boolean administrator,
                                             @Param("now") Instant now,
                                             @Param("courtId") UUID courtId,
                                             @Param("cardId") UUID cardId,
                                             @Param("cursor") UUID cursor,
                                             Pageable pageable);

    @Query("""
            SELECT b.id FROM Booking b
            WHERE (:administrator = true OR EXISTS (
                SELECT c.id FROM BookingCard c JOIN c.managingRoles role
                WHERE c.id = b.cardId AND role IN :roles
            ))
              AND (b.status = org.courtside.booking.BookingStatus.CANCELLED
                   OR (SELECT max(a.endsAt) FROM CourtAllocation a WHERE a.booking = b) < :now)
              AND (:courtId IS NULL OR EXISTS (
                    SELECT selectedCourt.id FROM CourtAllocation selectedCourt
                    WHERE selectedCourt.booking = b AND selectedCourt.courtId = :courtId
              ))
              AND (:cardId IS NULL OR b.cardId = :cardId)
              AND (:cursor IS NULL
                OR ((SELECT min(a.startsAt) FROM CourtAllocation a WHERE a.booking = b), b.id)
                    < ((SELECT min(ca.startsAt) FROM CourtAllocation ca
                        WHERE ca.booking.id = :cursor
                          AND (ca.booking.status = org.courtside.booking.BookingStatus.CANCELLED
                               OR (SELECT max(cursorEnd.endsAt) FROM CourtAllocation cursorEnd
                                   WHERE cursorEnd.booking = ca.booking) < :now)
                          AND (:courtId IS NULL OR EXISTS (
                                SELECT cursorCourt.id FROM CourtAllocation cursorCourt
                                WHERE cursorCourt.booking = ca.booking
                                  AND cursorCourt.courtId = :courtId
                          ))
                          AND (:cardId IS NULL OR ca.booking.cardId = :cardId)
                          AND (:administrator = true OR EXISTS (
                            SELECT cc.id FROM BookingCard cc JOIN cc.managingRoles cursorRole
                            WHERE cc.id = ca.booking.cardId AND cursorRole IN :roles
                          ))), :cursor))
            ORDER BY (SELECT min(a.startsAt) FROM CourtAllocation a WHERE a.booking = b) DESC,
                     b.id DESC
            """)
    List<UUID> findManagedBookingHistoryIds(@Param("roles") Set<Role> roles,
                                            @Param("administrator") boolean administrator,
                                            @Param("now") Instant now,
                                            @Param("courtId") UUID courtId,
                                            @Param("cardId") UUID cardId,
                                            @Param("cursor") UUID cursor,
                                            Pageable pageable);

    @Query("""
            SELECT b.id FROM Booking b
            WHERE EXISTS (SELECT p.id FROM BookingParticipant p
                          WHERE p.booking = b AND p.personId = :personId)
              AND (b.bookedBy IS NULL OR b.bookedBy <> :accountId)
              AND (:cursor IS NULL
                OR ((SELECT min(a.startsAt) FROM CourtAllocation a WHERE a.booking = b), b.id)
                    < ((SELECT min(ca.startsAt) FROM CourtAllocation ca
                        WHERE ca.booking.id = :cursor
                          AND EXISTS (SELECT cp.id FROM BookingParticipant cp
                                      WHERE cp.booking = ca.booking AND cp.personId = :personId)
                          AND (ca.booking.bookedBy IS NULL
                               OR ca.booking.bookedBy <> :accountId)), :cursor))
            ORDER BY (SELECT min(a.startsAt) FROM CourtAllocation a WHERE a.booking = b) DESC,
                     b.id DESC
            """)
    List<UUID> findParticipationIds(@Param("personId") UUID personId,
                                    @Param("accountId") UUID accountId,
                                    @Param("cursor") UUID cursor,
                                    Pageable pageable);

    @Query("""
            SELECT b.seriesId, min(a.startsAt), max(a.startsAt), count(DISTINCT b.id),
                   count(DISTINCT CASE WHEN b.status = org.courtside.booking.BookingStatus.CANCELLED
                                       THEN b.id END),
                   count(DISTINCT CASE WHEN b.status <> org.courtside.booking.BookingStatus.CANCELLED
                                            AND a.startsAt < :now THEN b.id END)
            FROM Booking b JOIN b.allocations a
            WHERE b.seriesId IN :seriesIds
              AND (:administrator = true OR EXISTS (
                SELECT c.id FROM BookingCard c JOIN c.managingRoles role
                WHERE c.id = b.cardId AND role IN :roles
              ))
            GROUP BY b.seriesId
            """)
    List<Object[]> findManagedSeriesFacts(
            @Param("seriesIds") Collection<UUID> seriesIds,
            @Param("roles") Set<Role> roles,
            @Param("administrator") boolean administrator,
            @Param("now") Instant now);

    @EntityGraph(attributePaths = "allocations")
    List<Booking> findAllByIdIn(Collection<UUID> ids);

    @EntityGraph(attributePaths = "allocations")
    List<Booking> findByBookedByOrderByCreatedAtAscIdAsc(UUID bookedBy);

    @EntityGraph(attributePaths = "allocations")
    List<Booking> findByActedByOrderByCreatedAtAscIdAsc(UUID actedBy);

    @EntityGraph(attributePaths = "allocations")
    @Query("""
            SELECT b FROM Booking b
            WHERE EXISTS (SELECT p.id FROM BookingParticipant p
                          WHERE p.booking = b AND p.personId = :personId)
            ORDER BY b.createdAt ASC, b.id ASC
            """)
    List<Booking> findNamingParticipant(@Param("personId") UUID personId);

    boolean existsByIdAndSeriesId(UUID id, UUID seriesId);

    @Query("""
            SELECT b FROM Booking b
            WHERE b.bookedBy = :bookedBy AND b.idempotencyKey = :idempotencyKey
              AND (b.actedBy = :actedBy OR (CAST(:actedBy AS uuid) IS NULL AND b.actedBy IS NULL))
            """)
    Optional<Booking> findIdempotentRequest(@Param("bookedBy") UUID bookedBy, @Param("actedBy") UUID actedBy,
                                            @Param("idempotencyKey") String idempotencyKey);

    @Query("""
            SELECT b.paymentExpiresAt FROM Booking b
            WHERE b.bookedBy = :bookedBy AND b.status = org.courtside.booking.BookingStatus.PENDING_PAYMENT
            """)
    Optional<Instant> findPendingExpiryOf(@Param("bookedBy") UUID bookedBy);

    @Query(value = """
            SELECT id FROM booking WHERE status = 'PENDING_PAYMENT' AND created_at < :before ORDER BY id
            """, nativeQuery = true)
    List<UUID> findPendingCreatedBefore(@Param("before") Instant before);

    @Query(value = """
            SELECT id FROM booking WHERE status = 'PENDING_PAYMENT' AND payment_expires_at <= :now ORDER BY id
            """, nativeQuery = true)
    List<UUID> findPendingExpiredAt(@Param("now") Instant now);

    @Query(value = "SELECT id FROM booking WHERE id IN (:ids) AND status = 'PENDING_PAYMENT'", nativeQuery = true)
    List<UUID> findPendingAmong(@Param("ids") Collection<UUID> ids);
}
