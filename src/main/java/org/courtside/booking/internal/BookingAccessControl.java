package org.courtside.booking.internal;

import lombok.RequiredArgsConstructor;
import org.courtside.booking.Booking;
import org.courtside.card.BookingCard;
import org.courtside.card.CardService;
import org.courtside.identity.Role;
import org.courtside.shared.SecurityEventLog;
import org.springframework.stereotype.Component;

import java.util.Set;
import java.util.UUID;

@Component
@RequiredArgsConstructor
public class BookingAccessControl {

    private final CardService cards;
    private final SecurityEventLog securityEvents;

    public void requireManagementAccess(Booking booking, UUID actor, Set<Role> actorRoles) {
        if (actor == null || actorRoles == null) {
            throw new IllegalStateException("Booking management requires an authenticated actor");
        }
        if (actorRoles.contains(Role.ADMIN) || actor.equals(booking.getBookedBy())) {
            return;
        }
        requireRoleManagementAccess(booking, actor, actorRoles);
    }

    /** Whether the roles reach the booking even when its booker holds them. */
    public boolean managesForTheClub(Booking booking, Set<Role> roles) {
        return roles.contains(Role.ADMIN)
                || cards.requireCard(booking.getCardId()).permitsManagement(BookingCard.managementRoles(roles));
    }

    public void requireRoleManagementAccess(Booking booking, UUID actor, Set<Role> actorRoles) {
        if (actor == null || actorRoles == null) {
            throw new IllegalStateException("Booking management requires an authenticated actor");
        }
        if (actorRoles.contains(Role.ADMIN)) {
            return;
        }
        BookingCard card = cards.requireCard(booking.getCardId());
        if (card.permitsManagement(BookingCard.managementRoles(actorRoles))) {
            return;
        }
        // The answer hides the refusal from the caller, so the log is where it stays visible.
        securityEvents.authorizationDenied(actor);
        throw new BookingNotFoundException(
                "Account %s may not manage booking %s".formatted(actor, booking.getId()));
    }
}
