import { Profiler } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { ApiError, api } from "../api/client";
import i18n from "../i18n";
import { WeekView } from "./WeekView";
import { BookingDialog } from "./BookingDialog";
import * as clubZone from "../time/clubZone";

const courts = [
  { id: "11111111-1111-1111-1111-111111111111", number: 1, name: "Centre Court" },
  { id: "22222222-2222-2222-2222-222222222222", number: 2, name: null }
];

const clubInstant = (time: string) => new Date(`2026-08-10T${time}:00+02:00`);

function freeSlot(courtNumber: number, slot: string) {
  return screen.getAllByTestId("free-slot").find((candidate) =>
    candidate.dataset.courtNumber === String(courtNumber) && candidate.dataset.slot === slot
  )!;
}

async function findFreeSlot(courtNumber: number, slot: string) {
  await screen.findAllByTestId("free-slot");
  return freeSlot(courtNumber, slot);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve };
}

beforeEach(async () => {
  vi.restoreAllMocks();
  await i18n.changeLanguage("en");
  vi.spyOn(api, "bookingGrid").mockResolvedValue({
    timeZone: "Europe/Berlin",
    slotMinutes: 30,
    openingWeeks: [], openingPeriods: [], courtClosures: [],
    openingHours: [
      { dayOfWeek: "MONDAY", opensAt: "08:00:00", closesAt: "22:00:00" },
      { dayOfWeek: "TUESDAY", opensAt: "08:00:00", closesAt: "22:00:00" },
      { dayOfWeek: "WEDNESDAY", opensAt: "08:00:00", closesAt: "22:00:00" },
      { dayOfWeek: "THURSDAY", opensAt: "08:00:00", closesAt: "22:00:00" },
      { dayOfWeek: "FRIDAY", opensAt: "08:00:00", closesAt: "22:00:00" },
      { dayOfWeek: "SATURDAY", opensAt: "08:00:00", closesAt: "22:00:00" },
      { dayOfWeek: "SUNDAY", opensAt: "08:00:00", closesAt: "22:00:00" }
    ]
  });
  vi.spyOn(api, "courts").mockResolvedValue(courts);
  vi.spyOn(api, "bookingCards").mockResolvedValue([{
    id: "55555555-5555-5555-5555-555555555555",
    label: "Member booking",
    color: "#b85c38",
    allowedPlayerCounts: [2, 4],
    guestAllowed: true, guestFeeMinor: 0, externalPriceMinor: 0
  }]);
  vi.spyOn(api, "dependantBookingCards").mockResolvedValue([{
    id: "55555555-5555-5555-5555-555555555555",
    label: "Member booking",
    color: "#b85c38",
    allowedPlayerCounts: [2, 4],
    guestAllowed: true, guestFeeMinor: 0, externalPriceMinor: 0
  }]);
  vi.spyOn(api, "bookingCardLegend").mockResolvedValue([{
    id: null,
    label: "?",
    color: "#999999",
    showGenericOccupancy: true
  }, {
    id: "99999999-9999-9999-9999-999999999999",
    label: "Training",
    color: "#34584a",
    showGenericOccupancy: false
  }]);
  vi.spyOn(api, "participantCards").mockResolvedValue([{
    id: "66666666-6666-6666-6666-666666666666", label: "Ball machine", capacity: 1
  }]);
  vi.spyOn(api, "participantMembers").mockResolvedValue([]);
  vi.spyOn(api, "bookingEligibility").mockResolvedValue({ violations: [] });
  vi.spyOn(api, "createBooking").mockResolvedValue({ id: "77777777-7777-7777-7777-777777777777", status: "CONFIRMED" });
  vi.spyOn(api, "createDependantBooking").mockResolvedValue({ id: "77777777-7777-7777-7777-777777777778", status: "CONFIRMED" });
  vi.spyOn(api, "dependants").mockResolvedValue([]);
  vi.spyOn(api, "cancelBooking").mockResolvedValue(undefined);
  vi.spyOn(api, "reservedSlots").mockResolvedValue([]);
  vi.spyOn(api, "joinWaitlist").mockResolvedValue({ id: "88888888-8888-8888-8888-888888888888" });
  vi.spyOn(api, "allocations").mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "33333333-3333-3333-3333-333333333333",
    courtId: courts[0].id,
    startsAt: "2026-08-10T18:00:00+02:00",
    endsAt: "2026-08-10T19:00:00+02:00",
    cardLabel: "Member booking",
    cardColor: "#999999",
    ownBooking: false,
    showGenericOccupancy: true,
    participantCount: 2
  }] : []));
  vi.spyOn(api, "allocationsBetween").mockImplementation(async (from, to) =>
    (await Promise.all(datesFrom(from, to).map((date) => vi.mocked(api.allocations).getMockImplementation()!(date)))).flat());
  vi.spyOn(api, "reservedSlotsBetween").mockImplementation(async (from, to) =>
    (await Promise.all(datesFrom(from, to).map((date) => vi.mocked(api.reservedSlots).getMockImplementation()!(date)))).flat());
});

function datesFrom(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let day = new Date(`${from}T00:00:00Z`); day <= new Date(`${to}T00:00:00Z`); day = new Date(day.getTime() + 86_400_000)) {
    dates.push(day.toISOString().slice(0, 10));
  }
  return dates;
}

afterEach(() => {
  vi.useRealTimers();
});

it("given the device is offline, when the court plan opens, then it explains why no stale plan is shown", () => {
  // when
  render(<WeekView today={clubInstant("12:00")} offline />);

  // then
  expect(screen.getByTestId("court-plan-offline")).toHaveTextContent("cannot be refreshed offline");
  expect(screen.queryByTestId("week-grid")).not.toBeInTheDocument();
  expect(api.bookingGrid).not.toHaveBeenCalled();
  expect(api.allocations).not.toHaveBeenCalled();
  expect(screen.queryByTestId("week-date"), "offline, no date can be chosen").not.toBeInTheDocument();
  expect(screen.queryByTestId("week-previous"), "offline, no earlier week can load").not.toBeInTheDocument();
  expect(screen.queryByTestId("week-next"), "offline, no later week can load").not.toBeInTheDocument();
});

for (const language of ["de", "en"]) {
  it(`given ${language} calendar navigation, when its controls are named, then visible labels remain in their accessible names`, async () => {
    // given
    await i18n.changeLanguage(language);

    // when
    render(<WeekView today={clubInstant("12:00")} />);
    const day = await screen.findByTestId("day-selector-2026-08-10");

    // then
    for (const direction of ["previous", "next"]) {
      const button = screen.getByTestId(`week-${direction}`);
      expect(button).toHaveAccessibleName(button.textContent);
      expect(button).toHaveAccessibleDescription(i18n.t(`week.${direction}`));
    }
    const visibleLabel = [...day.children].map((part) => part.textContent).join(" ");
    expect(day).toHaveAccessibleName(visibleLabel);
    expect(day).toHaveAccessibleDescription(language === "de" ? "Montag, 10. August" : "Monday, August 10");
  });
}

for (const language of ["de", "en"]) {
  it(`given ${language} bookable and past slots, when their names are read, then the visible state and booking context remain available`, async () => {
    // given
    await i18n.changeLanguage(language);

    // when
    render(<WeekView today={clubInstant("12:00")} />);
    const available = await findFreeSlot(1, "13:00");
    const past = freeSlot(1, "11:00");

    // then
    expect(available).toHaveAccessibleName(language === "de"
      ? "Frei, Centre Court um 13:00 Uhr buchen" : "Available, Book Centre Court at 1:00 PM");
    expect(past).toHaveAccessibleName(language === "de"
      ? "Vergangen, Centre Court um 11:00 Uhr liegt in der Vergangenheit" : "Past, Centre Court at 11:00 AM is in the past");
    expect(past).toBeDisabled();
  });
}

for (const [language, heading] of [["de", "21:30"], ["en", "9:30 PM"]]) {
  it(`given ${language}, when the time axis renders, then its headings follow the application language and the rows keep the canonical slot`, async () => {
    // given
    await i18n.changeLanguage(language);

    // when
    render(<WeekView today={clubInstant("12:00")} />);
    const slotHeading = await screen.findByTestId("slot-heading-21:30");

    // then
    expect(slotHeading, `the ${language} axis shows ${heading}`).toHaveTextContent(new RegExp(`^${heading}$`));
    expect(slotHeading.closest("tr"), "the row stays addressable by its canonical slot").toHaveAttribute("data-slot", "21:30");
  });
}

it("given an allocation label and its time range, when rendered, then a word boundary separates the visible text", async () => {
  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  expect(await screen.findByTestId("allocation")).toHaveTextContent(/Occ\s+6:00 PM/);
});

it("given the current week, when it loads, then every day and active court is available", async () => {
  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  const title = await screen.findByTestId("occupancy-heading");
  expect(title).toHaveRole("heading");
  expect(title).toHaveTextContent("Court occupancy");
  expect(api.allocationsBetween, "a week costs one bookings read").toHaveBeenCalledTimes(1);
  expect(api.allocationsBetween).toHaveBeenCalledWith("2026-08-10", "2026-08-16");
  expect(api.reservedSlotsBetween, "a week costs one reserved-slots read").toHaveBeenCalledTimes(1);
  expect(api.reservedSlotsBetween).toHaveBeenCalledWith("2026-08-10", "2026-08-16");
  expect(api.allocations, "no day of the week is read on its own").not.toHaveBeenCalled();
  expect(api.reservedSlots, "no day of the week is read on its own").not.toHaveBeenCalled();
  expect(screen.getByTestId("court-heading-1")).toHaveTextContent("Centre Court");
  expect(screen.getByTestId("court-heading-2")).toHaveTextContent("Court 2");
  expect(screen.getByTestId("court-heading-1")).toHaveRole("columnheader");
  expect(screen.getByTestId("court-heading-1"), "a column header is named by its court").toHaveAccessibleName("Centre Court");
  expect(screen.getByTestId("court-heading-1").querySelector(":not([aria-hidden])")?.textContent, "a column header keeps text a screen reader hears").toBe("Centre Court");
  expect(screen.getByTestId("slot-heading-12:00")).toHaveTextContent("12:00 PM");
  expect(screen.getByTestId("slot-heading-21:30")).toHaveTextContent("9:30 PM");
  const booking = screen.getByTestId("allocation");
  expect(booking).toHaveStyle({ backgroundColor: "rgb(153, 153, 153)" });
  expect(booking).toHaveAttribute("data-state", "occupied");
  expect(booking.closest("td")).toHaveAttribute("rowspan", "2");
  expect(screen.getByTestId("slot-heading-12:00").closest("tr")).toHaveStyle({ "--slot-height": "40px" });
  const legend = screen.getByTestId("court-plan-legend");
  expect(legend).toHaveRole("list");
  expect(legend).not.toHaveTextContent("Member booking");
  expect(screen.getByTestId("legend-occupied").closest("li")).toHaveTextContent("Occupied");
  expect(screen.getByTestId("legend-card-99999999-9999-9999-9999-999999999999"))
    .toHaveStyle({ backgroundColor: "rgb(52, 88, 74)" });
  expect(screen.getByTestId("day-selector-2026-08-10")).toHaveTextContent("38 free slots");
  expect(screen.getByTestId("day-selector-2026-08-10"))
    .toHaveAccessibleName(/38 free slots/);
  expect(screen.getAllByTestId("allocation")).toHaveLength(1);
  expect(booking).toHaveTextContent("Occupied · 2 participants");
  expect(screen.getByTestId("legend-occupied"), "the legend shows the neutral colour the plan draws")
    .toHaveStyle({ backgroundColor: "rgb(153, 153, 153)" });
});

it("given the plan cannot be read, when the member tries again, then the week appears without a reload", async () => {
  // given
  vi.mocked(api.bookingGrid).mockRejectedValueOnce(new Error("offline for a moment"));
  render(<WeekView today={clubInstant("12:00")} />);
  expect(await screen.findByTestId("load-failure")).toHaveTextContent(i18n.t("error.generic"));
  expect(screen.queryAllByRole("status").map((status) => status.textContent), "a failed read is not still loading")
    .not.toContain(i18n.t("status.loading"));

  // when
  await userEvent.click(screen.getByTestId("retry-load"));

  // then
  expect(await screen.findByTestId("occupancy-heading")).toBeInTheDocument();
  expect(screen.queryByTestId("load-failure"), "the failure leaves once the read succeeds").not.toBeInTheDocument();
});

it("given short booking slots, when rendering the plan, then rows retain their usable height", async () => {
  // given
  vi.mocked(api.bookingGrid).mockResolvedValue({
    timeZone: "Europe/Berlin",
    slotMinutes: 15,
    openingWeeks: [], openingPeriods: [], courtClosures: [],
    openingHours: [{ dayOfWeek: "MONDAY", opensAt: "08:00:00", closesAt: "22:00:00" }]
  });

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  expect((await screen.findByTestId("slot-heading-12:00")).closest("tr"))
    .toHaveStyle({ "--slot-height": "32px" });
});

it("given another supported participant count, when showing the booking, then no sport term is inferred", async () => {
  // given
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "44444444-4444-4444-4444-444444444444",
    courtId: courts[0].id,
    startsAt: "2026-08-10T18:00:00+02:00",
    endsAt: "2026-08-10T19:00:00+02:00",
    cardLabel: "Member booking",
    cardColor: "#176b55",
    ownBooking: false,
    showGenericOccupancy: true,
    participantCount: 6
  }] : []));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  expect(await screen.findByTestId("allocation")).toHaveTextContent("Occupied · 6 participants");
});

it("given the current week, when opening the next week, then its seven days are loaded", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("allocation");

  // when
  await userEvent.click(screen.getByTestId("week-next"));

  // then
  await waitFor(() => expect(api.allocationsBetween).toHaveBeenCalledWith("2026-08-17", "2026-08-23"));
  expect(screen.getByTestId("week-grid")).toHaveAttribute("data-week-offset", "1");
  expect(screen.getByTestId("day-selector-2026-08-17")).toBeInTheDocument();
  expect(screen.getByTestId("week-previous")).toBeInTheDocument();
});

it("given another day is selected, when viewing it, then its occupancy table is shown", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("allocation");

  // when
  await userEvent.click(screen.getByTestId("day-selector-2026-08-11"));

  // then
  expect(screen.queryByTestId("allocation")).not.toBeInTheDocument();
  expect(screen.getByTestId("slot-heading-08:00")).toBeInTheDocument();
});

it("given up to four courts, when showing the day plan, then they divide its width evenly", async () => {
  // given
  vi.mocked(api.courts).mockResolvedValue([
    ...courts,
    { id: "33333333-3333-3333-3333-333333333333", number: 3, name: null }
  ]);

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  const plan = await screen.findByTestId("week-grid");
  expect(plan).toHaveStyle({ "--court-count": "3" });
  expect(screen.getAllByTestId(/^court-column-/)).toHaveLength(3);
});

it("given more than four courts, when showing the day plan, then court columns retain a usable minimum width", async () => {
  // given
  vi.mocked(api.courts).mockResolvedValue(Array.from({ length: 5 }, (_, index) => ({
    id: `${index + 1}1111111-1111-1111-1111-111111111111`, number: index + 1, name: null
  })));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  expect(await screen.findByTestId("day-plan-table")).toHaveClass("day-plan-many-courts");
});

it("given a free future slot, when showing the day plan, then it is visibly identified and keyboard actionable", async () => {
  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  const slot = await findFreeSlot(1, "12:30");
  expect(slot).toHaveRole("button");
  expect(slot).toHaveTextContent("Available");
  expect(slot).toHaveAttribute("data-state", "free");
});

it("given an anonymous visitor, when showing a free slot, then it is visible but not interactive", async () => {
  // when
  render(<WeekView today={clubInstant("12:00")} canBook={false} />);

  // then
  await screen.findByTestId("week-grid");
  expect(freeSlot(1, "12:30").tagName).toBe("DIV");
  expect(screen.getAllByTestId("free-slot").filter((slot) => slot.dataset.state === "free").length).toBeGreaterThan(0);
  expect(api.bookingEligibility).not.toHaveBeenCalled();
  expect(api.bookingCards).not.toHaveBeenCalled();
  expect(api.bookingCardLegend).toHaveBeenCalledOnce();
});

