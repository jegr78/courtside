import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { ApiError, api, type MovePreview } from "../api/client";
import i18n from "../i18n";
import { containing } from "../test/containing";
import { MyBookingsView } from "./MyBookingsView";

const seriesId = "11111111-1111-1111-1111-111111111111";
const upcomingId = "22222222-2222-2222-2222-222222222222";

beforeEach(async () => {
  vi.restoreAllMocks();
  await i18n.changeLanguage("en");
  vi.spyOn(api, "courts").mockResolvedValue([
    { id: "33333333-3333-3333-3333-333333333333", number: 1, name: "Centre Court" }
  ]);
  vi.spyOn(api, "bookingGrid").mockResolvedValue({
    timeZone: "Europe/Berlin", slotMinutes: 30, openingWeeks: [], openingPeriods: [], courtClosures: [], openingHours: []
  });
  vi.spyOn(api, "personalBookings").mockImplementation((options) => Promise.resolve(options?.view === "CANCELLED"
    ? { items: [] }
    : options?.view === "HISTORY"
    ? { items: [{
      id: "44444444-4444-4444-4444-444444444444",
      seriesId,
      courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-05T16:00:00Z",
      endsAt: "2026-08-05T17:00:00Z",
      cardLabel: "Member booking",
      cardColor: "#176b55",
      status: "CONFIRMED"
    }] }
    : { items: [{
      id: upcomingId,
      seriesId,
      courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-12T16:00:00Z",
      endsAt: "2026-08-12T17:00:00Z",
      cardLabel: "Member booking",
      cardColor: "#176b55",
      status: "CONFIRMED"
    }] }));
  vi.spyOn(api, "participations").mockResolvedValue({ items: [] });
  vi.spyOn(api, "doorCodes").mockResolvedValue([]);
  vi.spyOn(api, "waitlistEntries").mockResolvedValue([]);
  vi.spyOn(api, "openPlaces").mockResolvedValue([]);
  vi.spyOn(api, "cancelSeries").mockResolvedValue(undefined);
  vi.spyOn(api, "previewSeriesMove").mockResolvedValue({
    executable: true,
    moves: [{
      bookingId: upcomingId,
      fromStartsAt: "2026-08-12T16:00:00Z",
      fromEndsAt: "2026-08-12T17:00:00Z",
      toStartsAt: "2026-08-12T17:00:00Z",
      toEndsAt: "2026-08-12T18:00:00Z",
      blockedCourtIds: [], unbookableCourtIds: [], violations: [], executable: true
    }]
  });
  vi.spyOn(api, "moveSeries").mockResolvedValue({ moved: 1 });
});

it("given the bookings on screen, when the language changes, then they are not fetched again", async () => {
  // given
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await screen.findByTestId(`booking-${upcomingId}`);
  const reads = [api.personalBookings, api.participations, api.courts, api.bookingGrid]
    .map((read) => vi.mocked(read).mock.calls.length);

  // when
  await act(() => i18n.changeLanguage("de"));

  // then
  expect([api.personalBookings, api.participations, api.courts, api.bookingGrid]
    .map((read) => vi.mocked(read).mock.calls.length)).toEqual(reads);
});

it("given a cached personal page, when offline, then bookings remain readable with their refresh time", async () => {
  // given
  vi.mocked(api.personalBookings).mockResolvedValue({
    items: [
      {
        id: upcomingId,
        seriesId,
        courtIds: ["33333333-3333-3333-3333-333333333333"],
        startsAt: "2026-08-12T16:00:00Z",
        endsAt: "2026-08-12T17:00:00Z",
        cardLabel: "Member booking",
        cardColor: "#176b55",
        status: "CONFIRMED"
      }
    ],
    refreshedAt: "2026-08-11T10:30:00Z",
    timeZone: "Europe/Berlin",
    courts: [{ id: "33333333-3333-3333-3333-333333333333", number: 1, name: "Centre Court" }]
  });

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} offline />);

  // then
  expect(await screen.findByTestId(`booking-${upcomingId}`)).toHaveTextContent("Member booking");
  expect(screen.getByTestId(`booking-${upcomingId}`)).toHaveTextContent("Centre Court");
  expect(screen.getByTestId("bookings-offline-as-of")).toHaveTextContent("Available offline · As of");
  expect(api.courts).not.toHaveBeenCalled();
  expect(api.bookingGrid).not.toHaveBeenCalled();
  expect(screen.queryByTestId("personal-cancel")).not.toBeInTheDocument();
});

it("given doors open to every member, when My bookings loads, then their codes lead the page above the bookings", async () => {
  // given
  vi.mocked(api.doorCodes).mockResolvedValue([
    { accessPointName: "Clubhouse door", code: "135790" },
    { accessPointName: "Changing rooms", code: "246802" }
  ]);

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  const block = await screen.findByTestId("members-door-codes");
  expect(within(block).getByRole("heading")).toHaveTextContent("Door codes");
  expect(within(block).getAllByTestId("members-door-code").map((code) => code.textContent))
    .toEqual(["Clubhouse door: 135790", "Changing rooms: 246802"]);
  const bookings = await screen.findByTestId("upcoming-bookings");
  expect(block.compareDocumentPosition(bookings) & Node.DOCUMENT_POSITION_FOLLOWING,
    "the door codes sit at the top of My bookings").toBeTruthy();
});

it("given an external player whose booking opens the doors, when My bookings loads, then the hint ties the codes to the booking", async () => {
  // given
  vi.mocked(api.doorCodes).mockResolvedValue([{ accessPointName: "Clubhouse door", code: "135790" }]);

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} memberFeatures={false} />);

  // then
  const block = await screen.findByTestId("members-door-codes");
  expect(within(block).getByTestId("door-codes-hint"), "an external player holds the codes only while booked")
    .toHaveTextContent(i18n.t("myBookings.doorCodesHintBooking"));
});

it("given no door open to members, when My bookings loads, then no door code block is shown", async () => {
  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await screen.findByTestId(`booking-${upcomingId}`);

  // then
  expect(screen.queryByTestId("members-door-codes"), "an empty list takes no room").not.toBeInTheDocument();
});

it("given past and upcoming occurrences, when loaded, then the series is grouped in both sections", async () => {
  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  expect(await screen.findByTestId("upcoming-bookings")).toHaveTextContent("Upcoming");
  const title = screen.getByTestId("my-bookings-title");
  expect(title).toHaveRole("heading");
  expect(title.tagName, "the page's title is its one level-one heading").toBe("H1");
  expect(screen.getByTestId("upcoming-bookings").querySelector("h2"), "the upcoming list sits one level below the title").toHaveTextContent("Upcoming");
  expect(title).toHaveTextContent("My bookings");
  expect(screen.getByTestId("past-bookings")).toHaveTextContent(i18n.t("myBookings.pastCount", { count: 1 }));
  expect(screen.getAllByTestId("series-marker")).toHaveLength(2);
  expect(screen.getByTestId(`booking-${upcomingId}`)).toHaveTextContent("Centre Court");
  expect(screen.getByTestId(`booking-${upcomingId}`)).toHaveTextContent("Aug 12, 2026, 6:00 PM – 7:00 PM");
  expect(screen.getByTestId("booking-44444444-4444-4444-4444-444444444444")).toHaveTextContent("Centre Court");
});

it("given upcoming and past bookings, when loaded, then the upcoming lead and the past fold into one line with their count", async () => {
  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  const upcoming = await screen.findByTestId("upcoming-bookings");
  const past = screen.getByTestId("past-bookings");
  expect(upcoming.compareDocumentPosition(past) & Node.DOCUMENT_POSITION_FOLLOWING, "the upcoming come first").toBeTruthy();
  expect(past.tagName, "the past cost a line until opened").toBe("DETAILS");
  expect(past).not.toHaveAttribute("open");
  expect(screen.getByTestId("past-bookings-summary")).toHaveTextContent(i18n.t("myBookings.pastCount", { count: 1 }));
});

