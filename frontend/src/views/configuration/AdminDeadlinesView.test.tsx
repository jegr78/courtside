import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ApiError, api, type AdminClubConfig } from "../../api/client";
import i18n from "../../i18n";
import { UnsavedCount } from "../../test/UnsavedCount";
import { UnsavedChangesProvider } from "../../unsaved/UnsavedChangesProvider";
import { AdminDeadlinesView } from "./AdminDeadlinesView";

const stored: AdminClubConfig = {
  clubName: "Example Tennis Club",
  shortName: "Example",
  primaryColor: "#b85c38",
  accentColor: "#d7e24b",
  logoUrl: "/icon.svg",
  logoFallbackUrl: "/icon.svg",
  imprintUrl: "/imprint",
  privacyUrl: "/privacy",
  defaultLocale: "en",
  supportedLocales: ["de", "en"],
  slotMinutes: 30,
  timeZone: "Europe/Berlin",
  newAccountCredentialHours: 168,
  passwordResetCredentialHours: 24,
  passwordResetTokenMinutes: 60,
  bookingReminderHours: 24, waitlistOfferMinutes: 15, readNotificationDays: 90, accessLeadMinutes: 15, accessLagMinutes: 15, accessCodeLength: 6,
  noMembershipTypeRuleSetId: "rule-set",
  logoUploaded: false, externalBookings: false, currency: "EUR", currencyFractionDigits: 2
};

function show(configurationChanged = () => undefined) {
  render(<MemoryRouter><UnsavedChangesProvider>
    <UnsavedCount />
    <AdminDeadlinesView configurationChanged={configurationChanged} />
  </UnsavedChangesProvider></MemoryRouter>);
}