it("given an inactive card still has an allocation, when showing the week, then the legend still names it", async () => {
  // given
  vi.mocked(api.bookingCardLegend).mockResolvedValue([]);
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "33333333-3333-3333-3333-333333333333",
    courtId: courts[0].id,
    startsAt: "2026-08-10T18:00:00+02:00",
    endsAt: "2026-08-10T19:00:00+02:00",
    cardLabel: "Retired tournament",
    cardColor: "#3a4a5c",
    ownBooking: false,
    showGenericOccupancy: false,
    participantCount: null
  }] : []));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  await screen.findByTestId("court-plan-legend");
  expect(screen.getByTestId("legend-allocation-card").closest("li"))
    .toHaveTextContent("Retired tournament");
});

it("given a barred member, when showing the plan, then the coded refusal appears before any dialog can open", async () => {
  // given
  vi.mocked(api.bookingEligibility).mockResolvedValue({
    violations: [{ code: "booking.rule.noCourtBooking", params: {} }]
  });

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  const refusal = await screen.findByTestId("booking-eligibility");
  expect(refusal).toHaveRole("alert");
  expect(refusal).toHaveTextContent("Your membership type does not allow you to book a court.");
  expect(refusal.querySelector('[data-code="booking.rule.noCourtBooking"]')).toBeInTheDocument();
  expect(freeSlot(1, "12:30").tagName).toBe("DIV");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("given eligibility cannot be read, when showing the plan, then booking stays closed", async () => {
  // given
  vi.mocked(api.bookingEligibility).mockRejectedValue(new Error("unavailable"));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  expect(await screen.findByTestId("booking-eligibility-error")).toHaveTextContent(
    "That did not work. Please try again."
  );
  expect(freeSlot(1, "12:30").tagName).toBe("DIV");
});

it("given a plan on screen, when the language changes, then the week is not fetched again", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  await findFreeSlot(1, "12:30");
  const reads = [api.bookingGrid, api.courts, api.bookingCardLegend, api.bookingEligibility]
    .map((read) => vi.mocked(read).mock.calls.length);

  // when
  await act(() => i18n.changeLanguage("de"));

  // then
  expect([api.bookingGrid, api.courts, api.bookingCardLegend, api.bookingEligibility]
    .map((read) => vi.mocked(read).mock.calls.length)).toEqual(reads);
});

it("given a chosen booking card, when the language changes, then the choice is still made", async () => {
  // given
  vi.mocked(api.bookingCards).mockResolvedValue([
    { id: "55555555-5555-5555-5555-555555555555", label: "Member booking", color: "#b85c38", allowedPlayerCounts: [2, 4], guestAllowed: true, guestFeeMinor: 0, externalPriceMinor: 0 },
    { id: "88888888-8888-8888-8888-888888888888", label: "Trial session", color: "#176b55", allowedPlayerCounts: [2], guestAllowed: false, guestFeeMinor: 0, externalPriceMinor: 0 }
  ]);
  render(<WeekView today={clubInstant("12:00")} />);
  const slot = await findFreeSlot(1, "12:30");
  await waitFor(() => expect(slot).toHaveRole("button"));
  await userEvent.click(slot);
  await userEvent.selectOptions(await screen.findByTestId("booking-card"), "88888888-8888-8888-8888-888888888888");
  const bookingCardReads = vi.mocked(api.bookingCards).mock.calls.length;

  // when
  await act(() => i18n.changeLanguage("de"));

  // then
  expect(api.bookingCards).toHaveBeenCalledTimes(bookingCardReads);
  expect(screen.getByTestId("booking-card")).toHaveValue("88888888-8888-8888-8888-888888888888");
});

it("given a booking dialog is open, when the member becomes barred, then the dialog closes", async () => {
  // given
  vi.mocked(api.bookingEligibility)
    .mockResolvedValueOnce({ violations: [] })
    .mockResolvedValueOnce({
      violations: [{ code: "booking.rule.noCourtBooking", params: {} }]
    });
  render(<WeekView today={clubInstant("12:00")} />);
  const slot = await findFreeSlot(1, "12:30");
  await waitFor(() => expect(slot).toHaveRole("button"));
  await userEvent.click(slot);
  expect(screen.getByRole("dialog")).toBeInTheDocument();

  // when
  window.dispatchEvent(new Event("focus"));

  // then
  expect(await screen.findByTestId("booking-eligibility")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(freeSlot(1, "12:30").tagName).toBe("DIV");
});

it("given eligibility refreshes overlap, when an older response arrives last, then the latest refusal remains", async () => {
  // given
  const older = deferred<Awaited<ReturnType<typeof api.bookingEligibility>>>();
  const latest = deferred<Awaited<ReturnType<typeof api.bookingEligibility>>>();
  vi.mocked(api.bookingEligibility)
    .mockResolvedValueOnce({ violations: [] })
    .mockImplementationOnce(() => older.promise)
    .mockImplementationOnce(() => latest.promise);
  render(<WeekView today={clubInstant("12:00")} />);
  const slot = await findFreeSlot(1, "12:30");
  await waitFor(() => expect(slot).toHaveRole("button"));
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event("focus"));

  // when
  latest.resolve({ violations: [{ code: "booking.rule.noCourtBooking", params: {} }] });
  expect(await screen.findByTestId("booking-eligibility")).toBeInTheDocument();
  await act(async () => {
    older.resolve({ violations: [] });
    await older.promise;
  });

  // then
  await waitFor(() => expect(screen.getByTestId("booking-eligibility")).toBeInTheDocument());
  expect(freeSlot(1, "12:30").tagName).toBe("DIV");
});

it("given a booking dialog is open, when eligibility cannot be refreshed, then the dialog closes", async () => {
  // given
  vi.mocked(api.bookingEligibility)
    .mockResolvedValueOnce({ violations: [] })
    .mockRejectedValueOnce(new Error("unavailable"));
  render(<WeekView today={clubInstant("12:00")} />);
  const slot = await findFreeSlot(1, "12:30");
  await waitFor(() => expect(slot).toHaveRole("button"));
  await userEvent.click(slot);
  expect(screen.getByRole("dialog")).toBeInTheDocument();

  // when
  window.dispatchEvent(new Event("focus"));

  // then
  expect(await screen.findByTestId("booking-eligibility-error")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(freeSlot(1, "12:30").tagName).toBe("DIV");
});

it("given multiple courts, when the plan loads, then every court remains in the small-screen overview", async () => {
  // when
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");

  // then
  expect(screen.queryByTestId("court-selector")).not.toBeInTheDocument();
  expect(screen.getByTestId("court-column-1")).not.toHaveClass("mobile-court-hidden");
  expect(screen.getByTestId("court-column-2")).not.toHaveClass("mobile-court-hidden");
  expect(screen.getByTestId("court-heading-1")).toHaveAccessibleName("Centre Court");
  expect(screen.getByTestId("court-heading-2")).toHaveAccessibleName("Court 2");
});

it("given the day plan, when using compact date navigation, then another day becomes selected", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");

  // when
  await userEvent.click(screen.getByTestId("day-selector-2026-08-11"));

  // then
  expect(screen.getByTestId("day-selector-2026-08-11")).toHaveAttribute("aria-pressed", "true");
});

it("given a week before daylight saving starts, when choosing the next week, then the selected date is loaded", async () => {
  // given
  render(<WeekView today={new Date("2026-03-23T12:00:00+01:00")} />);
  await screen.findByTestId("week-grid");

  // when
  await userEvent.click(screen.getByTestId("week-next"));

  // then
  await waitFor(() => expect(api.allocationsBetween).toHaveBeenCalledWith("2026-03-30", "2026-04-05"));
  expect(screen.getByTestId("day-selector-2026-03-30")).toHaveAttribute("aria-pressed", "true");
});

it("given past slots, when showing today, then the whole day remains visible with elapsed rows dimmed", async () => {
  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  expect(await screen.findByTestId("slot-heading-08:00")).toBeInTheDocument();
  expect(screen.getByTestId("slot-heading-11:30").closest("tr")).toHaveAttribute("data-state", "past");
  expect(screen.getByTestId("slot-heading-12:00").closest("tr")).toHaveAttribute("data-state", "remaining");
});

it("given an own booking in the past, when showing today, then it remains visible but cannot be cancelled", async () => {
  // given
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "44444444-4444-4444-4444-444444444444",
    courtId: courts[0].id,
    startsAt: "2026-08-10T08:00:00+02:00",
    endsAt: "2026-08-10T08:30:00+02:00",
    cardLabel: "Member booking",
    cardColor: "#b85c38",
    ownBooking: true,
    showGenericOccupancy: true,
    participantLastNames: [],
    participantCount: 2
  }] : []));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  await screen.findByTestId("week-grid");
  expect(screen.getByTestId("own-allocation").tagName).toBe("DIV");
});

it("given an allocation started before the first remaining slot, when showing today, then its occupancy remains visible", async () => {
  // given
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "44444444-4444-4444-4444-444444444444",
    courtId: courts[0].id,
    startsAt: "2026-08-10T11:30:00+02:00",
    endsAt: "2026-08-10T13:00:00+02:00",
    cardLabel: "Member booking",
    cardColor: "#b85c38",
    ownBooking: true,
    showGenericOccupancy: true,
    participantLastNames: [],
    participantCount: 2
  }] : []));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  const allocation = await screen.findByTestId("own-allocation");
  expect(allocation.tagName).toBe("DIV");
  expect(allocation.closest("td")).toHaveAttribute("rowspan", "3");
  expect(screen.getByTestId("slot-heading-11:30")).toBeInTheDocument();
});

it("given today, when showing the plan, then current time and a return action are available", async () => {
  // when
  render(<WeekView today={clubInstant("12:15")} />);

  // then
  expect(await screen.findByTestId("current-time-line")).toHaveAttribute("aria-label", "Current time 12:15 PM");
  expect(screen.getByTestId("current-time")).toHaveRole("button");
});

it("given the plan remains open, when one minute passes, then its current-time state advances", async () => {
  // given
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let now = clubInstant("12:15");
  render(<WeekView clock={() => now} />);
  expect(await screen.findByTestId("current-time-line")).toHaveAttribute("aria-label", "Current time 12:15 PM");

  // when
  now = clubInstant("12:16");
  await vi.advanceTimersByTimeAsync(60_000);

  // then
  await waitFor(() => expect(screen.getByTestId("current-time-line")).toHaveAttribute("aria-label", "Current time 12:16 PM"));
});

it("given a slot that starts in ten seconds, when it starts, then it is no longer offered without waiting for the minute refresh", async () => {
  // given
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let now = new Date("2026-08-10T12:29:50+02:00");
  render(<WeekView clock={() => now} />);
  expect(await findFreeSlot(1, "12:30")).toHaveAttribute("data-state", "free");

  // when
  now = new Date("2026-08-10T12:30:01+02:00");
  await vi.advanceTimersByTimeAsync(15_000);

  // then
  await waitFor(() => expect(freeSlot(1, "12:30")).toHaveAttribute("data-state", "past"));
  expect(freeSlot(1, "12:30")).toBeDisabled();
});

const STRIP_PITCH = 111;

function dayStrip(width: number) {
  const items = ["mobile-week-previous", ...["10", "11", "12", "13", "14", "15", "16"].map((day) => `day-selector-2026-08-${day}`), "mobile-week-next"];
  const list = () => screen.getByTestId("mobile-week-days");
  let scrolled = 0;
  Object.defineProperty(HTMLElement.prototype, "scrollLeft", {
    configurable: true,
    get(this: HTMLElement) { return this.dataset.testid === "mobile-week-days" ? scrolled : 0; },
    set(this: HTMLElement, value: number) { if (this.dataset.testid === "mobile-week-days") scrolled = value; }
  });
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.dataset.testid === "mobile-week-days" ? items.length * STRIP_PITCH - 8 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.dataset.testid === "mobile-week-days" ? width : 0;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const id = this.dataset.testid ?? "";
    if (id === "mobile-week-days") return new DOMRect(0, 0, width, 60);
    const index = items.indexOf(id);
    return index < 0 ? new DOMRect() : new DOMRect(index * STRIP_PITCH - scrolled, 0, STRIP_PITCH - 8, 60);
  });
  onTestFinished(() => { Reflect.deleteProperty(HTMLElement.prototype, "scrollLeft"); });
  return () => list().scrollLeft;
}

it("given today's card fully inside the day strip, when the plan loads, then the strip keeps its item-aligned start", async () => {
  // given
  const scrollOf = dayStrip(214);

  // when
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");

  // then
  expect(scrollOf(), "a strip already starting at an item keeps its position").toBe(0);
});

it("given the last day reaches past the day strip's edge, when the member selects it, then the strip starts at the item before it", async () => {
  // given
  const scrollOf = dayStrip(214);
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");

  // when
  await userEvent.click(screen.getByTestId("day-selector-2026-08-16"));

  // then
  await waitFor(() => expect(scrollOf(), "Saturday and Sunday fill the strip without a sliver")
    .toBe(6 * STRIP_PITCH));
});

it("given the member swiped the strip to rest between two items, when they select a day cut at its start, then the strip starts at that day", async () => {
  // given
  const scrollOf = dayStrip(214);
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");
  screen.getByTestId("mobile-week-days").scrollLeft = 400;

  // when
  await userEvent.click(screen.getByTestId("day-selector-2026-08-12"));

  // then
  await waitFor(() => expect(scrollOf(), "the cut day is aligned to the strip's start").toBe(3 * STRIP_PITCH));
});

it("given the plan is open, when the refresh interval elapses and focus returns, then the selected day is refreshed", async () => {
  // given
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const scrollOf = dayStrip(214);
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");
  await act(async () => {});
  vi.mocked(api.allocations).mockClear();
  screen.getByTestId("mobile-week-days").scrollLeft = 340;

  // when
  await vi.advanceTimersByTimeAsync(60_000);
  window.dispatchEvent(new Event("focus"));

  // then
  await waitFor(() => expect(api.allocations).toHaveBeenCalledTimes(2));
  expect(api.allocations).toHaveBeenNthCalledWith(1, "2026-08-10");
  expect(api.allocations).toHaveBeenNthCalledWith(2, "2026-08-10");
  expect(scrollOf(), "a refresh leaves the member's own scroll position alone").toBe(340);
});

it("given the plan is open in a hidden tab, when refresh intervals elapse, then nothing is requested", async () => {
  // given
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let visibility: DocumentVisibilityState = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");
  await act(async () => {});
  vi.mocked(api.allocations).mockClear();
  vi.mocked(api.bookingEligibility).mockClear();
  visibility = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));

  // when
  await vi.advanceTimersByTimeAsync(5 * 60_000);

  // then
  expect(api.allocations, "a hidden plan does not reload the day").not.toHaveBeenCalled();
  expect(api.bookingEligibility, "a hidden plan does not reload eligibility").not.toHaveBeenCalled();
});

it("given the plan was hidden, when the tab becomes visible again, then the day and eligibility refresh at once", async () => {
  // given
  let visibility: DocumentVisibilityState = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");
  await act(async () => {});
  visibility = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  vi.mocked(api.allocations).mockClear();
  vi.mocked(api.bookingEligibility).mockClear();

  // when
  visibility = "visible";
  document.dispatchEvent(new Event("visibilitychange"));

  // then
  await waitFor(() => expect(api.allocations).toHaveBeenCalledWith("2026-08-10"));
  await waitFor(() => expect(api.bookingEligibility).toHaveBeenCalledTimes(1));
});

it("given a refresh failed, when a later refresh succeeds, then its failure notice is gone", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");
  await act(async () => {});
  vi.mocked(api.allocations).mockRejectedValueOnce(new Error("no network"));
  window.dispatchEvent(new Event("focus"));
  const notice = await screen.findByRole("alert");
  expect(notice).toHaveTextContent("That did not work. Please try again.");

  // when
  window.dispatchEvent(new Event("focus"));

  // then
  await waitFor(() => expect(notice, "a plan that refreshed again no longer claims it failed").not.toBeInTheDocument());
});

it("given a member who acts for nobody, when the booking dialog opens, then it offers nobody to book for", async () => {
  // given
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // then
  await waitFor(() => expect(api.dependants).toHaveBeenCalled());
  expect(screen.queryByTestId("booking-for")).toBeNull();
});