it("given a booking, when it is listed, then its title names when and where and the card label follows as a secondary mark", async () => {
  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  const booking = await screen.findByTestId(`booking-${upcomingId}`);
  const title = within(booking).getByTestId("booking-title");
  expect(title).toHaveTextContent("Aug 12, 2026, 6:00 PM – 7:00 PM");
  expect(title).toHaveTextContent("Centre Court");
  expect(title, "the label no longer leads").not.toHaveTextContent("Member booking");
  expect(within(booking).getByTestId("booking-card-label")).toHaveTextContent("Member booking");
  expect(title.compareDocumentPosition(within(booking).getByTestId("booking-card-label")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("given nobody recorded this member as a co-player, when loaded, then that costs one line rather than a section", async () => {
  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  expect(await screen.findByTestId("participations")).toHaveTextContent(i18n.t("participations.empty"));
  expect(screen.queryByTestId("participations-title"), "an empty list needs no heading of its own").not.toBeInTheDocument();
});

it("given no bookings or participations, when loaded, then every empty section names its next step", async () => {
  // given
  vi.mocked(api.personalBookings).mockResolvedValue({ items: [] });

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  expect(await screen.findByTestId("upcoming-bookings")).toHaveTextContent(
    "Your future bookings appear here. Choose a free time on the court plan to create one."
  );
  expect(screen.getByTestId("past-bookings")).toHaveTextContent(
    "Your completed and cancelled bookings appear here after their date has passed."
  );
  expect(screen.getByTestId("past-bookings").tagName, "nothing to fold stays a line").toBe("P");
  expect(screen.getByTestId("participations")).toHaveTextContent(
    "Bookings where another member names you as a player appear here. Ask the booking member to add you."
  );
});

it("given an actionable booking, when actions are shown, then labels are concise and accessible names retain context", async () => {
  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  const cancel = await screen.findByTestId("personal-cancel");
  expect(cancel).toHaveTextContent(/^Cancel$/);
  expect(cancel).toHaveAccessibleName("Cancel Member booking on Aug 12, 2026, 6:00 PM – 7:00 PM at Centre Court");
  const move = screen.getByTestId("move-booking");
  expect(move).toHaveTextContent(/^Move$/);
  expect(move).toHaveAccessibleName("Move Member booking on Aug 12, 2026, 6:00 PM – 7:00 PM at Centre Court");
});

it("given loaded bookings, when translations rebind, then the data remains mounted without another load", async () => {
  // given
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  const cancel = await screen.findByTestId("personal-cancel");
  cancel.focus();
  const loadsBeforeTranslationChange = vi.mocked(api.personalBookings).mock.calls.length;

  // when
  await i18n.changeLanguage("de");

  // then
  expect(cancel).toHaveFocus();
  expect(screen.getByTestId("personal-cancel")).toBe(cancel);
  expect(api.personalBookings).toHaveBeenCalledTimes(loadsBeforeTranslationChange);
});

it("given another page exists, when loading more, then its bookings are appended", async () => {
  // given
  vi.mocked(api.personalBookings).mockImplementation((options) => Promise.resolve(options?.cursor
    ? { items: [{
      id: upcomingId,
      courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-12T16:00:00Z",
      endsAt: "2026-08-12T17:00:00Z",
      cardLabel: "Member booking",
      cardColor: "#176b55",
      status: "CONFIRMED"
    }] }
    : options?.view ? { items: [] } : { items: [], nextCursor: upcomingId }));
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // when
  await userEvent.click(await screen.findByTestId("load-more-bookings"));

  // then
  expect(await screen.findByTestId(`booking-${upcomingId}`)).toHaveTextContent("Member booking");
  expect(api.personalBookings).toHaveBeenLastCalledWith({ cursor: upcomingId });
});

it("given the next page cannot be read, when the member asks for it, then the failure offers no reload of the whole page", async () => {
  // given
  vi.mocked(api.personalBookings).mockImplementation((options) => options?.cursor
    ? Promise.reject(new Error("offline for a moment"))
    : Promise.resolve(options?.view ? { items: [] } : {
      items: [{
        id: upcomingId, seriesId, courtIds: ["33333333-3333-3333-3333-333333333333"],
        startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:00:00Z",
        cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED"
      }],
      nextCursor: upcomingId
    }));
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // when
  await userEvent.click(await screen.findByTestId("load-more-bookings"));

  // then
  expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("error.generic"));
  expect(screen.queryByTestId("retry-load"), "the load-more control already repeats this request").not.toBeInTheDocument();
});

it("given more bookings exist, when previewing a series cancellation, then the incomplete preview is disclosed", async () => {
  // given
  vi.mocked(api.personalBookings).mockResolvedValueOnce({
    items: [{
      id: upcomingId, seriesId, courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:00:00Z",
      cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED"
    }],
    nextCursor: upcomingId
  });
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("personal-cancel"));

  // when
  await userEvent.click(screen.getByTestId("scope-WHOLE_SERIES"));

  // then
  expect(screen.getByTestId("incomplete-series-warning")).toHaveTextContent("Additional series occurrences that have not been loaded may also be affected.");
});

it("given a series occurrence that starts while My bookings stays open, when the whole series is to be cancelled, then only the upcoming occurrence is listed", async () => {
  // given
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => { vi.useRealTimers(); });
  vi.setSystemTime(new Date("2026-08-11T11:00:00Z"));
  const runningId = "55555555-5555-5555-5555-555555555555";
  vi.mocked(api.personalBookings).mockResolvedValueOnce({
    items: [{
      id: runningId, seriesId, courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-11T11:30:00Z", endsAt: "2026-08-11T13:00:00Z",
      cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED"
    }, {
      id: upcomingId, seriesId, courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:00:00Z",
      cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED"
    }]
  });
  render(<MyBookingsView />);
  await screen.findByTestId(`booking-${upcomingId}`);
  vi.setSystemTime(new Date("2026-08-11T12:00:00Z"));
  await userEvent.click(within(screen.getByTestId(`booking-${upcomingId}`)).getByTestId("personal-cancel"));

  // when
  await userEvent.click(screen.getByTestId("scope-WHOLE_SERIES"));

  // then
  expect(screen.getByTestId("affected-count"), "the occurrence that started after the page loaded is not cancelled with the series")
    .toHaveTextContent("1 occurrence is affected:");
});

it("given the browser and club use different zones, when loaded, then booking times use the club zone", async () => {
  // given
  vi.mocked(api.bookingGrid).mockResolvedValue({
    timeZone: "Pacific/Auckland", slotMinutes: 30, openingWeeks: [], openingPeriods: [], courtClosures: [], openingHours: []
  });

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  expect(await screen.findByTestId(`booking-${upcomingId}`)).toHaveTextContent("Aug 13, 2026, 4:00 AM");
});

it("given a series occurrence, when cancelling this and following, then the series endpoint receives that scope", async () => {
  // given
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("personal-cancel"));

  // when
  await userEvent.click(screen.getByTestId("scope-THIS_AND_FOLLOWING"));
  await userEvent.click(screen.getByTestId("confirm-cancellation"));

  // then
  await waitFor(() => expect(api.cancelSeries).toHaveBeenCalledWith(seriesId, upcomingId, "THIS_AND_FOLLOWING", undefined));
  expect(screen.getByRole("status")).toHaveTextContent("Booking cancelled.");
});

it("given a series occurrence, when previewing and confirming a move, then the same scoped request is executed", async () => {
  // given
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("move-booking"));
  await userEvent.click(screen.getByTestId("scope-WHOLE_SERIES"));
  await userEvent.clear(screen.getByTestId("move-start-time"));
  await userEvent.type(screen.getByTestId("move-start-time"), "19:00");

  // when
  await userEvent.click(screen.getByTestId("preview-move"));

  // then
  expect(await screen.findByTestId("move-preview")).toHaveTextContent("1 occurrence can be moved.");
  await userEvent.click(screen.getByTestId("confirm-move"));
  await waitFor(() => expect(api.moveSeries).toHaveBeenCalledWith(seriesId, expect.objectContaining({
    fromBookingId: upcomingId, scope: "WHOLE_SERIES", newStartTime: "19:00"
  })));
  expect(screen.getByRole("status")).toHaveTextContent("Booking moved.");
});

it("given a move start time that cannot be read, when previewing, then no preview is asked for and the field names the expected format", async () => {
  // given
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("move-booking"));
  await userEvent.click(screen.getByTestId("scope-WHOLE_SERIES"));
  await userEvent.type(screen.getByTestId("move-start-time"), "7 PM");
  await userEvent.type(screen.getByTestId("move-duration"), "90");

  // when
  await userEvent.click(screen.getByTestId("preview-move"));

  // then
  expect(api.previewSeriesMove, "an unreadable start is not previewed as an unchanged start").not.toHaveBeenCalled();
  expect(screen.getByTestId("move-start-time")).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByTestId("move-start-time-invalid")).toHaveTextContent("Enter a valid value, for example 04:05 PM.");
});

it("given a move nobody has edited, when the dialog opens, then the empty start time says the start stays unchanged", async () => {
  // given
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // when
  await userEvent.click(await screen.findByTestId("move-booking"));

  // then
  const start = screen.getByTestId("move-start-time");
  expect(start, "an empty start keeps the current one and is announced so").toHaveAccessibleDescription(/Unchanged/);
  expect(screen.getByTestId("move-start-time-empty"), "the hint shows the same meaning").toHaveTextContent("Unchanged");
  expect(start, "the start field starts empty").toHaveAttribute("data-empty", "true");
});

it("given differently long occurrences, when previewing a move, then each returned period is shown", async () => {
  // given
  vi.mocked(api.previewSeriesMove).mockResolvedValue({
    executable: true,
    moves: [{
      bookingId: upcomingId,
      fromStartsAt: "2026-08-12T16:00:00Z",
      fromEndsAt: "2026-08-12T17:30:00Z",
      toStartsAt: "2026-08-12T18:00:00Z",
      toEndsAt: "2026-08-12T19:30:00Z",
      blockedCourtIds: [], unbookableCourtIds: [], violations: [], executable: true
    }]
  });
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("move-booking"));
  await userEvent.type(screen.getByTestId("move-start-time"), "20:00");

  // when
  await userEvent.click(screen.getByTestId("preview-move"));

  // then
  expect(await screen.findByTestId("move-preview"))
    .toHaveTextContent("Aug 12, 2026, 6:00 PM – 7:30 PM → Aug 12, 2026, 8:00 PM – 9:30 PM");
});

it("given a move is blocked, when previewed, then every reason is translated and courts are named", async () => {
  // given
  vi.mocked(api.previewSeriesMove).mockResolvedValue({
    executable: false,
    moves: [{
      bookingId: upcomingId,
      fromStartsAt: "2026-08-12T16:00:00Z",
      fromEndsAt: "2026-08-12T17:00:00Z",
      toStartsAt: "2026-08-12T20:00:00Z",
      toEndsAt: "2026-08-12T21:00:00Z",
      blockedCourtIds: ["33333333-3333-3333-3333-333333333333"],
      unbookableCourtIds: ["33333333-3333-3333-3333-333333333333"],
      violations: [{ code: "booking.rule.openingHours.closed", params: {} }],
      executable: false
    }]
  });
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("move-booking"));
  await userEvent.type(screen.getByTestId("move-start-time"), "22:00");

  // when
  await userEvent.click(screen.getByTestId("preview-move"));

  // then
  expect(await screen.findByTestId("move-preview")).toHaveTextContent("The facility is closed on this day.");
  expect(screen.getByTestId("occupied-courts")).toHaveTextContent("Occupied courts: Centre Court");
  expect(screen.getByTestId("unavailable-courts")).toHaveTextContent("Unavailable courts: Centre Court");
  expect(screen.getByTestId("confirm-move")).toBeDisabled();
});

const participationId = "55555555-5555-5555-5555-555555555555";

function participation(id: string) {
  return {
    id,
    courtIds: ["33333333-3333-3333-3333-333333333333"],
    startsAt: "2026-08-19T16:00:00Z",
    endsAt: "2026-08-19T17:00:00Z",
    cardLabel: "Member booking",
    cardColor: "#176b55",
    status: "CONFIRMED" as const
  };
}

