import type { TFunction } from "i18next";
import type { AuditEntry, DayOfWeek } from "../api/client";
import i18n from "../i18n";
import { formatMinor } from "../money";
import { formatBookingPeriod, formatClockTime } from "../time/clubZone";

const enabledFlagByEventType: Record<string, string> = {
  "roster.account.availabilityChanged": "enabled"
};

const isoWeekdayNumbers: Record<DayOfWeek, number> = {
  MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, FRIDAY: 5, SATURDAY: 6, SUNDAY: 7
};

const weekdayByIsoNumber = new Map<number, DayOfWeek>(
  Object.entries(isoWeekdayNumbers).map(([weekday, isoNumber]) => [isoNumber, weekday as DayOfWeek]));

const nullSafeContexts: { eventType: string; field: string; context: string }[] = [
  { eventType: "card.participantCard.added", field: "capacity", context: "unlimited" },
  { eventType: "roster.membership.written", field: "startedOn", context: "unknownStart" }
];

const clubFields = ["clubName", "shortName", "primaryColor", "accentColor", "logo", "logoUrl", "imprintUrl", "privacyUrl",
  "documentationUrl", "newAccountCredentialHours", "passwordResetCredentialHours", "passwordResetTokenMinutes",
  "bookingReminderHours", "waitlistOfferMinutes", "readNotificationDays", "accessLeadMinutes", "accessLagMinutes", "accessCodeLength", "currency",
  "externalBookings", "registrationTextDe", "registrationTextEn"];

const correctedFields = { note: "booking.note", guestNames: "booking.guests", card: "booking.card" };

const changedFieldLabels: Record<string, Record<string, string>> = {
  "booking.booking.corrected": correctedFields,
  "booking.series.corrected": correctedFields,
  "config.club.changed": {
    ...Object.fromEntries(clubFields.map((field) => [field, `admin.config.${field}`])),
    noMembershipTypeRuleSetId: "admin.config.noMembershipTypeRuleSet"
  }
};

function changedFieldsLabel(entry: AuditEntry, t: TFunction): string | undefined {
  const labels = changedFieldLabels[entry.eventType];
  const fields = entry.parameters.changedFields;
  if (!labels || !Array.isArray(fields) || fields.length === 0) return undefined;
  return fields.map((field) => typeof field === "string" && labels[field] ? t(labels[field]) : String(field)).join(", ");
}

function paramsLabel(params: Record<string, unknown>, t: TFunction): string {
  return Object.entries(params)
    .map(([name, value]) => `${t(`admin.rules.parameter.${name}`)}: ${String(value)}`)
    .join(", ");
}

function weekdayLabel(entry: AuditEntry, t: TFunction): string | undefined {
  const dayOfWeek = entry.parameters.dayOfWeek;
  const weekday = typeof dayOfWeek === "number" ? weekdayByIsoNumber.get(dayOfWeek) : undefined;
  return weekday === undefined ? undefined : t(`weekday.${weekday}`);
}

function isNullish(value: unknown): boolean {
  return value === null || value === undefined;
}

function contextFor(entry: AuditEntry): string | undefined {
  if (entry.eventType.endsWith(".availabilityChanged")) {
    const flagKey = enabledFlagByEventType[entry.eventType] ?? "active";
    return entry.parameters[flagKey] ? "active" : "inactive";
  }
  if (entry.eventType === "dataexchange.log.exported" && typeof entry.parameters.log === "string") {
    return entry.parameters.log;
  }
  return nullSafeContexts.find((candidate) => candidate.eventType === entry.eventType
    && isNullish(entry.parameters[candidate.field]))?.context;
}

function payPalSettingsLabels(entry: AuditEntry, t: TFunction): Record<string, string> {
  if (entry.eventType !== "payment.paypal.settings.changed") return {};
  const { environment, enabled, clientIdChanged, secretReplaced } = entry.parameters;
  return {
    ...(typeof environment === "string" ? { environment: t(`admin.paypal.environment.${environment}`) } : {}),
    ...(typeof enabled === "boolean" ? { enabled: t(enabled ? "admin.paypal.audit.on" : "admin.paypal.audit.off") } : {}),
    ...(typeof clientIdChanged === "boolean"
      ? { clientIdChanged: t(clientIdChanged ? "admin.paypal.audit.changed" : "admin.paypal.audit.unchanged") } : {}),
    ...(typeof secretReplaced === "boolean"
      ? { secretReplaced: t(secretReplaced ? "admin.paypal.audit.replaced" : "admin.paypal.audit.kept") } : {})
  };
}