it("given a guardian allowed to book for one dependant and only to view another, when they book for the first, then the booking goes to that dependant", async () => {
  // given
  vi.mocked(api.dependants).mockResolvedValue([
    { personId: "person-2", firstName: "John", lastName: "Roe", grants: ["BOOK"], endedOn: null },
    { personId: "person-3", firstName: "Mary", lastName: "Major", grants: ["VIEW_BOOKINGS"], endedOn: null }
  ]);
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));
  const bookFor = await screen.findByTestId("booking-for");
  expect([...within(bookFor).getAllByRole("option")].map((option) => option.getAttribute("value")),
    "only a dependant the guardian may book for is offered").toEqual(["", "person-2"]);

  // when
  await userEvent.selectOptions(bookFor, "person-2");
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  await waitFor(() => expect(api.createDependantBooking).toHaveBeenCalledWith("person-2",
    expect.objectContaining({ courtIds: [courts[0].id] }), expect.any(String)));
  expect(api.createBooking, "the guardian's own booking path is not used").not.toHaveBeenCalled();
});

it("given dependant refreshes overlap, when an older answer arrives last, then the latest list remains", async () => {
  // given
  const older = deferred<Awaited<ReturnType<typeof api.dependants>>>();
  const latest = deferred<Awaited<ReturnType<typeof api.dependants>>>();
  vi.mocked(api.dependants)
    .mockResolvedValueOnce([])
    .mockImplementationOnce(() => older.promise)
    .mockImplementationOnce(() => latest.promise);
  render(<WeekView today={clubInstant("12:00")} />);
  const slot = await findFreeSlot(1, "12:30");
  await waitFor(() => expect(slot).toHaveRole("button"));
  await userEvent.click(slot);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event("focus"));

  // when
  await act(async () => {
    latest.resolve([]);
    await latest.promise;
  });
  await act(async () => {
    older.resolve([{ personId: "person-2", firstName: "John", lastName: "Roe", grants: ["BOOK"], endedOn: null }]);
    await older.promise;
  });

  // then
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(screen.queryByTestId("booking-for"), "a late older answer does not replace the latest list").toBeNull();
});

it("given a guardian barred from courts who may book for a dependant, when they pick a free slot, then the dialog books for the dependant only", async () => {
  // given
  vi.mocked(api.bookingEligibility).mockResolvedValue({ violations: [{ code: "booking.rule.noCourtBooking", params: {} }] });
  vi.mocked(api.dependants).mockResolvedValue([
    { personId: "person-2", firstName: "John", lastName: "Roe", grants: ["BOOK"], endedOn: null }
  ]);
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // then
  const bookFor = await screen.findByTestId("booking-for");
  expect([...within(bookFor).getAllByRole("option")].map((option) => option.getAttribute("value")),
    "the guardian who may not book is not offered").toEqual(["person-2"]);
  await userEvent.click(screen.getByTestId("booking-submit"));
  await waitFor(() => expect(api.createDependantBooking).toHaveBeenCalledWith("person-2",
    expect.objectContaining({ courtIds: [courts[0].id] }), expect.any(String)));
  expect(api.createBooking).not.toHaveBeenCalled();
});

it("given a guardian bound to an hour, when they book for a dependant, then the guardian's bound no longer shortens the choice", async () => {
  // given
  vi.mocked(api.bookingEligibility).mockResolvedValue({ violations: [], maxBookingMinutes: 60 });
  vi.mocked(api.dependants).mockResolvedValue([
    { personId: "person-2", firstName: "John", lastName: "Roe", grants: ["BOOK"], endedOn: null }
  ]);
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(2, "08:00"));
  expect(await screen.findByTestId("booking-duration")).not.toContainHTML('value="90"');

  // when
  await userEvent.selectOptions(screen.getByTestId("booking-for"), "person-2");

  // then
  expect(screen.getByTestId("booking-duration"), "the dependant's rules decide on the server").toContainHTML('value="90"');
  expect(screen.queryByTestId("booking-duration-bound")).toBeNull();
});

it("given a request whose outcome is unknown, when the guardian switches whom they book for, then the next request carries a new key", async () => {
  // given
  vi.mocked(api.dependants).mockResolvedValue([
    { personId: "person-2", firstName: "John", lastName: "Roe", grants: ["BOOK"], endedOn: null }
  ]);
  vi.mocked(api.createBooking).mockRejectedValueOnce(new Error("no network"));
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));
  await userEvent.click(await screen.findByTestId("booking-submit"));
  await waitFor(() => expect(api.createBooking).toHaveBeenCalled());

  // when
  await userEvent.selectOptions(screen.getByTestId("booking-for"), "person-2");
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  await waitFor(() => expect(api.createDependantBooking).toHaveBeenCalled());
  const ownKey = vi.mocked(api.createBooking).mock.calls[0][1];
  const dependantKey = vi.mocked(api.createDependantBooking).mock.calls[0][2];
  expect(dependantKey, "a key the own path may already have used never reaches the dependant's path").not.toBe(ownKey);
});

it("given a booking conflict, when submission fails, then the affected day is refreshed", async () => {
  // given
  vi.mocked(api.createBooking).mockRejectedValue(new ApiError(409, {
    type: "urn:courtside:error:court-unavailable",
    title: "Court unavailable",
    status: 409
  }));
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));
  vi.mocked(api.allocations).mockClear();

  // when
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  await waitFor(() => expect(api.allocations).toHaveBeenCalledWith("2026-08-10"));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("given a booking conflict and a failed refresh, when submission fails, then the conflict remains visible", async () => {
  // given
  vi.mocked(api.createBooking).mockRejectedValue(new ApiError(409, {
    type: "urn:courtside:error:court-unavailable",
    title: "Court unavailable",
    status: 409,
    detail: "The selected court is no longer available."
  }));
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));
  vi.mocked(api.allocations).mockRejectedValue(new Error("refresh unavailable"));

  // when
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  expect(await screen.findByRole("alert")).toHaveTextContent("Someone else just booked this court. Choose another time.");
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("given a conflict with a trace, when the booking is refused, then the reason stands alone and the reference waits behind its disclosure", async () => {
  // given
  vi.mocked(api.createBooking).mockRejectedValue(new ApiError(409, {
    type: "urn:courtside:error:court-unavailable",
    title: "Court unavailable",
    status: 409,
    traceId: "0123456789abcdef0123456789abcdef",
    spanId: "0123456789abcdef"
  }));
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // when
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  expect(await screen.findByTestId("booking-refusal")).toHaveTextContent(/^Someone else just booked this court\. Choose another time\.$/);
  const reference = screen.getByTestId("booking-reference-value");
  expect(reference, "the reference sits inside the alert").toHaveTextContent("0123456789abcdef0123456789abcdef/0123456789abcdef");
  expect(screen.getByRole("alert")).toContainElement(reference);
  expect(reference, "the reference stays folded until support asks for it").not.toBeVisible();
  expect(screen.getByTestId("booking-close"), "the form keeps its way out").toBeVisible();

  // when
  await userEvent.click(screen.getByTestId("booking-reference"));

  // then
  expect(reference, "the reference opens on request").toBeVisible();
});

it("given a slot taken in the meantime, when the booking is refused, then the dialog keeps the refused period and offers no duration to book", async () => {
  // given
  vi.mocked(api.createBooking).mockRejectedValue(new ApiError(409, {
    type: "urn:courtside:error:court-unavailable",
    title: "Court unavailable",
    status: 409
  }));
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));
  await userEvent.selectOptions(screen.getByTestId("booking-duration"), "60");
  const refusedPeriod = screen.getByTestId("booking-period").textContent;
  takeCourtOneAtEight();

  // when
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  expect(await screen.findByRole("alert")).toHaveTextContent("Someone else just booked this court. Choose another time.");
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.queryByTestId("booking-duration")).not.toBeInTheDocument();
  expect(screen.getByTestId("booking-submit")).toBeDisabled();
  expect(screen.getByTestId("booking-period")).toHaveTextContent(refusedPeriod);
  expect(refusedPeriod).toContain("8:00 AM – 9:00 AM");
});

it("given a reused idempotency key, when the booking is refused, then the duration field stays in place", async () => {
  // given
  vi.mocked(api.createBooking).mockRejectedValue(new ApiError(409, {
    type: "urn:courtside:error:idempotency-key-reused",
    title: "Idempotency key reused",
    status: 409
  }));
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));
  takeCourtOneAtEight();

  // when
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  expect(await screen.findByRole("alert")).toHaveTextContent("Reload the page and try again.");
  expect(screen.getByTestId("booking-duration")).toBeInTheDocument();
  expect(screen.getByTestId("booking-submit")).toBeEnabled();
});

it("given a slot taken in the meantime and several courts allowed, when a free court replaces the taken one, then a duration is offered again", async () => {
  // given
  vi.mocked(api.createBooking).mockRejectedValue(new ApiError(409, {
    type: "urn:courtside:error:court-unavailable",
    title: "Court unavailable",
    status: 409
  }));
  render(<WeekView today={clubInstant("07:00")} canChooseSeveralCourts />);
  await userEvent.click(await findFreeSlot(1, "08:00"));
  takeCourtOneAtEight();
  await userEvent.click(screen.getByTestId("booking-submit"));
  await waitFor(() => expect(screen.queryByTestId("booking-duration")).not.toBeInTheDocument());

  // when
  await userEvent.click(screen.getByTestId(`booking-court-${courts[0].id}`));
  await userEvent.click(screen.getByTestId(`booking-court-${courts[1].id}`));

  // then
  expect(screen.getByTestId("booking-duration")).toHaveValue("30");
  expect(screen.getByTestId("booking-submit")).toBeEnabled();
});

it("given the later half of a requested hour taken in the meantime, when the booking is refused, then nothing is booked until a duration is chosen again", async () => {
  // given
  vi.mocked(api.createBooking).mockRejectedValue(new ApiError(409, {
    type: "urn:courtside:error:court-unavailable",
    title: "Court unavailable",
    status: 409
  }));
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));
  await userEvent.selectOptions(screen.getByTestId("booking-duration"), "60");
  takeCourtOneAt("08:30", "09:00");

  // when
  await userEvent.click(screen.getByTestId("booking-submit"));
  await screen.findByRole("alert");
  await waitFor(() => expect([...screen.getByTestId<HTMLSelectElement>("booking-duration").options].map((option) => option.value),
    "the refreshed plan no longer offers the hour").not.toContain("60"));

  // then
  expect(screen.getByTestId("booking-submit"), "a shorter period must not become bookable without the member choosing it").toBeDisabled();
  expect(screen.getByTestId("booking-period"), "the header still names the refused hour").toHaveTextContent("8:00 AM – 9:00 AM");
  expect(screen.getByTestId("booking-duration"), "no remaining duration is chosen on the member's behalf").toHaveValue("");

  await userEvent.selectOptions(screen.getByTestId("booking-duration"), "30");
  expect(screen.getByTestId("booking-submit"), "choosing a duration again makes the dialog bookable").toBeEnabled();
  expect(screen.getByTestId("booking-period")).toHaveTextContent("8:00 AM – 8:30 AM");
});

it("given a booking conflict and a failed refresh, when submission fails, then the dialog offers nothing to book", async () => {
  // given
  vi.mocked(api.createBooking).mockRejectedValue(new ApiError(409, {
    type: "urn:courtside:error:court-unavailable",
    title: "Court unavailable",
    status: 409
  }));
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));
  vi.mocked(api.allocations).mockRejectedValue(new Error("refresh unavailable"));

  // when
  await userEvent.click(screen.getByTestId("booking-submit"));
  await screen.findByRole("alert");

  // then
  await waitFor(() => expect(screen.queryByTestId("booking-duration"), "a stale plan must not offer the refused slot again").toBeNull());
  expect(screen.getByTestId("booking-submit"), "the refused slot stays refused while the plan is unknown").toBeDisabled();
});

function takeCourtOneAtEight() {
  takeCourtOneAt("08:00", "08:30");
}

function takeCourtOneAt(start: string, end: string) {
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "44444444-4444-4444-4444-444444444444",
    courtId: courts[0].id,
    startsAt: `2026-08-10T${start}:00+02:00`,
    endsAt: `2026-08-10T${end}:00+02:00`,
    cardLabel: "Member booking",
    cardColor: "#176b55",
    ownBooking: false,
    showGenericOccupancy: true,
    participantCount: 2
  }] : []));
}

it("given the browser and club have different dates, when loading, then the club date is selected", async () => {
  // given
  vi.mocked(api.bookingGrid).mockResolvedValue({
    timeZone: "Pacific/Auckland",
    slotMinutes: 30,
    openingWeeks: [], openingPeriods: [], courtClosures: [],
    openingHours: [{ dayOfWeek: "TUESDAY", opensAt: "08:00:00", closesAt: "22:00:00" }]
  });

  // when
  render(<WeekView today={new Date("2026-08-10T22:30:00Z")} />);

  // then
  expect(await screen.findByTestId("day-selector-2026-08-11")).toHaveAttribute("aria-pressed", "true");
});

it("given a club that is a week ahead of the browser, when loading, then the grid is asked for every day the plan shows", async () => {
  // given
  vi.mocked(api.bookingGrid).mockResolvedValue({
    timeZone: "Pacific/Kiritimati",
    slotMinutes: 30,
    openingWeeks: [], openingPeriods: [], courtClosures: [],
    openingHours: [{ dayOfWeek: "MONDAY", opensAt: "08:00:00", closesAt: "22:00:00" }]
  });

  // when
  render(<WeekView today={new Date("2026-08-16T10:30:00Z")} />);

  // then
  expect(await screen.findByTestId("day-selector-2026-08-17")).toHaveAttribute("aria-pressed", "true");
  const asked = vi.mocked(api.bookingGrid).mock.calls[0][0]!;
  expect(asked.from <= "2026-08-17", `from ${asked.from}`).toBe(true);
  expect(asked.to >= "2026-08-23", `to ${asked.to}`).toBe(true);
});

it("given a club that is still in the week before the browser's, when loading, then the grid is asked for every day the plan shows", async () => {
  // given
  vi.stubEnv("TZ", "Pacific/Auckland");
  onTestFinished(() => { vi.unstubAllEnvs(); });
  vi.mocked(api.bookingGrid).mockResolvedValue({
    timeZone: "America/Los_Angeles",
    slotMinutes: 30,
    openingWeeks: [], openingPeriods: [], courtClosures: [],
    openingHours: [{ dayOfWeek: "SUNDAY", opensAt: "08:00:00", closesAt: "22:00:00" }]
  });

  // when
  render(<WeekView today={new Date("2026-08-16T18:30:00Z")} />);

  // then
  expect(await screen.findByTestId("day-selector-2026-08-16")).toHaveAttribute("aria-pressed", "true");
  const asked = vi.mocked(api.bookingGrid).mock.calls[0][0]!;
  expect(asked.from <= "2026-08-10", `from ${asked.from}`).toBe(true);
  expect(asked.to >= "2026-08-16", `to ${asked.to}`).toBe(true);
});

it("given a red booking card, when it is shown, then its label uses the higher-contrast text color", async () => {
  // given
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "44444444-4444-4444-4444-444444444444",
    courtId: courts[0].id,
    startsAt: "2026-08-10T18:00:00+02:00",
    endsAt: "2026-08-10T18:30:00+02:00",
    cardLabel: "Training",
    cardColor: "#ff0000",
    ownBooking: false,
    showGenericOccupancy: false,
    participantCount: 3
  }] : []));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  const allocation = await screen.findByTestId("allocation");
  expect(allocation).toHaveStyle({ color: "rgb(15, 23, 42)" });
  expect(allocation).toHaveTextContent("Training");
  expect(allocation).toHaveAttribute("data-state", "card");
});

it("given an own member booking, when it is shown, then the viewer marker and other surnames are visible", async () => {
  // given
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "44444444-4444-4444-4444-444444444444",
    courtId: courts[0].id,
    startsAt: "2026-08-10T18:00:00+02:00",
    endsAt: "2026-08-10T19:00:00+02:00",
    cardLabel: "Member booking",
    cardColor: "#b85c38",
    ownBooking: true,
    showGenericOccupancy: true,
    participantLastNames: ["Major", "Miles"],
    participantCount: 4
  }] : []));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  expect(await screen.findByTestId("own-allocation")).toHaveTextContent("You, Major, Miles");
  expect(screen.getByTestId("own-allocation")).toHaveTextContent("6:00 PM – 7:00 PM");
});