function recordedAsCoPlayer() {
  vi.spyOn(api, "participations").mockResolvedValue({ items: [participation(participationId)] });
}

it("given somebody named this member, when the page loads, then the participation is listed", async () => {
  recordedAsCoPlayer();

  render(<MyBookingsView now={new Date("2026-08-12T12:00:00Z")} />);

  expect(await screen.findByTestId(`participation-${participationId}`))
    .toHaveTextContent("Aug 19, 2026, 6:00 PM – 7:00 PM");
});

it("given a listed participation, when the member withdraws, then it is sent and the page reloads", async () => {
  recordedAsCoPlayer();
  const withdraw = vi.spyOn(api, "withdrawParticipation").mockResolvedValue(undefined);

  render(<MyBookingsView now={new Date("2026-08-12T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("withdraw-participation"));

  await waitFor(() => expect(withdraw).toHaveBeenCalledWith(participationId));
  await waitFor(() => expect(api.participations).toHaveBeenCalledTimes(2));
  expect(screen.getByRole("status")).toHaveTextContent("Participation withdrawn.");
});

it("given a participation its holder cancelled, when it is listed, then it reads as cancelled and offers no withdrawal", async () => {
  vi.spyOn(api, "participations").mockResolvedValue({ items: [{ ...participation(participationId), status: "CANCELLED" }] });

  render(<MyBookingsView now={new Date("2026-08-12T12:00:00Z")} />);

  expect(await screen.findByTestId(`participation-${participationId}`)).toHaveTextContent(i18n.t("myBookings.cancelled"));
  expect(screen.queryByTestId("withdraw-participation"), "a cancelled booking has nothing to withdraw from").not.toBeInTheDocument();
});

it("given the bookings cannot be read, when the member tries again, then they appear without a reload", async () => {
  // given
  vi.mocked(api.personalBookings).mockRejectedValueOnce(new Error("offline for a moment"));
  render(<MyBookingsView now={new Date("2026-08-12T12:00:00Z")} />);
  expect(await screen.findByTestId("load-failure")).toHaveTextContent(i18n.t("error.generic"));

  // when
  await userEvent.click(screen.getByTestId("retry-load"));

  // then
  expect(await screen.findByTestId("upcoming-bookings")).toBeInTheDocument();
  expect(screen.queryByTestId("load-failure"), "the failure leaves once the read succeeds").not.toBeInTheDocument();
});

it("given a participation, when it is listed, then it is titled by when and where like the member's own bookings", async () => {
  // given
  recordedAsCoPlayer();

  // when
  render(<MyBookingsView now={new Date("2026-08-12T12:00:00Z")} />);

  // then
  const entry = await screen.findByTestId(`participation-${participationId}`);
  expect(within(entry).getByTestId("booking-title"), "the label no longer leads").not.toHaveTextContent(within(entry).getByTestId("booking-card-label").textContent ?? "");
  expect(within(entry).getByTestId("booking-title").compareDocumentPosition(within(entry).getByTestId("booking-card-label")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("given the withdrawal fails, when the member tries, then the reason is shown rather than swallowed", async () => {
  recordedAsCoPlayer();
  vi.spyOn(api, "withdrawParticipation").mockRejectedValue(
    { status: 404, problem: { type: "urn:courtside:error:participation-not-found" } });

  render(<MyBookingsView now={new Date("2026-08-12T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("withdraw-participation"));

  expect(await screen.findByRole("alert")).toBeInTheDocument();
});

it("given more participations than one page, when the member asks for more, then the next page is appended", async () => {
  const second = "66666666-6666-6666-6666-666666666666";
  vi.spyOn(api, "participations")
    .mockResolvedValueOnce({ items: [participation(participationId)], nextCursor: participationId })
    .mockResolvedValueOnce({ items: [participation(second)] });

  render(<MyBookingsView now={new Date("2026-08-12T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("load-more-participations"));

  expect(await screen.findByTestId(`participation-${second}`)).toBeInTheDocument();
  expect(screen.getByTestId(`participation-${participationId}`)).toBeInTheDocument();
  expect(screen.queryByTestId("load-more-participations")).not.toBeInTheDocument();
});

it("given an ordinary member, when their bookings are read, then no series can be started there", async () => {
  // given / when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await screen.findByTestId("my-bookings-title");

  // then — creating a series belongs to the managed section, which an ordinary member has none of
  expect(screen.queryByTestId("new-series")).not.toBeInTheDocument();
});

it("given a rule set bounds the booking duration, when moving a booking, then the duration field carries that ceiling", async () => {
  // given
  vi.spyOn(api, "bookingEligibility").mockResolvedValue({ violations: [], maxBookingMinutes: 90 });
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // when
  await userEvent.click(await screen.findByTestId("move-booking"));

  // then
  await waitFor(() => expect(screen.getByTestId("move-duration")).toHaveAttribute("max", "90"));
});

it("given the bound cannot be read, when the bookings load, then they are shown and the ceiling stays unset", async () => {
  // given — the field's maximum is a convenience and the server holds the rule, so a failed
  // reading must not take the bookings down with it
  vi.spyOn(api, "bookingEligibility").mockRejectedValue(new Error("unreachable"));
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // when
  await userEvent.click(await screen.findByTestId("move-booking"));

  // then
  expect(screen.getByTestId("move-duration")).not.toHaveAttribute("max");
});

it("given cancelled bookings still ahead, when loaded, then they fold into their own section between the upcoming and the past", async () => {
  // given
  const cancelled = { courtIds: ["33333333-3333-3333-3333-333333333333"], cardLabel: "Member booking", cardColor: "#176b55", status: "CANCELLED" as const };
  const ahead = "55555555-5555-5555-5555-555555555555";
  vi.mocked(api.personalBookings).mockImplementation((options) => Promise.resolve(options?.view === "CANCELLED"
    ? { items: [
      { ...cancelled, id: ahead, startsAt: "2026-08-19T16:00:00Z", endsAt: "2026-08-19T17:00:00Z" },
      { ...cancelled, id: "66666666-6666-6666-6666-666666666666", startsAt: "2026-08-19T16:00:00Z", endsAt: "2026-08-19T17:00:00Z" }
    ] }
    : options?.view === "HISTORY" ? { items: [] }
    : { items: [{ ...cancelled, id: upcomingId, status: "CONFIRMED", startsAt: "2026-08-19T16:00:00Z", endsAt: "2026-08-19T17:00:00Z" }] }));

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  const section = await screen.findByTestId("cancelled-bookings");
  expect(section.tagName, "cancellations cost a line until opened").toBe("DETAILS");
  expect(screen.getByTestId("cancelled-bookings-summary")).toHaveTextContent(i18n.t("myBookings.cancelledCount", { count: 2 }));
  expect(within(screen.getByTestId("upcoming-bookings")).queryByTestId(`booking-${ahead}`), "the upcoming list holds what still stands").not.toBeInTheDocument();
  expect(screen.getByTestId("upcoming-bookings").compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(section.compareDocumentPosition(screen.getByTestId("past-bookings")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const entry = within(section).getByTestId(`booking-${ahead}`);
  expect(entry, "the member keeps a record of what they cancelled").toHaveTextContent(i18n.t("myBookings.cancelled"));
  expect(within(entry).queryAllByRole("button"), "a cancelled booking offers nothing to cancel or move").toEqual([]);
  expect(api.personalBookings).toHaveBeenCalledWith({ view: "CANCELLED" });
});

it("given no cancellation ahead, when loaded, then no cancelled section is shown", async () => {
  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  await screen.findByTestId("past-bookings-summary");
  expect(screen.queryByTestId("cancelled-bookings")).not.toBeInTheDocument();
});

it("given more cancellations than one page, when the member asks for more, then the next page is appended and the count stays honest", async () => {
  // given
  const cancelled = { ...participation("55555555-5555-5555-5555-555555555555"), status: "CANCELLED" as const };
  const later = { ...cancelled, id: "66666666-6666-6666-6666-666666666666" };
  vi.mocked(api.personalBookings).mockImplementation((options) => Promise.resolve(options?.view !== "CANCELLED"
    ? { items: [] }
    : options.cursor ? { items: [later] } : { items: [cancelled], nextCursor: cancelled.id }));
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  expect(await screen.findByTestId("cancelled-bookings-summary")).toHaveTextContent(i18n.t("myBookings.cancelledCountMore", { count: 1 }));
  await userEvent.click(screen.getByTestId("cancelled-bookings-summary"));

  // when
  await userEvent.click(screen.getByTestId("load-more-cancelled-bookings"));

  // then
  expect(await screen.findByTestId(`booking-${later.id}`)).toBeInTheDocument();
  expect(api.personalBookings).toHaveBeenLastCalledWith({ view: "CANCELLED", cursor: cancelled.id });
  expect(screen.getByTestId("cancelled-bookings-summary")).toHaveTextContent(i18n.t("myBookings.cancelledCount", { count: 2 }));
  expect(screen.queryByTestId("load-more-cancelled-bookings")).not.toBeInTheDocument();
});

it("given a move dialog, when the preview arrives, then the confirm action is a new button rather than the disabled preview one recoloured", async () => {
  // given
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("move-booking"));
  await userEvent.type(screen.getByTestId("move-start-time"), "19:00");
  const previewButton = screen.getByTestId("preview-move");

  // when
  await userEvent.click(previewButton);

  // then
  const confirm = await screen.findByTestId("confirm-move");
  expect(confirm, "a reused button fades from the preview button's colours and fails contrast while it does").not.toBe(previewButton);
});

it("given a move dialog, when the preview arrives, then the confirm button holds the focus and Escape still closes the dialog", async () => {
  // given
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("move-booking"));
  await userEvent.type(screen.getByTestId("move-start-time"), "19:00");

  // when
  await userEvent.click(screen.getByTestId("preview-move"));

  // then
  await waitFor(() => expect(screen.getByTestId("confirm-move"), "the focus moves to the button that replaced the preview button").toHaveFocus());
  expect(screen.getByTestId("confirm-move"), "the confirm button is described by what it will move").toHaveAccessibleDescription("1 occurrence can be moved.");
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByTestId("move-dialog"), "Escape closes the dialog after the preview").not.toBeInTheDocument();
});

it("given a blocked move, when the preview arrives, then the focus stays in the dialog and Escape still closes it", async () => {
  // given
  vi.mocked(api.previewSeriesMove).mockResolvedValue({
    executable: false,
    moves: [{
      bookingId: upcomingId,
      fromStartsAt: "2026-08-12T16:00:00Z",
      fromEndsAt: "2026-08-12T17:00:00Z",
      toStartsAt: "2026-08-12T20:00:00Z",
      toEndsAt: "2026-08-12T21:00:00Z",
      blockedCourtIds: [],
      unbookableCourtIds: [],
      violations: [{ code: "booking.rule.openingHours.closed", params: {} }],
      executable: false
    }]
  });
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("move-booking"));
  await userEvent.type(screen.getByTestId("move-start-time"), "22:00");

  // when
  await userEvent.click(screen.getByTestId("preview-move"));

  // then
  await waitFor(() => expect(screen.getByTestId("move-preview"), "the focus lands on the reasons the move is blocked").toHaveFocus());
  expect(screen.getByTestId("move-preview"), "the focused panel is named by its count").toHaveAccessibleName("1 occurrence can be moved.");
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByTestId("move-dialog"), "Escape closes the dialog after a blocked preview").not.toBeInTheDocument();
});

it("given a member who moved on while the preview loaded, when it arrives, then the focus stays where they put it", async () => {
  // given
  let answer: (preview: MovePreview) => void = () => undefined;
  vi.mocked(api.previewSeriesMove).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("move-booking"));
  await userEvent.type(screen.getByTestId("move-start-time"), "19:00");
  await userEvent.click(screen.getByTestId("preview-move"));
  screen.getByTestId("scope-WHOLE_SERIES").focus();

  // when
  await act(() => {
    answer({ executable: true, moves: [] });
    return Promise.resolve();
  });

  // then
  expect(await screen.findByTestId("confirm-move")).toBeInTheDocument();
  expect(screen.getByTestId("scope-WHOLE_SERIES"), "a focus the member chose inside the dialog is not taken back").toHaveFocus();
});

it("given the list reloads, when it shows its loading state, then load more is not offered", async () => {
  // given
  recordedAsCoPlayer();
  vi.spyOn(api, "withdrawParticipation").mockResolvedValue(undefined);
  let upcomingReads = 0;
  vi.mocked(api.personalBookings).mockImplementation((options) => {
    if (options?.view) return Promise.resolve({ items: [] });
    upcomingReads += 1;
    return upcomingReads === 1 ? Promise.resolve({ items: [], nextCursor: upcomingId }) : new Promise(() => undefined);
  });
  render(<MyBookingsView now={new Date("2026-08-12T12:00:00Z")} />);
  await screen.findByTestId("load-more-bookings");

  // when
  await userEvent.click(await screen.findByTestId("withdraw-participation"));

  // then
  await waitFor(() => expect(upcomingReads).toBe(2));
  expect(screen.queryByTestId("load-more-bookings"), "the cursor belongs to the list before the reload").not.toBeInTheDocument();
});

it("given a booking page is in flight, when the list reloads first, then that page is discarded", async () => {
  // given
  const stale = "77777777-7777-7777-7777-777777777777";
  let resolveMore!: (page: { items: ReturnType<typeof participation>[] }) => void;
  recordedAsCoPlayer();
  vi.spyOn(api, "withdrawParticipation").mockResolvedValue(undefined);
  vi.mocked(api.personalBookings).mockImplementation((options) => options?.cursor
    ? new Promise((resolve) => { resolveMore = resolve; })
    : Promise.resolve(options?.view ? { items: [] } : { items: [], nextCursor: upcomingId }));
  render(<MyBookingsView now={new Date("2026-08-12T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("load-more-bookings"));

  // when
  await userEvent.click(screen.getByTestId("withdraw-participation"));
  await waitFor(() => expect(api.participations).toHaveBeenCalledTimes(2));
  await screen.findByTestId("upcoming-bookings");
  await act(() => {
    resolveMore({ items: [participation(stale)] });
    return Promise.resolve();
  });

  // then
  expect(screen.queryByTestId(`booking-${stale}`), "a page read before the reload is not appended to it").not.toBeInTheDocument();
  expect(screen.getByTestId("load-more-bookings")).not.toBeDisabled();
});

it("given a participation page is in flight, when the list reloads first, then that page is discarded", async () => {
  // given
  const stale = "77777777-7777-7777-7777-777777777777";
  let resolveMore!: (page: { items: ReturnType<typeof participation>[] }) => void;
  vi.spyOn(api, "withdrawParticipation").mockResolvedValue(undefined);
  vi.spyOn(api, "participations").mockImplementation((cursor) => cursor
    ? new Promise((resolve) => { resolveMore = resolve; })
    : Promise.resolve({ items: [participation(participationId)], nextCursor: participationId }));
  render(<MyBookingsView now={new Date("2026-08-12T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("load-more-participations"));

  // when
  await userEvent.click(screen.getByTestId("withdraw-participation"));
  await waitFor(() => expect(api.participations).toHaveBeenCalledTimes(3));
  await screen.findByTestId("upcoming-bookings");
  await act(() => {
    resolveMore({ items: [participation(stale)] });
    return Promise.resolve();
  });

  // then
  expect(screen.queryByTestId(`participation-${stale}`), "a page read before the reload is not appended to it").not.toBeInTheDocument();
  expect(screen.getByTestId("load-more-participations")).not.toBeDisabled();
});

it("given a booking page is in flight, when the list reloads before that page fails, then its failure is discarded", async () => {
  // given
  let rejectMore!: (failure: Error) => void;
  recordedAsCoPlayer();
  vi.spyOn(api, "withdrawParticipation").mockResolvedValue(undefined);
  vi.mocked(api.personalBookings).mockImplementation((options) => options?.cursor
    ? new Promise((_, reject) => { rejectMore = reject; })
    : Promise.resolve(options?.view ? { items: [] } : { items: [], nextCursor: upcomingId }));
  render(<MyBookingsView now={new Date("2026-08-12T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("load-more-bookings"));

  // when
  await userEvent.click(screen.getByTestId("withdraw-participation"));
  await waitFor(() => expect(api.participations).toHaveBeenCalledTimes(2));
  await screen.findByTestId("upcoming-bookings");
  await act(() => {
    rejectMore(new Error("stale page failed"));
    return Promise.resolve();
  });

  // then
  expect(screen.queryByRole("alert"), "a failure of a page read before the reload belongs to no list on screen").not.toBeInTheDocument();
});

function pastBooking(id: string, startsAt: string) {
  const endsAt = new Date(Date.parse(startsAt) + 60 * 60 * 1000).toISOString();
  return { ...participation(id), startsAt, endsAt };
}

it("when the page loads, then the upcoming and the past are each read as their own list", async () => {
  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  await screen.findByTestId("past-bookings-summary");
  expect(api.personalBookings, "the first page of the upcoming view is the request the offline cache keeps").toHaveBeenCalledWith();
  expect(api.personalBookings).toHaveBeenCalledWith({ view: "HISTORY" });
  expect(within(screen.getByTestId("upcoming-bookings")).getByTestId(`booking-${upcomingId}`)).toBeInTheDocument();
  expect(within(screen.getByTestId("past-booking-list")).getByTestId("booking-44444444-4444-4444-4444-444444444444")).toBeInTheDocument();
});

it("given more past bookings than one page, when the member asks for more, then the next past page is appended", async () => {
  // given
  const recent = "88888888-8888-8888-8888-888888888888";
  const older = "99999999-9999-9999-9999-999999999999";
  vi.mocked(api.personalBookings).mockImplementation((options) => Promise.resolve(options?.view !== "HISTORY"
    ? { items: [] }
    : options.cursor
      ? { items: [pastBooking(older, "2026-07-01T16:00:00Z")] }
      : { items: [pastBooking(recent, "2026-08-01T16:00:00Z")], nextCursor: recent }));
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("past-bookings-summary"));

  // when
  await userEvent.click(screen.getByTestId("load-more-past-bookings"));

  // then
  expect(await screen.findByTestId(`booking-${older}`)).toBeInTheDocument();
  expect(api.personalBookings).toHaveBeenLastCalledWith({ view: "HISTORY", cursor: recent });
  expect(screen.queryByTestId("load-more-past-bookings"), "the history has no page left").not.toBeInTheDocument();
  expect(screen.queryByTestId("load-more-bookings"), "the upcoming list was complete all along").not.toBeInTheDocument();
});

it("given more past bookings than one page, when loaded, then the summary does not pretend to know their number", async () => {
  // given
  const recent = "88888888-8888-8888-8888-888888888888";
  vi.mocked(api.personalBookings).mockImplementation((options) => Promise.resolve(options?.view === "HISTORY"
    ? { items: [pastBooking(recent, "2026-08-01T16:00:00Z")], nextCursor: recent }
    : { items: [] }));

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  expect(await screen.findByTestId("past-bookings-summary"))
    .toHaveTextContent(i18n.t("myBookings.pastCountMore", { count: 1 }));
});

it("given a past page is in flight, when the list reloads first, then that page is discarded", async () => {
  // given
  const recent = "88888888-8888-8888-8888-888888888888";
  const stale = "77777777-7777-7777-7777-777777777777";
  let resolveMore!: (page: { items: ReturnType<typeof participation>[] }) => void;
  recordedAsCoPlayer();
  vi.spyOn(api, "withdrawParticipation").mockResolvedValue(undefined);
  vi.mocked(api.personalBookings).mockImplementation((options) => options?.cursor
    ? new Promise((resolve) => { resolveMore = resolve; })
    : Promise.resolve(options?.view === "HISTORY"
      ? { items: [pastBooking(recent, "2026-08-01T16:00:00Z")], nextCursor: recent }
      : { items: [] }));
  render(<MyBookingsView now={new Date("2026-08-12T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("past-bookings-summary"));
  await userEvent.click(screen.getByTestId("load-more-past-bookings"));

  // when
  await userEvent.click(screen.getByTestId("withdraw-participation"));
  await waitFor(() => expect(api.participations).toHaveBeenCalledTimes(2));
  await screen.findByTestId("past-bookings-summary");
  await act(() => {
    resolveMore({ items: [pastBooking(stale, "2026-07-01T16:00:00Z")] });
    return Promise.resolve();
  });

  // then
  expect(screen.queryByTestId(`booking-${stale}`), "a page read before the reload is not appended to it").not.toBeInTheDocument();
});

it("given a cached personal page, when offline, then no past is claimed that the cache does not hold", async () => {
  // given
  vi.mocked(api.personalBookings).mockResolvedValue({ items: [], refreshedAt: "2026-08-11T10:30:00Z", timeZone: "Europe/Berlin" });

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} offline />);

  // then
  await screen.findByTestId("upcoming-bookings");
  expect(api.personalBookings).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId("past-bookings"), "the offline copy holds the upcoming page only").not.toBeInTheDocument();
});

it("given more upcoming bookings than one page, when loaded, then their load more sits with them rather than below the past", async () => {
  // given
  vi.mocked(api.personalBookings).mockImplementation((options) => Promise.resolve(options?.view === "HISTORY"
    ? { items: [pastBooking("88888888-8888-8888-8888-888888888888", "2026-08-01T16:00:00Z")] }
    : { items: [], nextCursor: upcomingId }));

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  const loadMore = await screen.findByTestId("load-more-bookings");
  expect(loadMore.compareDocumentPosition(screen.getByTestId("past-bookings")) & Node.DOCUMENT_POSITION_FOLLOWING,
    "the control reads the upcoming list only").toBeTruthy();
});

const pastId = "44444444-4444-4444-4444-444444444444";

function linkTo(fragment: string) {
  const scrolled = vi.fn();
  const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
  Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: scrolled });
  window.history.replaceState(null, "", fragment);
  onTestFinished(() => {
    if (original) Object.defineProperty(Element.prototype, "scrollIntoView", original);
    else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    window.history.replaceState(null, "", "#");
  });
  return scrolled;
}

it("given a link to one booking, when the bookings have loaded, then that booking is brought into view and focused", async () => {
  // given
  const scrolled = linkTo(`#booking-${upcomingId}`);

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  const linked = await screen.findByTestId(`booking-${upcomingId}`);

  // then
  await waitFor(() => expect(scrolled).toHaveBeenCalled());
  expect(scrolled.mock.contexts[0]).toBe(linked);
  expect(document.activeElement, "keyboard users land on the linked booking").toBe(linked);
});

it("given a link to one booking, when an action reloads the bookings, then the view does not jump back to it", async () => {
  // given
  recordedAsCoPlayer();
  vi.spyOn(api, "withdrawParticipation").mockResolvedValue(undefined);
  const scrolled = linkTo(`#booking-${upcomingId}`);
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
  const answer = vi.mocked(api.personalBookings).getMockImplementation()!;
  vi.mocked(api.personalBookings).mockImplementation((options) =>
    new Promise((resolve) => setTimeout(() => resolve(answer(options)), 0)));

  // when
  await userEvent.click(await screen.findByTestId("withdraw-participation"));

  // then
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Participation withdrawn."));
  expect(api.participations).toHaveBeenCalledTimes(2);
  expect(scrolled, "the link was followed once, not after every reload").toHaveBeenCalledTimes(1);
});

it("given a link to a past booking, when the bookings have loaded, then its folded section opens and the booking takes the focus", async () => {
  // given
  const scrolled = linkTo(`#booking-${pastId}`);

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  const linked = await screen.findByTestId(`booking-${pastId}`);

  // then
  await waitFor(() => expect(scrolled).toHaveBeenCalled());
  expect(screen.getByTestId("past-bookings")).toHaveAttribute("open");
  expect(scrolled.mock.contexts[0]).toBe(linked);
  expect(document.activeElement).toBe(linked);
});

it("given a link to one booking and a first load that failed, when the member tries again, then the link is followed", async () => {
  // given
  const scrolled = linkTo(`#booking-${upcomingId}`);
  vi.mocked(api.personalBookings).mockRejectedValueOnce(new Error("offline for a moment"));
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await screen.findByTestId("load-failure");

  // when
  await userEvent.click(screen.getByTestId("retry-load"));

  // then
  const linked = await screen.findByTestId(`booking-${upcomingId}`);
  await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
  expect(document.activeElement).toBe(linked);
});

it("given a link to a booking the lists do not hold, when the bookings have loaded, then nothing moves and nothing fails", async () => {
  // given
  const scrolled = linkTo("#booking-77777777-7777-7777-7777-777777777777");

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await screen.findByTestId(`booking-${upcomingId}`);

  // then
  expect(scrolled).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(document.body);
  expect(screen.getByTestId("past-bookings")).not.toHaveAttribute("open");
});

it("given a move dialog, when it opens and previews, then its fields scroll while its actions stay below the body", async () => {
  // given
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("move-booking"));
  const body = within(screen.getByTestId("move-dialog")).getByTestId("dialog-body");

  // when
  await userEvent.type(screen.getByTestId("move-start-time"), "19:00");

  // then
  expect(body, "the fields scroll inside the body").toContainElement(screen.getByTestId("move-duration"));
  expect(body, "the preview button stays outside the scrolling body").not.toContainElement(screen.getByTestId("preview-move"));

  // when
  await userEvent.click(screen.getByTestId("preview-move"));

  // then
  expect(body, "the preview scrolls with the fields").toContainElement(await screen.findByTestId("move-preview"));
  expect(body, "the confirm button stays outside the scrolling body").not.toContainElement(screen.getByTestId("confirm-move"));
});

it("given a series cancellation, when the dialog opens, then the affected occurrences scroll while the confirmation stays below the body", async () => {
  // given
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // when
  await userEvent.click(await screen.findByTestId("personal-cancel"));

  // then
  const body = within(screen.getByRole("dialog")).getByTestId("dialog-body");
  expect(body, "the scope choice scrolls inside the body").toContainElement(screen.getByTestId("scope-WHOLE_SERIES"));
  expect(body, "the confirmation stays outside the scrolling body").not.toContainElement(screen.getByTestId("confirm-cancellation"));
});

it("given a booking looking for a partner, when its holder offers the place, then the place is published and the booking says so", async () => {
  // given
  const single = "55555555-5555-5555-5555-555555555555";
  const booking = (partnerSearch: "AVAILABLE" | "PUBLISHED") => ({ items: [{
    id: single, seriesId: null, courtIds: ["33333333-3333-3333-3333-333333333333"],
    startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:00:00Z",
    cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED" as const, partnerSearch
  }] });
  let published = false;
  vi.mocked(api.personalBookings).mockImplementation((options) => Promise.resolve(options?.view
    ? { items: [] } : booking(published ? "PUBLISHED" : "AVAILABLE")));
  const publish = vi.spyOn(api, "publishOpenPlace").mockImplementation(() => {
    published = true;
    return Promise.resolve(undefined);
  });
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  const entry = await screen.findByTestId(`booking-${single}`);
  expect(within(entry).getByTestId("publish-open-place"), "the name starts with the visible label")
    .toHaveAccessibleName("Look for a partner for Member booking on Aug 12, 2026, 6:00 PM – 7:00 PM at Centre Court");

  // when
  await userEvent.click(within(entry).getByTestId("publish-open-place"));

  // then
  expect(publish).toHaveBeenCalledWith(single);
  await waitFor(() => expect(within(screen.getByTestId(`booking-${single}`)).getByTestId("withdraw-open-place"))
    .toHaveTextContent("Stop looking"));
  expect(within(screen.getByTestId(`booking-${single}`)).getByTestId("withdraw-open-place"), "the name starts with the visible label")
    .toHaveAccessibleName("Stop looking for a partner for Member booking on Aug 12, 2026, 6:00 PM – 7:00 PM at Centre Court");
  expect(within(screen.getByTestId(`booking-${single}`)).getByTestId("partner-search-published"))
    .toHaveTextContent("Other members can take the open place.");
});

it("given a cancellation, when the list reloads, then the other bookings stay shown until it answers", async () => {
  // given
  const otherId = "55555555-5555-5555-5555-555555555555";
  const booking = (id: string, startsAt: string, endsAt: string) => ({
    id, courtIds: ["33333333-3333-3333-3333-333333333333"], startsAt, endsAt,
    cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED" as const
  });
  let reloading = false;
  vi.mocked(api.personalBookings).mockImplementation((options) => {
    if (reloading && !options?.view) return new Promise(() => undefined);
    return Promise.resolve(options?.view ? { items: [] } : { items: [
      booking(upcomingId, "2026-08-12T16:00:00Z", "2026-08-12T17:00:00Z"),
      booking(otherId, "2026-08-14T16:00:00Z", "2026-08-14T17:00:00Z")
    ] });
  });
  vi.spyOn(api, "cancelBooking").mockImplementation(() => { reloading = true; return Promise.resolve(); });
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(within(await screen.findByTestId(`booking-${upcomingId}`)).getByTestId("personal-cancel"));

  // when
  await userEvent.click(screen.getByTestId("confirm-cancellation"));

  // then
  await waitFor(() => expect(api.cancelBooking).toHaveBeenCalledWith(upcomingId, undefined));
  expect(screen.getByTestId(`booking-${otherId}`), "the other booking stays while the list reloads").toBeVisible();
  expect(screen.getByTestId("upcoming-bookings"), "the list says it is updating").toHaveAttribute("aria-busy", "true");
});

it("given the first load is half answered, when the page renders, then it shows the loading state and no list without actions", async () => {
  // given
  vi.mocked(api.personalBookings).mockImplementation((options) => options?.view
    ? new Promise(() => undefined)
    : Promise.resolve({ items: [{ id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:00:00Z", cardLabel: "Member booking",
      cardColor: "#176b55", status: "CONFIRMED" as const }], timeZone: "Europe/Berlin" }));

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  await waitFor(() => expect(api.personalBookings).toHaveBeenCalledWith({ view: "CANCELLED" }));
  expect(screen.queryByTestId("upcoming-bookings"), "a list before the first load completes would offer no actions").not.toBeInTheDocument();
});

for (const [language, expected] of [["en", "Check in from 5:45 PM"], ["de", "17:45"]]) {
  it(`given ${language} and a check-in that opens later today, when the booking is listed, then its opening time follows the application language`, async () => {
    // given
    await i18n.changeLanguage(language);
    vi.mocked(api.personalBookings).mockResolvedValue({ items: [{
      id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-11T16:00:00Z", endsAt: "2026-08-11T17:00:00Z",
      cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED",
      checkIn: { opensAt: "2026-08-11T15:45:00Z", closesAt: "2026-08-11T16:15:00Z", checkedIn: false }
    }] });

    // when
    render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

    // then
    expect(await screen.findByTestId("check-in-from"), `the ${language} list reads its own clock`).toHaveTextContent(expected);
  });
}

for (const [now, shown] of [["2026-11-01T20:10:00Z", true], ["2026-10-26T15:00:00Z", false]] as const) {
  it(`given a check-in that opens on the next morning, when the list is read at ${now}, then the hint ${shown ? "is" : "is not"} shown`, async () => {
    // given
    await i18n.changeLanguage("de");
    vi.mocked(api.personalBookings).mockResolvedValue({ items: [{
      id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-11-02T09:00:00Z", endsAt: "2026-11-02T10:00:00Z",
      cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED",
      checkIn: { opensAt: "2026-11-02T08:45:00Z", closesAt: "2026-11-02T10:00:00Z", checkedIn: false }
    }], timeZone: "Europe/Berlin" });

    // when
    render(<MyBookingsView now={new Date(now)} />);

    // then
    expect(await screen.findByTestId("personal-cancel")).toBeVisible();
    expect(screen.queryByTestId("check-in-from") !== null, "the hint announces a check-in that opens within the next 24 hours, whatever the day").toBe(shown);
  });
}

it("given a booking whose card grants access, when the member reads it, then the gate's code and its window are shown", async () => {
  // given
  vi.spyOn(api, "personalBookings").mockImplementation((options) => Promise.resolve(options?.view
    ? { items: [] }
    : { items: [{
      id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:00:00Z",
      cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED",
      access: { validFrom: "2026-08-12T15:45:00Z", validUntil: "2026-08-12T17:15:00Z",
        codes: [{ accessPointName: "North gate", code: "135790" }] }
    }] }));

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  const codes = await screen.findByTestId("access-codes");
  expect(codes).toHaveTextContent("Access code, valid from 5:45 PM to 7:15 PM");
  expect(within(codes).getByTestId("access-code")).toHaveTextContent("North gate: 135790");
});

it("given a pending own code inside the window, when the member asks for the emergency code, then the gate's emergency code is shown", async () => {
  // given
  vi.spyOn(api, "personalBookings").mockImplementation((options) => Promise.resolve(options?.view
    ? { items: [] }
    : { items: [{
      id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:00:00Z",
      cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED",
      access: { validFrom: "2026-08-12T15:45:00Z", validUntil: "2026-08-12T17:15:00Z", codes: [],
        codePending: true, emergencyCodeKept: true }
    }] }));
  const ask = vi.spyOn(api, "emergencyCode").mockResolvedValue({ codes: [{ accessPointName: "North gate", code: "975310" }] });
  render(<MyBookingsView now={new Date("2026-08-12T15:50:00Z")} />);
  const codes = await screen.findByTestId("access-codes");
  expect(within(codes).getByTestId("access-code-pending"), "the member is told the own code is not there yet").toBeInTheDocument();

  // when
  await userEvent.click(within(codes).getByTestId("request-emergency-code"));

  // then
  expect(ask).toHaveBeenCalledWith(upcomingId);
  expect(await within(codes).findByTestId("emergency-code")).toHaveTextContent("North gate: 975310");
  expect(within(codes).queryByTestId("request-emergency-code"), "once shown, it is not asked again").not.toBeInTheDocument();
});

it("given an emergency code the club keeps, when the window has not opened yet, then it cannot be asked for", async () => {
  // given
  vi.spyOn(api, "personalBookings").mockImplementation((options) => Promise.resolve(options?.view
    ? { items: [] }
    : { items: [{
      id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:00:00Z",
      cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED",
      access: { validFrom: "2026-08-12T15:45:00Z", validUntil: "2026-08-12T17:15:00Z", codes: [],
        codePending: true, emergencyCodeKept: true }
    }] }));

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  const codes = await screen.findByTestId("access-codes");
  expect(within(codes).queryByTestId("request-emergency-code")).not.toBeInTheDocument();
});

it("given a page opened before a window ended, when the clock passes it, then the code goes and the ended booking joins the past", async () => {
  // given
  vi.useFakeTimers({ now: Date.parse("2026-08-12T16:29:00Z"), toFake: ["Date", "setInterval", "clearInterval"] });
  onTestFinished(() => { vi.useRealTimers(); });
  vi.spyOn(api, "personalBookings").mockImplementation((options) => Promise.resolve(options?.view
    ? { items: [] }
    : { items: [{
      id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:00:00Z",
      cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED",
      access: { validFrom: "2026-08-12T15:45:00Z", validUntil: "2026-08-12T16:30:00Z",
        codes: [{ accessPointName: "North gate", code: "135790" }] }
    }] }));
  render(<MyBookingsView now={new Date("2026-08-12T16:29:00Z")} />);
  expect(await screen.findByTestId("access-codes")).toBeInTheDocument();

  // when
  act(() => { vi.advanceTimersByTime(2 * 60_000); });

  // then
  expect(screen.getByTestId(`booking-${upcomingId}`)).toBeInTheDocument();
  expect(screen.queryByTestId("access-codes")).not.toBeInTheDocument();

  // when
  act(() => { vi.advanceTimersByTime(31 * 60_000); });

  // then
  expect(within(screen.getByTestId("past-bookings")).getByTestId(`booking-${upcomingId}`)).toBeInTheDocument();
  expect(within(screen.getByTestId("upcoming-bookings")).queryByTestId(`booking-${upcomingId}`)).not.toBeInTheDocument();
});

it("given a page opened before check-in starts, when the page is shown again inside the window, then check-in is offered", async () => {
  // given
  vi.useFakeTimers({ now: Date.parse("2026-08-12T15:40:00Z"), toFake: ["Date"] });
  onTestFinished(() => { vi.useRealTimers(); });
  vi.spyOn(api, "personalBookings").mockImplementation((options) => Promise.resolve(options?.view
    ? { items: [] }
    : { items: [{
      id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:00:00Z",
      cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED",
      checkIn: { opensAt: "2026-08-12T15:45:00Z", closesAt: "2026-08-12T17:00:00Z", checkedIn: false }
    }] }));
  render(<MyBookingsView now={new Date("2026-08-12T15:40:00Z")} />);
  expect(await screen.findByTestId("check-in-from")).toBeInTheDocument();
  expect(screen.queryByTestId("check-in")).not.toBeInTheDocument();

  // when
  vi.setSystemTime(Date.parse("2026-08-12T15:46:00Z"));
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });

  // then
  expect(screen.getByTestId("check-in")).toBeInTheDocument();
});

it("given cached participations, when offline, then a player still sees the gate's code without being offered to withdraw", async () => {
  // given
  vi.mocked(api.personalBookings).mockResolvedValue({ items: [], refreshedAt: "2026-08-11T10:30:00Z", timeZone: "Europe/Berlin",
    courts: [{ id: "33333333-3333-3333-3333-333333333333", number: 1, name: "Centre Court" }] });
  vi.mocked(api.participations).mockResolvedValue({ items: [{
    id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
    startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:00:00Z",
    cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED",
    access: { validFrom: "2026-08-12T15:45:00Z", validUntil: "2026-08-12T17:15:00Z",
      codes: [{ accessPointName: "North gate", code: "135790" }] }
  }], nextCursor: seriesId });

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} offline />);

  // then
  const participation = await screen.findByTestId(`participation-${upcomingId}`);
  expect(within(participation).getByTestId("access-code"), "the door is where reception is worst").toHaveTextContent("North gate: 135790");
  expect(within(participation).queryByTestId("withdraw-participation"), "offline, nothing is changed").not.toBeInTheDocument();
  expect(screen.queryByTestId("load-more-participations"), "offline, only the cached page is there").not.toBeInTheDocument();
});

it("given no cached participations, when offline, then no empty participation list is claimed", async () => {
  // given
  vi.mocked(api.personalBookings).mockResolvedValue({ items: [], refreshedAt: "2026-08-11T10:30:00Z", timeZone: "Europe/Berlin" });
  vi.mocked(api.participations).mockRejectedValue(new TypeError("Failed to fetch"));

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} offline />);

  // then
  expect(await screen.findByTestId("bookings-offline-as-of")).toBeInTheDocument();
  expect(screen.queryByTestId("participations"), "an uncached list is not an empty one").not.toBeInTheDocument();
  expect(screen.queryByRole("alert"), "a missing cached page is not a failure").not.toBeInTheDocument();
});

it("given an account without member features, when its bookings load, then no waitlist, open place or partner search is offered", async () => {
  // given
  const single = "55555555-5555-5555-5555-555555555555";
  vi.mocked(api.personalBookings).mockImplementation((options) => Promise.resolve(options?.view ? { items: [] } : { items: [{
    id: single, seriesId: null, courtIds: ["33333333-3333-3333-3333-333333333333"],
    startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:00:00Z",
    cardLabel: "Winter hall", cardColor: "#176b55", status: "CONFIRMED" as const, partnerSearch: "AVAILABLE" as const
  }] }));

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} memberFeatures={false} />);
  const entry = await screen.findByTestId(`booking-${single}`);

  // then
  expect(within(entry).queryByTestId("publish-open-place")).toBeNull();
  expect(screen.queryByTestId("waitlist-title")).toBeNull();
  expect(screen.queryByTestId("open-places-title")).toBeNull();
  expect(api.waitlistEntries).not.toHaveBeenCalled();
  expect(api.openPlaces).not.toHaveBeenCalled();
});

it("given an external player's booking with a stamped amount, when the bookings load, then the amount is shown with it", async () => {
  // given
  vi.mocked(api.personalBookings).mockImplementation((options) => Promise.resolve(options?.view === "UPCOMING" || !options?.view
    ? { items: [{
      id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:30:00Z",
      cardLabel: "Winter hall", cardColor: "#176b55", status: "CONFIRMED",
      amount: { minor: 1949, currency: "EUR" }
    }] }
    : { items: [] }));

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);

  // then
  expect(within(await screen.findByTestId(`booking-${upcomingId}`)).getByTestId("booking-amount"))
    .toHaveTextContent("Amount: €19.49");
});

function pendingBooking(paymentExpiresAt: string) {
  vi.mocked(api.personalBookings).mockImplementation((options) => Promise.resolve(options?.view === "UPCOMING" || !options?.view
    ? { items: [{
      id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
      startsAt: "2026-08-12T16:00:00Z", endsAt: "2026-08-12T17:00:00Z",
      cardLabel: "Winter hall", cardColor: "#176b55", status: "PENDING_PAYMENT",
      amount: { minor: 1500, currency: "EUR" }, paymentExpiresAt
    }] }
    : { items: [] }));
}

function stubbedAssign() {
  const assign = vi.fn();
  const realLocation = window.location;
  Object.defineProperty(window, "location", { configurable: true, value: Object.assign(new URL(realLocation.href), { assign }) });
  onTestFinished(() => { Object.defineProperty(window, "location", { configurable: true, value: realLocation }); });
  return assign;
}

it("given a booking awaiting its PayPal payment, when the bookings load, then it shows the minutes left and offers to pay or give up instead of cancelling", async () => {
  // given
  await i18n.changeLanguage("de");
  pendingBooking("2026-08-11T12:09:30Z");

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} memberFeatures={false} />);

  // then
  const row = await screen.findByTestId(`booking-${upcomingId}`);
  expect(row).toHaveAttribute("data-status", "PENDING_PAYMENT");
  expect(within(row).getByTestId("booking-payment-pending")).toHaveTextContent(i18n.t("myBookings.paymentPending", { count: 10 }));
  expect(within(row).getByTestId("continue-paypal")).toHaveTextContent(i18n.t("myBookings.continuePayPal"));
  expect(within(row).getByTestId("abandon-paypal")).toHaveTextContent(i18n.t("myBookings.abandonPayPal"));
  expect(within(row).queryByTestId("personal-cancel"), "an unpaid booking is given up, not cancelled").toBeNull();
});

it("given a hold whose deadline has passed, when the bookings load, then the row says it is expiring and never counts below zero", async () => {
  // given
  pendingBooking("2026-08-11T11:58:00Z");

  // when
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} memberFeatures={false} />);

  // then
  const pending = within(await screen.findByTestId(`booking-${upcomingId}`)).getByTestId("booking-payment-pending");
  expect(pending).toHaveTextContent(i18n.t("myBookings.paymentExpiring"));
  expect(pending.textContent, "a past deadline is not a negative count").not.toMatch(/-\d/);
});

it("given a booking awaiting its PayPal payment, when the player continues to PayPal, then the order is asked for again and the browser goes to PayPal", async () => {
  // given
  pendingBooking("2026-08-11T12:10:00Z");
  const assign = stubbedAssign();
  const order = vi.spyOn(api, "createPayPalOrder").mockResolvedValue({ orderId: "ORDER-1", approveUrl: "https://paypal.example.org/approve/ORDER-1" });
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} memberFeatures={false} />);

  // when
  await userEvent.click(await screen.findByTestId("continue-paypal"));

  // then
  await waitFor(() => expect(assign).toHaveBeenCalledWith("https://paypal.example.org/approve/ORDER-1"));
  expect(order).toHaveBeenCalledWith(upcomingId);
});