export function auditMessage(entry: AuditEntry, t: TFunction): string {
  const context = contextFor(entry);
  const weekday = weekdayLabel(entry, t);
  const ruleType = typeof entry.parameters.ruleType === "string"
    ? t(`admin.rules.type.${entry.parameters.ruleType}`)
    : undefined;
  const params = typeof entry.parameters.params === "object" && entry.parameters.params !== null
    ? paramsLabel(entry.parameters.params as Record<string, unknown>, t)
    : undefined;
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const opensAt = typeof entry.parameters.opensAt === "string" ? formatClockTime(entry.parameters.opensAt, locale) : undefined;
  const closesAt = typeof entry.parameters.closesAt === "string" ? formatClockTime(entry.parameters.closesAt, locale) : undefined;
  const credited = entry.eventType === "credit.entry.recorded";
  const kind = typeof entry.parameters.kind !== "string" ? undefined
    : entry.eventType.startsWith("facility.openingPeriod.") ? t(`admin.availability.kind.${entry.parameters.kind}`)
      : credited ? t(`creditLedger.kind.${entry.parameters.kind}`) : undefined;
  const amount = credited && typeof entry.parameters.amountMinor === "number" && typeof entry.parameters.currency === "string"
    ? formatMinor(Math.abs(entry.parameters.amountMinor), locale, entry.parameters.currency)
    : undefined;
  const outcome = typeof entry.parameters.outcome === "string"
    ? t(`managedAppointments.attendance.${entry.parameters.outcome}`)
    : undefined;
  const changedFields = changedFieldsLabel(entry, t);
  return t(`audit.event.${entry.eventType}`, {
    ...entry.parameters,
    ...(weekday !== undefined ? { weekday } : {}),
    ...(ruleType !== undefined ? { ruleType } : {}),
    ...(params !== undefined ? { params } : {}),
    ...(opensAt !== undefined ? { opensAt } : {}),
    ...(closesAt !== undefined ? { closesAt } : {}),
    ...(kind !== undefined ? { kind } : {}),
    ...(amount !== undefined ? { amountMinor: amount } : {}),
    ...(outcome !== undefined ? { outcome } : {}),
    ...(changedFields !== undefined ? { changedFields } : {}),
    ...payPalSettingsLabels(entry, t),
    ...(context ? { context } : changedFields !== undefined ? { context: "fields" } : {})
  });
}

export function actorLabel(entry: AuditEntry, t: TFunction): string {
  if (!entry.actorAccountId) return t("audit.actor.system");
  return entry.actorUsername ?? entry.actorAccountId;
}

// Named per type, because a booking-module event may concern something other than a booking.
const BOOKING_MODULE_SUBJECTS: Record<string, "booking" | "series" | "waitlistEntry" | "named"> = {
  "booking.booking.confirmed": "booking",
  "booking.booking.displaced": "booking",
  "booking.booking.reminderDue": "booking",
  "booking.booking.accessCodeChanged": "booking",
  "booking.emergencyCode.requested": "booking",
  "booking.payment.expired": "booking",
  "payment.paypal.order.created": "booking",
  "payment.paypal.captured": "booking",
  "payment.paypal.lateCapture": "booking",
  "payment.paypal.rejected": "booking",
  "payment.paypal.voided": "booking",
  "payment.paypal.refund.requested": "booking",
  "payment.paypal.refunded": "booking",
  "payment.paypal.refundFailed": "booking",
  "booking.occupancyKey.created": "named",
  "booking.occupancyKey.revoked": "named",
  "access.grant.installed": "booking",
  "access.grant.failing": "booking",
  "access.grant.retryRequested": "booking",
  "access.control.checkRequested": "named",
  "booking.booking.cancelled": "booking",
  "booking.booking.corrected": "booking",
  "booking.participant.recorded": "booking",
  "booking.participant.withdrew": "booking",
  "booking.partner.joined": "booking",
  "booking.attendance.recorded": "booking",
  "booking.doorHold.started": "booking",
  "booking.doorHold.ended": "booking",
  "booking.extended": "booking",
  "booking.attendance.cleared": "booking",
  "booking.attendance.released": "booking",
  "booking.attendance.noShowsLifted": "named",
  "booking.attendance.policyChanged": "named",
  "booking.series.created": "series",
  "booking.series.cancelled": "series",
  "booking.series.moved": "series",
  "booking.series.corrected": "series",
  "booking.waitlist.offered": "waitlistEntry"
};

function bookingSubjectLabel(entry: AuditEntry, kind: "booking" | "series", t: TFunction, language: string, timeZone: string): string {
  const period = entry.subjectPeriod;
  if (!period) return t(`audit.subject.${kind}Unresolved`, { subjectId: entry.subjectId });
  return t(`audit.subject.${kind}`, {
    courts: entry.subjectName ?? t("audit.subject.courtsUnknown"),
    period: formatBookingPeriod(period.startsAt, period.endsAt, language, timeZone)
  });
}

export function subjectLabel(entry: AuditEntry, t: TFunction, language: string, timeZone: string): string {
  if (!entry.subjectId) return t("audit.subject.instance");
  const kind = BOOKING_MODULE_SUBJECTS[entry.eventType];
  if (kind === "waitlistEntry") return entry.subjectName ?? t("audit.subject.waitlistEntry", { subjectId: entry.subjectId });
  if (kind === "booking" || kind === "series") return bookingSubjectLabel(entry, kind, t, language, timeZone);
  return entry.subjectName ?? weekdayLabel(entry, t) ?? entry.subjectId;
}