it("given an own booking, a league match and another member's booking, when the plan is shown, then each carries the short label its legend entry names and keeps its full accessible name", async () => {
  // given
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "44444444-4444-4444-4444-444444444444",
    courtId: courts[0].id,
    startsAt: "2026-08-10T18:00:00+02:00",
    endsAt: "2026-08-10T19:00:00+02:00",
    cardLabel: "Member booking",
    cardColor: "#b85c38",
    ownBooking: true,
    showGenericOccupancy: true,
    participantLastNames: ["Major"],
    participantCount: 2
  }, {
    bookingId: "55555555-5555-5555-5555-555555555555",
    courtId: courts[1].id,
    startsAt: "2026-08-10T18:00:00+02:00",
    endsAt: "2026-08-10T21:00:00+02:00",
    cardLabel: "League match",
    cardColor: "#3a4a5c",
    ownBooking: false,
    showGenericOccupancy: false,
    participantCount: null
  }, {
    bookingId: "66666666-6666-6666-6666-666666666666",
    courtId: courts[1].id,
    startsAt: "2026-08-10T14:00:00+02:00",
    endsAt: "2026-08-10T15:00:00+02:00",
    cardLabel: "Member booking",
    cardColor: "#999999",
    ownBooking: false,
    showGenericOccupancy: true,
    participantCount: 2
  }] : []));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  const own = await screen.findByTestId("own-allocation");
  const [occupied, match] = screen.getAllByTestId("allocation");
  const shortLabel = (allocation: HTMLElement) => within(allocation).getByTestId("allocation-short-label").textContent;
  expect(within(own).getByTestId("own-marker"), "an own booking is marked by more than its colour").toBeInTheDocument();
  expect(shortLabel(own)).toBe("You");
  expect(own).toHaveAccessibleName("You, Major, 6:00 PM – 7:00 PM, cancel booking");
  expect(shortLabel(match)).toBe("Lea");
  expect(within(match).getByTestId("allocation-label")).toHaveTextContent("League match");
  expect(match).toHaveAccessibleName("Join the waitlist for League match, 6:00 PM – 9:00 PM, Lea");
  expect(within(match).queryByTestId("own-marker"), "only the viewer's own booking carries the marker").toBeNull();
  expect(shortLabel(occupied)).toBe("Occ");
  expect(occupied).toHaveAccessibleName("Join the waitlist for Occupied · 2 participants, 2:00 PM – 3:00 PM, Occ");
  expect(screen.getByTestId("legend-allocation-card").textContent, "the legend decodes the short label of the match").toBe("Lea");
  expect(screen.getByTestId("legend-card-99999999-9999-9999-9999-999999999999").textContent).toBe("Tra");
  expect(screen.getByTestId("legend-occupied").textContent, "the legend decodes the short label of a hidden booking").toBe("Occ");
  expect(within(screen.getByTestId("legend-own")).getByTestId("own-marker"), "the legend shows the marker an own booking carries")
    .toBeInTheDocument();
});

it("given an own booking on a card that names its kind, when the plan is shown, then it carries the marker beside that card's short label", async () => {
  // given
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "44444444-4444-4444-4444-444444444444",
    courtId: courts[0].id,
    startsAt: "2026-08-10T18:00:00+02:00",
    endsAt: "2026-08-10T19:00:00+02:00",
    cardLabel: "Training",
    cardColor: "#34584a",
    ownBooking: true,
    showGenericOccupancy: false,
    participantCount: null
  }] : []));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  const own = await screen.findByTestId("own-allocation");
  expect(within(own).getByTestId("own-marker")).toBeInTheDocument();
  expect(within(own).getByTestId("allocation-short-label").textContent).toBe("Tra");
  expect(own).toHaveAccessibleName("You, Training, 6:00 PM – 7:00 PM, Tra, cancel booking");
});

it("given cards that share a long first word, when the plan is shown, then each booking shows a distinct code that its accessible name contains", async () => {
  // given
  vi.mocked(api.bookingCardLegend).mockResolvedValue([
    { id: "a1111111-1111-1111-1111-111111111111", label: "Training Men Masters", color: "#34584a", showGenericOccupancy: false },
    { id: "a2222222-2222-2222-2222-222222222222", label: "Training Women Masters", color: "#3a4a5c", showGenericOccupancy: false }
  ]);
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "44444444-4444-4444-4444-444444444444",
    courtId: courts[0].id,
    startsAt: "2026-08-10T18:00:00+02:00",
    endsAt: "2026-08-10T19:00:00+02:00",
    cardLabel: "Training Men Masters",
    cardColor: "#34584a",
    ownBooking: false,
    showGenericOccupancy: false,
    participantCount: null
  }] : []));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  const allocation = await screen.findByTestId("allocation");
  expect(within(allocation).getByTestId("allocation-short-label").textContent).toBe("TrMM");
  expect(allocation, "the visible code is part of the accessible name").toHaveAccessibleName("Join the waitlist for Training Men Masters, 6:00 PM – 7:00 PM, TrMM");
  expect(screen.getByTestId("legend-card-a2222222-2222-2222-2222-222222222222").textContent).toBe("TrWM");
});

it("given a card that begins with the viewer word, when the plan is shown, then its code differs from the own booking's", async () => {
  // given
  vi.mocked(api.bookingCardLegend).mockResolvedValue([
    { id: "a1111111-1111-1111-1111-111111111111", label: "Youth training", color: "#34584a", showGenericOccupancy: false }
  ]);
  vi.mocked(api.allocations).mockResolvedValue([]);

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  expect((await screen.findByTestId("legend-card-a1111111-1111-1111-1111-111111111111")).textContent,
    "an own booking reads You, so a card must not").toBe("Yout");
});

it("given a past own booking on a card that names its kind, when the plan is shown, then its accessible name says it is the viewer's", async () => {
  // given
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "44444444-4444-4444-4444-444444444444",
    courtId: courts[0].id,
    startsAt: "2026-08-10T18:00:00+02:00",
    endsAt: "2026-08-10T19:00:00+02:00",
    cardLabel: "Training",
    cardColor: "#34584a",
    ownBooking: true,
    showGenericOccupancy: false,
    participantCount: null
  }] : []));

  // when
  render(<WeekView today={clubInstant("20:00")} />);

  // then
  const own = await screen.findByTestId("own-allocation");
  expect(own).toHaveRole("img");
  expect(own, "a past own booking names its owner like every other own booking").toHaveAccessibleName("You, Training, 6:00 PM – 7:00 PM, Tra");
});

it("given a league match from ten to four, when the plan is shown, then one coloured block covers every row of its court and no row below offers the court", async () => {
  // given
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "55555555-5555-5555-5555-555555555555",
    courtId: courts[0].id,
    startsAt: "2026-08-10T10:00:00+02:00",
    endsAt: "2026-08-10T16:00:00+02:00",
    cardLabel: "League match",
    cardColor: "#3a4a5c",
    ownBooking: false,
    showGenericOccupancy: false,
    participantCount: null
  }] : []));

  // when
  render(<WeekView today={clubInstant("08:00")} />);

  // then
  const match = await screen.findByTestId("allocation");
  const cell = match.closest("td")!;
  expect(screen.getAllByTestId("allocation"), "the label is drawn once, not once per row").toHaveLength(1);
  expect(cell).toHaveAttribute("rowspan", "12");
  expect(within(cell).getByTestId("allocation-extent"), "the block fills the whole span in the card colour")
    .toHaveStyle({ backgroundColor: "rgb(58, 74, 92)" });
  expect(within(cell).getByTestId("allocation-extent")).toHaveAttribute("aria-hidden", "true");
  const offered = screen.getAllByTestId("free-slot").filter((slot) => slot.dataset.courtNumber === "1").map((slot) => slot.dataset.slot);
  expect(offered.filter((slot) => slot! >= "10:00" && slot! < "16:00"), "no row of the match offers its court").toEqual([]);
  expect(offered).toContain("16:00");
  for (const slot of ["10:30", "12:00", "15:30"]) {
    expect(screen.getByTestId(`slot-row-${slot}`).querySelectorAll("td"), `the ${slot} row leaves the court to the block above`).toHaveLength(1);
  }
});

it("given a free slot, when booking it with a guest, then the refreshed allocation is visible", async () => {
  // given
  let created = false;
  vi.mocked(api.createBooking).mockImplementation(() => {
    created = true;
    return Promise.resolve({ id: "77777777-7777-7777-7777-777777777777", status: "CONFIRMED" });
  });
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(created && date === "2026-08-10" ? [{
    bookingId: "77777777-7777-7777-7777-777777777777",
    courtId: courts[0].id,
    startsAt: "2026-08-10T06:00:00Z",
    endsAt: "2026-08-10T06:30:00Z",
    cardLabel: "Member booking",
    cardColor: "#b85c38",
    ownBooking: true,
    showGenericOccupancy: true,
    participantLastNames: [],
    participantCount: 2
  }] : []));
  render(<WeekView today={clubInstant("07:00")} />);
  await findFreeSlot(1, "08:00");

  // when
  await userEvent.click(freeSlot(1, "08:00"));
  await userEvent.type(screen.getByTestId("guest-name"), "John Roe");
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  await waitFor(() => expect(api.createBooking).toHaveBeenCalledWith(expect.objectContaining({
    courtIds: [courts[0].id],
    cardId: "55555555-5555-5555-5555-555555555555",
    participants: [{ guestName: "John Roe" }]
  }), expect.any(String)));
  expect(await screen.findByTestId("own-allocation")).toHaveTextContent("You");
  expect(screen.getByRole("status")).toHaveTextContent("Booking created.");
});

it("given adjacent time is free, when selecting sixty minutes, then one booking covers the complete period", async () => {
  // given
  vi.mocked(api.allocations).mockResolvedValue([]);
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // when
  await userEvent.selectOptions(screen.getByTestId("booking-duration"), "60");
  expect(screen.getByTestId("booking-period")).toHaveTextContent("Aug 10, 2026, 8:00 AM – 9:00 AM");
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  await waitFor(() => expect(api.createBooking).toHaveBeenCalledWith(expect.objectContaining({
    startsAt: "2026-08-10T08:00:00+02:00",
    endsAt: "2026-08-10T07:00:00.000Z"
  }), expect.any(String)));
});

it("given another booking bounds a court, when choosing a duration, then overlapping periods are not offered", async () => {
  // given
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "44444444-4444-4444-4444-444444444444",
    courtId: courts[0].id,
    startsAt: "2026-08-10T09:00:00+02:00",
    endsAt: "2026-08-10T10:00:00+02:00",
    cardLabel: "Training",
    cardColor: "#176b55",
    ownBooking: false,
    showGenericOccupancy: false,
    participantCount: 2
  }] : []));
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // then
  const duration = screen.getByTestId("booking-duration");
  expect(duration).toHaveDisplayValue("30 minutes");
  expect(duration).toContainHTML('value="60"');
  expect(duration).not.toContainHTML('value="90"');
});

it("given a second selected court becomes occupied, when choosing a duration, then that court bounds the period", async () => {
  // given
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "44444444-4444-4444-4444-444444444444",
    courtId: courts[1].id,
    startsAt: "2026-08-10T08:30:00+02:00",
    endsAt: "2026-08-10T09:00:00+02:00",
    cardLabel: "Training",
    cardColor: "#176b55",
    ownBooking: false,
    showGenericOccupancy: false,
    participantCount: 2
  }] : []));
  render(<WeekView today={clubInstant("07:00")} canChooseSeveralCourts />);
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // when
  await userEvent.click(screen.getByTestId(`booking-court-${courts[1].id}`));

  // then
  expect(screen.getByTestId("booking-duration")).not.toContainHTML('value="60"');
});

it("given opening hours cross a spring-forward gap, when choosing a duration, then the closing instant bounds the choices", async () => {
  // given
  vi.mocked(api.bookingGrid).mockResolvedValue({
    timeZone: "Europe/Berlin",
    slotMinutes: 30,
    openingWeeks: [], openingPeriods: [], courtClosures: [],
    openingHours: [{ dayOfWeek: "SUNDAY", opensAt: "01:00:00", closesAt: "04:00:00" }]
  });
  vi.mocked(api.allocations).mockResolvedValue([]);
  render(<WeekView today={new Date("2026-03-29T00:00:00Z")} />);

  // when
  await userEvent.click(await findFreeSlot(1, "01:30"));

  // then
  const duration = screen.getByTestId("booking-duration");
  expect(duration).toContainHTML('value="90"');
  expect(duration).not.toContainHTML('value="120"');
});

it("given hours scheduled from tomorrow, when choosing a duration tomorrow, then that day's closing bounds the choices", async () => {
  // given
  const today = openingHoursWith({});
  const later = openingHoursWith({ TUESDAY: ["08:00:00", "09:00:00"] });
  vi.mocked(api.bookingGrid).mockResolvedValue({
    ...today,
    openingWeeks: [
      { id: "aaaaaaaa-0000-0000-0000-000000000001", effectiveFrom: null, days: today.openingHours },
      { id: "aaaaaaaa-0000-0000-0000-000000000002", effectiveFrom: "2026-08-11", days: later.openingHours }
    ]
  });
  vi.mocked(api.allocations).mockResolvedValue([]);
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await screen.findByTestId("day-selector-2026-08-11"));

  // when
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // then
  const duration = screen.getByTestId("booking-duration");
  expect(duration).toContainHTML('value="60"');
  expect(duration, "the scheduled week closes at nine").not.toContainHTML('value="90"');
});

it("given an own booking is opened for cancellation, when the dialog appears, then it names the complete period", async () => {
  // given
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "33333333-3333-3333-3333-333333333333",
    courtId: courts[0].id,
    startsAt: "2026-08-10T18:00:00+02:00",
    endsAt: "2026-08-10T19:00:00+02:00",
    cardLabel: "Member booking",
    cardColor: "#176b55",
    ownBooking: true,
    showGenericOccupancy: true,
    participantLastNames: [],
    participantCount: 2
  }] : []));
  render(<WeekView today={clubInstant("12:00")} />);

  // when
  await userEvent.click(await screen.findByTestId("own-allocation"));

  // then
  expect(screen.getByTestId("cancellation-period")).toHaveTextContent("Aug 10, 2026, 6:00 PM – 7:00 PM");
  expect(within(screen.getByRole("dialog")).queryAllByRole("heading", { level: 2 }),
    "the cancellation sits one level below the plan's h1").toHaveLength(1);
});

it("given booking rules reject a slot, when submitting it, then violations and the trace reference are shown", async () => {
  // given
  vi.mocked(api.createBooking).mockRejectedValue(new ApiError(422, {
    type: "urn:courtside:error:booking-rules-violated",
    title: "Booking rules violated",
    status: 422,
    traceId: "0123456789abcdef0123456789abcdef",
    spanId: "0123456789abcdef",
    violations: [
      { code: "booking.rule.advanceWindow.exceeded", params: { maxDays: 14 } },
      { code: "booking.participants.slotCount", params: { cardLabel: "Member booking", allowed: "2 or 4", actual: 1 } }
    ]
  }));
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // when
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  const timeViolations = document.getElementById("booking-startsAt-errors");
  const participantViolations = document.getElementById("booking-participants-errors");
  expect(timeViolations).toHaveTextContent("You can book at most 14 days in advance.");
  expect(participantViolations).toHaveTextContent("The card Member booking allows 2 or 4 players; this booking has 1.");
  expect(screen.getByTestId("guest-participants")).toHaveAttribute("aria-describedby", "booking-participants-errors");
  expect(document.querySelector('[data-code="booking.rule.advanceWindow.exceeded"]')).toBeInTheDocument();
  expect(timeViolations).not.toHaveTextContent("booking.rule.advanceWindow.exceeded");
  expect(screen.getByTestId("booking-refusal")).toHaveTextContent("You can book at most 14 days in advance. One more point is marked at its field.");
  expect(screen.getByTestId("booking-reference-value")).toHaveTextContent("0123456789abcdef0123456789abcdef/0123456789abcdef");
});