it("given a booking awaiting its PayPal payment, when the player gives it up, then the booking is cancelled without asking PayPal and the court is reported free", async () => {
  // given
  pendingBooking("2026-08-11T12:10:00Z");
  const order = vi.spyOn(api, "createPayPalOrder");
  const cancelOrder = vi.spyOn(api, "cancelPayPalOrder");
  const cancel = vi.spyOn(api, "cancelBooking").mockResolvedValue(undefined);
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} memberFeatures={false} />);
  const reads = vi.mocked(api.personalBookings).mock.calls.length;

  // when
  await userEvent.click(await screen.findByTestId("abandon-paypal"));

  // then
  const outcome = await screen.findByTestId("paypal-outcome");
  expect(outcome).toHaveAttribute("data-outcome", "REJECTED");
  expect(outcome).toHaveTextContent(i18n.t("paypalPayment.cancel.REJECTED"));
  expect(cancel).toHaveBeenCalledWith(upcomingId);
  expect(order, "giving up works while PayPal is off or down").not.toHaveBeenCalled();
  expect(cancelOrder).not.toHaveBeenCalled();
  await waitFor(() => expect(vi.mocked(api.personalBookings).mock.calls.length, "the list is read again").toBeGreaterThan(reads));
});

it("given PayPal does not answer, when the player continues to PayPal, then the refusal is shown and the browser stays", async () => {
  // given
  pendingBooking("2026-08-11T12:10:00Z");
  const assign = stubbedAssign();
  vi.spyOn(api, "createPayPalOrder").mockRejectedValue(new ApiError(503, {
    type: "urn:courtside:error:paypal-unavailable", title: "Unavailable", status: 503
  }));
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} memberFeatures={false} />);

  // when
  await userEvent.click(await screen.findByTestId("continue-paypal"));

  // then
  expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("error.type.paypal-unavailable"));
  expect(assign).not.toHaveBeenCalled();
});