describe("AdminDeadlinesView", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
    vi.spyOn(api, "adminConfig").mockResolvedValue(stored);
  });

  it("given stored deadlines, when the page loads, then each is shown with its limits", async () => {
    // when
    show();

    // then
    expect(await screen.findByTestId("new-account-credential-hours")).toHaveValue(168);
    expect(screen.getByTestId("new-account-credential-hours")).toHaveAttribute("max", "168");
    expect(screen.getByTestId("password-reset-credential-hours")).toHaveValue(24);
    expect(screen.getByTestId("password-reset-credential-hours")).toHaveAttribute("max", "168");
    expect(screen.getByTestId("password-reset-token-minutes")).toHaveValue(60);
    expect(screen.getByTestId("booking-reminder-hours")).toHaveValue(24);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Deadlines and reminders");
  });

  it("given changed deadlines, when saving, then the request carries every other setting as it was stored", async () => {
    // given
    const changing = vi.spyOn(api, "changeAdminConfig")
      .mockResolvedValue({ ...stored, newAccountCredentialHours: 72, bookingReminderHours: 3, waitlistOfferMinutes: 15, readNotificationDays: 90, accessLeadMinutes: 15, accessLagMinutes: 15, accessCodeLength: 6 });
    const configurationChanged = vi.fn();
    show(configurationChanged);
    await screen.findByTestId("new-account-credential-hours");

    // when
    await userEvent.clear(screen.getByTestId("new-account-credential-hours"));
    await userEvent.type(screen.getByTestId("new-account-credential-hours"), "72");
    await userEvent.clear(screen.getByTestId("booking-reminder-hours"));
    await userEvent.type(screen.getByTestId("booking-reminder-hours"), "3");
    await userEvent.click(screen.getByTestId("save-deadlines"));

    // then
    expect(await screen.findByTestId("admin-save-success")).toHaveTextContent("The deadlines and reminders were saved.");
    expect(changing).toHaveBeenCalledWith({
      clubName: "Example Tennis Club", shortName: "Example", primaryColor: "#b85c38", accentColor: "#d7e24b",
      logoUrl: "/icon.svg", imprintUrl: "/imprint", privacyUrl: "/privacy", documentationUrl: undefined,
      defaultLocale: "en", slotMinutes: 30, timeZone: "Europe/Berlin", currency: "EUR", externalBookings: false,
      newAccountCredentialHours: 72, passwordResetCredentialHours: 24, passwordResetTokenMinutes: 60,
      bookingReminderHours: 3, waitlistOfferMinutes: 15, readNotificationDays: 90, accessLeadMinutes: 15, accessLagMinutes: 15, accessCodeLength: 6, noMembershipTypeRuleSetId: "rule-set"
    });
    expect(configurationChanged).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("unsaved-count")).toHaveTextContent("0"));
  });

  it("given a shorter period for read messages, when saving, then the board confirms the deletion before anything is written", async () => {
    // given
    const changing = vi.spyOn(api, "changeAdminConfig").mockResolvedValue({ ...stored, readNotificationDays: 30 });
    show();
    await screen.findByTestId("read-notification-days");
    await userEvent.clear(screen.getByTestId("read-notification-days"));
    await userEvent.type(screen.getByTestId("read-notification-days"), "30");

    // when
    await userEvent.click(screen.getByTestId("save-deadlines"));

    // then
    expect(await screen.findByTestId("read-notification-days-confirm-text")).toHaveTextContent("30 days");
    expect(changing, "nothing is written before the board confirms").not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId("read-notification-days-confirm"));
    expect(await screen.findByTestId("admin-save-success")).toBeInTheDocument();
    expect(changing).toHaveBeenCalledWith(expect.objectContaining({ readNotificationDays: 30 }));
  });

  it("given a shorter period for read messages, when the board cancels the confirmation, then nothing is written", async () => {
    // given
    const changing = vi.spyOn(api, "changeAdminConfig");
    show();
    await screen.findByTestId("read-notification-days");
    await userEvent.clear(screen.getByTestId("read-notification-days"));
    await userEvent.type(screen.getByTestId("read-notification-days"), "1");
    await userEvent.click(screen.getByTestId("save-deadlines"));

    // when
    await userEvent.click(await screen.findByTestId("read-notification-days-cancel"));

    // then
    expect(screen.queryByTestId("read-notification-days-confirm"), "the question closes").toBeNull();
    expect(changing).not.toHaveBeenCalled();
  });

  it("given another page saved the club's links after this one loaded, when the deadlines are saved, then the newer links survive", async () => {
    // given
    vi.mocked(api.adminConfig)
      .mockResolvedValueOnce(stored)
      .mockResolvedValue({ ...stored, imprintUrl: "/imprint-2", noMembershipTypeRuleSetId: "other", accessCodeLength: 4 });
    const changing = vi.spyOn(api, "changeAdminConfig").mockResolvedValue({ ...stored, bookingReminderHours: 3, waitlistOfferMinutes: 15, readNotificationDays: 90, accessLeadMinutes: 15, accessLagMinutes: 15, accessCodeLength: 6 });
    show();
    await screen.findByTestId("booking-reminder-hours");

    // when
    await userEvent.clear(screen.getByTestId("booking-reminder-hours"));
    await userEvent.type(screen.getByTestId("booking-reminder-hours"), "3");
    await userEvent.click(screen.getByTestId("save-deadlines"));

    // then
    await waitFor(() => expect(changing).toHaveBeenCalledTimes(1));
    expect(changing.mock.calls[0][0], "fields the page does not own are read again just before the write")
      .toMatchObject({ imprintUrl: "/imprint-2", noMembershipTypeRuleSetId: "other", bookingReminderHours: 3, waitlistOfferMinutes: 15, readNotificationDays: 90, accessCodeLength: 4 });
  });

  it("given the configuration cannot be read again, when the deadlines are saved, then nothing is written and the failure is shown", async () => {
    // given
    vi.mocked(api.adminConfig)
      .mockResolvedValueOnce(stored)
      .mockRejectedValue(new ApiError(503));
    const changing = vi.spyOn(api, "changeAdminConfig");
    show();
    await screen.findByTestId("booking-reminder-hours");
    await userEvent.type(screen.getByTestId("booking-reminder-hours"), "0");

    // when
    await userEvent.click(screen.getByTestId("save-deadlines"));

    // then
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(changing, "a write built on an unread configuration could revert another page").not.toHaveBeenCalled();
  });

  it("given the deadlines page, when it loads, then the club's identity, rules and access settings are not on it", async () => {
    // when
    show();
    await screen.findByTestId("new-account-credential-hours");

    // then
    for (const elsewhere of ["club-name", "primary-color-value", "logo-file", "time-zone", "slot-minutes",
      "no-membership-type-rule-set", "save-club-config", "access-lead-minutes", "access-lag-minutes", "access-code-length"]) {
      expect(screen.queryByTestId(elsewhere), `${elsewhere} belongs to another surface`).not.toBeInTheDocument();
    }
  });

  it("given the short numeric fields, when the page is laid out, then they share rows instead of each spanning the page", async () => {
    // when
    show();
    await screen.findByTestId("new-account-credential-hours");

    // then
    expect(screen.getByTestId("deadline-fields")).toHaveClass("md:grid-cols-2");
    expect(screen.getByTestId("booking-reminder-hours"), "a number of hours needs no full-width input").toHaveClass("max-w-32");
  });

  it("given an edited deadline, when it is read, then it says the change is not saved", async () => {
    // given
    show();
    await screen.findByTestId("password-reset-token-minutes");

    // when
    await userEvent.type(screen.getByTestId("password-reset-token-minutes"), "0");

    // then
    expect(await screen.findByTestId("unsaved-mark-deadlines")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("unsaved-count")).toHaveTextContent("1"));
  });

  it("given an edited deadline, when it is discarded, then the stored value returns and nothing is left unsaved", async () => {
    // given
    show();
    await screen.findByTestId("password-reset-token-minutes");
    await userEvent.type(screen.getByTestId("password-reset-token-minutes"), "0");

    // when
    await userEvent.click(screen.getByTestId("discard-deadlines"));

    // then
    expect(screen.getByTestId("password-reset-token-minutes")).toHaveValue(60);
    expect(screen.queryByTestId("save-deadlines")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("unsaved-count")).toHaveTextContent("0"));
  });

  it("given untouched deadlines, when the page loads, then no save is offered", async () => {
    // when
    show();
    await screen.findByTestId("password-reset-token-minutes");

    // then
    expect(screen.queryByTestId("save-deadlines")).not.toBeInTheDocument();
  });

  it("given the API rejects a deadline, when saving, then its validation code is reported", async () => {
    // given
    vi.spyOn(api, "changeAdminConfig").mockRejectedValue(new ApiError(400, {
      type: "urn:courtside:error:validation",
      title: "Validation failed",
      status: 400,
      fieldErrors: [{ field: "passwordResetTokenMinutes", code: "validation.Max", params: { value: 1440 } }]
    }));
    show();
    await screen.findByTestId("password-reset-token-minutes");
    await userEvent.type(screen.getByTestId("password-reset-token-minutes"), "0");

    // when
    await userEvent.click(screen.getByTestId("save-deadlines"));

    // then
    expect(await screen.findByRole("alert")).toHaveTextContent("1440");
    expect(screen.getByTestId("unsaved-mark-deadlines"), "a refused save leaves the work unsaved").toBeVisible();
  });

  it("given the configuration cannot load, when opening the page, then the failure replaces the loading state", async () => {
    // given
    vi.spyOn(api, "adminConfig").mockRejectedValue(new Error("unavailable"));

    // when
    show();

    // then
    expect(await screen.findByRole("alert")).toHaveTextContent("That did not work. Please try again.");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByTestId("save-deadlines")).not.toBeInTheDocument();
  });
});

