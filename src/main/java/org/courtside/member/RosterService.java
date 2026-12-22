package org.courtside.member;

import lombok.RequiredArgsConstructor;
import org.courtside.config.ClubIdentity;
import org.courtside.config.ClubTimeZone;
import org.courtside.identity.AccountAddresses;
import org.courtside.identity.AccountAnonymisedException;
import org.courtside.identity.AccountCredentials;
import org.courtside.identity.AccountSessions;
import org.courtside.identity.CredentialState;
import org.courtside.identity.Person;
import org.courtside.identity.PersonRepository;
import org.courtside.identity.Role;
import org.courtside.identity.UserAccount;
import org.courtside.identity.UserAccountRepository;
import org.courtside.member.internal.AccountNotFoundException;
import org.courtside.member.internal.AdministratorLock;
import org.courtside.member.internal.LastAdministratorException;
import org.courtside.member.internal.PersonAccountExistsException;
import org.courtside.member.internal.PersonNotFoundException;
import org.courtside.member.internal.PersonText;
import org.courtside.member.internal.RosterListQuery;
import org.courtside.member.internal.OutsiderMembershipLink;
import org.courtside.member.internal.RosterCursorUnknownException;
import org.courtside.member.internal.UsernameTakenException;
import org.courtside.shared.Characters;
import org.courtside.shared.CursorPage;
import org.courtside.shared.SecurityEventLog;
import org.courtside.shared.SqlConstraintViolation;
import org.courtside.shared.SupportedLanguages;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.time.Instant;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class RosterService {

    private static final int MAX_PAGE_SIZE = 200;
    private static final int MAX_QUERY_LENGTH = 120;
    private static final String UNIQUE_USERNAME_CONSTRAINT = "user_account_unique_username";

    private static final Comparator<UserAccount> ACCOUNT_PRECEDENCE =
            Comparator.comparing(UserAccount::isEnabled, Comparator.reverseOrder())
                    .thenComparing(UserAccount::getCreatedAt)
                    .thenComparing(UserAccount::getId);

    private final PersonRepository persons;
    private final UserAccountRepository accounts;
    private final MemberRepository members;
    private final RosterListQuery rosterQuery;
    private final MemberService memberships;
    private final OutsiderMembershipLink outsiders;
    private final AdministratorLock administrators;
    private final AccountSessions sessions;
    private final AccountCredentials credentials;
    private final AccountAddresses addresses;
    private final Clock clock;
    private final ClubTimeZone clubTimeZone;
    private final ClubIdentity club;
    private final SupportedLanguages languages;
    private final ApplicationEventPublisher events;
    private final SecurityEventLog securityEvents;

    public CursorPage.Result<RosterEntry> list(String query, UUID membershipTypeId, UUID cursor, int limit) {
        validateLimit(limit);
        requireKnownCursor(cursor);
        // The ids travel rather than a join because identity may not query member: the dependency
        // runs the other way, and inverting it here would be the cycle ModularityTests rejects.
        List<UUID> holders = membershipTypeId == null
                ? List.of()
                : members.findHolderIdsOn(membershipTypeId, today());
        if (membershipTypeId != null && holders.isEmpty()) {
            return new CursorPage.Result<>(List.of(), null);
        }
        List<UUID> ids = persons.findIdsByNameFragmentAfter(
                normalize(query), membershipTypeId != null, holders, cursor, PageRequest.of(0, limit + 1));
        return CursorPage.of(ids, limit, this::load, RosterEntry::personId);
    }

    public RosterPage search(String query, UUID membershipTypeId, boolean currentMembersOnly, Role role,
                             Set<CredentialState> credentialStates,
                             SortField sortField, SortDirection sortDirection,
                             UUID cursor, int limit) {
        SortField field = sortField == null ? SortField.NAME : sortField;
        SortDirection direction = sortDirection == null ? SortDirection.ASC : sortDirection;
        validateLimit(limit);
        requireKnownCursor(cursor);
        String fragment = normalize(query);
        Instant now = clock.instant();
        List<UUID> ids = rosterQuery.findIds(fragment, membershipTypeId, currentMembersOnly, role, credentialStates, now,
                field, direction, cursor, limit + 1);
        CursorPage.Result<RosterEntry> page = CursorPage.of(ids, limit,
                personIds -> load(personIds, now), RosterEntry::personId);
        return new RosterPage(page.items(), page.nextCursor(),
                rosterQuery.count(fragment, membershipTypeId, currentMembersOnly, role, credentialStates, now));
    }

    public Set<UUID> personIdsHoldingAnAccount(List<UUID> personIds) {
        return personIds.isEmpty() ? Set.of() : accounts.findByPersonIdIn(personIds).stream()
                .map(account -> account.getPerson().getId())
                .collect(Collectors.toUnmodifiableSet());
    }

    public RosterEntry person(UUID personId) {
        UUID id = requiredPersonId(personId);
        return load(List.of(id)).stream().findFirst()
                .orElseThrow(() -> new PersonNotFoundException("No person with id " + id));
    }

    @Transactional
    public RosterEntry createPerson(String firstName, String lastName, String email) {
        Person person = new Person(strippedNonBlank(firstName, "first name"),
                strippedNonBlank(lastName, "last name"),
                strippedAddress(email));
        Person saved = persons.save(person);
        events.publishEvent(new RosterEvent.PersonAdded(saved.getId()));
        return toEntry(saved, null, null, clock.instant(),
                addressSharing(List.of(saved)).get(Person.addressKey(saved.getEmail())));
    }

    @Transactional
    public RosterEntry changePerson(UUID personId, String firstName, String lastName, String email) {
        UUID id = requiredPersonId(personId);
        String first = strippedNonBlank(firstName, "first name");
        String last = strippedNonBlank(lastName, "last name");
        String address = strippedAddress(email);
        Person person = persons.findById(id)
                .orElseThrow(() -> new PersonNotFoundException("No person with id " + id));
        if (anonymised(id)) {
            throw new AccountAnonymisedException();
        }
        requireAddressWhereAnAccountNeedsOne(id, address);
        Set<String> changed = changedFields(person, first, last, address);
        person.rename(first, last);
        addresses.change(person, address);
        withdrawIfAddressChanged(id, changed);
        if (!changed.isEmpty()) {
            events.publishEvent(new RosterEvent.PersonCorrected(person.getId(), changed));
        }
        return load(List.of(person.getId())).getFirst();
    }

    // Only what the caller carries is checked: a synchronisation must not fail on a stored value
    // it is not touching, or one bad address would stop every later run of that source.
    @Transactional
    public void correctPerson(UUID personId, String firstName, String lastName, String email) {
        UUID id = requiredPersonId(personId);
        Person person = persons.findById(id)
                .orElseThrow(() -> new PersonNotFoundException("No person with id " + id));
        if (anonymised(id)) {
            return;
        }
        Set<String> corrected = correctedFields(person, firstName, lastName, email);
        if (firstName != null || lastName != null) {
            person.rename(
                    firstName == null ? person.getFirstName() : strippedNonBlank(firstName, "first name"),
                    lastName == null ? person.getLastName() : strippedNonBlank(lastName, "last name"));
        }
        if (email != null) {
            requireAddressWhereAnAccountNeedsOne(id, strippedAddress(email));
            addresses.change(person, strippedAddress(email));
        }
        withdrawIfAddressChanged(id, corrected);
        if (!corrected.isEmpty()) {
            events.publishEvent(new RosterEvent.PersonCorrected(id, corrected));
        }
    }

    @Transactional
    public RosterEntry createAccount(UUID personId, String username, Set<Role> roles) {
        UUID id = requiredPersonId(personId);
        String name = requiredUsername(username);
        Set<Role> requested = requiredRoles(roles);
        Person person = requireLockedPerson(id);
        if (person.getEmail().isEmpty()) {
            throw new AccountAddressRequiredException("roster.account.addressMissing", Map.of());
        }
        if (!accounts.findByPersonIdIn(List.of(id)).isEmpty()) {
            throw new PersonAccountExistsException("Person " + id + " already holds an account");
        }
        UserAccount account = UserAccount.awaitingCredentials(
                person, name, requested, requiredLanguage(club.defaultLocale()));
        account.enable();
        saveOrRejectTakenUsername(account);
        events.publishEvent(new RosterEvent.AccountCreated(id, account.getId(), requested));
        credentials.issueToCreatedAccount(account.getId());
        events.publishEvent(new RosterEvent.AccountCredentialsRequested(id, account.getId()));
        return load(List.of(id)).getFirst();
    }

    @Transactional
    public RosterEntry changeRoles(UUID personId, Set<Role> roles) {
        UUID id = requiredPersonId(personId);
        Set<Role> requested = requiredRoles(roles);
        UserAccount account = requireAccount(id);
        if (!requested.contains(Role.ADMIN)) {
            requireASuccessorAdministrator(account);
        }
        long epoch = account.getSecurityEpoch();
        account.changeRoles(requested);
        endStoredSessionsIfRevoked(account, account.getUsername(), epoch);
        events.publishEvent(new RosterEvent.AccountRolesChanged(id, account.getId(), requested));
        return load(List.of(id)).getFirst();
    }

    @Transactional
    public RosterEntry changeUsername(UUID personId, String username) {
        UUID id = requiredPersonId(personId);
        String name = requiredUsername(username);
        UserAccount account = requireAccount(id);
        String previous = account.getUsername();
        long epoch = account.getSecurityEpoch();
        account.changeUsername(name);
        saveOrRejectTakenUsername(account);
        endStoredSessionsIfRevoked(account, previous, epoch);
        events.publishEvent(new RosterEvent.AccountUsernameCorrected(id, account.getId()));
        return load(List.of(id)).getFirst();
    }

    @Transactional
    public RosterEntry changeLocale(UUID personId, String locale) {
        UUID id = requiredPersonId(personId);
        String language = requiredLanguage(locale);
        UserAccount account = requireAccount(id);
        account.changeLocale(language);
        events.publishEvent(new RosterEvent.AccountLocaleCorrected(id, account.getId(), language));
        return load(List.of(id)).getFirst();
    }

    @Transactional
    public RosterEntry requestCredentials(UUID personId) {
        UUID id = requiredPersonId(personId);
        UserAccount account = requireAccount(id);
        credentials.issueTo(account.getId());
        events.publishEvent(new RosterEvent.AccountCredentialsRequested(id, account.getId()));
        return load(List.of(id)).getFirst();
    }

    @Transactional
    public RosterEntry setAccountEnabled(UUID personId, boolean enabled) {
        UUID id = requiredPersonId(personId);
        UserAccount account = requireAccount(id);
        if (enabled) {
            account.enable();
        } else {
            requireASuccessorAdministrator(account);
            long epoch = account.getSecurityEpoch();
            account.disable();
            endStoredSessionsIfRevoked(account, account.getUsername(), epoch);
        }
        events.publishEvent(new RosterEvent.AccountAvailabilityChanged(id, account.getId(), enabled));
        return load(List.of(id)).getFirst();
    }

    @Transactional
    public void endAccountSessions(UUID personId, UUID actorId) {
        UUID id = requiredPersonId(personId);
        UserAccount account = requireAccount(id);
        // A disabled account holds no session, and a pending registration's link needs its epoch.
        if (account.isEnabled()) {
            sessions.revoke(account);
        }
        securityEvents.sessionTerminatedAfterCommit(account.getId(), actorId,
                SecurityEventLog.SessionTermination.ADMINISTRATOR_REVOKED);
    }

    @Transactional
    public RosterEntry writeMembership(UUID personId, UUID membershipTypeId,
                                       MembershipPeriod period) {
        UUID id = requiredPersonId(personId);
        MembershipPeriod requested = requiredPeriod(period);
        requireLockedPerson(id);
        outsiders.refuseAnonymised(id);
        LocalDate today = today();
        List<Member> periods = members.findByPersonIdOrderByStartedOnAscIdAsc(id);
        Member target = MemberService.representativePeriod(periods, today);
        Member written;
        boolean changesValidity;
        LocalDate previousEnd = null;
        boolean shortens = false;
        if (startsAnotherPeriod(target, requested, today)) {
            UUID typeId = typeIdFor(null, membershipTypeId, requested, today);
            LocalDate start = startOr(requested, today);
            if (target != null && start.isBefore(target.getEndedOn())) {
                start = today;
            }
            written = new Member(id, typeId, new MembershipPeriod(start, requested.endedOn()).startedOn());
            written.endOn(requested.endedOn());
            MembershipPeriodService.saveOrRejectOverlap(members, written);
            changesValidity = written.isValidOn(today);
        } else if (movesTypeFromToday(target, membershipTypeId, requested, today)) {
            UUID typeId = typeIdFor(target, membershipTypeId, requested, today);
            previousEnd = target.getEndedOn();
            shortens = true;
            target.endOn(today);
            members.flush();
            events.publishEvent(new RosterEvent.MembershipPeriodCorrected(id, target.getId(),
                    target.getMembershipTypeId(), target.getStartedOn(), target.getEndedOn()));
            written = new Member(id, typeId, new MembershipPeriod(today, requested.endedOn()).startedOn());
            written.endOn(requested.endedOn());
            MembershipPeriodService.saveOrRejectOverlap(members, written);
            changesValidity = true;
        } else {
            UUID typeId = typeIdFor(target, membershipTypeId, requested, today);
            boolean wasValid = target.isValidOn(today);
            boolean typeChanged = !target.getMembershipTypeId().equals(typeId);
            previousEnd = target.getEndedOn();
            shortens = true;
            target.assignTo(typeId);
            target.correctPeriod(startOr(requested, target.getStartedOn()), requested.endedOn());
            MembershipPeriodService.saveOrRejectOverlap(members, target);
            written = target;
            changesValidity = typeChanged || wasValid != target.isValidOn(today);
        }
        List<Member> withdrawn = shortens && endsEarlier(written.getEndedOn(), previousEnd)
                ? withdrawPeriodsAfter(written, periods, today)
                : List.of();
        if (changesValidity || !withdrawn.isEmpty()) {
            revokeSessionsOf(id);
        }
        withdrawn.forEach(member -> events.publishEvent(new RosterEvent.MembershipPeriodRemoved(id, member.getId())));
        outsiders.grantMemberRole(id, written.getEndedOn(), today);
        events.publishEvent(new RosterEvent.MembershipWritten(id, written.getId(),
                written.getMembershipTypeId(), written.getStartedOn(), written.getEndedOn()));
        return load(List.of(id)).getFirst();
    }

    private static boolean endsEarlier(LocalDate end, LocalDate previousEnd) {
        return end != null && (previousEnd == null || end.isBefore(previousEnd));
    }

    private List<Member> withdrawPeriodsAfter(Member written, List<Member> periods, LocalDate today) {
        LocalDate end = written.getEndedOn();
        List<Member> following = periods.stream()
                .filter(member -> !member.getId().equals(written.getId()))
                .filter(member -> member.getStartedOn().isAfter(today) && !member.getStartedOn().isBefore(end))
                .toList();
        members.deleteAll(following);
        members.flush();
        return following;
    }

    @Transactional
    public void holdMembershipFromToday(UUID personId, UUID membershipTypeId) {
        UUID id = requiredPersonId(personId);
        requireLockedPerson(id);
        LocalDate today = today();
        List<Member> periods = members.findByPersonIdOrderByStartedOnAscIdAsc(id);
        Member valid = periods.stream().filter(member -> member.isValidOn(today)).findFirst().orElse(null);
        if (valid != null && valid.getMembershipTypeId().equals(membershipTypeId)) {
            return;
        }
        UUID typeId = memberships.requireAssignableMembershipType(membershipTypeId).getId();
        Member written;
        if (valid != null && valid.getStartedOn().equals(today)) {
            valid.assignTo(typeId);
            written = valid;
        } else if (valid != null) {
            LocalDate scheduledEnd = valid.getEndedOn();
            valid.endOn(today);
            members.flush();
            events.publishEvent(new RosterEvent.MembershipPeriodCorrected(id, valid.getId(),
                    valid.getMembershipTypeId(), valid.getStartedOn(), valid.getEndedOn()));
            written = new Member(id, typeId, today);
            written.endOn(scheduledEnd);
        } else {
            written = new Member(id, typeId, today);
            periods.stream().map(Member::getStartedOn).filter(start -> start.isAfter(today))
                    .min(Comparator.naturalOrder())
                    .ifPresent(written::endOn);
        }
        MembershipPeriodService.saveOrRejectOverlap(members, written);
        revokeSessionsOf(id);
        events.publishEvent(new RosterEvent.MembershipWritten(
                id, written.getId(), typeId, written.getStartedOn(), written.getEndedOn()));
    }

    @Transactional
    public void endMembership(UUID personId) {
        UUID id = requiredPersonId(personId);
        requireLockedPerson(id);
        LocalDate today = today();
        boolean ended = members.findValidOn(id, today).map(member -> {
            member.endOn(today);
            return true;
        }).orElse(false);
        List<Member> scheduled = members.findByPersonIdOrderByStartedOnAscIdAsc(id).stream()
                .filter(member -> member.getStartedOn().isAfter(today))
                .toList();
        members.deleteAll(scheduled);
        members.flush();
        if (!ended && scheduled.isEmpty()) {
            return;
        }
        revokeSessionsOf(id);
        scheduled.forEach(member -> events.publishEvent(new RosterEvent.MembershipPeriodRemoved(id, member.getId())));
        if (ended) {
            events.publishEvent(new RosterEvent.MembershipEnded(id));
        }
    }

    private void requireASuccessorAdministrator(UserAccount account) {
        if (!account.isEnabled() || !account.getRoles().contains(Role.ADMIN)) {
            return;
        }
        administrators.acquire();
        if (accounts.countEnabledHoldingRoleExcept(Role.ADMIN, account.getId()) == 0) {
            securityEvents.controlRefused(account.getId(),
                    SecurityEventLog.ControlRefusal.ADMINISTRATOR_CONTINUITY);
            throw new LastAdministratorException("roster.lastAdministrator", Map.of());
        }
    }

    private UUID typeIdFor(Member existing, UUID requested, MembershipPeriod period, LocalDate today) {
        boolean leavesAMember = period.endedOn() == null || period.endedOn().isAfter(today);
        boolean newType = existing == null || !existing.isValidOn(today)
                || !existing.getMembershipTypeId().equals(requested);
        if (leavesAMember && newType) {
            return memberships.requireAssignableMembershipType(requested).getId();
        }
        return memberships.requireMembershipType(requested).getId();
    }

    private static boolean startsAnotherPeriod(Member target, MembershipPeriod requested, LocalDate today) {
        return target == null || target.hasEndedBy(today)
                && (requested.startedOn() == null || !requested.startedOn().isBefore(target.getEndedOn())
                || reopens(target, requested, today));
    }

    private static boolean reopens(Member target, MembershipPeriod requested, LocalDate today) {
        return target != null && target.hasEndedBy(today)
                && (requested.endedOn() == null || requested.endedOn().isAfter(today));
    }

    private static boolean movesTypeFromToday(Member target, UUID membershipTypeId, MembershipPeriod requested,
                                              LocalDate today) {
        return target.isValidOn(today)
                && target.getStartedOn().isBefore(today)
                && !target.getMembershipTypeId().equals(membershipTypeId)
                && (requested.startedOn() == null || requested.startedOn().equals(target.getStartedOn()));
    }

    private static LocalDate startOr(MembershipPeriod period, LocalDate fallback) {
        return period.startedOn() == null ? fallback : period.startedOn();
    }

    private static MembershipPeriod requiredPeriod(MembershipPeriod period) {
        if (period == null) {
            throw new IllegalStateException("A membership must be written with a period");
        }
        return period;
    }

    private LocalDate today() {
        return LocalDate.now(clock.withZone(clubTimeZone.zoneId()));
    }

    private void revokeSessionsOf(UUID personId) {
        accounts.findWithLockByPersonIdIn(List.of(personId)).forEach(sessions::revoke);
    }

    private void endStoredSessionsIfRevoked(UserAccount account, String principal, long epochBefore) {
        sessions.endIfRevoked(account, principal, epochBefore);
    }

    private void saveOrRejectTakenUsername(UserAccount account) {
        try {
            accounts.saveAndFlush(account);
        } catch (DataIntegrityViolationException e) {
            if (isUsernameTaken(e)) {
                throw new UsernameTakenException(
                        "The username requested for account " + account.getId() + " is already taken");
            }
            throw e;
        }
    }

    private static boolean isUsernameTaken(DataIntegrityViolationException e) {
        return SqlConstraintViolation.matches(
                e, SqlConstraintViolation.UNIQUE_VIOLATION, UNIQUE_USERNAME_CONSTRAINT);
    }

    private UserAccount requireAccount(UUID personId) {
        if (!persons.existsById(personId)) {
            throw new PersonNotFoundException("No person with id " + personId);
        }
        UserAccount account = accounts.findWithLockByPersonIdIn(List.of(personId)).stream()
                .reduce(RosterService::preferredAccount)
                .orElseThrow(() -> new AccountNotFoundException(
                        "No account for person " + personId));
        if (account.isAnonymised()) {
            throw new AccountAnonymisedException();
        }
        return account;
    }

    private boolean anonymised(UUID personId) {
        return accounts.findWithLockByPersonIdIn(List.of(personId)).stream().anyMatch(UserAccount::isAnonymised);
    }

    private Person requireLockedPerson(UUID personId) {
        return persons.findWithLockById(personId)
                .orElseThrow(() -> new PersonNotFoundException("No person with id " + personId));
    }

    private static Set<String> correctedFields(Person person, String firstName, String lastName, String email) {
        Set<String> changed = new LinkedHashSet<>();
        if (firstName != null && !person.getFirstName().equals(strippedNonBlank(firstName, "first name"))) {
            changed.add("firstName");
        }
        if (lastName != null && !person.getLastName().equals(strippedNonBlank(lastName, "last name"))) {
            changed.add("lastName");
        }
        if (email != null && !person.getEmail().equals(strippedAddress(email))) {
            changed.add("email");
        }
        return changed;
    }

    private static Set<String> changedFields(Person person, String firstName, String lastName, String email) {
        Set<String> changed = new LinkedHashSet<>();
        if (!person.getFirstName().equals(firstName)) changed.add("firstName");
        if (!person.getLastName().equals(lastName)) changed.add("lastName");
        if (!person.getEmail().equals(email)) changed.add("email");
        return changed;
    }

    private static UUID requiredPersonId(UUID personId) {
        if (personId == null) {
            throw new IllegalStateException("A person must be named by an id");
        }
        return personId;
    }

    private static String requiredUsername(String username) {
        if (username == null || username.isBlank()) {
            throw new IllegalStateException("An account's username must not be blank");
        }
        return username;
    }

    private static Set<Role> requiredRoles(Set<Role> roles) {
        if (roles == null || roles.isEmpty()) {
            throw new IllegalStateException("An account must hold at least one role");
        }
        return Set.copyOf(roles);
    }

    private static String strippedNonBlank(String value, String what) {
        String stripped = value == null ? "" : PersonText.stripped(value);
        if (!PersonFieldLimits.isUsableName(stripped)) {
            throw new IllegalStateException("A person's " + what
                    + " must not be blank, hold a line break or exceed "
                    + PersonFieldLimits.MAX_NAME_LENGTH + " characters");
        }
        return stripped;
    }

    private void requireAddressWhereAnAccountNeedsOne(UUID personId, String address) {
        if (address.isEmpty() && !accounts.findByPersonIdIn(List.of(personId)).isEmpty()) {
            throw new AccountAddressRequiredException("roster.person.addressHeldByAccount", Map.of());
        }
    }

    private static String strippedAddress(String value) {
        String stripped = value == null ? "" : PersonText.stripped(value);
        if (!PersonFieldLimits.isUsableOrAbsentEmail(stripped)) {
            throw new IllegalStateException("A person's email address must be absent or a usable "
                    + "address of at most " + PersonFieldLimits.MAX_EMAIL_LENGTH + " characters");
        }
        return stripped;
    }

    private void requireKnownCursor(UUID cursor) {
        if (cursor != null && !persons.existsById(cursor)) {
            throw new RosterCursorUnknownException("roster.cursor.unknown", Map.of());
        }
    }

    private List<RosterEntry> load(List<UUID> personIds) {
        return load(personIds, clock.instant());
    }

    private List<RosterEntry> load(List<UUID> personIds, Instant now) {
        Map<UUID, UserAccount> accountsByPerson = accounts.findByPersonIdIn(personIds).stream()
                .collect(Collectors.toMap(account -> account.getPerson().getId(), account -> account,
                        RosterService::preferredAccount));
        LocalDate today = LocalDate.ofInstant(now, clubTimeZone.zoneId());
        Map<UUID, Member> membershipsByPerson = members.findByPersonIdIn(personIds).stream()
                .collect(Collectors.groupingBy(Member::getPersonId)).entrySet().stream()
                .collect(Collectors.toMap(Map.Entry::getKey,
                        entry -> MemberService.representativePeriod(entry.getValue(), today)));
        List<Person> people = persons.findAllById(personIds);
        Map<String, Integer> sharing = addressSharing(people);
        return people.stream()
                .map(person -> this.toEntry(person, accountsByPerson.get(person.getId()),
                        membershipsByPerson.get(person.getId()), now,
                        sharing.get(Person.addressKey(person.getEmail()))))
                .toList();
    }

    private static UserAccount preferredAccount(UserAccount first, UserAccount second) {
        return ACCOUNT_PRECEDENCE.compare(first, second) <= 0 ? first : second;
    }

    private Map<String, Integer> addressSharing(List<Person> people) {
        Set<String> addresses = people.stream()
                .map(Person::getEmail)
                .filter(address -> !address.isEmpty())
                .map(Person::addressKey)
                .collect(Collectors.toSet());
        if (addresses.isEmpty()) {
            return Map.of();
        }
        Map<String, Integer> counts = new HashMap<>();
        persons.countByAddressIn(addresses)
                .forEach(row -> counts.put((String) row[0], ((Number) row[1]).intValue()));
        return counts;
    }

    private RosterEntry toEntry(Person person, UserAccount account, Member member,
                                Instant now, Integer addressSharedBy) {
        Membership membership = member == null ? null : new Membership(
                member.getMembershipTypeId(), member.getStartedOn(), member.getEndedOn(),
                member.stateOn(LocalDate.ofInstant(now, clubTimeZone.zoneId())));
        if (account == null) {
            return new RosterEntry(person.getId(), person.getFirstName(), person.getLastName(),
                    person.getEmail(), addressSharedBy, null, null, null, null, false,
                    membership, Set.of());
        }
        return new RosterEntry(person.getId(), person.getFirstName(), person.getLastName(),
                person.getEmail(), addressSharedBy, account.getId(), account.getUsername(),
                account.getLocale(), account.credentialState(now), account.isEnabled(),
                membership, account.getRoles());
    }

    // An address with a typo that happens to exist accepts the message and nothing reports it as
    // refused, so a stranger would hold a working first credential until it expired on its own.
    private void withdrawIfAddressChanged(UUID personId, Set<String> changed) {
        if (!changed.contains("email")) {
            return;
        }
        accounts.findWithLockByPersonIdIn(List.of(personId)).forEach(account -> {
            long epoch = account.getSecurityEpoch();
            boolean withdrawn = account.withdrawUnusedCredential();
            endStoredSessionsIfRevoked(account, account.getUsername(), epoch);
            if (withdrawn) {
                securityEvents.credentialChangedAfterCommitForCurrentActor(account.getId(),
                        SecurityEventLog.CredentialChange.TEMPORARY_CREDENTIAL_WITHDRAWN);
            }
        });
    }

    private String requiredLanguage(String locale) {
        languages.require(locale);
        return locale;
    }

    private static String normalize(String query) {
        if (query == null || query.isBlank()) {
            return "";
        }
        String trimmed = query.trim();
        if (Characters.countOf(trimmed) > MAX_QUERY_LENGTH) {
            throw new IllegalStateException(
                    "Roster query must be at most " + MAX_QUERY_LENGTH + " characters");
        }
        return escapeLikePattern(trimmed.toLowerCase(Locale.ROOT));
    }

    private static String escapeLikePattern(String value) {
        return value.replace("!", "!!").replace("%", "!%").replace("_", "!_");
    }

    private static void validateLimit(int limit) {
        if (limit < 1 || limit > MAX_PAGE_SIZE) {
            throw new IllegalStateException("Roster page size must be between 1 and " + MAX_PAGE_SIZE);
        }
    }

    public record RosterEntry(UUID personId, String firstName, String lastName, String email,
                              Integer addressSharedBy, UUID accountId, String username,
                              String locale, CredentialState credentialState, boolean enabled,
                              Membership membership, Set<Role> roles) {

        public RosterEntry {
            roles = Set.copyOf(roles);
        }
    }

    public record RosterPage(List<RosterEntry> items, UUID nextCursor, long matching) {

        public RosterPage {
            items = List.copyOf(items);
        }
    }

    public record Membership(UUID typeId, LocalDate startedOn, LocalDate endedOn, MembershipPeriodState state) {

        public boolean current() {
            return state == MembershipPeriodState.RUNNING;
        }
    }

    public enum SortField {
        NAME, USERNAME, ACCOUNT, MEMBERSHIP_TYPE, ROLES
    }

    public enum SortDirection {
        ASC, DESC
    }
}