it("given a booking awaiting its PayPal payment, when the page stays open, then the minutes left count down", async () => {
  // given
  vi.useFakeTimers({ now: Date.parse("2026-08-11T12:00:00Z"), toFake: ["Date", "setInterval", "clearInterval"] });
  onTestFinished(() => { vi.useRealTimers(); });
  pendingBooking("2026-08-11T12:10:00Z");
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} memberFeatures={false} />);
  const pending = within(await screen.findByTestId(`booking-${upcomingId}`)).getByTestId("booking-payment-pending");
  expect(pending).toHaveTextContent(i18n.t("myBookings.paymentPending", { count: 10 }));

  // when
  act(() => { vi.advanceTimersByTime(4 * 60_000); });

  // then
  expect(within(screen.getByTestId(`booking-${upcomingId}`)).getByTestId("booking-payment-pending"),
    "four minutes later six are left").toHaveTextContent(i18n.t("myBookings.paymentPending", { count: 6 }));

  // when
  act(() => { vi.advanceTimersByTime(7 * 60_000); });

  // then
  expect(within(screen.getByTestId(`booking-${upcomingId}`)).getByTestId("booking-payment-pending"))
    .toHaveTextContent(i18n.t("myBookings.paymentExpiring"));
});

it("given a training whose doors may be held open, when its trainer holds them open and checks out again, then the list follows each step", async () => {
  // given
  await i18n.changeLanguage("en");
  const training = {
    id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
    startsAt: "2026-08-11T16:00:00Z", endsAt: "2026-08-11T17:00:00Z",
    cardLabel: "Holiday camp", cardColor: "#34584a", status: "CONFIRMED" as const
  };
  const window = { opensAt: "2026-08-11T15:45:00Z", closesAt: "2026-08-11T17:00:00Z" };
  let held = false;
  vi.spyOn(api, "personalBookings").mockImplementation((options) => Promise.resolve(options?.view ? { items: [] }
    : { items: [{ ...training, doorHold: held ? { ...window, heldSince: "2026-08-11T15:50:00Z", heldByMe: true } : { ...window, heldByMe: false } }] }));
  const hold = vi.spyOn(api, "holdDoorsOpen").mockImplementation(() => {
    held = true;
    return Promise.resolve({ ...window, heldSince: "2026-08-11T15:50:00Z", heldByMe: true });
  });
  const end = vi.spyOn(api, "endDoorHold").mockImplementation(() => {
    held = false;
    return Promise.resolve(undefined);
  });
  render(<MyBookingsView now={new Date("2026-08-11T15:50:00Z")} />);

  // when
  await userEvent.click(await screen.findByTestId("hold-doors-open"));

  // then
  expect(hold).toHaveBeenCalledWith(upcomingId);
  expect(await screen.findByTestId("doors-held-open")).toBeVisible();
  expect(screen.queryByTestId("hold-doors-open"), "a running hold offers only its end").not.toBeInTheDocument();
  await userEvent.click(screen.getByTestId("end-door-hold"));
  expect(end).toHaveBeenCalledWith(upcomingId);
  await waitFor(() => expect(screen.queryByTestId("doors-held-open")).not.toBeInTheDocument());
});