it("given a refusal the outcome already lists, when it arrives, then the outcome names it once and adds only the reference", async () => {
  // given
  vi.mocked(api.createBooking).mockRejectedValue(new ApiError(400, {
    type: "urn:courtside:error:validation-failed",
    title: "Validation failed",
    status: 400,
    traceId: "0123456789abcdef0123456789abcdef",
    spanId: "0123456789abcdef",
    fieldErrors: [{ field: "body", code: "validation.NotNull", params: {} }]
  }));
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));
  await screen.findByTestId("booking-dialog");

  // when
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  const outcome = await screen.findByTestId("booking-outcome");
  await waitFor(() => expect(screen.getByRole("alert")).toContainElement(screen.getByTestId("booking-reference-value")));
  expect(screen.getByTestId("booking-reference-value")).toHaveTextContent("0123456789abcdef0123456789abcdef/0123456789abcdef");
  expect(screen.queryByTestId("booking-refusal"), "the alert adds no sentence of its own").toBeNull();
  expect(outcome.textContent?.split("This field is required.").length, "the outcome says the sentence once").toBe(2);
  expect(screen.getByRole("alert")).not.toHaveTextContent("This field is required.");
});

it("given a matching club member, when selecting them, then their person id is submitted", async () => {
  // given
  vi.mocked(api.participantMembers).mockResolvedValue([{
    personId: "88888888-8888-8888-8888-888888888888", displayName: "Mary Major"
  }]);
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // when
  await userEvent.type(screen.getByTestId("member-search"), "Mary");
  await userEvent.click(await screen.findByTestId("member-match"));
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  await waitFor(() => expect(api.createBooking).toHaveBeenCalledWith(expect.objectContaining({
    participants: [{ personId: "88888888-8888-8888-8888-888888888888" }]
  }), expect.any(String)));
});

it("given the booking dialog is open, when pressing escape, then focus returns to the selected slot", async () => {
  // given
  render(<WeekView today={clubInstant("07:00")} />);
  const slot = await findFreeSlot(1, "08:00");
  await userEvent.click(slot);
  const dialog = (await screen.findByTestId("booking-dialog")).closest<HTMLElement>('[role="dialog"]');
  expect(dialog).toBeInTheDocument();
  expect(within(dialog!).queryAllByRole("heading", { level: 2 }), "the dialog sits one level below the plan's h1")
    .toHaveLength(1);

  // when
  await userEvent.keyboard("{Escape}");

  // then
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(slot).toHaveFocus();
});

it("given an occupied slot, when cancelling it, then the API decides and the day is refreshed", async () => {
  // given
  let cancelled = false;
  vi.mocked(api.cancelBooking).mockImplementation(() => {
    cancelled = true;
    return Promise.resolve();
  });
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(!cancelled && date === "2026-08-10" ? [{
    bookingId: "33333333-3333-3333-3333-333333333333",
    courtId: courts[0].id,
    startsAt: "2026-08-10T18:00:00+02:00",
    endsAt: "2026-08-10T19:00:00+02:00",
    cardLabel: "Member booking",
    cardColor: "#176b55",
    ownBooking: true,
    showGenericOccupancy: true,
    participantLastNames: [],
    participantCount: 2
  }] : []));
  render(<WeekView today={clubInstant("12:00")} />);
  await userEvent.click(await screen.findByTestId("own-allocation"));

  // when
  await userEvent.click(screen.getByTestId("confirm-cancellation"));

  // then
  await waitFor(() => expect(api.cancelBooking).toHaveBeenCalledWith("33333333-3333-3333-3333-333333333333"));
  await waitFor(() => expect(screen.queryByTestId("own-allocation")).not.toBeInTheDocument());
  expect(screen.getByRole("status")).toHaveTextContent("Booking cancelled.");
});

it("given today scrolled to the current time, when another day is chosen, then the plan opens at its start", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  const plan = await screen.findByTestId("week-grid");
  const scrollTo = vi.fn();
  plan.scrollTo = scrollTo;

  // when
  await userEvent.click(screen.getByTestId("day-selector-2026-08-11"));

  // then
  expect(scrollTo).toHaveBeenCalledWith(0, 0);
});

it("given the document owns scrolling, when another day is chosen, then the plan opens at its start", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  const plan = await screen.findByTestId("week-grid");
  const scrollIntoView = vi.fn();
  plan.scrollIntoView = scrollIntoView;
  vi.spyOn(window, "getComputedStyle").mockReturnValue({ overflowY: "visible" } as CSSStyleDeclaration);

  // when
  await userEvent.click(screen.getByTestId("day-selector-2026-08-11"));

  // then
  expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
});

it("given the plan owns its scrolling, when it moves to the current time, then the page is left alone", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  const plan = await screen.findByTestId("week-grid");
  const row = plan.querySelector('[data-slot="12:00"]') as HTMLElement;
  const scrollIntoView = vi.fn();
  row.scrollIntoView = scrollIntoView;
  vi.spyOn(window, "getComputedStyle").mockReturnValue({ overflowY: "auto" } as CSSStyleDeclaration);

  // when
  await userEvent.click(screen.getByTestId("current-time"));

  // then — scrollIntoView takes every scrollable ancestor with it, the page included
  expect(scrollIntoView).not.toHaveBeenCalled();
});

it("given the document owns scrolling, when the plan moves to the current time, then it asks the document", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  const plan = await screen.findByTestId("week-grid");
  const row = plan.querySelector('[data-slot="12:00"]') as HTMLElement;
  const scrollIntoView = vi.fn();
  row.scrollIntoView = scrollIntoView;
  vi.spyOn(window, "getComputedStyle").mockReturnValue({ overflowY: "visible" } as CSSStyleDeclaration);

  // when
  await userEvent.click(screen.getByTestId("current-time"));

  // then
  expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });
});

it("given another day is shown, when today is chosen again, then the current time keeps the position", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  const plan = await screen.findByTestId("week-grid");
  const scrollTo = vi.fn();
  plan.scrollTo = scrollTo;
  await userEvent.click(screen.getByTestId("day-selector-2026-08-11"));
  expect(scrollTo).toHaveBeenCalledTimes(1);

  // when
  await userEvent.click(screen.getByTestId("day-selector-2026-08-10"));

  // then
  expect(scrollTo).toHaveBeenCalledTimes(1);
});

it("given a member who holds no other role, when the dialog opens, then the court is stated and cannot be multiplied", async () => {
  // given
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // then — booking several courts at once is what an officer does; for a member it is a way to
  // occupy the facility by accident
  expect(await screen.findByTestId("booking-court")).toHaveTextContent("Centre Court");
  expect(screen.queryByTestId(`booking-court-${courts[0].id}`)).not.toBeInTheDocument();
});

it("given somebody holding another role, when the dialog opens, then several courts can be chosen", async () => {
  // given
  render(<WeekView today={clubInstant("07:00")} canChooseSeveralCourts />);

  // when
  await userEvent.click(await findFreeSlot(1, "08:00"));
  await userEvent.click(await screen.findByTestId(`booking-court-${courts[1].id}`));
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  await waitFor(() => expect(api.createBooking).toHaveBeenCalledWith(expect.objectContaining({
    courtIds: [courts[0].id, courts[1].id]
  }), expect.any(String)));
});

it("given a card that allows two or four players, when adding one, then the requirement is shown as progress", async () => {
  // given — the booker is a player too, so an empty dialog already stands at one
  vi.mocked(api.participantMembers).mockResolvedValue([{
    personId: "88888888-8888-8888-8888-888888888888", displayName: "Mary Major"
  }]);
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));
  expect(await screen.findByTestId("booking-players")).toHaveTextContent("1 of 2");

  // when
  await userEvent.type(screen.getByTestId("member-search"), "Mary");
  await userEvent.click(await screen.findByTestId("member-match"));

  // then
  expect(screen.getByTestId("booking-players")).toHaveTextContent("2 of 2");
});

it("given a card that counts no players, when the dialog opens, then no requirement is shown", async () => {
  // given
  vi.mocked(api.bookingCards).mockResolvedValue([{
    id: "55555555-5555-5555-5555-555555555555",
    label: "Closure",
    color: "#b85c38",
    allowedPlayerCounts: [],
    guestAllowed: false, guestFeeMinor: 0, externalPriceMinor: 0
  }]);
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // then
  await screen.findByTestId("booking-dialog");
  expect(screen.queryByTestId("booking-players")).not.toBeInTheDocument();
});

it("given the dialog opens, then the common case is visible and the rest sits behind a disclosure", async () => {
  // given
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // then
  expect(await screen.findByTestId("booking-duration")).toBeVisible();
  expect(screen.getByTestId("member-search")).toBeVisible();
  expect(screen.getByTestId("guest-name")).not.toBeVisible();

  // and it opens on request, with the note reachable rather than clipped by the fixed footer
  await userEvent.click(screen.getByTestId("booking-more-summary"));
  expect(screen.getByTestId("guest-name")).toBeVisible();
  expect(screen.getByTestId("booking-note")).toBeVisible();
  await userEvent.type(screen.getByTestId("booking-note"), "Clay court");
  expect(screen.getByTestId("booking-note")).toHaveValue("Clay court");
  expect(screen.getByTestId("booking-note"), "the note stops where the server stops").toHaveAttribute("maxLength", "500");
});

it("given a refusal about a field behind the disclosure, when it arrives, then the disclosure is open", async () => {
  // given — a member who cannot see why the booking was refused is worse off than before
  vi.mocked(api.createBooking).mockRejectedValue(new ApiError(422, {
    type: "urn:courtside:error:participants-invalid",
    title: "Participants invalid",
    status: 422,
    violations: [{ code: "booking.participants.guestNotAllowed", params: { cardLabel: "Member booking" } }]
  }));
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));
  await screen.findByTestId("booking-dialog");
  expect(screen.getByTestId("guest-name")).not.toBeVisible();

  // when
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  await waitFor(() => expect(screen.getByTestId("guest-name")).toBeVisible());
});

it("given a refusal of a chosen member, when it arrives, then it is explained beside the members and in the outcome", async () => {
  // given
  vi.mocked(api.createBooking).mockRejectedValue(new ApiError(400, {
    type: "urn:courtside:error:participants-invalid",
    title: "Participants invalid",
    status: 400,
    traceId: "0123456789abcdef0123456789abcdef",
    spanId: "0123456789abcdef",
    violations: [{ code: "booking.participants.duplicate", params: {} }]
  }));
  render(<WeekView today={clubInstant("07:00")} />);
  await userEvent.click(await findFreeSlot(1, "08:00"));
  await screen.findByTestId("booking-dialog");

  // when
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  const memberViolations = await waitFor(() => {
    const element = document.getElementById("booking-members-errors");
    expect(element, "the refusal sits beside the members it is about").not.toBeNull();
    return element as HTMLElement;
  });
  expect(memberViolations).toHaveTextContent("A player can only occupy one slot of a booking.");
  expect(screen.getByTestId("member-search").closest("fieldset")).toHaveAttribute("aria-describedby", "booking-members-errors");
  expect(document.getElementById("booking-participants-errors"), "the refusal is not repeated under guests and extras").toBeNull();
  expect(screen.getByTestId("guest-name"), "a refusal about members leaves the further details closed").not.toBeVisible();
  expect(screen.getByTestId("booking-refusal")).toHaveTextContent("A player can only occupy one slot of a booking.");
  expect(screen.getByTestId("booking-reference-value")).toHaveTextContent("0123456789abcdef0123456789abcdef/0123456789abcdef");
});

function dragAcross(from: HTMLElement, over: HTMLElement[]) {
  fireEvent.pointerDown(from, { pointerType: "mouse" });
  over.forEach((cell) => fireEvent.pointerEnter(cell, { pointerType: "mouse" }));
  fireEvent.pointerUp(over.at(-1) ?? from, { pointerType: "mouse" });
}

it("given adjacent free cells of one court, when dragging across them, then the dialog opens with that period", async () => {
  // given
  vi.mocked(api.allocations).mockResolvedValue([]);
  render(<WeekView today={clubInstant("07:00")} />);
  const start = await findFreeSlot(1, "08:00");

  // when — the direct route to the same result as the duration control
  dragAcross(start, [freeSlot(1, "08:30"), freeSlot(1, "09:00")]);

  // then
  expect(await screen.findByTestId("booking-period")).toHaveTextContent("9:30");
  expect(screen.getByTestId("booking-duration")).toHaveValue("90");
});

it("given a drag that would cross an occupied cell, when releasing, then the period stops before it", async () => {
  // given
  vi.mocked(api.allocations).mockResolvedValue([{
    bookingId: "99999999-9999-9999-9999-999999999999",
    courtId: courts[0].id,
    startsAt: "2026-08-10T06:30:00Z",
    endsAt: "2026-08-10T07:00:00Z",
    cardLabel: "Training",
    cardColor: "#b85c38",
    ownBooking: false,
    showGenericOccupancy: false,
    participantLastNames: [],
    participantCount: 2
  }]);
  render(<WeekView today={clubInstant("07:00")} />);
  const start = await findFreeSlot(1, "08:00");

  // when — 08:30 is taken, so a drag reaching past it must not claim the slot it cannot have
  dragAcross(start, [freeSlot(1, "09:30")]);

  // then
  expect(await screen.findByTestId("booking-duration")).toHaveValue("30");
});

it("given a single cell, when clicking it, then the dialog still opens on one grid window", async () => {
  // given
  vi.mocked(api.allocations).mockResolvedValue([]);
  render(<WeekView today={clubInstant("07:00")} />);
  const start = await findFreeSlot(1, "08:00");

  // when — a click keeps its own path, so the keyboard route is untouched by any of this
  await userEvent.click(start);

  // then
  expect(await screen.findByTestId("booking-duration")).toHaveValue("30");
});

it("given a touch pointer, when dragging down the grid, then only the cell it started on is taken", async () => {
  // given — a vertical drag on a phone is how a member scrolls the plan
  vi.mocked(api.allocations).mockResolvedValue([]);
  render(<WeekView today={clubInstant("07:00")} />);
  const start = await findFreeSlot(1, "08:00");

  // when
  fireEvent.pointerDown(start, { pointerType: "touch" });
  fireEvent.pointerEnter(freeSlot(1, "09:00"), { pointerType: "touch" });
  fireEvent.pointerUp(freeSlot(1, "09:00"), { pointerType: "touch" });

  // then
  expect(screen.queryByTestId("booking-dialog")).toBeNull();
  await userEvent.click(start);
  expect(await screen.findByTestId("booking-duration")).toHaveValue("30");
});

it("given a pen pointer, when dragging down the grid, then only the cell it started on is taken", async () => {
  // given — a stylus pans the page like a finger does, so drawing with it would fight the scroll
  vi.mocked(api.allocations).mockResolvedValue([]);
  render(<WeekView today={clubInstant("07:00")} />);
  const start = await findFreeSlot(1, "08:00");

  // when
  fireEvent.pointerDown(start, { pointerType: "pen" });
  fireEvent.pointerEnter(freeSlot(1, "09:00"), { pointerType: "pen" });
  fireEvent.pointerUp(freeSlot(1, "09:00"), { pointerType: "pen" });

  // then
  expect(screen.queryByTestId("booking-dialog")).toBeNull();
  await userEvent.click(start);
  expect(await screen.findByTestId("booking-duration")).toHaveValue("30");
});

it("given a drag that wanders into the next court, when releasing, then it stays on the court it started on", async () => {
  // given
  vi.mocked(api.allocations).mockResolvedValue([]);
  render(<WeekView today={clubInstant("07:00")} />);
  const start = await findFreeSlot(1, "08:00");

  // when — the pointer leaves the column, and the neighbouring court is nobody's anchor
  fireEvent.pointerDown(start, { pointerType: "mouse" });
  fireEvent.pointerEnter(freeSlot(2, "09:00"), { pointerType: "mouse" });
  fireEvent.pointerEnter(freeSlot(1, "08:30"), { pointerType: "mouse" });
  fireEvent.pointerUp(freeSlot(1, "08:30"), { pointerType: "mouse" });

  // then
  expect(await screen.findByTestId("booking-duration")).toHaveValue("60");
  expect(screen.getByTestId("booking-court")).toHaveTextContent(String(courts[0].name));
});

