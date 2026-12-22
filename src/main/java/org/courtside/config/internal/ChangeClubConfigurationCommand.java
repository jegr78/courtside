package org.courtside.config.internal;

import org.courtside.config.AccessCodeLength;
import org.courtside.config.AccessLagTime;
import org.courtside.config.AccessLeadTime;
import org.courtside.config.BookingSlotDuration;
import org.courtside.config.CredentialLifetime;
import org.courtside.config.ReadNotificationPeriod;
import org.courtside.config.ReminderLeadTime;
import org.courtside.config.ResetTokenLifetime;
import org.courtside.config.WaitlistOfferWindow;
import org.courtside.shared.Characters;

import java.util.Currency;
import java.util.UUID;

public record ChangeClubConfigurationCommand(
        String clubName,
        String primaryColor,
        String accentColor,
        String logoUrl,
        String imprintUrl,
        String privacyUrl,
        String documentationUrl,
        String shortName,
        String defaultLocale,
        BookingSlotDuration slotDuration,
        String timeZone,
        CredentialLifetime newAccountCredential,
        CredentialLifetime passwordResetCredential,
        ResetTokenLifetime passwordResetToken,
        ReminderLeadTime bookingReminder,
        UUID noMembershipTypeRuleSetId,
        WaitlistOfferWindow waitlistOffer,
        AccessLeadTime accessLead,
        AccessLagTime accessLag,
        AccessCodeLength accessCodeLength,
        Currency currency,
        Boolean externalBookings,
        RegistrationTexts registrationTexts,
        ReadNotificationPeriod readNotifications) {

    // Links, logo, short name and the no-membership rule set may be unset, and an absent waitlist, access, currency,
    // external booking, registration text or read notification setting keeps the stored one; others are caller bugs.
    public ChangeClubConfigurationCommand {
        requirePresent(clubName, "clubName");
        requirePresent(primaryColor, "primaryColor");
        requirePresent(accentColor, "accentColor");
        requirePresent(defaultLocale, "defaultLocale");
        requirePresent(slotDuration, "slotDuration");
        requirePresent(timeZone, "timeZone");
        requirePresent(newAccountCredential, "newAccountCredential");
        requirePresent(passwordResetCredential, "passwordResetCredential");
        requirePresent(passwordResetToken, "passwordResetToken");
        requirePresent(bookingReminder, "bookingReminder");
        if (shortName != null && !AppShortName.fits(shortName)) {
            throw new IllegalArgumentException("A short name has to fit under an app icon");
        }
    }

    public ChangeClubConfigurationCommand(String clubName, String primaryColor, String accentColor, String logoUrl,
            String imprintUrl, String privacyUrl, String documentationUrl, String shortName, String defaultLocale,
            BookingSlotDuration slotDuration, String timeZone, CredentialLifetime newAccountCredential,
            CredentialLifetime passwordResetCredential, ResetTokenLifetime passwordResetToken,
            ReminderLeadTime bookingReminder, UUID noMembershipTypeRuleSetId, WaitlistOfferWindow waitlistOffer,
            AccessLeadTime accessLead, AccessLagTime accessLag, AccessCodeLength accessCodeLength) {
        this(clubName, primaryColor, accentColor, logoUrl, imprintUrl, privacyUrl, documentationUrl, shortName,
                defaultLocale, slotDuration, timeZone, newAccountCredential, passwordResetCredential,
                passwordResetToken, bookingReminder, noMembershipTypeRuleSetId, waitlistOffer, accessLead, accessLag,
                accessCodeLength, null, null);
    }

    public ChangeClubConfigurationCommand(String clubName, String primaryColor, String accentColor, String logoUrl,
            String imprintUrl, String privacyUrl, String documentationUrl, String shortName, String defaultLocale,
            BookingSlotDuration slotDuration, String timeZone, CredentialLifetime newAccountCredential,
            CredentialLifetime passwordResetCredential, ResetTokenLifetime passwordResetToken,
            ReminderLeadTime bookingReminder, UUID noMembershipTypeRuleSetId, WaitlistOfferWindow waitlistOffer,
            AccessLeadTime accessLead, AccessLagTime accessLag, AccessCodeLength accessCodeLength, Currency currency,
            Boolean externalBookings) {
        this(clubName, primaryColor, accentColor, logoUrl, imprintUrl, privacyUrl, documentationUrl, shortName,
                defaultLocale, slotDuration, timeZone, newAccountCredential, passwordResetCredential,
                passwordResetToken, bookingReminder, noMembershipTypeRuleSetId, waitlistOffer, accessLead, accessLag,
                accessCodeLength, currency, externalBookings, null);
    }

    public ChangeClubConfigurationCommand(String clubName, String primaryColor, String accentColor, String logoUrl,
            String imprintUrl, String privacyUrl, String documentationUrl, String shortName, String defaultLocale,
            BookingSlotDuration slotDuration, String timeZone, CredentialLifetime newAccountCredential,
            CredentialLifetime passwordResetCredential, ResetTokenLifetime passwordResetToken,
            ReminderLeadTime bookingReminder, UUID noMembershipTypeRuleSetId, WaitlistOfferWindow waitlistOffer,
            AccessLeadTime accessLead, AccessLagTime accessLag, AccessCodeLength accessCodeLength, Currency currency,
            Boolean externalBookings, RegistrationTexts registrationTexts) {
        this(clubName, primaryColor, accentColor, logoUrl, imprintUrl, privacyUrl, documentationUrl, shortName,
                defaultLocale, slotDuration, timeZone, newAccountCredential, passwordResetCredential,
                passwordResetToken, bookingReminder, noMembershipTypeRuleSetId, waitlistOffer, accessLead, accessLag,
                accessCodeLength, currency, externalBookings, registrationTexts, null);
    }

    /** A missing text stays as stored, an empty one is removed. */
    public record RegistrationTexts(String german, String english) {

        public RegistrationTexts {
            german = german == null ? null : german.strip();
            english = english == null ? null : english.strip();
            if (tooLong(german) || tooLong(english)) {
                throw new IllegalArgumentException("A registration text holds at most 2000 characters");
            }
        }

        String germanAfter(String stored) {
            return after(stored, german);
        }

        String englishAfter(String stored) {
            return after(stored, english);
        }

        private static String after(String stored, String given) {
            if (given == null) {
                return stored;
            }
            return given.isEmpty() ? null : given;
        }

        private static boolean tooLong(String text) {
            return text != null && Characters.countOf(text) > 2000;
        }
    }

    private static void requirePresent(Object value, String field) {
        if (value == null) {
            throw new IllegalArgumentException("A club configuration change needs a " + field);
        }
    }
}