it("given doors the trainer holds open, when the trainer extends the training, then the next half hour is asked for and the new end shows", async () => {
  // given
  await i18n.changeLanguage("en");
  let endsAt = "2026-08-11T17:00:00Z";
  vi.spyOn(api, "personalBookings").mockImplementation((options) => Promise.resolve(options?.view ? { items: [] } : { items: [{
    id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
    startsAt: "2026-08-11T16:00:00Z", endsAt, cardLabel: "Holiday camp", cardColor: "#34584a", status: "CONFIRMED",
    doorHold: { opensAt: "2026-08-11T15:45:00Z", closesAt: endsAt, heldSince: "2026-08-11T15:50:00Z", heldByMe: true,
      extensionEndsAt: "2026-08-11T17:30:00Z" }
  }] }));
  const extend = vi.spyOn(api, "extendHeldBooking").mockImplementation((_, requested) => {
    endsAt = requested;
    return Promise.resolve({ opensAt: "2026-08-11T15:45:00Z", closesAt: requested, heldSince: "2026-08-11T15:50:00Z", heldByMe: true });
  });
  render(<MyBookingsView now={new Date("2026-08-11T16:40:00Z")} />);

  // when
  await userEvent.click(await screen.findByTestId("extend-held-booking"));

  // then
  expect(extend, "the end the server named is the end asked for").toHaveBeenCalledWith(upcomingId, "2026-08-11T17:30:00Z");
  expect(await screen.findByRole("status")).toHaveTextContent(i18n.t("myBookings.bookingExtendedSuccess"));
  expect(screen.getByTestId("extend-held-booking")).toHaveAccessibleName(containing(screen.getByTestId("extend-held-booking").textContent ?? "missing"));
});