it("given a drag in progress, when passing over cells, then the span it would take is marked", async () => {
  // given
  vi.mocked(api.allocations).mockResolvedValue([]);
  render(<WeekView today={clubInstant("07:00")} />);
  const start = await findFreeSlot(1, "08:00");

  // when
  fireEvent.pointerDown(start, { pointerType: "mouse" });
  fireEvent.pointerEnter(freeSlot(1, "08:30"), { pointerType: "mouse" });

  // then — dragging without feedback is guesswork
  expect(freeSlot(1, "08:00").dataset.state).toBe("selected");
  expect(freeSlot(1, "08:30").dataset.state).toBe("selected");
  expect(freeSlot(1, "09:00").dataset.state).toBe("free");
});

it("given a rule set bounds the booking duration, when the dialog opens, then it offers nothing longer", async () => {
  // given
  vi.mocked(api.bookingEligibility).mockResolvedValue({ violations: [], maxBookingMinutes: 60 });
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(2, "08:00"));

  // then
  const duration = await screen.findByTestId("booking-duration");
  expect(duration).toContainHTML('value="60"');
  expect(duration).not.toContainHTML('value="90"');
  const bound = screen.getByTestId("booking-duration-bound");
  expect(bound, "the member reads the bound before submitting").toHaveTextContent(
    i18n.t("booking.durationBound", { duration: i18n.t("booking.durationMinutes", { count: 60 }) }));
  expect(duration.getAttribute("aria-describedby")?.split(" "), "the bound describes the list it shortens").toContain(bound.id);
});

it("given a bound that is not a multiple of the slot, when the dialog opens, then it stops below the bound", async () => {
  // given — a club may bound at 45 while the grid runs in 30s, and 60 is over the bound
  vi.mocked(api.bookingEligibility).mockResolvedValue({ violations: [], maxBookingMinutes: 45 });
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(2, "08:00"));

  // then
  const duration = await screen.findByTestId("booking-duration");
  expect(duration).toContainHTML('value="30"');
  expect(duration).not.toContainHTML('value="60"');
});

it("given a rule set requires a minimum duration, when the dialog opens, then it offers nothing shorter and names the minimum", async () => {
  // given
  vi.mocked(api.bookingEligibility).mockResolvedValue({ violations: [], minBookingMinutes: 60 });
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(2, "08:00"));

  // then
  const duration = await screen.findByTestId("booking-duration");
  expect(duration).not.toContainHTML('value="30"');
  expect(duration).toContainHTML('value="60"');
  const minimum = screen.getByTestId("booking-minimum-bound");
  expect(minimum, "the member reads the minimum before submitting").toHaveTextContent(
    i18n.t("booking.minimumBound", { duration: i18n.t("booking.durationMinutes", { count: 60 }) }));
  expect(duration.getAttribute("aria-describedby")?.split(" ")).toContain(minimum.id);
  expect(screen.getByTestId("booking-submit")).toBeEnabled();
});

it("given a minimum longer than the free time from the chosen start, when the dialog opens, then it says so and refuses to submit", async () => {
  // given
  vi.mocked(api.bookingEligibility).mockResolvedValue({ violations: [], minBookingMinutes: 1440 });
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(2, "08:00"));

  // then
  expect(await screen.findByTestId("booking-below-minimum")).toHaveTextContent(i18n.t("booking.minimumBeyondFreeTime"));
  expect(screen.getByTestId("booking-submit"), "no period the server would accept is on offer").toBeDisabled();
});

it("given a rule set limits the weekly hours, when the dialog opens, then it names the limit before booking", async () => {
  // given
  vi.mocked(api.bookingEligibility).mockResolvedValue({ violations: [], maxWeeklyBookedHours: 4 });
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(2, "08:00"));

  // then
  const weekly = await screen.findByTestId("booking-weekly-bound");
  expect(weekly).toHaveTextContent(i18n.t("booking.weeklyBound", { hours: 4 }));
  expect(screen.getByTestId("booking-duration").getAttribute("aria-describedby")?.split(" ")).toContain(weekly.id);
});

it("given no bound is reported, when the dialog opens, then the closing time is still what bounds it", async () => {
  // given — the field is absent for anybody no rule set bounds, and absence must change nothing
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(2, "08:00"));

  // then
  const duration = await screen.findByTestId("booking-duration");
  expect(duration).toContainHTML('value="120"');
  expect(screen.queryByTestId("booking-duration-bound"), "no rule bounds the length, so none is claimed").not.toBeInTheDocument();
  expect(screen.getByTestId("booking-duration-hint")).toHaveTextContent(i18n.t("booking.durationHint"));
});

it("given a rule set limits the booking hours, when the dialog opens inside them, then it names the window and offers nothing past its end", async () => {
  // given
  vi.mocked(api.bookingEligibility).mockResolvedValue({ violations: [], bookingHours: { earliestStart: "08:00:00", latestEnd: "09:00:00" } });
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(2, "08:00"));

  // then
  const duration = await screen.findByTestId("booking-duration");
  expect(duration).toContainHTML('value="60"');
  expect(duration, "a period ending after 09:00 is one the server refuses").not.toContainHTML('value="90"');
  const hoursBound = screen.getByTestId("booking-hours-bound");
  expect(hoursBound, "the member reads the window before submitting").toHaveTextContent(
    "Your membership type books between 8:00 AM and 9:00 AM.");
  expect(duration.getAttribute("aria-describedby")?.split(" "), "the window describes the list it shortens").toContain(hoursBound.id);
  expect(screen.getByTestId("booking-submit")).toBeEnabled();
});

it("given a rule set limits the booking hours, when the dialog opens on a slot outside them, then it says so and refuses to submit", async () => {
  // given
  vi.mocked(api.bookingEligibility).mockResolvedValue({ violations: [], bookingHours: { earliestStart: "09:00:00", latestEnd: "20:00:00" } });
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(2, "08:00"));

  // then
  const outside = await screen.findByTestId("booking-outside-hours");
  expect(outside, "the refusal shows the times like the dialog header").toHaveTextContent("Your membership type may book only between 9:00 AM and 8:00 PM.");
  expect(screen.getByTestId("booking-submit")).toBeDisabled();
});

it("given a rule set limits the booking hours, when dragging past their end, then the period stops at the end", async () => {
  // given
  vi.mocked(api.bookingEligibility).mockResolvedValue({ violations: [], bookingHours: { earliestStart: "08:00:00", latestEnd: "09:00:00" } });
  render(<WeekView today={clubInstant("07:00")} />);
  const start = await findFreeSlot(2, "08:00");

  // when
  dragAcross(start, [freeSlot(2, "08:30"), freeSlot(2, "09:00"), freeSlot(2, "09:30")]);

  // then
  expect(await screen.findByTestId("booking-duration"), "a drag silently shortened on release would surprise the member").toHaveValue("60");
});

it("given no booking hours are reported, when the dialog opens, then no window is claimed", async () => {
  // given
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(2, "08:00"));

  // then
  expect(await screen.findByTestId("booking-duration")).toContainHTML('value="120"');
  expect(screen.queryByTestId("booking-hours-bound")).not.toBeInTheDocument();
  expect(screen.queryByTestId("booking-outside-hours")).not.toBeInTheDocument();
});

it("given the member field, when the dialog opens, then one heading names it", async () => {
  // given
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(2, "08:00"));

  // then
  const search = await screen.findByTestId("member-search");
  expect(search).toHaveAccessibleName(i18n.t("booking.members"));
  expect(search.closest("label"), "the field carries no second heading of its own").toBeNull();
});

it("given a rule set bounds the booking duration, when dragging past it, then the period stops at the bound", async () => {
  // given
  vi.mocked(api.bookingEligibility).mockResolvedValue({ violations: [], maxBookingMinutes: 60 });
  render(<WeekView today={clubInstant("07:00")} />);
  const start = await findFreeSlot(2, "08:00");

  // when — a span silently clamped on release would surprise a member, so the drag stops itself
  dragAcross(start, [freeSlot(2, "08:30"), freeSlot(2, "09:00")]);

  // then
  expect(await screen.findByTestId("booking-duration")).toHaveValue("60");
});

it("given a bound shorter than one slot, when the dialog opens, then it offers no period and refuses to submit", async () => {
  // given — a club can bound below its own grid, and a submit that is certain to be refused is a trap
  vi.mocked(api.bookingEligibility).mockResolvedValue({ violations: [], maxBookingMinutes: 15 });
  render(<WeekView today={clubInstant("07:00")} />);

  // when
  await userEvent.click(await findFreeSlot(2, "08:00"));

  // then
  expect(await screen.findByTestId("booking-no-duration")).toBeVisible();
  expect(screen.getByTestId("booking-duration")).toBeEmptyDOMElement();
  expect(screen.getByTestId("booking-submit")).toBeDisabled();
});

it("given an occupied court leaves no period, when the dialog opens, then it says nothing about a bound", async () => {
  // given — an empty list means the court is taken, and saying that is the server's job on submit
  vi.mocked(api.allocations).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    bookingId: "44444444-4444-4444-4444-444444444444",
    courtId: courts[1].id,
    startsAt: "2026-08-10T08:00:00+02:00",
    endsAt: "2026-08-10T08:30:00+02:00",
    cardLabel: "Training",
    cardColor: "#176b55",
    ownBooking: false,
    showGenericOccupancy: false,
    participantCount: 2
  }] : []));
  render(<WeekView today={clubInstant("07:00")} canChooseSeveralCourts />);
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // when
  await userEvent.click(screen.getByTestId(`booking-court-${courts[1].id}`));

  // then
  expect(screen.getByTestId("booking-duration")).toBeEmptyDOMElement();
  expect(screen.queryByTestId("booking-no-duration")).not.toBeInTheDocument();
  expect(screen.getByTestId("booking-submit")).toBeEnabled();
});

it("given a club with no active court, when the plan loads, then it says so instead of showing an empty grid", async () => {
  // given
  vi.mocked(api.courts).mockResolvedValue([]);

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  expect(await screen.findByTestId("court-plan-empty"))
    .toHaveTextContent("The club has no court open for booking at the moment.");
  expect(screen.queryByTestId("day-plan-table")).toBeNull();
  expect(screen.queryByTestId("week-grid")).toBeNull();
  expect(screen.queryByTestId("week-next")).toBeNull();
  expect(screen.queryByTestId("court-plan-legend")).toBeNull();
});

it("given a club with active courts, when the plan loads, then it does not claim the club has none", async () => {
  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  await findFreeSlot(1, "12:30");
  expect(screen.queryByTestId("court-plan-empty")).toBeNull();
});

// A read that failed says nothing about how many courts the club has, and answering it with
// "no court is open" would be an invention the member cannot act on.
it("given the courts cannot be read, when the plan fails, then the failure is shown and no absence is claimed", async () => {
  // given
  vi.mocked(api.courts).mockRejectedValue(new Error("unavailable"));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  expect(await screen.findByRole("alert")).toHaveTextContent("That did not work. Please try again.");
  expect(screen.queryByTestId("court-plan-empty")).toBeNull();
});

it("given the wide layout, when a date in another week is chosen there, then that week is shown", async () => {
  // given — the day cards only ever offer the week on screen, so jumping needs a date of its own
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");

  // when
  fireEvent.change(screen.getByTestId("week-date"), { target: { value: "2026-08-26" } });

  // then
  await waitFor(() => expect(api.allocationsBetween).toHaveBeenCalledWith("2026-08-24", "2026-08-30"));
  expect(screen.getByTestId("week-date")).toHaveValue("2026-08-26");
  expect(screen.getByTestId("day-selector-2026-08-26")).toHaveAttribute("aria-pressed", "true");
});

it("given the plan is still loading, when the date control is shown, then it cannot discard a selection", () => {
  // given
  vi.mocked(api.bookingGrid).mockImplementation(() => new Promise(() => undefined));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  expect(screen.getByTestId("week-date")).toBeDisabled();
});

it("given a day in another week, when returning to the current time, then today is shown again", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");
  await userEvent.click(screen.getByTestId("week-next"));
  await waitFor(() => expect(screen.getByTestId("day-selector-2026-08-17")).toHaveAttribute("aria-pressed", "true"));

  // when
  await userEvent.click(screen.getByTestId("current-time"));

  // then
  await waitFor(() => expect(screen.getByTestId("day-selector-2026-08-10")).toHaveAttribute("aria-pressed", "true"));
  expect(await screen.findByTestId("current-time-line")).toBeInTheDocument();
});

function openingHoursWith(overrides: Partial<Record<string, [string | null, string | null]>>) {
  const days = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"] as const;
  return {
    timeZone: "Europe/Berlin",
    slotMinutes: 30,
    openingWeeks: [], openingPeriods: [], courtClosures: [],
    openingHours: days.map((dayOfWeek) => {
      const [opensAt, closesAt] = overrides[dayOfWeek] ?? ["08:00:00", "22:00:00"];
      return { dayOfWeek, opensAt, closesAt };
    })
  };
}

it("given hours scheduled from next week, when moving to that week, then its days show the scheduled hours", async () => {
  // given
  const today = openingHoursWith({});
  const later = openingHoursWith({ MONDAY: ["10:00:00", "18:00:00"] });
  vi.spyOn(api, "bookingGrid").mockResolvedValue({
    ...today,
    openingWeeks: [
      { id: "aaaaaaaa-0000-0000-0000-000000000001", effectiveFrom: null, days: today.openingHours },
      { id: "aaaaaaaa-0000-0000-0000-000000000002", effectiveFrom: "2026-08-17", days: later.openingHours }
    ]
  });
  render(<WeekView today={clubInstant("07:00")} />);
  await waitFor(() => expect(screen.getAllByTestId(/^slot-row-/)[0], "this week keeps the hours in force").toHaveAttribute("data-slot", "08:00"));

  // when
  await userEvent.click(screen.getByTestId("week-next"));

  // then
  await waitFor(() => expect(screen.getByTestId("day-selector-2026-08-17")).toHaveAttribute("aria-pressed", "true"));
  const rows = screen.getAllByTestId(/^slot-row-/).map((row) => row.dataset.slot);
  expect(rows[0], "the scheduled week opens later").toBe("10:00");
  expect(rows.at(-1), "the scheduled week closes earlier").toBe("17:30");
});

it("given a closed day that still carries a booking, when showing it, then the booking stands in rows outside the opening hours", async () => {
  // given
  vi.spyOn(api, "bookingGrid").mockResolvedValue(openingHoursWith({ MONDAY: [null, null] }));

  // when
  render(<WeekView today={clubInstant("09:00")} />);

  // then
  const allocation = await screen.findByTestId("allocation");
  expect(screen.getByTestId("slot-row-18:00"), "a booking on a closed day is still shown").toContainElement(allocation);
  expect(screen.getByTestId("day-closed-notice")).toHaveTextContent("The facility is closed on this day.");
  expect(screen.getAllByTestId(/^slot-row-/).map((row) => row.dataset.slot)).toEqual(["18:00", "18:30"]);
  expect(screen.getByTestId("slot-row-18:00")).toHaveAttribute("data-state", "outside");
  const outside = screen.getAllByTestId("outside-slot");
  expect(outside, "the other court is not offered for booking").toHaveLength(2);
  expect(outside[0]).not.toHaveRole("button");
  expect(outside[0]).toHaveTextContent("Closed");
  expect(screen.queryAllByTestId("free-slot")).toHaveLength(0);
});

