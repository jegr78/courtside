import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Link, MemoryRouter } from "react-router-dom";
import { api, ApiError, type AuditEntry, type ClubConfig } from "../api/client";
import i18n from "../i18n";
import de from "../locales/de";
import en from "../locales/en";
import { ClubConfigurationProvider } from "../club/ClubConfigurationProvider";
import { WithClubConfiguration } from "../test/ClubConfiguration";
import { expectTableRolesIndependentOfLayout } from "../test/tableRoles";
import { formatBookingPeriod } from "../time/clubZone";
import { AdminAuditView } from "./AdminAuditView";

const courtAdded: AuditEntry = {
  id: "11111111-1111-1111-1111-111111111111",
  occurredAt: "2026-08-20T12:00:00Z",
  eventType: "facility.court.added",
  parameters: { number: 7 },
  subjectId: "22222222-2222-2222-2222-222222222222",
  subjectName: "Centre Court",
  actorAccountId: "33333333-3333-3333-3333-333333333333",
  actorUsername: "doe.jane"
};

const clubConfig: ClubConfig = {
  clubName: "Example Tennis Club", primaryColor: "#000000", accentColor: "#ffffff",
  logoUrl: null, imprintUrl: null, defaultLocale: "en", supportedLocales: ["de", "en"],
  slotMinutes: 60, timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
};

function show({ club = clubConfig, at = "/admin/audit" }: { club?: ClubConfig; at?: string } = {}) {
  render(<MemoryRouter initialEntries={[at]}><WithClubConfiguration club={club}><AdminAuditView /></WithClubConfiguration></MemoryRouter>);
}

function row(entryId: string): HTMLElement {
  const found = screen.getAllByTestId("audit-row")
    .find((element) => element.getAttribute("data-entry-id") === entryId);
  if (!found) throw new Error(`No audit row rendered for entry ${entryId}`);
  return found;
}