it("given a hold somebody else runs, when the trainer reads the booking, then it shows the running hold without offering to end it", async () => {
  // given
  vi.spyOn(api, "personalBookings").mockImplementation((options) => Promise.resolve(options?.view ? { items: [] } : { items: [{
    id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"],
    startsAt: "2026-08-11T16:00:00Z", endsAt: "2026-08-11T17:00:00Z",
    cardLabel: "Holiday camp", cardColor: "#34584a", status: "CONFIRMED",
    doorHold: { opensAt: "2026-08-11T15:45:00Z", closesAt: "2026-08-11T17:00:00Z", heldSince: "2026-08-11T15:46:00Z", heldByMe: false }
  }] }));

  // when
  render(<MyBookingsView now={new Date("2026-08-11T15:50:00Z")} />);

  // then
  expect(await screen.findByTestId("doors-held-open")).toBeVisible();
  expect(screen.queryByTestId("end-door-hold"), "only the person who checked in ends a hold here").not.toBeInTheDocument();
  expect(screen.queryByTestId("hold-doors-open")).not.toBeInTheDocument();
  expect(screen.queryByTestId("extend-held-booking"), "only the person who checked in extends").not.toBeInTheDocument();
});

it("given a member booking that names this member as a player, when they hold its doors open, extend and check out, then their participation follows each step", async () => {
  // given
  await i18n.changeLanguage("en");
  const window = { opensAt: "2026-08-19T15:45:00Z", closesAt: "2026-08-19T17:00:00Z" };
  let held = false;
  vi.spyOn(api, "participations").mockImplementation(() => Promise.resolve({ items: [{
    ...participation(participationId),
    doorHold: held ? { ...window, heldSince: "2026-08-19T15:50:00Z", heldByMe: true, extensionEndsAt: "2026-08-19T17:30:00Z" }
      : { ...window, heldByMe: false }
  }] }));
  const hold = vi.spyOn(api, "holdDoorsOpen").mockImplementation(() => {
    held = true;
    return Promise.resolve({ ...window, heldSince: "2026-08-19T15:50:00Z", heldByMe: true });
  });
  const extend = vi.spyOn(api, "extendHeldBooking").mockResolvedValue({ ...window, heldSince: "2026-08-19T15:50:00Z", heldByMe: true });
  const end = vi.spyOn(api, "endDoorHold").mockImplementation(() => {
    held = false;
    return Promise.resolve(undefined);
  });
  render(<MyBookingsView now={new Date("2026-08-19T15:50:00Z")} />);
  const entry = await screen.findByTestId(`participation-${participationId}`);

  // when
  await userEvent.click(within(entry).getByTestId("hold-doors-open"));

  // then
  expect(hold).toHaveBeenCalledWith(participationId);
  expect(await within(entry).findByTestId("doors-held-open")).toBeVisible();
  await userEvent.click(within(entry).getByTestId("extend-held-booking"));
  expect(extend, "the player asks for the end the server named").toHaveBeenCalledWith(participationId, "2026-08-19T17:30:00Z");
  await userEvent.click(within(entry).getByTestId("end-door-hold"));
  expect(end).toHaveBeenCalledWith(participationId);
  await waitFor(() => expect(within(entry).queryByTestId("doors-held-open")).not.toBeInTheDocument());
});