it("given shortened opening hours, when showing a day with a later booking, then the open rows and the booking's rows both show", async () => {
  // given
  vi.spyOn(api, "bookingGrid").mockResolvedValue(openingHoursWith({ MONDAY: ["08:00:00", "12:00:00"] }));

  // when
  render(<WeekView today={clubInstant("07:00")} />);

  // then
  expect(await screen.findByTestId("allocation")).toBeInTheDocument();
  const rows = screen.getAllByTestId(/^slot-row-/);
  expect(rows.map((row) => row.dataset.slot)).toEqual(
    ["08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "18:00", "18:30"]);
  expect(screen.getByTestId("slot-row-11:30")).toHaveAttribute("data-state", "remaining");
  expect(screen.getByTestId("slot-row-18:30")).toHaveAttribute("data-state", "outside");
  expect(screen.getAllByTestId("free-slot"), "only open rows offer booking").toHaveLength(16);
  expect(screen.queryByTestId("day-closed-notice"), "an open day carries no closed notice").not.toBeInTheDocument();
  expect(screen.getByTestId("day-selector-2026-08-10")).toHaveTextContent("16 free slots");
});

it("given a closed day without bookings, when showing it, then the closed notice stands alone", async () => {
  // given
  vi.spyOn(api, "bookingGrid").mockResolvedValue(openingHoursWith({ TUESDAY: [null, null] }));
  render(<WeekView today={clubInstant("09:00")} />);
  await screen.findByTestId("allocation");

  // when
  await userEvent.click(screen.getByTestId("day-selector-2026-08-11"));

  // then
  expect(await screen.findByTestId("day-closed")).toHaveTextContent("The facility is closed on this day.");
  expect(screen.queryAllByTestId(/^slot-row-/)).toHaveLength(0);
  expect(screen.queryByTestId("day-closed-notice")).not.toBeInTheDocument();
});

it("given a weekday closed after its bookings were played, when looking back at it, then the past booking is still shown", async () => {
  // given
  vi.spyOn(api, "bookingGrid").mockResolvedValue(openingHoursWith({ MONDAY: [null, null] }));
  render(<WeekView today={new Date("2026-08-12T10:00:00+02:00")} />);
  await screen.findByTestId("day-selector-2026-08-10");

  // when
  await userEvent.click(screen.getByTestId("day-selector-2026-08-10"));

  // then
  expect(await screen.findByTestId("allocation"), "history survives a later closure").toBeInTheDocument();
  expect(screen.getByTestId("slot-row-18:00")).toHaveAttribute("data-state", "outside");
});

it("given German, when a row lies outside the opening hours, then its free cells read as closed in German", async () => {
  // given
  await i18n.changeLanguage("de");
  vi.spyOn(api, "bookingGrid").mockResolvedValue(openingHoursWith({ MONDAY: [null, null] }));

  // when
  render(<WeekView today={clubInstant("09:00")} />);

  // then
  expect((await screen.findAllByTestId("outside-slot"))[0]).toHaveTextContent("Geschlossen");
  expect(screen.getByTestId("day-closed-notice")).toHaveTextContent("An diesem Tag ist die Anlage geschlossen.");
});

it("given a gap between the open rows and a booking's rows, when the time falls in the booking, then the current-time line sits on that row", async () => {
  // given
  vi.spyOn(api, "bookingGrid").mockResolvedValue(openingHoursWith({ MONDAY: ["08:00:00", "12:00:00"] }));

  // when
  render(<WeekView today={clubInstant("18:15")} />);

  // then
  const line = await screen.findByTestId("current-time-line");
  expect(line, "without layout the estimate counts eight open rows, then half of the 18:00 row, 40 pixels each below the 48-pixel header")
    .toHaveStyle({ top: "388px" });
});

function documentScrolling() {
  const toSlot = vi.fn();
  const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
  Object.defineProperty(Element.prototype, "scrollIntoView", { value: toSlot, configurable: true, writable: true });
  onTestFinished(() => {
    if (original) Object.defineProperty(Element.prototype, "scrollIntoView", original);
    else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });
  vi.spyOn(window, "getComputedStyle").mockReturnValue({ overflowY: "visible" } as CSSStyleDeclaration);
  return () => toSlot.mock.calls.filter(([options]) => (options as ScrollIntoViewOptions | undefined)?.block === "center").length;
}

async function nextFrame() {
  await act(() => new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve())));
}

it("given the plan open on today, when the current time passes into the next slot, then the page stays where the member left it", async () => {
  // given
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const scrollsToNow = documentScrolling();
  let now = clubInstant("12:15");
  render(<WeekView clock={() => now} />);
  await waitFor(() => expect(scrollsToNow(), "the plan opens at the current time").toBe(1));

  // when
  now = clubInstant("12:31");
  await vi.advanceTimersByTimeAsync(60_000);
  await waitFor(() => expect(screen.getByTestId("current-time-line")).toHaveAttribute("aria-label", "Current time 12:31 PM"));
  await nextFrame();

  // then
  expect(scrollsToNow(), "a new slot does not pull the page back to the current time").toBe(1);
});

it("given the member touches the page before the plan has loaded, when it loads, then it does not jump under their finger", async () => {
  // given
  const scrollsToNow = documentScrolling();
  const today = deferred<Awaited<ReturnType<typeof api.allocations>>>();
  const otherDays = vi.mocked(api.allocations).getMockImplementation()!;
  vi.mocked(api.allocations).mockImplementation((date) => date === "2026-08-10" ? today.promise : otherDays(date));
  render(<WeekView today={clubInstant("12:00")} />);

  // when
  fireEvent.pointerDown(document.body);
  today.resolve([]);
  await screen.findByTestId("week-grid");
  await nextFrame();

  // then
  expect(scrollsToNow()).toBe(0);
});

it("given the member touched the page, when they choose today again from another day, then the plan still opens at the current time", async () => {
  // given
  const scrollsToNow = documentScrolling();
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");
  await waitFor(() => expect(scrollsToNow()).toBe(1));
  fireEvent.pointerDown(document.body);
  await userEvent.click(screen.getByTestId("day-selector-2026-08-11"));

  // when
  await userEvent.click(screen.getByTestId("day-selector-2026-08-10"));
  await nextFrame();

  // then
  expect(scrollsToNow(), "choosing a day is asking to see it").toBe(2);
});

it("given today, when the plan's grid first appears, then it already stands at the current time", async () => {
  // given
  const scrollsToNow = documentScrolling();
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);

  // when
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");

  // then
  expect(scrollsToNow(), "a scroll after the grid is painted moves it under a tap already on its way").toBe(1);
});


it("given an unchanged week, when opening a booking dialog, then other days keep their availability without repeated slot validation", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  const slot = await findFreeSlot(1, "13:00");
  const count = screen.getByTestId("day-free-count-2026-08-11").dataset.freeCount;
  const slotInstants = vi.spyOn(clubZone, "zonedDateTime");

  // when
  await userEvent.click(slot);
  await screen.findByTestId("booking-dialog");

  // then
  expect(screen.getByTestId("day-free-count-2026-08-11")).toHaveAttribute("data-free-count", count);
  expect(slotInstants.mock.calls.filter(([date]) => date !== "2026-08-10")).toHaveLength(0);
});


it("given unchanged opening hours, when opening a booking dialog, then visible slots retain their wall-clock validation", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  const slot = await findFreeSlot(1, "13:00");
  const validSlots = vi.spyOn(clubZone, "isValidZonedDateTime");

  // when
  await userEvent.click(slot);
  await screen.findByTestId("booking-dialog");

  // then
  expect(validSlots.mock.calls.filter(([date]) => date === "2026-08-10")).toHaveLength(0);
  expect(freeSlot(2, "13:00")).toHaveAttribute("data-state", "free");
});

it("given unchanged calendar labels, when opening a booking dialog, then the browser default zone resolves at most once per render", async () => {
  // given
  const commits = vi.fn();
  render(<Profiler id="week" onRender={commits}><WeekView today={clubInstant("12:00")} /></Profiler>);
  const slot = await findFreeSlot(1, "13:00");
  commits.mockClear();
  const constructors = vi.spyOn(Intl, "DateTimeFormat");

  // when
  await userEvent.click(slot);
  await screen.findByTestId("booking-dialog");

  // then
  const defaults = constructors.mock.calls.filter(([locale, options]) => locale === undefined && options === undefined);
  expect(defaults.length).toBeLessThanOrEqual(commits.mock.calls.length);
  expect(screen.getByTestId("day-selector-2026-08-10")).toHaveTextContent("Mon");
});

it("given calendar labels in the browser default zone, when that zone changes before the next render, then their labels follow the new zone", async () => {
  // given
  const NativeFormatter = Intl.DateTimeFormat;
  let zone = "Europe/Berlin";
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (locales, options) {
    return new NativeFormatter(locales, options ?? { timeZone: zone });
  });
  render(<WeekView today={clubInstant("12:00")} />);
  const slot = await findFreeSlot(1, "13:00");
  expect(screen.getByTestId("day-selector-2026-08-10")).toHaveTextContent("Mon");

  // when
  zone = "America/Los_Angeles";
  await userEvent.click(slot);
  await screen.findByTestId("booking-dialog");

  // then
  expect(screen.getByTestId("day-selector-2026-08-10")).toHaveTextContent("Sun");
  expect(screen.getByTestId("day-selector-2026-08-10")).toHaveAccessibleDescription(/Sunday/);
});

it("given unchanged allocations, when opening a booking dialog, then their local time boundaries are not formatted again for each cell", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  const slot = await findFreeSlot(1, "13:00");
  const times = vi.spyOn(clubZone, "formatTime");

  // when
  await userEvent.click(slot);
  await screen.findByTestId("booking-dialog");

  // then
  expect(times.mock.calls.filter(([timestamp]) => timestamp === "2026-08-10T18:00:00+02:00"
    || timestamp === "2026-08-10T19:00:00+02:00")).toHaveLength(0);
  expect(freeSlot(2, "13:00")).toHaveAttribute("data-state", "free");
});

it("given an unchanged occupied cell, when opening a booking dialog elsewhere, then its displayed period is not recomputed", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  const slot = await findFreeSlot(1, "13:00");
  const periods = vi.spyOn(clubZone, "formatBookingTimeRange");

  // when
  await userEvent.click(slot);
  await screen.findByTestId("booking-dialog");

  // then
  expect(periods.mock.calls.filter(([startsAt]) => startsAt === "2026-08-10T18:00:00+02:00")).toHaveLength(0);
  expect(screen.getByTestId("allocation")).toHaveTextContent("6:00 PM");
});

it("given an occupied cell, when the display language changes, then its retained period follows the new locale", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("allocation");

  // when
  await act(async () => { await i18n.changeLanguage("de"); });

  // then
  expect(screen.getByTestId("allocation")).toHaveTextContent("18:00");
});

it("given unchanged slot geometry, when fresh allocations arrive, then their row instants stay resolved while occupancy updates", async () => {
  // given
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const now = clubInstant("12:00");
  render(<WeekView today={now} clock={() => now} />);
  await findFreeSlot(1, "13:00");
  await act(async () => {});
  const instants = vi.spyOn(clubZone, "zonedDateTime");
  vi.mocked(api.allocations).mockResolvedValue([]);

  // when
  await vi.advanceTimersByTimeAsync(60_000);
  await waitFor(() => expect(screen.queryByTestId("allocation")).toBeNull());

  // then
  expect(instants.mock.calls.filter(([, time]) => time === "08:00")).toHaveLength(0);
  expect(freeSlot(1, "18:00")).toHaveAttribute("data-state", "free");
});

it("given several courts on the same row, when opening a booking dialog, then each row resolves its instant at most once per render", async () => {
  // given
  const commits = vi.fn();
  render(<Profiler id="week" onRender={commits}><WeekView today={clubInstant("12:00")} /></Profiler>);
  const slot = await findFreeSlot(1, "13:00");
  const rows = screen.getAllByTestId(/^slot-row-/).map((row) => row.dataset.slot);
  const instants = vi.spyOn(clubZone, "zonedDateTime");
  commits.mockClear();

  // when
  await userEvent.click(slot);
  await screen.findByTestId("booking-dialog");

  // then
  expect(instants.mock.calls.filter(([date, time]) => date === "2026-08-10" && rows.includes(time)).length)
    .toBeLessThanOrEqual(rows.length * commits.mock.calls.length);
  expect(freeSlot(2, "13:00")).toHaveAttribute("data-state", "free");
});


it("given fresh allocations and the same clock, when the selected day refreshes, then its availability reflects the new occupancy", async () => {
  // given
  const now = clubInstant("12:15");
  vi.mocked(api.allocations).mockResolvedValue([]);
  render(<WeekView clock={() => now} />);
  expect(await screen.findByTestId("day-free-count-2026-08-10")).toHaveAttribute("data-free-count", "38");
  vi.mocked(api.allocations).mockResolvedValue([{
    bookingId: "77777777-7777-7777-7777-777777777777",
    courtId: courts[0].id, startsAt: "2026-08-10T13:00:00+02:00", endsAt: "2026-08-10T13:30:00+02:00",
    cardLabel: "Member booking", cardColor: "#176b55", ownBooking: false,
    showGenericOccupancy: true, participantCount: 2
  }]);

  await act(async () => {});
  const loadsBefore = vi.mocked(api.allocations).mock.calls.length;

  // when
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    await Promise.resolve();
  });

  // then
  await waitFor(() => expect(vi.mocked(api.allocations).mock.calls.slice(loadsBefore),
    "the focus must reload the selected day; no call means no refresh listener was attached")
    .toEqual([["2026-08-10"]]));
  await waitFor(() => expect(screen.getByTestId("day-free-count-2026-08-10"),
    "the reloaded day must replace the plan's occupancy")
    .toHaveAttribute("data-free-count", "37"));
  expect(screen.getByTestId("day-free-count-2026-08-11")).toHaveAttribute("data-free-count", "56");
});

it("given a delayed allocation refresh, when the clock crosses a slot boundary, then availability advances without waiting for the network", async () => {
  // given
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let now = clubInstant("12:15");
  vi.mocked(api.allocations).mockResolvedValue([]);
  render(<WeekView clock={() => now} />);
  expect(await screen.findByTestId("day-free-count-2026-08-10")).toHaveAttribute("data-free-count", "38");
  vi.mocked(api.allocations).mockImplementation(() => new Promise(() => {}));

  // when
  now = clubInstant("12:31");
  await vi.advanceTimersByTimeAsync(60_000);

  // then
  await waitFor(() => expect(screen.getByTestId("day-free-count-2026-08-10"))
    .toHaveAttribute("data-free-count", "36"));
  expect(screen.getByTestId("day-free-count-2026-08-11")).toHaveAttribute("data-free-count", "56");
});

it("given a complete week of slots, when resolving its geometry, then shared offset probes run once per instant and zone", async () => {
  // given
  const parts = vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts");

  // when
  render(<WeekView today={clubInstant("12:00")} />);
  await findFreeSlot(1, "13:00");
  await act(async () => {});

  // then
  const offsets = parts.mock.contexts.filter((formatter) =>
    (formatter as Intl.DateTimeFormat).resolvedOptions().timeZoneName === "longOffset");
  expect(offsets.length).toBeLessThanOrEqual(9 * 28);
  expect(screen.getByTestId("day-free-count-2026-08-10")).toHaveAttribute("data-free-count", "38");
  expect(screen.getByTestId("day-free-count-2026-08-11")).toHaveAttribute("data-free-count", "56");
});

it("given a resolved free slot, when starting a mouse selection, then its past check uses the retained instant", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  const slot = await findFreeSlot(1, "13:00");
  const slotInstants = vi.spyOn(clubZone, "zonedDateTime");

  // when
  fireEvent.pointerDown(slot, { pointerType: "mouse" });

  // then
  expect(slotInstants).not.toHaveBeenCalled();
  expect(slot).toHaveAttribute("data-state", "selected");
});

it("given a free slot, when pressing and releasing the mouse without dragging, then only the cell changes until the click opens the dialog", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  const slot = await findFreeSlot(1, "13:00");
  await act(async () => {});
  const dates = vi.spyOn(clubZone, "dateInTimeZoneValue");

  // when
  fireEvent.pointerDown(slot, { pointerType: "mouse" });
  expect(slot).toHaveAttribute("data-state", "selected");
  fireEvent.pointerUp(window, { pointerType: "mouse" });

  // then
  expect(slot).toHaveAttribute("data-state", "free");
  expect(dates).not.toHaveBeenCalled();
  expect(screen.queryByTestId("booking-dialog")).toBeNull();
  await userEvent.click(slot);
  expect(await screen.findByTestId("booking-dialog")).toBeVisible();
});

it("given a mouse selection that the browser cancels, when entering another cell and releasing later, then no stale selection opens a dialog", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  const slot = await findFreeSlot(1, "13:00");
  fireEvent.pointerDown(slot, { pointerType: "mouse" });

  // when
  fireEvent.pointerCancel(slot, { pointerType: "mouse" });
  fireEvent.pointerEnter(freeSlot(1, "13:30"), { pointerType: "mouse" });
  fireEvent.pointerUp(window, { pointerType: "mouse" });

  // then
  expect(screen.queryByTestId("booking-dialog")).toBeNull();
  expect(slot).toHaveAttribute("data-state", "free");
  await userEvent.click(slot);
  expect(await screen.findByTestId("booking-dialog")).toBeVisible();
});

