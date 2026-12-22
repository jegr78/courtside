package org.courtside.access;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * An access-control system holding one remote user per grant. An exception or a missed deadline counts as applied,
 * and every returned reason is fixed text a board may read, without a URL, a credential or a code.
 */
public interface AccessControlConnector {

    /** Upserts the grant's one remote user with window, code and complete access point list; idempotent. */
    GrantOutcome grant(GrantInstruction instruction);

    /** The same upsert as {@link #grant}, for a grant the system has already accepted. */
    default GrantOutcome reschedule(GrantInstruction instruction) {
        return grant(instruction);
    }

    /** Removes every remote user of the grant; answers {@code Accepted} for none only after a complete listing. */
    GrantOutcome revoke(GrantReference reference);

    /** Checks reachability, authentication and the right to manage users. */
    ProbeOutcome probe();

    /** A fingerprint of at most 200 characters for how these points map onto the system; read locally, never a call. */
    String mappingOf(Set<UUID> accessPointIds);

    /** Whether a board maps access points onto groups of this system at all. */
    default boolean listsGroups() {
        return false;
    }

    /** The groups a board may map an access point onto, as the last successful probe read them; read locally. */
    default List<RemoteGroup> groups() {
        return List.of();
    }

    /** The checks a board can ask for, in order, given the active access points that receive a grant per booking. */
    default List<ConnectionCheck> connectionChecks(Map<UUID, String> grantedAccessPoints) {
        return List.of(new ConnectionCheck("connector", List.of(),
                () -> CheckResult.skipped("access.check.connector.notOffered", Map.of())));
    }

    /** The grant ids of every remote user this system lists; empty when the system cannot list them. */
    default Optional<Set<UUID>> remoteGrantIds() {
        return Optional.empty();
    }
}