describe("AdminAuditView", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
  });

  it("given an entry, when the log is shown, then its row names the change, the subject and the actor", async () => {
    // given
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    const entryRow = row(courtAdded.id);
    expect(within(entryRow).getByTestId("audit-message")).toHaveTextContent("Court 7 added");
    expect(within(entryRow).getByTestId("audit-subject")).toHaveTextContent("Centre Court");
    expect(within(entryRow).getByTestId("audit-actor")).toHaveTextContent("doe.jane");
  });

  it("given an entry on a phone, when its card is read, then every audit field carries its label", async () => {
    // given
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });

    // when
    show();
    const entry = await screen.findByTestId("audit-row");

    // then
    expect(entry).toHaveClass("grid");
    for (const [testId, label] of [
      ["audit-label-occurred-at", "Occurred"],
      ["audit-label-change", "Change"],
      ["audit-label-subject", "Subject"],
      ["audit-label-actor", "Actor"]
    ]) {
      expect(within(entry).getByTestId(testId)).toHaveTextContent(label);
      expect(within(entry).getByTestId(testId)).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("given an entry, when the log is rendered, then its table keeps its roles whatever layout the screen gives it", async () => {
    // given
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    expectTableRolesIndependentOfLayout(screen.getByRole("table"));
  });

  it("given an entry with no actor, when it is shown, then the actor names the system", async () => {
    // given
    const entry: AuditEntry = { ...courtAdded, actorAccountId: null, actorUsername: null };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    expect(within(row(entry.id)).getByTestId("audit-actor")).toHaveTextContent("System");
  });

  it("given an actor whose account was erased, when it is shown, then the raw account id is used, not the system", async () => {
    // given
    const entry: AuditEntry = { ...courtAdded, actorUsername: null };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    const actor = within(row(entry.id)).getByTestId("audit-actor");
    expect(actor).toHaveTextContent(entry.actorAccountId!);
    expect(actor).not.toHaveTextContent("System");
  });

  it("given a subject whose entity was removed, when it is shown, then the subject id stands in for it", async () => {
    // given
    const entry: AuditEntry = { ...courtAdded, subjectName: null };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    expect(within(row(entry.id)).getByTestId("audit-subject")).toHaveTextContent(entry.subjectId ?? "");
  });

  it("given an export of the message log, when it is shown, then it names that log and the whole instance as its subject", async () => {
    // given
    const entry: AuditEntry = {
      ...courtAdded, eventType: "dataexchange.log.exported", parameters: { log: "messages", from: null, to: null },
      subjectId: null, subjectName: null
    };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    expect(within(row(entry.id)).getByTestId("audit-message")).toHaveTextContent("Message log exported");
    expect(within(row(entry.id)).getByTestId("audit-subject")).toHaveTextContent("Whole instance");
  });

  it("given a changed message wording, when it is shown, then the change names the message and its language", async () => {
    // given
    const entry: AuditEntry = {
      ...courtAdded, eventType: "notification.template.changed",
      parameters: { kind: "ACCOUNT_USERNAME_REMINDER", language: "de" }
    };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    expect(within(row(entry.id)).getByTestId("audit-message"))
      .toHaveTextContent("Wording of \"Username reminder\" (de) changed");
  });

  it("given a booking entry, when it is shown, then the subject cell names its courts and its slot in the club time zone", async () => {
    // given
    const entry: AuditEntry = {
      ...courtAdded, eventType: "booking.booking.cancelled", parameters: {}, subjectName: "Centre Court, Back Court",
      subjectPeriod: { startsAt: "2026-05-13T16:00:00Z", endsAt: "2026-05-13T17:00:00Z" }
    };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show({ club: { ...clubConfig, timeZone: "America/New_York" } });
    await screen.findByTestId("audit-row");

    // then
    const subject = within(row(entry.id)).getByTestId("audit-subject");
    expect(subject).toHaveTextContent(
      `Centre Court, Back Court, ${formatBookingPeriod("2026-05-13T16:00:00Z", "2026-05-13T17:00:00Z", "en", "America/New_York")}`);
    expect(subject).not.toHaveTextContent(formatBookingPeriod("2026-05-13T16:00:00Z", "2026-05-13T17:00:00Z", "en", "UTC"));
    expect(subject).not.toHaveTextContent(entry.subjectId ?? "");
  });

  it("given a series entry, when it is shown, then the subject cell names it a series with its courts and first appointment", async () => {
    // given
    const entry: AuditEntry = {
      ...courtAdded, eventType: "booking.series.moved", parameters: {}, subjectName: "Back Court",
      subjectPeriod: { startsAt: "2026-05-14T16:00:00Z", endsAt: "2026-05-14T17:30:00Z" }
    };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    expect(within(row(entry.id)).getByTestId("audit-subject")).toHaveTextContent(
      `Series, Back Court, from ${formatBookingPeriod("2026-05-14T16:00:00Z", "2026-05-14T17:30:00Z", "en", "Europe/Berlin")}`);
  });

  it.each([
    ["booking.booking.cancelled", "Booking not found"],
    ["booking.participant.recorded", "Booking not found"],
    ["booking.series.cancelled", "Series not found"]
  ])("given a %s entry nothing resolves, when it is shown, then the subject cell says %s and keeps the identifier to follow up", async (eventType, label) => {
    // given
    const entry: AuditEntry = { ...courtAdded, eventType, parameters: {}, subjectName: null, subjectPeriod: null };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    const subject = within(row(entry.id)).getByTestId("audit-subject");
    expect(subject).toHaveTextContent(`${label}: ${entry.subjectId}`);
    expect(subject).not.toHaveTextContent(/deleted/i);
  });

  it("given a waitlist offer, when it is shown, then the subject cell names a waitlist entry and never a missing booking", async () => {
    // given
    const entry: AuditEntry = {
      ...courtAdded, eventType: "booking.waitlist.offered", parameters: {}, subjectName: null, subjectPeriod: null
    };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    const subject = within(row(entry.id)).getByTestId("audit-subject");
    expect(subject).toHaveTextContent(`Waitlist entry ${entry.subjectId}`);
    expect(subject, "the subject is a waitlist entry, not a booking").not.toHaveTextContent(/booking/i);
  });

  it("given a German reader and a series nothing resolves, when it is shown, then the subject cell says so in German beside the identifier", async () => {
    // given
    await i18n.changeLanguage("de");
    const entry: AuditEntry = { ...courtAdded, eventType: "booking.series.created", parameters: {}, subjectName: null };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    expect(within(row(entry.id)).getByTestId("audit-subject")).toHaveTextContent(`Serie nicht auffindbar: ${entry.subjectId}`);
  });

  it("given an opening-hours entry with no subject name, when it is shown, then the subject cell names the weekday, translated", async () => {
    // given
    const entry: AuditEntry = {
      ...courtAdded, eventType: "facility.openingHours.closed", parameters: { dayOfWeek: 6 }, subjectName: null
    };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    expect(within(row(entry.id)).getByTestId("audit-subject")).toHaveTextContent("Saturday");
  });

  it("given an opening-hours entry whose weekday is out of range, when it is shown, then no message key reaches the subject cell", async () => {
    // given
    const entry: AuditEntry = {
      ...courtAdded, eventType: "facility.openingHours.closed", parameters: { dayOfWeek: 9 }, subjectName: null
    };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    expect(within(row(entry.id)).getByTestId("audit-subject")).toHaveTextContent(entry.subjectId ?? "");
  });

  it("given the occurred-at cell, when the club has its own time zone and the browser has a language, then both are honoured, never the browser's own zone", async () => {
    // given
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });
    await i18n.changeLanguage("de");

    // when
    show({ club: { ...clubConfig, timeZone: "America/New_York" } });
    await screen.findByTestId("audit-row");

    // then
    const expected = new Intl.DateTimeFormat("de", { dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York" })
      .format(new Date(courtAdded.occurredAt));
    expect(within(row(courtAdded.id)).getByTestId("audit-occurred-at")).toHaveTextContent(expected);
  });

  // A club nobody can read used to leave the column on UTC, which reads as a time the change never
  // happened at.
  it("given a club that cannot be read, when the log is shown, then the failure is named and no row states a time", async () => {
    // given
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });
    vi.spyOn(api, "config").mockRejectedValue(new Error("unreachable"));

    // when
    render(<MemoryRouter><ClubConfigurationProvider><AdminAuditView /></ClubConfigurationProvider></MemoryRouter>);

    // then
    expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("error.generic"));
    expect(screen.queryByTestId("audit-row")).not.toBeInTheDocument();
  });

  it.each([
    ["facility.openingHours.set", { dayOfWeek: 1, opensAt: "08:00:00", closesAt: "22:00:00" }, "Opening hours set: Monday, 8:00 AM to 10:00 PM"],
    ["facility.openingHours.closed", { dayOfWeek: 7 }, "Sunday closed"],
    ["facility.openingPeriod.set", { kind: "HOLIDAY", startsOn: "2026-12-25", endsOn: "2026-12-26" }, "Holiday set: 2026-12-25 to 2026-12-26"],
    ["facility.courtClosure.removed", { number: 2, startsOn: "2026-06-01", endsOn: "2026-06-30" }, "Closure of court 2 removed: 2026-06-01 to 2026-06-30"],
    ["card.participantCard.added", { capacity: 4 }, "Participant card with capacity 4 added"],
    ["card.participantCard.added", { capacity: null }, "Participant card with no capacity limit added"],
    ["config.club.localeChanged", { defaultLocale: "de" }, "Default language changed to de"],
    ["config.club.slotDurationChanged", { slotMinutes: 30 }, "Slot duration changed to 30 minutes"],
    ["config.club.timeZoneChanged", { timeZone: "Europe/Berlin" }, "Time zone changed to Europe/Berlin"],
    ["rules.definition.set", { ruleType: "ADVANCE_WINDOW", params: { maxDays: 14 } }, "Rule Advance booking window set: Maximum days in advance: 14"],
    ["rules.definition.removed", { ruleType: "ADVANCE_WINDOW" }, "Rule Advance booking window removed"],
    ["booking.attendance.recorded", { outcome: "NO_SHOW" }, "Attendance recorded: No-show"],
    ["booking.attendance.noShowsLifted", { lifted: 2 }, "2 no-shows lifted"],
    ["roster.membership.written", { startedOn: "2026-01-01" }, "Membership recorded from 2026-01-01"],
    ["roster.membership.written", { startedOn: null }, "Membership recorded"],
    ["card.bookingCard.changed", { changedFields: ["label", "guestFeeMinor"] }, /^Booking card changed$/],
    ["card.bookingCard.changed", { changedFields: [] }, /^Booking card changed$/],
    ["config.club.changed", { changedFields: ["currency", "noMembershipTypeRuleSetId"] }, "Club configuration changed: Currency, Rule set for people without a membership type"],
    ["config.club.changed", { changedFields: ["externalBookings"] }, "Club configuration changed: Admit external bookings"],
    ["credit.entry.recorded", { kind: "PAYOUT", amountMinor: -1250, currency: "EUR", currencyFractionDigits: 2 }, "Credit ledger entry recorded: Payout of €12.50"],
    ["credit.entry.recorded", { kind: "CREDIT", amountMinor: 500, currency: "EUR", currencyFractionDigits: 2 }, "Credit ledger entry recorded: Credit of €5.00"],
    ["payment.paypal.settings.changed", { environment: "LIVE", enabled: true, clientIdChanged: true, secretReplaced: false },
      "PayPal settings changed: Live, PayPal payment on, client id changed, secret kept"],
    ["payment.paypal.settings.changed", { environment: "SANDBOX", enabled: false, clientIdChanged: false, secretReplaced: true },
      "PayPal settings changed: Sandbox, PayPal payment off, client id unchanged, secret replaced"],
    ["payment.paypal.credentials.removed", {}, "PayPal credentials removed"]
  ])("given a %s event, when it is shown, then its interpolated values are resolved, not left as template text", async (eventType, parameters, expected) => {
    // given
    const entry: AuditEntry = { ...courtAdded, eventType, parameters };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    expect(within(row(entry.id)).getByTestId("audit-message")).toHaveTextContent(expected);
    expect(within(row(entry.id)).getByTestId("audit-message")).not.toHaveTextContent("{{");
  });

  it.each([
    ["facility.court.availabilityChanged", { active: true }, "Court activated"],
    ["facility.court.availabilityChanged", { active: false }, "Court deactivated"],
    ["card.bookingCard.availabilityChanged", { active: true }, "Booking card activated"],
    ["card.bookingCard.availabilityChanged", { active: false }, "Booking card deactivated"],
    ["card.participantCard.availabilityChanged", { active: true }, "Participant card activated"],
    ["card.participantCard.availabilityChanged", { active: false }, "Participant card deactivated"],
    ["rules.ruleSet.availabilityChanged", { active: true }, "Rule set activated"],
    ["rules.ruleSet.availabilityChanged", { active: false }, "Rule set deactivated"],
    ["roster.membershipType.availabilityChanged", { active: true }, "Membership type activated"],
    ["roster.membershipType.availabilityChanged", { active: false }, "Membership type deactivated"],
    ["roster.account.availabilityChanged", { enabled: true }, "Account enabled"],
    ["roster.account.availabilityChanged", { enabled: false }, "Account disabled"]
  ])("given a %s event with %j, when it is shown, then it reads %j", async (eventType, parameters, expected) => {
    // given
    const entry: AuditEntry = { ...courtAdded, eventType, parameters };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [entry], nextCursor: null });

    // when
    show();
    await screen.findByTestId("audit-row");

    // then
    expect(within(row(entry.id)).getByTestId("audit-message")).toHaveTextContent(expected);
  });

  it("given a further page, when reading it, then its entries are appended", async () => {
    // given
    const second: AuditEntry = { ...courtAdded, id: "44444444-4444-4444-4444-444444444444" };
    const audit = vi.spyOn(api, "audit")
      .mockResolvedValueOnce({ entries: [courtAdded], nextCursor: courtAdded.id })
      .mockResolvedValueOnce({ entries: [second], nextCursor: null });
    show();
    const user = userEvent.setup();

    // when
    await user.click(await screen.findByTestId("audit-load-more"));

    // then
    expect(audit).toHaveBeenNthCalledWith(2, courtAdded.id, 50, undefined);
    expect(await screen.findAllByTestId("audit-row")).toHaveLength(2);
    expect(within(row(second.id)).getByTestId("audit-message")).toBeInTheDocument();
    expect(screen.queryByTestId("audit-load-more")).not.toBeInTheDocument();
  });

  it("given search criteria, when applying them and loading more, then private terms stay in the request body and the filters stay active", async () => {
    // given
    const second: AuditEntry = { ...courtAdded, id: "44444444-4444-4444-4444-444444444444" };
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });
    const searchAudit = vi.spyOn(api, "searchAudit")
      .mockResolvedValueOnce({ entries: [courtAdded], nextCursor: courtAdded.id })
      .mockResolvedValueOnce({ entries: [second], nextCursor: null });
    show();
    const user = userEvent.setup();
    await screen.findByTestId("audit-row");

    // when
    await user.type(screen.getByTestId("audit-filter-query"), "Jane Doe");
    await user.selectOptions(screen.getByTestId("audit-filter-event-type"), "roster.account.rolesChanged");
    fireEvent.change(screen.getByTestId("audit-filter-from"), { target: { value: "2026-09-19T10:00" } });
    await user.click(screen.getByTestId("audit-filter-apply"));
    await user.click(await screen.findByTestId("audit-load-more"));

    // then
    expect(searchAudit).toHaveBeenNthCalledWith(1, expect.objectContaining({
      query: "Jane Doe", eventType: "roster.account.rolesChanged",
      from: "2026-09-19T10:00:00+02:00", limit: 50
    }));
    expect(searchAudit).toHaveBeenNthCalledWith(2, expect.objectContaining({
      query: "Jane Doe", eventType: "roster.account.rolesChanged", cursor: courtAdded.id, limit: 50
    }));
    expect(screen.getByTestId("audit-filter-query")).toHaveValue("Jane Doe");
  });

  it.each([
    ["en", "Court added", "All changes"],
    ["de", "Platz angelegt", "Alle Änderungen"]
  ])("given the %s change log, when its kinds of change are offered, then each reads as a label in alphabetical order", async (language, courtAddedLabel, unfiltered) => {
    // given
    await i18n.changeLanguage(language);
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [], nextCursor: null });

    // when
    show();
    const options = within(await screen.findByTestId("audit-filter-event-type")).getAllByRole<HTMLOptionElement>("option");

    // then
    expect(options[0].value, "the first choice leaves the log unfiltered").toBe("");
    expect(options[0]).toHaveTextContent(unfiltered);
    const kinds = options.slice(1);
    const bundle = language === "de" ? de : en;
    expect(kinds.map((option) => option.value).sort(), "every audited kind of change is offered")
      .toEqual(Object.keys(bundle).filter((key) => key.startsWith("audit.eventType.")).map((key) => key.slice("audit.eventType.".length)).sort());
    expect(kinds.find((option) => option.value === "facility.court.added")).toHaveTextContent(courtAddedLabel);
    expect(kinds.filter((option) => /\w\.\w/.test(option.text)).map((option) => option.text), "no choice shows an identifier").toEqual([]);
    const labels = kinds.map((option) => option.text);
    expect(labels, "the kinds are sorted by their label").toEqual([...labels].sort((left, right) => left.localeCompare(right, language)));
  });

  it("given a chosen kind of change, when the language changes, then the choice stays and reads in the new language", async () => {
    // given
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [], nextCursor: null });
    show();
    const user = userEvent.setup();
    const filter = await screen.findByTestId("audit-filter-event-type");
    await user.selectOptions(filter, "facility.court.added");

    // when
    await act(() => i18n.changeLanguage("de"));

    // then
    expect(filter).toHaveValue("facility.court.added");
    expect(within(filter).getAllByRole<HTMLOptionElement>("option").find((option) => option.selected)).toHaveTextContent("Platz angelegt");
  });

  it("given active filters, when clearing them, then the unfiltered first page is restored", async () => {
    // given
    vi.spyOn(api, "searchAudit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });
    const audit = vi.spyOn(api, "audit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });
    show();
    const user = userEvent.setup();
    await screen.findByTestId("audit-row");
    await user.type(screen.getByTestId("audit-filter-query"), "Jane");
    await user.selectOptions(screen.getByTestId("audit-filter-event-type"), "facility.court.added");
    await user.click(screen.getByTestId("audit-filter-apply"));

    // when
    await user.click(screen.getByTestId("audit-filter-clear"));

    // then
    await waitFor(() => expect(audit).toHaveBeenLastCalledWith(undefined, 50, undefined));
    expect(screen.getByTestId("audit-filter-query")).toHaveValue("");
    expect(screen.getByTestId("audit-filter-event-type")).toHaveValue("");
  });

  it("given a time filter in use, when the filters are cleared, then both time filters show as empty again", async () => {
    // given
    vi.spyOn(api, "searchAudit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });
    show();
    const user = userEvent.setup();
    await screen.findByTestId("audit-row");
    expect(screen.getByTestId("audit-filter-from"), "an unused filter starts empty").toHaveAttribute("data-empty", "true");
    fireEvent.change(screen.getByTestId("audit-filter-from"), { target: { value: "2026-09-19T10:00" } });
    expect(screen.getByTestId("audit-filter-from"), "a chosen time is shown").not.toHaveAttribute("data-empty");

    // when
    await user.click(screen.getByTestId("audit-filter-clear"));

    // then
    for (const testId of ["audit-filter-from", "audit-filter-to"]) {
      expect(screen.getByTestId(testId), `${testId} no longer looks active`).toHaveAttribute("data-empty", "true");
      expect(screen.getByTestId(testId), `${testId} is announced as not set`).toHaveAccessibleDescription(/Not set/);
    }
  });

  it("given a broad search reaches the server scan limit, when its page is shown, then it is not presented as complete", async () => {
    // given
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });
    vi.spyOn(api, "searchAudit").mockResolvedValue({
      entries: [], nextCursor: null, searchIncomplete: true
    });
    show();
    const user = userEvent.setup();
    await screen.findByTestId("audit-row");

    // when
    await user.type(screen.getByTestId("audit-filter-query"), "rare value");
    await user.click(screen.getByTestId("audit-filter-apply"));

    // then
    const notice = await screen.findByTestId("audit-search-incomplete");
    expect(notice).toHaveTextContent("Narrow the kind of change or time range");
    expect(notice, "a bounded search is a caution, not a failure").toHaveAttribute("role", "status");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("given the filtered search is refused, when applying it, then the failure is shown and the existing page remains", async () => {
    // given
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });
    vi.spyOn(api, "searchAudit").mockRejectedValue(new Error("unavailable"));
    show();
    const user = userEvent.setup();
    await screen.findByTestId("audit-row");

    // when
    await user.type(screen.getByTestId("audit-filter-query"), "Jane");
    await user.click(screen.getByTestId("audit-filter-apply"));

    // then
    expect(await screen.findByRole("alert")).toHaveTextContent("That did not work. Please try again.");
    expect(screen.getByTestId("audit-row")).toBeInTheDocument();
  });

  it("given a local time skipped by daylight saving, when applying it, then the failure is shown without calling the search", async () => {
    // given
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });
    const searchAudit = vi.spyOn(api, "searchAudit");
    show();
    const user = userEvent.setup();
    await screen.findByTestId("audit-row");

    // when
    fireEvent.change(screen.getByTestId("audit-filter-from"), { target: { value: "2026-03-29T02:30" } });
    await user.click(screen.getByTestId("audit-filter-apply"));

    // then
    expect(await screen.findByRole("alert")).toHaveTextContent("That did not work. Please try again.");
    expect(searchAudit).not.toHaveBeenCalled();
  });

  it("given a page already loaded through 'load more', when the language changes, then the collected pages are not thrown away", async () => {
    // given
    const second: AuditEntry = { ...courtAdded, id: "44444444-4444-4444-4444-444444444444" };
    const audit = vi.spyOn(api, "audit")
      .mockResolvedValueOnce({ entries: [courtAdded], nextCursor: courtAdded.id })
      .mockResolvedValueOnce({ entries: [second], nextCursor: null });
    show();
    const user = userEvent.setup();
    await user.click(await screen.findByTestId("audit-load-more"));
    expect(await screen.findAllByTestId("audit-row")).toHaveLength(2);

    // when
    await i18n.changeLanguage("de");

    // then
    await waitFor(() => expect(screen.getAllByTestId("audit-row")).toHaveLength(2));
    expect(audit).toHaveBeenCalledTimes(2);
  });

  it("given nobody has changed anything yet, when the log is read, then the empty state says so", async () => {
    // given
    vi.spyOn(api, "audit").mockResolvedValue({ entries: [], nextCursor: null });

    // when
    show();

    // then
    expect(await screen.findByTestId("audit-empty")).toHaveTextContent(
      "Administrative changes appear here. Change club settings, people or facilities to create the first entry."
    );
    expect(screen.queryByTestId("audit-load-more")).not.toBeInTheDocument();
  });

  it("given a subject the address names but the instance refuses, when the log is opened, then the refusal is shown instead of an unfiltered log", async () => {
    // given
    const refused = vi.spyOn(api, "audit").mockRejectedValue(new ApiError(400, {
      type: "urn:courtside:error:parameter-type-mismatch", title: "Bad Request", status: 400,
      detail: "The parameter subjectId is not of the expected type"
    }));

    // when
    show({ at: "/admin/audit?subjectId=not-a-subject" });

    // then
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(refused).toHaveBeenCalledWith(undefined, 50, "not-a-subject");
    expect(screen.queryAllByTestId("audit-row")).toHaveLength(0);
  });

  it("given the log cannot load, when opening the view, then the failure replaces the loading state", async () => {
    // given
    vi.spyOn(api, "audit").mockRejectedValue(new Error("unavailable"));

    // when
    show();

    // then
    expect(await screen.findByRole("alert")).toHaveTextContent("That did not work. Please try again.");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("given a subject in the address, when the log is opened, then only that subject is asked for", async () => {
    // given
    const audit = vi.spyOn(api, "audit").mockResolvedValue({ entries: [courtAdded], nextCursor: null });

    // when
    show({ at: "/admin/audit?subjectId=subject-1" });

    // then
    await waitFor(() => expect(audit).toHaveBeenCalledWith(undefined, 50, "subject-1"));
  });

  it("given a subject in the address, when a further page is read, then it stays narrowed to that subject", async () => {
    // given
    const audit = vi.spyOn(api, "audit")
      .mockResolvedValueOnce({ entries: [courtAdded], nextCursor: "cursor-1" })
      .mockResolvedValueOnce({ entries: [], nextCursor: null });
    show({ at: "/admin/audit?subjectId=subject-1" });
    await screen.findByTestId("audit-load-more");

    // when
    await userEvent.click(screen.getByTestId("audit-load-more"));

    // then
    await waitFor(() => expect(audit).toHaveBeenLastCalledWith("cursor-1", 50, "subject-1"));
  });

  it("given a filtered log of one person, when the whole log is opened, then the filter is gone and further entries come from the whole log", async () => {
    // given
    const audit = vi.spyOn(api, "audit").mockResolvedValue({ entries: [courtAdded], nextCursor: "next" });
    const searchAudit = vi.spyOn(api, "searchAudit").mockResolvedValue({ entries: [courtAdded], nextCursor: "next" });
    render(<MemoryRouter initialEntries={["/admin/audit?subjectId=person-1"]}><Link data-testid="whole-log" to="/admin/audit" />
      <WithClubConfiguration club={clubConfig}><AdminAuditView /></WithClubConfiguration></MemoryRouter>);
    await userEvent.type(await screen.findByTestId("audit-filter-query"), "court");
    await userEvent.click(screen.getByTestId("audit-filter-apply"));
    await waitFor(() => expect(searchAudit).toHaveBeenCalledTimes(1));

    // when
    await userEvent.click(screen.getByTestId("whole-log"));
    await userEvent.click(await screen.findByTestId("audit-load-more"));

    // then
    expect(screen.getByTestId("audit-filter-query")).toHaveValue("");
    await waitFor(() => expect(audit).toHaveBeenLastCalledWith("next", 50, undefined));
    expect(searchAudit, "the old filter is not asked again").toHaveBeenCalledTimes(1);
  });
});