it("given a loaded booking dialog, when editing its extra fields, then its unchanged time and duration models stay resolved", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  await userEvent.click(await findFreeSlot(1, "13:00"));
  await waitFor(() => expect(screen.getByTestId("booking-card"))
    .toHaveValue("55555555-5555-5555-5555-555555555555"));
  const times = vi.spyOn(clubZone, "bookingTimeSlot");
  const instants = vi.spyOn(clubZone, "zonedDateTime");

  // when
  await userEvent.click(screen.getByTestId("booking-more-summary"));
  await userEvent.type(screen.getByTestId("booking-note"), "Clay court");

  // then
  expect(times).not.toHaveBeenCalled();
  expect(instants).not.toHaveBeenCalled();
  expect(screen.getByTestId("booking-note")).toHaveValue("Clay court");
  expect(screen.getByTestId("booking-period")).toHaveTextContent("Aug 10, 2026, 1:00 PM – 1:30 PM");
});

it("given a retained dialog model, when its court, occupancy, hours, bound, zone, date or language changes, then its choices and period follow the new inputs", async () => {
  // given
  const grid = await api.bookingGrid();
  const existing = await api.allocations("2026-08-10");
  const occupancy = [{ ...existing[0], courtId: courts[1].id,
    startsAt: "2026-08-10T13:30:00+02:00", endsAt: "2026-08-10T14:00:00+02:00" }];
  const selection = { date: "2026-08-10", slot: "13:00", courtId: courts[0].id };
  const props = { selection, grid, courts, allocations: occupancy, canChooseSeveralCourts: true,
    closed: vi.fn(), created: vi.fn(async () => {}), conflicted: vi.fn(async () => {}) };
  const { rerender } = render(<BookingDialog {...props} />);
  await waitFor(() => expect(screen.getByTestId("booking-card"))
    .toHaveValue("55555555-5555-5555-5555-555555555555"));

  // when / then
  await userEvent.selectOptions(screen.getByTestId("booking-duration"), "60");
  expect(screen.getByTestId("booking-period")).toHaveTextContent("1:00 PM – 2:00 PM");
  await userEvent.click(screen.getByTestId(`booking-court-${courts[1].id}`));
  expect(screen.getByTestId("booking-duration").querySelectorAll("option")).toHaveLength(1);
  expect(screen.getByTestId("booking-duration")).toHaveValue("30");
  rerender(<BookingDialog {...props} allocations={[]} maxBookingMinutes={30} />);
  expect(screen.getByTestId("booking-duration").querySelectorAll("option")).toHaveLength(1);
  const earlierClose = { ...grid, openingHours: grid.openingHours.map((hours) =>
    hours.dayOfWeek === "MONDAY" ? { ...hours, closesAt: "14:00:00" } : hours) };
  rerender(<BookingDialog {...props} grid={earlierClose} allocations={[]} />);
  expect(screen.getByTestId("booking-duration").querySelectorAll("option")).toHaveLength(2);
  rerender(<BookingDialog {...props} grid={earlierClose} allocations={occupancy} />);
  expect(screen.getByTestId("booking-duration").querySelectorAll("option")).toHaveLength(1);
  rerender(<BookingDialog {...props} grid={earlierClose} allocations={[]} />);
  expect(screen.getByTestId("booking-period")).toHaveTextContent("1:00 PM – 2:00 PM");
  rerender(<BookingDialog {...props} grid={{ ...earlierClose, timeZone: "America/Los_Angeles" }} allocations={[]} />);
  expect(screen.getByTestId("booking-period")).toHaveTextContent("1:00 PM – 2:00 PM");
  rerender(<BookingDialog {...props} selection={{ ...selection, date: "2026-08-11" }} allocations={[]} />);
  expect(screen.getByTestId("booking-period")).toHaveTextContent("Aug 11, 2026, 1:00 PM – 2:00 PM");
  await act(async () => { await i18n.changeLanguage("de"); });
  expect(screen.getByTestId("booking-period")).toHaveTextContent("13:00");
});

it("given another member's booking ahead, when the member opens it, then joining its waitlist sends that court and period", async () => {
  // given
  render(<WeekView today={clubInstant("12:00")} />);
  const taken = await screen.findByTestId("allocation");
  expect(taken.tagName, "a taken court is reachable by keyboard").toBe("BUTTON");

  // when
  await userEvent.click(taken);
  expect(screen.getByTestId("waitlist-explanation")).toHaveTextContent("first member on the waitlist");
  expect(screen.queryByTestId("booking-duration"), "the period is the taken one and not chosen").toBeNull();
  await userEvent.type(screen.getByTestId("guest-name"), "John Roe");
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  await waitFor(() => expect(api.joinWaitlist).toHaveBeenCalledWith(expect.objectContaining({
    courtId: courts[0].id,
    cardId: "55555555-5555-5555-5555-555555555555",
    startsAt: "2026-08-10T18:00:00+02:00",
    endsAt: "2026-08-10T19:00:00+02:00",
    participants: [{ guestName: "John Roe" }]
  })));
  expect(api.createBooking).not.toHaveBeenCalled();
  expect(screen.getByRole("status")).toHaveTextContent("You are on the waitlist.");
});

it("given the waitlist refuses a second entry, when the member joins again, then the reason is shown in the dialog", async () => {
  // given
  vi.mocked(api.joinWaitlist).mockRejectedValue(new ApiError(409, {
    type: "urn:courtside:error:waitlist-entry-exists", title: "Already on the waitlist", status: 409,
    violations: [{ code: "waitlist.entry.exists", params: {} }]
  }));
  render(<WeekView today={clubInstant("12:00")} />);
  await userEvent.click(await screen.findByTestId("allocation"));
  await userEvent.type(screen.getByTestId("guest-name"), "John Roe");

  // when
  await userEvent.click(screen.getByTestId("booking-submit"));

  // then
  await waitFor(() => expect(document.querySelector('[data-code="waitlist.entry.exists"]'))
    .toHaveTextContent("You are already on the waitlist for this court."));
  expect(screen.getByTestId("booking-dialog")).toBeInTheDocument();
});

it("given the week loads, when the bookings are still on their way, then the reservations are already asked for", async () => {
  // given
  vi.mocked(api.allocations).mockReturnValue(new Promise(() => undefined));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  await waitFor(() => expect(api.reservedSlotsBetween, "reservations do not wait for the bookings").toHaveBeenCalledTimes(1));
});

it("given a court reserved for somebody else, when the plan is shown, then it reads as reserved and names nobody", async () => {
  // given
  vi.mocked(api.allocations).mockResolvedValue([]);
  vi.mocked(api.reservedSlots).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
    courtId: courts[1].id, startsAt: "2026-08-10T16:00:00+02:00", endsAt: "2026-08-10T17:00:00+02:00", ownEntryId: null
  }] : []));

  // when
  render(<WeekView today={clubInstant("12:00")} />);

  // then
  const reserved = await screen.findByTestId("allocation");
  expect(reserved.dataset.state).toBe("reserved");
  expect(reserved).toHaveAccessibleName("Join the waitlist for Reserved, 4:00 PM – 5:00 PM, Res");
  expect(reserved.dataset.bookingId, "a reservation has no booking a member could address").toBeUndefined();
  expect(screen.getByTestId("legend-reserved")).toHaveTextContent("Res");
  expect(screen.getByTestId("legend-reserved").closest("li")).toHaveTextContent("Reserved");
});

for (const language of ["de", "en"]) {
  it(`given a court reserved for the viewer in ${language}, when the plan is shown, then the offer name includes its visible code`, async () => {
    // given
    await i18n.changeLanguage(language);
    vi.mocked(api.allocations).mockResolvedValue([]);
    vi.mocked(api.reservedSlots).mockImplementation((date) => Promise.resolve(date === "2026-08-10" ? [{
      courtId: courts[1].id, startsAt: "2026-08-10T16:00:00+02:00", endsAt: "2026-08-10T17:00:00+02:00",
      ownEntryId: "99999999-0000-0000-0000-000000000001"
    }] : []));

    // when
    render(<WeekView today={clubInstant("12:00")} />);

    // then
    const offer = await screen.findByTestId("own-reservation");
    expect(offer).toHaveAttribute("href", "/my-bookings#waitlist-99999999-0000-0000-0000-000000000001");
    expect(offer).toHaveAccessibleName(language === "de"
      ? "Dein Angebot öffnen: Für dich reserviert, 16:00 – 17:00, Du"
      : "Open your offer: Reserved for you, 4:00 PM – 5:00 PM, You");
    expect(within(offer).getByTestId("own-marker")).toBeInTheDocument();
  });

}

it("given a visitor who cannot book, when the plan is shown, then a taken court offers no waitlist", async () => {
  // when
  render(<WeekView today={clubInstant("12:00")} canBook={false} />);

  // then
  const taken = await screen.findByTestId("allocation");
  expect(taken).toHaveAttribute("role", "img");
  expect(api.joinWaitlist).not.toHaveBeenCalled();
});

it("given a closed holiday, when selecting its day, then the plan is closed and names the holiday", async () => {
  // given
  vi.spyOn(api, "bookingGrid").mockResolvedValue({ ...openingHoursWith({}), openingPeriods: [{
    id: "aaaaaaaa-0000-0000-0000-000000000003", kind: "HOLIDAY", name: "Founding day",
    startsOn: "2026-08-11", endsOn: "2026-08-11",
    days: openingHoursWith({}).openingHours.map((hours) => ({ ...hours, opensAt: null, closesAt: null }))
  }] });
  render(<WeekView today={clubInstant("09:00")} />);
  await screen.findByTestId("day-selector-2026-08-11");

  // when
  await userEvent.click(screen.getByTestId("day-selector-2026-08-11"));

  // then
  expect(await screen.findByTestId("day-closed")).toBeInTheDocument();
  expect(screen.getByTestId("day-holiday-notice")).toHaveTextContent("Founding day");
  expect(screen.getByTestId("day-free-count-2026-08-11")).toHaveAttribute("data-free-count", "0");
});

it("given a court closed today, when showing the plan, then its free cells read as closed and do not count", async () => {
  // given
  const now = clubInstant("12:15");
  vi.mocked(api.allocations).mockResolvedValue([]);
  vi.spyOn(api, "bookingGrid").mockResolvedValue({ ...openingHoursWith({}), courtClosures: [{
    id: "aaaaaaaa-0000-0000-0000-000000000004", courtId: courts[1].id,
    startsOn: "2026-08-10", endsOn: "2026-08-12"
  }] });

  // when
  render(<WeekView clock={() => now} />);

  // then
  expect(await screen.findByTestId("day-free-count-2026-08-10"), "only the open court counts")
    .toHaveAttribute("data-free-count", "19");
  const closed = screen.getAllByTestId("closed-court-slot");
  expect(closed.every((cell) => cell.dataset.courtNumber === "2"), "only court 2 is closed").toBe(true);
  expect(closed[0]).toHaveTextContent("Court closed");
  expect(screen.getAllByTestId("free-slot").some((cell) => cell.dataset.courtNumber === "2")).toBe(false);
  expect(screen.getByTestId("court-heading-2")).toHaveAttribute("data-closed-until", "2026-08-12");
});

it("given a closed court, when several courts can be chosen, then the closed one cannot be added", async () => {
  // given
  vi.spyOn(api, "bookingGrid").mockResolvedValue({ ...openingHoursWith({}), courtClosures: [{
    id: "aaaaaaaa-0000-0000-0000-000000000005", courtId: courts[1].id,
    startsOn: "2026-08-10", endsOn: "2026-08-10"
  }] });
  render(<WeekView today={clubInstant("07:00")} canChooseSeveralCourts />);

  // when
  await userEvent.click(await findFreeSlot(1, "08:00"));

  // then
  expect(screen.getByTestId(`booking-court-${courts[1].id}`), "a closed court is not offered").toBeDisabled();
  expect(screen.getByTestId(`booking-court-${courts[0].id}`)).toBeEnabled();
});

it("given a selected week date, when it is cleared and retyped from the keyboard, then partial digits survive and the new week is selected", async () => {
  // given
  const user = userEvent.setup();
  render(<WeekView today={clubInstant("12:00")} />);
  await screen.findByTestId("week-grid");
  const field = screen.getByTestId("week-date");
  expect(field).toHaveValue("08/10/2026");
  await user.click(field);

  // when
  await user.keyboard("{End}{Backspace}");

  // then
  expect(field).toHaveValue("08/10/202");

  // when
  await user.clear(field);
  await user.type(field, "0");

  // then
  expect(field).toHaveValue("0");

  // when
  await user.type(field, "9/09/2026");

  // then
  expect(field).toHaveValue("09/09/2026");
  await waitFor(() => expect(api.allocationsBetween).toHaveBeenCalledWith("2026-09-07", "2026-09-13"));
  expect(screen.getByTestId("day-selector-2026-09-09")).toHaveAttribute("aria-pressed", "true");
});

it("given a fractional current time and a sticky court header, when now is shown, then its containing row centers below the header", async () => {
  // given
  render(<WeekView today={clubInstant("12:15")} />);
  const plan = await screen.findByTestId("week-grid");
  const current = plan.querySelector<HTMLElement>('[data-slot="12:00"]')!;
  const next = plan.querySelector<HTMLElement>('[data-slot="12:30"]')!;
  const header = plan.querySelector("thead")!;
  Object.defineProperty(plan, "clientHeight", { configurable: true, value: 100 });
  Object.defineProperty(current, "clientHeight", { configurable: true, value: 48 });
  Object.defineProperty(next, "clientHeight", { configurable: true, value: 48 });
  vi.spyOn(plan, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 100, 100));
  vi.spyOn(current, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 500, 100, 48));
  vi.spyOn(next, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 548, 100, 48));
  vi.spyOn(header, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 100, 48));
  vi.spyOn(window, "getComputedStyle").mockReturnValue({ overflowY: "auto" } as CSSStyleDeclaration);
  plan.scrollTop = 0;

  // when
  await userEvent.click(screen.getByTestId("current-time"));

  // then
  expect(plan.scrollTop).toBe(350);
});


it("given rendered mobile rows taller than the configured slot height, when the current line is placed, then it follows the actual containing row", async () => {
  // given
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.testid === "week-grid") return new DOMRect(0, 100, 300, 300);
    if (this.dataset.slot === "12:00") return new DOMRect(0, 500, 300, 44);
    return new DOMRect();
  });

  // when
  render(<WeekView today={clubInstant("12:15")} />);

  // then
  const line = await screen.findByTestId("current-time-line");
  await waitFor(() => expect(line.style.top).toBe("422px"));
});

it("given a placed current line, when the rows change height on resize or layout, then the line follows the containing row", async () => {
  // given
  const observed: ResizeObserverCallback[] = [];
  vi.stubGlobal("ResizeObserver", class {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element) { if (target.tagName === "TABLE") observed.push(this.callback); }
    disconnect() {}
  });
  let row = new DOMRect(0, 500, 300, 44);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.testid === "week-grid") return new DOMRect(0, 100, 300, 300);
    if (this.dataset.slot === "12:00") return row;
    return new DOMRect();
  });
  try {
    render(<WeekView today={clubInstant("12:15")} />);
    const line = await screen.findByTestId("current-time-line");
    await waitFor(() => expect(line.style.top).toBe("422px"));

    // when
    row = new DOMRect(0, 560, 300, 60);
    act(() => { window.dispatchEvent(new Event("resize")); });

    // then
    expect(line.style.top, "a window resize re-measures the row: 460 above it plus half of 60").toBe("490px");

    // when
    row = new DOMRect(0, 620, 300, 80);
    act(() => observed.forEach((callback) => callback([], {} as ResizeObserver)));

    // then
    expect(line.style.top, "a layout change of the table re-measures the row: 520 above it plus half of 80").toBe("560px");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("given an account without member features, when another booking is ahead, then it is no waitlist entry and no dependant is asked for", async () => {
  // given
  const dependants = vi.mocked(api.dependants);

  // when
  render(<WeekView today={clubInstant("12:00")} memberFeatures={false} />);
  const taken = await screen.findByTestId("allocation");

  // then
  expect(taken.tagName, "a taken court offers no waitlist").not.toBe("BUTTON");
  expect(dependants).not.toHaveBeenCalled();
});