it("given a participation whose doors somebody else holds open, when it is listed, then it shows the hold and offers neither its end nor an extension", async () => {
  // given
  vi.spyOn(api, "participations").mockResolvedValue({ items: [{
    ...participation(participationId),
    doorHold: { opensAt: "2026-08-19T15:45:00Z", closesAt: "2026-08-19T17:00:00Z", heldSince: "2026-08-19T15:46:00Z", heldByMe: false }
  }] });

  // when
  render(<MyBookingsView now={new Date("2026-08-19T15:50:00Z")} />);

  // then
  const entry = await screen.findByTestId(`participation-${participationId}`);
  expect(within(entry).getByTestId("doors-held-open")).toBeVisible();
  expect(within(entry).queryByTestId("hold-doors-open"), "a running hold is not started twice").not.toBeInTheDocument();
  expect(within(entry).queryByTestId("end-door-hold"), "only the person who checked in ends a hold").not.toBeInTheDocument();
  expect(within(entry).queryByTestId("extend-held-booking"), "only the person who checked in extends").not.toBeInTheDocument();
});

it("given a participation whose door hold is refused, when the player holds its doors open, then the reason shows beside the participations", async () => {
  // given
  vi.spyOn(api, "participations").mockResolvedValue({ items: [{
    ...participation(participationId),
    doorHold: { opensAt: "2026-08-19T15:45:00Z", closesAt: "2026-08-19T17:00:00Z", heldByMe: false }
  }] });
  vi.spyOn(api, "holdDoorsOpen").mockRejectedValue(
    { status: 409, problem: { type: "urn:courtside:error:door-hold-already-running" } });
  render(<MyBookingsView now={new Date("2026-08-19T15:50:00Z")} />);

  // when
  await userEvent.click(await screen.findByTestId("hold-doors-open"));

  // then
  const section = screen.getByTestId("participations-title").closest("section") as HTMLElement;
  expect(await within(section).findByRole("alert"), "the failure sits where the player clicked").toBeInTheDocument();
});

it.each([
  ["publish-open-place", "publishOpenPlace", { partnerSearch: "AVAILABLE" as const }],
  ["check-in", "checkIn", { checkIn: { opensAt: "2026-08-11T15:45:00Z", closesAt: "2026-08-11T17:00:00Z", checkedIn: false } }],
  ["hold-doors-open", "holdDoorsOpen", { doorHold: { opensAt: "2026-08-11T15:45:00Z", closesAt: "2026-08-11T17:00:00Z", heldByMe: false } }],
  ["extend-held-booking", "extendHeldBooking", { doorHold: { opensAt: "2026-08-11T15:45:00Z", closesAt: "2026-08-11T17:00:00Z",
    heldSince: "2026-08-11T15:50:00Z", heldByMe: true, extensionEndsAt: "2026-08-11T17:30:00Z" } }]
] as const)("given a keyboard user on %s, when the list is read again after the action, then the focus stays at the booking", async (button, action, state) => {
  // given
  vi.useFakeTimers({ now: Date.parse("2026-08-11T15:50:00Z"), toFake: ["Date"] });
  onTestFinished(() => { vi.useRealTimers(); });
  const page = { items: [{ id: upcomingId, courtIds: ["33333333-3333-3333-3333-333333333333"], startsAt: "2026-08-11T16:00:00Z",
    endsAt: "2026-08-11T17:00:00Z", cardLabel: "Member booking", cardColor: "#176b55", status: "CONFIRMED" as const, ...state }] };
  let answer: () => void = () => undefined;
  let acted = false;
  vi.mocked(api.personalBookings).mockImplementation((options) => options?.view ? Promise.resolve({ items: [] })
    : acted ? new Promise((resolve) => { answer = () => resolve(page); }) : Promise.resolve(page));
  vi.spyOn(api, action).mockImplementation((() => { acted = true; return Promise.resolve(undefined); }));
  render(<MyBookingsView now={new Date("2026-08-11T15:50:00Z")} />);

  // when
  await userEvent.click(await screen.findByTestId(button));
  await waitFor(() => expect(screen.queryByTestId(button), "the reload takes the pressed button away").not.toBeInTheDocument());
  await act(async () => { answer(); await Promise.resolve(); });

  // then
  await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId(`booking-${upcomingId}`)));
});

it("given a past booking, when its note is corrected, then its button keeps the focus while the page reloads", async () => {
  // given
  const pastId = "44444444-4444-4444-4444-444444444444";
  vi.spyOn(api, "bookingCards").mockResolvedValue([]);
  const read = vi.spyOn(api, "correctableBooking").mockResolvedValue({ bookingId: pastId, seriesId: null, note: null, guests: [], guestNamesOpen: false, cardId: "c1", cardLabel: "Member booking", cardOpen: true });
  const correct = vi.spyOn(api, "correctBooking").mockResolvedValue(undefined);
  render(<MyBookingsView now={new Date("2026-08-11T12:00:00Z")} />);
  await userEvent.click(await screen.findByTestId("past-bookings-summary"));

  // when
  await userEvent.click(within(screen.getByTestId(`booking-${pastId}`)).getByTestId("correct-booking"));
  await userEvent.type(await screen.findByTestId("correct-note"), "Played");
  vi.mocked(api.personalBookings).mockReturnValue(new Promise(() => undefined));
  await userEvent.click(screen.getByTestId("save-correction"));

  // then
  await waitFor(() => expect(screen.queryByTestId("correction-dialog")).not.toBeInTheDocument());
  expect(within(screen.getByTestId(`booking-${pastId}`)).getByTestId("correct-booking")).toHaveFocus();
  expect(read).toHaveBeenCalledWith(pastId);
  expect(correct).toHaveBeenCalledWith(pastId, { scope: "THIS", note: "Played" });
});
