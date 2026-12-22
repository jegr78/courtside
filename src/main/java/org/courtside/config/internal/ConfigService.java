package org.courtside.config.internal;

import lombok.RequiredArgsConstructor;
import org.courtside.config.AccessCodeLength;
import org.courtside.config.AccessLagTime;
import org.courtside.config.AccessLeadTime;
import org.courtside.config.AccessPolicy;
import org.courtside.config.BookingGridSettings;
import org.courtside.config.ClubIdentity;
import org.courtside.config.CredentialValidity;
import org.courtside.shared.CredentialsRequested;
import org.courtside.shared.SqlConstraintViolation;
import org.courtside.shared.SupportedLanguages;
import org.courtside.config.BookingGridConstraint;
import org.courtside.config.BookingSlotDuration;
import org.courtside.config.BookingReminderPolicy;
import org.courtside.config.CredentialLifetime;
import org.courtside.config.PasswordResetTokenValidity;
import org.courtside.config.ResetTokenLifetime;
import org.courtside.config.ReminderLeadTime;
import org.courtside.config.ReadNotificationPeriod;
import org.courtside.config.ReadNotificationPolicy;
import org.courtside.config.WaitlistOfferPolicy;
import org.courtside.config.WaitlistOfferWindow;
import org.courtside.config.BookingGridCoordination;
import org.courtside.config.ClubCurrency;
import org.courtside.shared.HeldCredit;
import org.courtside.shared.PaymentsInFlight;
import org.courtside.shared.UpcomingBookings;
import org.courtside.config.ExternalBookings;
import org.courtside.config.ClubTimeZone;
import org.courtside.config.ConfigEvent;
import org.courtside.config.RuleSetAvailability;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Currency;
import java.util.List;
import java.util.Objects;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.time.Duration;
import java.time.ZoneId;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ConfigService implements BookingGridSettings, BookingGridCoordination, ClubTimeZone,
        CredentialValidity, PasswordResetTokenValidity, ClubIdentity, BookingReminderPolicy,
        WaitlistOfferPolicy, AccessPolicy, ClubCurrency, ExternalBookings, ReadNotificationPolicy {

    private static final String RULE_SET_CONSTRAINT = "club_config_no_membership_type_rule_set";

    private final ClubConfigurationRepository configurations;
    private final ClubTimeZoneConfigurationRepository timeZones;
    private final RuleSetAvailability ruleSets;
    private final SupportedLanguages languages;
    private final List<BookingGridConstraint> bookingGridConstraints;
    private final ApplicationEventPublisher events;
    private final HeldCredit heldCredit;
    private final UpcomingBookings upcomingBookings;
    private final PaymentsInFlight paymentsInFlight;

    public ClubConfigurationSnapshot current() {
        return ClubConfigurationSnapshot.from(currentEntity());
    }

    ClubShellText shellText() {
        return configurations.findShellTextById(ClubConfiguration.SINGLETON_ID)
                .orElseThrow(() -> new IllegalStateException("The club configuration row is missing"));
    }

    public ClubLogo logo() {
        return uploadedLogo().orElseThrow(ClubLogoNotFoundException::new);
    }

    public Optional<ClubLogo> uploadedLogo() {
        return Optional.ofNullable(currentEntity().uploadedLogo());
    }

    private ClubConfiguration currentEntity() {
        return configurations.findById(ClubConfiguration.SINGLETON_ID)
                .orElseThrow(() -> new IllegalStateException(
                        "The club configuration row is missing"));
    }

    @Override
    public BookingSlotDuration slotDuration() {
        return new BookingSlotDuration(current().slotMinutes());
    }

    @Override
    public Currency currency() {
        return Currency.getInstance(current().currency());
    }

    @Override
    public boolean admitted() {
        return current().externalBookings();
    }

    @Override
    public String clubName() {
        return current().clubName();
    }

    @Override
    public String defaultLocale() {
        return current().defaultLocale();
    }

    @Override
    public java.time.Duration validFor(CredentialsRequested.Reason reason) {
        ClubConfigurationSnapshot configuration = current();
        return new CredentialLifetime(reason == CredentialsRequested.Reason.NEW_ACCOUNT
                ? configuration.newAccountCredentialHours()
                : configuration.passwordResetCredentialHours()).toDuration();
    }

    @Override
    public Duration resetCodeLifetime() {
        return new ResetTokenLifetime(current().passwordResetTokenMinutes()).toDuration();
    }

    @Override
    public ReminderLeadTime leadTime() {
        return new ReminderLeadTime(current().bookingReminderHours());
    }

    @Override
    public WaitlistOfferWindow offerWindow() {
        return new WaitlistOfferWindow(current().waitlistOfferMinutes());
    }

    @Override
    public ReadNotificationPeriod readNotificationPeriod() {
        return new ReadNotificationPeriod(current().readNotificationDays());
    }

    @Override
    public AccessLeadTime accessLead() {
        return new AccessLeadTime(current().accessLeadMinutes());
    }

    @Override
    public AccessLagTime accessLag() {
        return new AccessLagTime(current().accessLagMinutes());
    }

    @Override
    public AccessCodeLength accessCodeLength() {
        return new AccessCodeLength(current().accessCodeLength());
    }

    @Override
    public ZoneId zoneId() {
        return ZoneId.of(timeZones.findById(ClubConfiguration.SINGLETON_ID)
                .map(ClubTimeZoneConfiguration::getTimeZone)
                .orElseThrow(() -> new IllegalStateException(
                        "The club configuration row is missing")));
    }

    @Override
    public void lock() {
        configurations.lockById(ClubConfiguration.SINGLETON_ID)
                .orElseThrow(() -> new IllegalStateException(
                        "The club configuration row is missing"));
    }

    @Transactional
    public ClubConfigurationSnapshot update(ChangeClubConfigurationCommand command) {
        languages.require(command.defaultLocale());
        ZoneId zoneId = ZoneId.of(command.timeZone());
        lock();
        ClubConfiguration configuration = currentEntity();
        Changes changes = changesBetween(configuration, command);
        refuseAConflictingGrid(command, zoneId, changes);
        if (changes.fields().contains("currency")) {
            refuseACurrencyChangeWhileMoneyIsHeld();
        }
        requireAnAvailableRuleSet(configuration, command.noMembershipTypeRuleSetId());
        apply(configuration, command);
        saveOrRejectAnUnresolvableRuleSet(configuration);
        announce(configuration.getId(), command, changes);
        return ClubConfigurationSnapshot.from(configuration);
    }

    @Transactional
    public ClubConfigurationSnapshot uploadLogo(byte[] content) {
        ClubLogo logo = ClubLogo.parse(content);
        lock();
        ClubConfiguration configuration = currentEntity();
        configuration.replaceLogo(logo);
        configurations.saveAndFlush(configuration);
        events.publishEvent(new ConfigEvent.ClubChanged(configuration.getId(), List.of("logo")));
        return ClubConfigurationSnapshot.from(configuration);
    }

    @Transactional
    public ClubConfigurationSnapshot deleteLogo() {
        lock();
        ClubConfiguration configuration = currentEntity();
        if (configuration.getLogoDigest() != null) {
            configuration.removeLogo();
            configurations.saveAndFlush(configuration);
            events.publishEvent(new ConfigEvent.ClubChanged(configuration.getId(), List.of("logo")));
        }
        return ClubConfigurationSnapshot.from(configuration);
    }

    // Only a rule set the club is newly pointing at. Keeping the one already named is not an
    // assignment, and refusing it would lock every other field on this form behind a retired set.
    private void requireAnAvailableRuleSet(ClubConfiguration configuration, UUID ruleSetId) {
        if (ruleSetId == null
                || Objects.equals(configuration.getNoMembershipTypeRuleSetId(), ruleSetId)) {
            return;
        }
        if (ruleSets.isRetired(ruleSetId)) {
            throw new NoMembershipTypeRuleSetInactiveException(
                    "config.noMembershipTypeRuleSet.inactive",
                    Map.of("field", "noMembershipTypeRuleSetId"));
        }
    }

    // Flushed here rather than at commit: a reference the database refuses has to reach the board
    // as its own answer, and after the transaction closes there is nobody left to tell.
    private void saveOrRejectAnUnresolvableRuleSet(ClubConfiguration configuration) {
        try {
            configurations.saveAndFlush(configuration);
        } catch (DataIntegrityViolationException e) {
            if (namesTheRuleSetReference(e)) {
                throw new NoMembershipTypeRuleSetInvalidException(
                        "config.noMembershipTypeRuleSet.unresolvable",
                        Map.of("field", "noMembershipTypeRuleSetId"), e);
            }
            throw e;
        }
    }

    // The SQL state as well as the name: a club that types the constraint's name into a field of
    // its own must not be able to have an unrelated violation answered with this code.
    private static boolean namesTheRuleSetReference(DataIntegrityViolationException failure) {
        return SqlConstraintViolation.matches(
                failure, SqlConstraintViolation.FOREIGN_KEY_VIOLATION, RULE_SET_CONSTRAINT);
    }

    private void refuseAConflictingGrid(ChangeClubConfigurationCommand command, ZoneId zoneId,
                                        Changes changes) {
        if (changes.timeZone()) {
            firstConflict(BookingGridConstraint::timeZoneConflictCode)
                    .ifPresent(code -> {
                        throw new TimeZoneConflictException(code, command.timeZone());
                    });
        }
        if (changes.slotDuration()) {
            firstConflict(constraint -> constraint.conflictCode(command.slotDuration(), zoneId))
                    .ifPresent(code -> {
                        throw new SlotDurationConflictException(code, command.slotDuration().minutes());
                    });
        }
    }

    private static Changes changesBetween(ClubConfiguration configuration,
                                          ChangeClubConfigurationCommand command) {
        List<String> fields = new ArrayList<>();
        addIfChanged(fields, "clubName", configuration.getClubName(), command.clubName());
        addIfChanged(fields, "primaryColor", configuration.getPrimaryColor(), command.primaryColor());
        addIfChanged(fields, "accentColor", configuration.getAccentColor(), command.accentColor());
        addIfChanged(fields, "logoUrl", configuration.getLogoUrl(), command.logoUrl());
        addIfChanged(fields, "imprintUrl", configuration.getImprintUrl(), command.imprintUrl());
        addIfChanged(fields, "privacyUrl", configuration.getPrivacyUrl(), command.privacyUrl());
        addIfChanged(fields, "documentationUrl", configuration.getDocumentationUrl(), command.documentationUrl());
        addIfChanged(fields, "shortName", configuration.getShortName(), command.shortName());
        addIfChanged(fields, "newAccountCredentialHours",
                configuration.getNewAccountCredentialHours(), command.newAccountCredential().hours());
        addIfChanged(fields, "passwordResetCredentialHours",
                configuration.getPasswordResetCredentialHours(), command.passwordResetCredential().hours());
        addIfChanged(fields, "passwordResetTokenMinutes",
                configuration.getPasswordResetTokenMinutes(), command.passwordResetToken().minutes());
        addIfChanged(fields, "bookingReminderHours",
                configuration.getBookingReminderHours(), command.bookingReminder().hours());
        if (command.waitlistOffer() != null) {
            addIfChanged(fields, "waitlistOfferMinutes",
                    configuration.getWaitlistOfferMinutes(), command.waitlistOffer().minutes());
        }
        if (command.readNotifications() != null) {
            addIfChanged(fields, "readNotificationDays",
                    configuration.getReadNotificationDays(), command.readNotifications().days());
        }
        if (command.accessLead() != null) {
            addIfChanged(fields, "accessLeadMinutes",
                    configuration.getAccessLeadMinutes(), command.accessLead().minutes());
        }
        if (command.accessLag() != null) {
            addIfChanged(fields, "accessLagMinutes",
                    configuration.getAccessLagMinutes(), command.accessLag().minutes());
        }
        if (command.accessCodeLength() != null) {
            addIfChanged(fields, "accessCodeLength",
                    configuration.getAccessCodeLength(), command.accessCodeLength().digits());
        }
        if (command.currency() != null) {
            addIfChanged(fields, "currency", configuration.getCurrency(), command.currency().getCurrencyCode());
        }
        if (command.externalBookings() != null) {
            addIfChanged(fields, "externalBookings", configuration.isExternalBookings(), command.externalBookings());
        }
        if (command.registrationTexts() != null) {
            addIfChanged(fields, "registrationTextDe", configuration.getRegistrationTextDe(),
                    command.registrationTexts().germanAfter(configuration.getRegistrationTextDe()));
            addIfChanged(fields, "registrationTextEn", configuration.getRegistrationTextEn(),
                    command.registrationTexts().englishAfter(configuration.getRegistrationTextEn()));
        }
        addIfChanged(fields, "noMembershipTypeRuleSetId",
                configuration.getNoMembershipTypeRuleSetId(), command.noMembershipTypeRuleSetId());
        return new Changes(List.copyOf(fields),
                !Objects.equals(configuration.getDefaultLocale(), command.defaultLocale()),
                configuration.getSlotMinutes() != command.slotDuration().minutes(),
                !configuration.getTimeZone().equals(command.timeZone()));
    }

    private static void addIfChanged(List<String> fields, String name, Object current, Object wanted) {
        if (!Objects.equals(current, wanted)) {
            fields.add(name);
        }
    }

    private static void apply(ClubConfiguration configuration, ChangeClubConfigurationCommand command) {
        configuration.changeTo(command);
        configuration.changeCredentialValidity(command.newAccountCredential().hours(),
                command.passwordResetCredential().hours());
        configuration.expireResetCodesAfter(command.passwordResetToken().minutes());
        configuration.remindBookingsAfter(command.bookingReminder().hours());
        if (command.waitlistOffer() != null) {
            configuration.holdWaitlistOffersFor(command.waitlistOffer().minutes());
        }
        if (command.readNotifications() != null) {
            configuration.keepReadNotificationsFor(command.readNotifications().days());
        }
        if (command.accessLead() != null) {
            configuration.openAccessPointsBefore(command.accessLead().minutes());
        }
        if (command.accessLag() != null) {
            configuration.keepAccessPointsOpenAfter(command.accessLag().minutes());
        }
        if (command.accessCodeLength() != null) {
            configuration.requireAccessCodesOf(command.accessCodeLength().digits());
        }
        if (command.currency() != null) {
            configuration.chargeIn(command.currency());
        }
        if (command.externalBookings() != null) {
            configuration.admitExternalBookings(command.externalBookings());
        }
        if (command.registrationTexts() != null) {
            configuration.describeRegistrationIn(
                    command.registrationTexts().germanAfter(configuration.getRegistrationTextDe()),
                    command.registrationTexts().englishAfter(configuration.getRegistrationTextEn()));
        }
        configuration.bindPeopleWithoutAMembershipTypeTo(command.noMembershipTypeRuleSetId());
    }

    private void announce(UUID configId, ChangeClubConfigurationCommand command, Changes changes) {
        if (!changes.fields().isEmpty()) {
            events.publishEvent(new ConfigEvent.ClubChanged(configId, changes.fields()));
        }
        if (changes.locale()) {
            events.publishEvent(new ConfigEvent.LocaleChanged(configId, command.defaultLocale()));
        }
        if (changes.slotDuration()) {
            events.publishEvent(new ConfigEvent.SlotDurationChanged(configId,
                    command.slotDuration().minutes()));
        }
        if (changes.timeZone()) {
            events.publishEvent(new ConfigEvent.TimeZoneChanged(configId, command.timeZone()));
        }
    }

    // The locale, the grid and the zone are announced on their own, so what changed is three
    // questions and a list rather than one.
    private record Changes(List<String> fields, boolean locale, boolean slotDuration, boolean timeZone) {
    }

    private Optional<String> firstConflict(
            Function<BookingGridConstraint, Optional<String>> question) {
        return bookingGridConstraints.stream()
                .map(question)
                .flatMap(Optional::stream)
                .findFirst();
    }

    private void refuseACurrencyChangeWhileMoneyIsHeld() {
        if (heldCredit.heldByAnyone() || upcomingBookings.chargedToAnyone()) {
            throw CurrencyChangeBlockedByCreditException.creditHeld();
        }
        if (paymentsInFlight.refundUnsettledForAnyone()) {
            throw CurrencyChangeBlockedByCreditException.refundPending();
        }
    }
}