describe("AdminDeadlinesView waitlist offer window", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
    vi.spyOn(api, "adminConfig").mockResolvedValue(stored);
  });

  it("given a changed offer window, when saving, then the request carries the minutes the board chose", async () => {
    // given
    const changing = vi.spyOn(api, "changeAdminConfig").mockResolvedValue({ ...stored, waitlistOfferMinutes: 30, readNotificationDays: 90, accessLeadMinutes: 15, accessLagMinutes: 15, accessCodeLength: 6 });
    show();
    const field = await screen.findByTestId("waitlist-offer-minutes");
    expect(field).toHaveValue(15);
    expect(field).toHaveAttribute("max", "1440");
    expect(field).toHaveAccessibleName("Waitlist offer window (minutes)");

    // when
    await userEvent.clear(field);
    await userEvent.type(field, "30");
    await userEvent.click(screen.getByTestId("save-deadlines"));

    // then
    await waitFor(() => expect(changing).toHaveBeenCalledWith(expect.objectContaining({ waitlistOfferMinutes: 30, readNotificationDays: 90, accessLeadMinutes: 15, accessLagMinutes: 15, accessCodeLength: 6 })));
    expect(await screen.findByTestId("admin-save-success")).toHaveTextContent("The deadlines and reminders were saved.");
  });
  it("given a changed period for read messages, when saving, then the request carries the days the board chose", async () => {
    // given
    const changing = vi.spyOn(api, "changeAdminConfig").mockResolvedValue({ ...stored, readNotificationDays: 180 });
    show();
    const field = await screen.findByTestId("read-notification-days");
    expect(field).toHaveValue(90);
    expect(field).toHaveAttribute("min", "1");
    expect(field).toHaveAttribute("max", "3650");
    expect(field).toHaveAccessibleName("Delete read messages after (days)");

    // when
    await userEvent.clear(field);
    await userEvent.type(field, "180");
    await userEvent.click(screen.getByTestId("save-deadlines"));

    // then
    await waitFor(() => expect(changing).toHaveBeenCalledWith(expect.objectContaining({ readNotificationDays: 180 })));
  });

  it("given a save that is still running, when another deadline is typed, then the answer keeps it and it stays unsaved", async () => {
    // given
    let answer: (written: AdminClubConfig) => void = () => undefined;
    const changing = vi.spyOn(api, "changeAdminConfig").mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    show();
    const reminder = await screen.findByTestId("booking-reminder-hours");
    await userEvent.clear(screen.getByTestId("new-account-credential-hours"));
    await userEvent.type(screen.getByTestId("new-account-credential-hours"), "72");
    await userEvent.click(screen.getByTestId("save-deadlines"));
    await waitFor(() => expect(changing).toHaveBeenCalled());

    // when
    await userEvent.clear(reminder);
    await userEvent.type(reminder, "3");
    answer({ ...stored, newAccountCredentialHours: 72 });

    // then
    await waitFor(() => expect(screen.getByTestId("save-deadlines")).toBeEnabled());
    expect(reminder).toHaveValue(3);
    expect(screen.getByTestId("new-account-credential-hours")).toHaveValue(72);
    expect(screen.getByTestId("unsaved-count")).toHaveTextContent("1");
  });
});
