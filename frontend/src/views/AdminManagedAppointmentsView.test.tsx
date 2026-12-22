import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { api, type ManagedAppointment, type ManagedAppointmentPage, type ManagedSeriesFacts } from "../api/client";
import i18n from "../i18n";
import { UnsavedChangesProvider } from "../unsaved/UnsavedChangesProvider";
import { AdminManagedAppointmentsView } from "./AdminManagedAppointmentsView";

const first: ManagedAppointment = {
  id: "11111111-1111-1111-1111-111111111111", cardId: "card-training", courtIds: ["court-1"],
  startsAt: "2026-10-01T16:00:00Z", endsAt: "2026-10-01T17:00:00Z", cardLabel: "Training",
  cardColor: "#34584a", status: "CONFIRMED", participantCount: 8, seriesId: "series-1", ownBooking: true
};
const second: ManagedAppointment = {
  ...first, id: "22222222-2222-2222-2222-222222222222", startsAt: "2026-10-08T16:00:00Z",
  endsAt: "2026-10-08T17:00:00Z"
};
const seriesFacts: ManagedSeriesFacts[] = [
  { seriesId: "series-1", firstStartsAt: "2026-09-17T16:00:00Z", lastStartsAt: "2026-12-17T17:00:00Z", occurrences: 14, cancelled: 1, past: 2 },
  { seriesId: "series-2", firstStartsAt: "2026-10-05T18:00:00Z", lastStartsAt: "2026-10-05T18:00:00Z", occurrences: 1, cancelled: 0, past: 0 }
];

describe("AdminManagedAppointmentsView", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
    vi.spyOn(api, "managedAppointments").mockResolvedValue({ series: seriesFacts, items: [first, second] });
    vi.spyOn(api, "courts").mockResolvedValue([{ id: "court-1", number: 1, name: "Centre Court" }]);
    vi.spyOn(api, "bookingCards").mockResolvedValue([{
      id: "card-training", label: "Training", color: "#34584a", allowedPlayerCounts: [8], guestAllowed: false, guestFeeMinor: 0, externalPriceMinor: 0
    }]);
    vi.spyOn(api, "bookingGrid").mockResolvedValue({ timeZone: "Europe/Berlin", slotMinutes: 30, openingWeeks: [], openingPeriods: [], courtClosures: [], openingHours: [] });
    vi.spyOn(api, "bookingEligibility").mockResolvedValue({ violations: [] });
  });

  function show(access = { managesAppointments: true, createsSeries: true }) {
    render(<MemoryRouter><UnsavedChangesProvider><AdminManagedAppointmentsView {...access} /></UnsavedChangesProvider></MemoryRouter>);
  }

  it("given an account that manages appointments but may create no series, when the page loads, then the list is offered without the series form", async () => {
    // when
    show({ managesAppointments: true, createsSeries: false });

    // then
    expect(await screen.findByTestId("managed-series-series-1")).toBeInTheDocument();
    expect(screen.queryByTestId("new-series"), "no card lets this role create a series").not.toBeInTheDocument();
  });

  it("given an account that manages appointments but may create no series, when nothing is scheduled, then the empty list does not point at a series form", async () => {
    // given
    vi.mocked(api.managedAppointments).mockResolvedValue({ series: seriesFacts, items: [] });

    // when
    show({ managesAppointments: true, createsSeries: false });

    // then
    expect(await screen.findByTestId("managed-empty")).toHaveTextContent(i18n.t("managedAppointments.emptyWithoutSeries"));
  });

  it("given an account that may create series but manages no card, when the page loads, then the form is offered without the list", async () => {
    // when
    show({ managesAppointments: false, createsSeries: true });

    // then
    expect(await screen.findByTestId("new-series")).toBeInTheDocument();
    expect(screen.queryByTestId("managed-court-filter"), "no card lets this role manage appointments").not.toBeInTheDocument();
    expect(api.managedAppointments).not.toHaveBeenCalled();
  });

  it("given an account that may create series but manages no card, when the page loads, then its heading speaks of series rather than a list", async () => {
    // when
    show({ managesAppointments: false, createsSeries: true });

    // then
    expect(await screen.findByTestId("managed-appointments-title")).toHaveTextContent(i18n.t("managedAppointments.seriesOnlyTitle"));
    expect(screen.getByTestId("managed-appointments-description")).toHaveTextContent(i18n.t("managedAppointments.seriesOnlyDescription"));
  });

  it("given a series start date that cannot be read, when previewing, then no preview is asked for and the field names the expected format", async () => {
    // given
    const previewSeries = vi.spyOn(api, "previewSeries");
    show({ managesAppointments: false, createsSeries: true });
    await userEvent.click(await screen.findByTestId("new-series"));
    await userEvent.selectOptions(await screen.findByTestId("series-courts"), ["court-1"]);
    await userEvent.selectOptions(await screen.findByTestId("series-card"), ["card-training"]);
    await userEvent.type(screen.getByTestId("series-starts-on"), "9/7/2026");
    await userEvent.type(screen.getByTestId("series-start-time"), "6:00 PM");
    await userEvent.click(screen.getByTestId("series-weekday-MONDAY"));
    await userEvent.type(screen.getByTestId("series-starts-on"), "x");

    // when
    await userEvent.click(screen.getByTestId("preview-series"));

    // then
    expect(previewSeries, "the start typed before is not previewed behind an unreadable draft").not.toHaveBeenCalled();
    expect(screen.getByTestId("series-starts-on")).toHaveAttribute("aria-invalid", "true");
  });

  it("given recurring work, when upcoming appointments load, then the bounded page is grouped and collapsed", async () => {
    // given / when
    show();

    // then
    const series = await screen.findByTestId("managed-series-series-1");
    expect(api.managedAppointments).toHaveBeenCalledWith({
      view: "UPCOMING", courtId: undefined, cardId: undefined, limit: 20
    });
    expect(series).not.toHaveAttribute("open");
    expect(within(series).getByTestId("managed-series-summary")).toHaveTextContent(/^Training · .* · Sep 17 – Dec 17, 2026 · 14 appointments, 2 past, 1 cancelled$/);
    expect(screen.getByTestId("new-series"), "creating work starts above the list").toBeInTheDocument();
  });

  it("given two series of the same card, when the list loads, then each heading names its own weekday, time, court and dates", async () => {
    // given
    const monday: ManagedAppointment = {
      ...first, id: "33333333-3333-3333-3333-333333333333", seriesId: "series-2", courtIds: ["court-2"],
      startsAt: "2026-10-05T18:00:00Z", endsAt: "2026-10-05T19:00:00Z"
    };
    vi.mocked(api.managedAppointments).mockResolvedValue({ series: seriesFacts, items: [first, monday, second] });
    vi.mocked(api.courts).mockResolvedValue([
      { id: "court-1", number: 1, name: "Centre Court" }, { id: "court-2", number: 2, name: "Court 2" }
    ]);

    // when
    show();

    // then
    const thursdays = within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary");
    const mondays = within(screen.getByTestId("managed-series-series-2")).getByTestId("managed-series-summary");
    await waitFor(() => expect(thursdays).toHaveTextContent(/^Training · Thu 6:00\s?PM – 7:00\s?PM · Centre Court/));
    expect(thursdays, "the server's facts describe the whole series, not the loaded rows")
      .toHaveTextContent(/Sep 17 – Dec 17, 2026 · 14 appointments, 2 past, 1 cancelled$/);
    expect(mondays).toHaveTextContent(/^Training · Mon 8:00\s?PM – 9:00\s?PM · Court 2 · Oct 5, 2026 · one appointment$/);
  });

  it("given a series on two weekdays, when the list loads, then its heading names both weekdays from Monday on", async () => {
    // given
    const monday: ManagedAppointment = {
      ...first, id: "66666666-6666-6666-6666-666666666666", startsAt: "2026-10-05T16:00:00Z", endsAt: "2026-10-05T17:00:00Z"
    };
    vi.mocked(api.managedAppointments).mockResolvedValue({ series: seriesFacts, items: [first, monday] });

    // when
    show();

    // then
    const summary = within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary");
    await waitFor(() => expect(summary, "each loaded weekday appears once, in week order").toHaveTextContent(/^Training · Mon, Thu 6:00/));
  });

  it("given a single appointment between two series, when the list loads, then it stands in its own list outside every series", async () => {
    // given
    const single: ManagedAppointment = {
      ...first, id: "44444444-4444-4444-4444-444444444444", seriesId: null, startsAt: "2026-10-02T16:00:00Z", endsAt: "2026-10-02T17:00:00Z"
    };
    const other: ManagedAppointment = { ...second, id: "55555555-5555-5555-5555-555555555555", seriesId: "series-2" };
    vi.mocked(api.managedAppointments).mockResolvedValue({ series: seriesFacts, items: [first, single, other] });

    // when
    show();

    // then
    const series = await screen.findByTestId("managed-series-series-1");
    const singles = screen.getByTestId("managed-single-appointments");
    expect(within(singles).getByTestId(`booking-${single.id}`), "a single appointment sits in its own list").toBeInTheDocument();
    expect(within(series).queryByTestId(`booking-${single.id}`), "a single appointment is no part of the series before it").not.toBeInTheDocument();
    expect(singles.compareDocumentPosition(screen.getByTestId("managed-series-series-2")) & Node.DOCUMENT_POSITION_FOLLOWING,
      "the list keeps the loaded order").toBeTruthy();
  });

  it("given a booking still awaiting its PayPal payment, when the list loads, then its row is marked pending and a confirmed one is not", async () => {
    // given
    const confirmed: ManagedAppointment = {
      ...first, id: "66666666-6666-6666-6666-666666666666", seriesId: null, ownBooking: false
    };
    const pending: ManagedAppointment = {
      ...confirmed, id: "77777777-7777-7777-7777-777777777777", status: "PENDING_PAYMENT",
      startsAt: "2026-10-02T16:00:00Z", endsAt: "2026-10-02T17:00:00Z"
    };
    vi.mocked(api.managedAppointments).mockResolvedValue({ series: [], items: [confirmed, pending] });

    // when
    show();

    // then
    const row = await screen.findByTestId(`booking-${pending.id}`);
    expect(row).toHaveAttribute("data-status", "PENDING_PAYMENT");
    expect(within(row).getByTestId("managed-payment-pending")).toHaveTextContent(i18n.t("managedAppointments.paymentPending"));
    expect(within(row).queryByTestId("managed-actions"), "a hold ends by itself, so it offers no board actions").not.toBeInTheDocument();
    expect(within(screen.getByTestId(`booking-${confirmed.id}`)).queryByTestId("managed-payment-pending")).not.toBeInTheDocument();
  });

  it("given single appointments between and after two series, when the list loads, then no region and no heading repeats", async () => {
    // given
    const between: ManagedAppointment = {
      ...first, id: "44444444-4444-4444-4444-444444444444", seriesId: null, startsAt: "2026-10-02T16:00:00Z", endsAt: "2026-10-02T17:00:00Z"
    };
    const other: ManagedAppointment = { ...second, id: "55555555-5555-5555-5555-555555555555", seriesId: "series-2" };
    const after: ManagedAppointment = {
      ...first, id: "66666666-6666-6666-6666-666666666666", seriesId: null, startsAt: "2026-10-09T16:00:00Z", endsAt: "2026-10-09T17:00:00Z"
    };
    vi.mocked(api.managedAppointments).mockResolvedValue({ series: seriesFacts, items: [first, between, other, after] });

    // when
    show();

    // then
    await screen.findByTestId("managed-series-series-2");
    expect(screen.getAllByTestId("managed-single-appointments"), "each run of single appointments keeps its place").toHaveLength(2);
    const names = screen.queryAllByRole("region").map((region) => region.getAttribute("aria-label")
      ?? document.getElementById(region.getAttribute("aria-labelledby") ?? "")?.textContent);
    expect(new Set(names).size, `every region has its own name: ${names.join(", ")}`).toBe(names.length);
    expect(within(screen.getByTestId("managed-bookings")).queryAllByRole("heading"), "no heading repeats between the series").toHaveLength(0);
  });

  it("given the upcoming view, when history and filters are chosen, then each criterion reaches the server", async () => {
    // given
    show();
    await screen.findByTestId("managed-series-series-1");

    // when
    await userEvent.click(screen.getByTestId("managed-view-HISTORY"));
    await userEvent.selectOptions(screen.getByTestId("managed-court-filter"), "court-1");
    await userEvent.selectOptions(screen.getByTestId("managed-card-filter"), "card-training");

    // then
    await waitFor(() => expect(api.managedAppointments).toHaveBeenLastCalledWith({
      view: "HISTORY", courtId: "court-1", cardId: "card-training", limit: 20
    }));
    expect(api.courts).toHaveBeenCalledOnce();
    expect(api.bookingCards).toHaveBeenCalledOnce();
    expect(api.bookingGrid).toHaveBeenCalledOnce();
  });

  it("given reference data cannot be read, when appointments load, then the list remains available with a separate retry", async () => {
    // given
    vi.mocked(api.bookingGrid).mockRejectedValue(new Error("grid unavailable"));

    // when
    show();

    // then
    const series = await screen.findByTestId("managed-series-series-1");
    expect(screen.getByTestId("load-failure")).toBeInTheDocument();
    expect(api.managedAppointments).toHaveBeenCalledOnce();
    expect(within(series).getAllByTestId("managed-details")[0]).toBeDisabled();
    expect(within(series).queryByTestId("managed-actions")).not.toBeInTheDocument();
  });

  it("given a confirmed occurrence, when its row is opened, then details are direct and cancellation stays secondary", async () => {
    // given
    show();
    const series = await screen.findByTestId("managed-series-series-1");

    // when
    await userEvent.click(within(series).getByTestId("managed-series-summary"));

    // then
    const row = screen.getByTestId(`booking-${first.id}`);
    expect(within(row).getByTestId("managed-details")).toBeVisible();
    const actions = within(row).getByTestId("managed-actions").closest("details");
    expect(actions).not.toHaveAttribute("open");
    expect(within(actions!).getByTestId("managed-cancel")).toBeInTheDocument();
  });

  it("given several action menus, when another menu or Escape is used, then only the active menu stays open and focus returns", async () => {
    // given
    show();
    const series = await screen.findByTestId("managed-series-series-1");
    await userEvent.click(within(series).getByTestId("managed-series-summary"));
    const summaries = within(series).getAllByTestId("managed-actions");
    const menus = summaries.map((summary) => summary.closest("details")!);

    // when
    await userEvent.click(summaries[0]);
    summaries[1].focus();
    await userEvent.keyboard("{Enter}");

    // then
    await waitFor(() => {
      expect(menus[0]).not.toHaveAttribute("open");
      expect(menus[1]).toHaveAttribute("open");
    });

    // when
    await userEvent.keyboard("{Escape}");

    // then
    expect(menus[1]).not.toHaveAttribute("open");
    expect(summaries[1]).toHaveFocus();
  });

  it("given a managed appointment, when details open, then internal data is loaded on demand", async () => {
    // given
    vi.spyOn(api, "managedAppointment").mockResolvedValue({
      ...first,
      note: "Prepare score sheets",
      participants: [{ kind: "MEMBER", displayName: "Jane Doe" }]
    });
    show();
    const series = await screen.findByTestId("managed-series-series-1");
    await userEvent.click(within(series).getByTestId("managed-series-summary"));

    // when
    await userEvent.click(within(series).getAllByTestId("managed-details")[0]);

    // then
    expect(await screen.findByTestId("managed-note")).toHaveTextContent("Prepare score sheets");
    expect(screen.getByTestId("managed-participants")).toHaveTextContent("Jane Doe · Member");
    expect(api.managedAppointment).toHaveBeenCalledWith(first.id);
  });

  it("given a managed appointment whose doors may be held open, when a covering trainer holds them open, then the detail shows the running hold and its end", async () => {
    // given
    const window = { opensAt: "2000-01-01T00:00:00Z", closesAt: "2100-01-01T00:00:00Z" };
    let held = false;
    vi.spyOn(api, "managedAppointment").mockImplementation(() => Promise.resolve({
      ...first, note: null, participants: [],
      doorHold: held ? { ...window, heldSince: "2026-08-11T15:50:00Z", heldByMe: true } : { ...window, heldByMe: false }
    }));
    const hold = vi.spyOn(api, "holdDoorsOpen").mockImplementation(() => {
      held = true;
      return Promise.resolve({ ...window, heldSince: "2026-08-11T15:50:00Z", heldByMe: true });
    });
    show();
    const series = await screen.findByTestId("managed-series-series-1");
    await userEvent.click(within(series).getByTestId("managed-series-summary"));
    await userEvent.click(within(series).getAllByTestId("managed-details")[0]);

    // when
    await userEvent.click(await screen.findByTestId("hold-doors-open"));

    // then
    expect(hold).toHaveBeenCalledWith(first.id);
    expect(await within(screen.getByTestId("managed-door-hold")).findByTestId("end-door-hold")).toBeVisible();
    expect(within(screen.getByTestId("managed-door-hold")).getByTestId("doors-held-open")).toBeVisible();
  });

  it("given doors the covering trainer holds open, when they extend the appointment, then the next half hour is asked for", async () => {
    // given
    const hold = { opensAt: "2000-01-01T00:00:00Z", closesAt: "2100-01-01T00:00:00Z", heldSince: "2026-08-11T15:50:00Z", heldByMe: true,
      extensionEndsAt: "2100-01-01T01:00:00Z" };
    vi.spyOn(api, "managedAppointment").mockResolvedValue({ ...first, note: null, participants: [], doorHold: hold });
    const extend = vi.spyOn(api, "extendHeldBooking").mockResolvedValue({ ...hold, closesAt: "2100-01-01T00:30:00Z" });
    show();
    const series = await screen.findByTestId("managed-series-series-1");
    await userEvent.click(within(series).getByTestId("managed-series-summary"));
    await userEvent.click(within(series).getAllByTestId("managed-details")[0]);

    // when
    await userEvent.click(await within(await screen.findByTestId("managed-door-hold")).findByTestId("extend-held-booking"));

    // then
    expect(extend).toHaveBeenCalledWith(first.id, "2100-01-01T01:00:00Z");
  });

  it("given a card that holds no doors, when the server answers the detail with a null door hold, then the detail opens without a failure", async () => {
    // given
    vi.spyOn(api, "managedAppointment").mockResolvedValue({
      ...first, note: "Prepare score sheets", participants: [], doorHold: null
    } as unknown as Awaited<ReturnType<typeof api.managedAppointment>>);
    show();
    const series = await screen.findByTestId("managed-series-series-1");
    await userEvent.click(within(series).getByTestId("managed-series-summary"));

    // when
    await userEvent.click(within(series).getAllByTestId("managed-details")[0]);

    // then
    expect(await screen.findByTestId("managed-note")).toHaveTextContent("Prepare score sheets");
    expect(within(screen.getByRole("dialog")).queryByRole("alert"), "a missing hold is no failure").toBeNull();
    expect(screen.queryByTestId("managed-door-hold")).toBeNull();
  });

  it("given a past appointment whose guest names were pseudonymised, when details open, then the guest carries a neutral label", async () => {
    // given
    vi.spyOn(api, "managedAppointment").mockResolvedValue({
      ...first, note: null, participants: [{ kind: "GUEST", displayName: "" }]
    });
    show();
    const series = await screen.findByTestId("managed-series-series-1");
    await userEvent.click(within(series).getByTestId("managed-series-summary"));

    // when
    await userEvent.click(within(series).getAllByTestId("managed-details")[0]);

    // then
    const guest = await screen.findByTestId("appointment-participant");
    expect(guest, "an empty name reads as a neutral label").toHaveTextContent(`${i18n.t("managedAppointments.unnamedGuest")} · Guest`);
  });

  it("given a managed appointment, when details open, then they scroll while the close button stays below the body", async () => {
    // given
    vi.spyOn(api, "managedAppointment").mockResolvedValue({ ...first, note: "Prepare score sheets", participants: [] });
    show();
    const series = await screen.findByTestId("managed-series-series-1");
    await userEvent.click(within(series).getByTestId("managed-series-summary"));

    // when
    await userEvent.click(within(series).getAllByTestId("managed-details")[0]);

    // then
    const body = within(screen.getByRole("dialog")).getByTestId("dialog-body");
    expect(body, "the details scroll inside the body").toContainElement(await screen.findByTestId("managed-note"));
    expect(body, "the close button stays outside the scrolling body").not.toContainElement(screen.getByTestId("close-managed-appointment"));
  });

  it("given a further page starts another series, when it loads, then that series is headed by its own server facts", async () => {
    // given
    const other: ManagedAppointment = { ...second, id: "55555555-5555-5555-5555-555555555555", seriesId: "series-2" };
    vi.mocked(api.managedAppointments).mockImplementation((options) => Promise.resolve(options?.cursor
      ? { items: [other], series: [{ ...seriesFacts[1], occurrences: 6, cancelled: 2 }] }
      : { items: [first], series: [seriesFacts[0]], nextCursor: first.id }));
    show();
    await screen.findByTestId("managed-series-series-1");

    // when
    await userEvent.click(screen.getByTestId("managed-load-more"));

    // then
    const added = within(await screen.findByTestId("managed-series-series-2")).getByTestId("managed-series-summary");
    expect(added, "the later page carries the facts of the series it starts").toHaveTextContent(/· 6 appointments, 2 cancelled$/);
    expect(within(screen.getByTestId("managed-series-series-1")).getByTestId("managed-series-summary"),
      "the first page's series keeps its facts").toHaveTextContent(/· 14 appointments, 2 past, 1 cancelled$/);
  });

  it("given another upcoming page is in flight, when history opens, then the stale page is discarded", async () => {
    // given
    let resolveMore!: (page: ManagedAppointmentPage) => void;
    vi.mocked(api.managedAppointments).mockImplementation((options) => {
      if (options?.cursor) return new Promise((resolve) => { resolveMore = resolve; });
      return Promise.resolve(options?.view === "HISTORY" ? { series: seriesFacts, items: [] } : { series: seriesFacts, items: [first], nextCursor: first.id });
    });
    show();
    await screen.findByTestId("managed-load-more");
    await userEvent.click(screen.getByTestId("managed-load-more"));

    // when
    await userEvent.click(screen.getByTestId("managed-view-HISTORY"));
    await waitFor(() => expect(api.managedAppointments).toHaveBeenLastCalledWith({
      view: "HISTORY", courtId: undefined, cardId: undefined, limit: 20
    }));
    await act(() => {
      resolveMore({ series: seriesFacts, items: [second] });
      return Promise.resolve();
    });

    // then
    expect(screen.queryByTestId(`booking-${second.id}`)).not.toBeInTheDocument();
  });

  it("given another page is in flight, when a filter reloads before that page fails, then its failure is discarded", async () => {
    // given
    let rejectMore!: (failure: Error) => void;
    vi.mocked(api.managedAppointments).mockImplementation((options) => {
      if (options?.cursor) return new Promise((_, reject) => { rejectMore = reject; });
      return Promise.resolve({ series: seriesFacts, items: [first], nextCursor: first.id });
    });
    show();
    await screen.findByTestId("managed-load-more");
    await userEvent.click(screen.getByTestId("managed-load-more"));

    // when
    await userEvent.selectOptions(screen.getByTestId("managed-court-filter"), "court-1");
    await waitFor(() => expect(api.managedAppointments).toHaveBeenLastCalledWith({
      view: "UPCOMING", courtId: "court-1", cardId: undefined, limit: 20
    }));
    await act(() => {
      rejectMore(new Error("stale page failed"));
      return Promise.resolve();
    });

    // then
    expect(screen.queryByTestId("load-failure")).not.toBeInTheDocument();
    expect(screen.getByTestId("managed-load-more")).not.toBeDisabled();
  });

  it("given somebody else's series, when the board cancels it naming a reason, then the reason travels with the cancellation", async () => {
    // given
    const cancel = vi.spyOn(api, "cancelSeries").mockResolvedValue(undefined);
    vi.mocked(api.managedAppointments).mockResolvedValue({
      series: seriesFacts, items: [{ ...first, ownBooking: false }, { ...second, ownBooking: false }]
    });
    show();
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));
    await userEvent.click(within(screen.getByTestId(`booking-${first.id}`)).getByTestId("managed-cancel"));

    // when
    await userEvent.selectOptions(screen.getByTestId("cancellation-reason"), "WEATHER");
    await userEvent.click(screen.getByTestId("confirm-cancellation"));

    // then
    await waitFor(() => expect(cancel).toHaveBeenCalledWith("series-1", first.id, "THIS", "WEATHER"));
  });

  it("given somebody else's single appointment, when the board cancels it naming a reason, then the booking is cancelled with it", async () => {
    // given
    const cancel = vi.spyOn(api, "cancelBooking").mockResolvedValue(undefined);
    const single = { ...first, id: "33333333-3333-3333-3333-333333333333", seriesId: null, ownBooking: false };
    vi.mocked(api.managedAppointments).mockResolvedValue({ series: seriesFacts, items: [single] });
    show();
    await userEvent.click(within(await screen.findByTestId(`booking-${single.id}`)).getByTestId("managed-cancel"));

    // when
    await userEvent.selectOptions(screen.getByTestId("cancellation-reason"), "MAINTENANCE");
    await userEvent.click(screen.getByTestId("confirm-cancellation"));

    // then
    await waitFor(() => expect(cancel).toHaveBeenCalledWith(single.id, "MAINTENANCE"), { timeout: 10_000 });
  });

  it("given the board's own series, when cancelling it, then no reason is offered", async () => {
    // given
    const cancel = vi.spyOn(api, "cancelSeries").mockResolvedValue(undefined);
    show();
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));

    // when
    await userEvent.click(within(screen.getByTestId(`booking-${first.id}`)).getByTestId("managed-cancel"));

    // then
    expect(screen.queryByTestId("cancellation-reason")).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId("confirm-cancellation"));
    await waitFor(() => expect(cancel).toHaveBeenCalledWith("series-1", first.id, "THIS", undefined));
  });

  it("given a series whose every occurrence is loaded while another page remains, when the whole series is to be cancelled, then no unloaded occurrence is announced", async () => {
    // given
    const upcoming: ManagedAppointment = { ...first, startsAt: "2099-10-01T16:00:00Z", endsAt: "2099-10-01T17:00:00Z" };
    vi.mocked(api.managedAppointments).mockResolvedValue({
      items: [upcoming], nextCursor: upcoming.id,
      series: [{ ...seriesFacts[0], occurrences: 2, cancelled: 1, past: 0 }]
    });
    show();
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));
    await userEvent.click(within(screen.getByTestId(`booking-${upcoming.id}`)).getByTestId("managed-cancel"));

    // when
    await userEvent.click(screen.getByTestId("scope-WHOLE_SERIES"));

    // then
    expect(screen.queryByTestId("incomplete-series-warning"), "the series' facts show none of it is left unloaded").not.toBeInTheDocument();
  });

  it("given a loaded occurrence that starts after the page loaded, when the whole series is to be cancelled, then no unloaded occurrence is announced", async () => {
    // given
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => { vi.useRealTimers(); });
    vi.setSystemTime(new Date("2026-10-01T15:00:00Z"));
    const soon: ManagedAppointment = { ...first, startsAt: "2026-10-01T16:00:00Z", endsAt: "2026-10-01T17:00:00Z" };
    const later: ManagedAppointment = { ...second, startsAt: "2026-10-08T16:00:00Z", endsAt: "2026-10-08T17:00:00Z" };
    vi.mocked(api.managedAppointments).mockResolvedValue({
      items: [soon, later], nextCursor: later.id,
      series: [{ ...seriesFacts[0], occurrences: 2, cancelled: 0, past: 0 }]
    });
    show();
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));
    vi.setSystemTime(new Date("2026-10-01T16:30:00Z"));
    await userEvent.click(within(screen.getByTestId(`booking-${later.id}`)).getByTestId("managed-cancel"));

    // when
    await userEvent.click(screen.getByTestId("scope-WHOLE_SERIES"));

    // then
    expect(screen.queryByTestId("incomplete-series-warning"),
      "the occurrence the server counted as upcoming is loaded, so nothing of the series is left unloaded").not.toBeInTheDocument();
  });

  it("given a series with occurrences beyond the loaded rows, when the whole series is to be cancelled, then the unloaded occurrences are announced", async () => {
    // given
    const running: ManagedAppointment = { ...first, startsAt: "2000-10-01T16:00:00Z", endsAt: "2099-10-01T17:00:00Z" };
    const upcoming: ManagedAppointment = { ...second, startsAt: "2099-10-08T16:00:00Z", endsAt: "2099-10-08T17:00:00Z" };
    vi.mocked(api.managedAppointments).mockResolvedValue({
      items: [running, upcoming], nextCursor: upcoming.id,
      series: [{ ...seriesFacts[0], occurrences: 4, cancelled: 1, past: 1 }]
    });
    show();
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));
    await userEvent.click(within(screen.getByTestId(`booking-${upcoming.id}`)).getByTestId("managed-cancel"));

    // when
    await userEvent.click(screen.getByTestId("scope-WHOLE_SERIES"));

    // then
    expect(screen.queryByTestId("incomplete-series-warning"), "one upcoming occurrence is unloaded while the started one counts as past")
      .toHaveTextContent(i18n.t("myBookings.affectedIncomplete"));
  });

  it.each(["THIS_AND_FOLLOWING", "WHOLE_SERIES"] as const)("given a loaded occurrence that has started, when %s is to be cancelled from it, then only the upcoming occurrence is listed", async (scope) => {
    // given
    const running: ManagedAppointment = { ...first, startsAt: "2000-10-01T16:00:00Z", endsAt: "2099-10-01T17:00:00Z" };
    const upcoming: ManagedAppointment = { ...second, startsAt: "2099-10-08T16:00:00Z", endsAt: "2099-10-08T17:00:00Z" };
    vi.mocked(api.managedAppointments).mockResolvedValue({
      items: [running, upcoming], nextCursor: undefined,
      series: [{ ...seriesFacts[0], occurrences: 2, cancelled: 0, past: 1 }]
    });
    show();
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));
    await userEvent.click(within(screen.getByTestId(`booking-${running.id}`)).getByTestId("managed-cancel"));

    // when
    await userEvent.click(screen.getByTestId(`scope-${scope}`));

    // then
    expect(screen.getByTestId("affected-count"), "a started occurrence is not cancelled by the series scopes")
      .toHaveTextContent(i18n.t("myBookings.affected", { count: 1 }));
    expect(within(screen.getByTestId("affected-occurrences")).getAllByRole("listitem"), "only the upcoming occurrence is named").toHaveLength(1);
  });

  it("given a loaded occurrence that has started, when only it is to be cancelled, then it is listed", async () => {
    // given
    const running: ManagedAppointment = { ...first, startsAt: "2000-10-01T16:00:00Z", endsAt: "2099-10-01T17:00:00Z" };
    const upcoming: ManagedAppointment = { ...second, startsAt: "2099-10-08T16:00:00Z", endsAt: "2099-10-08T17:00:00Z" };
    vi.mocked(api.managedAppointments).mockResolvedValue({
      items: [running, upcoming], nextCursor: undefined,
      series: [{ ...seriesFacts[0], occurrences: 2, cancelled: 0, past: 1 }]
    });
    show();
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));

    // when
    await userEvent.click(within(screen.getByTestId(`booking-${running.id}`)).getByTestId("managed-cancel"));

    // then
    expect(screen.getByTestId("affected-count"), "the single scope cancels the chosen occurrence even while it runs")
      .toHaveTextContent(i18n.t("myBookings.affected", { count: 1 }));
  });

  it.each([
    ["THIS", "Move appointment"],
    ["THIS_AND_FOLLOWING", "Move this and following appointments"],
    ["WHOLE_SERIES", "Move series"]
  ] as const)("given a series occurrence, when the move scope is %s, then the dialog is titled for what moves", async (scope, title) => {
    // given
    show();
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));
    await userEvent.click(within(screen.getByTestId(`booking-${first.id}`)).getByTestId("move-booking"));

    // when
    await userEvent.click(within(screen.getByTestId("move-dialog")).getByTestId(`scope-${scope}`));

    // then
    expect(within(screen.getByTestId("move-dialog")).getByRole("heading", { level: 2 }), "the title names the chosen scope").toHaveTextContent(title);
    expect(screen.getByRole("dialog", { name: title }), "the dialog's accessible name follows the title").toBeInTheDocument();
  });

  it("given a confirmed cancellation, when the next action starts, then the earlier confirmation leaves", async () => {
    // given
    vi.spyOn(api, "cancelSeries").mockResolvedValue(undefined);
    let reads = 0;
    vi.mocked(api.managedAppointments).mockImplementation(() => {
      reads += 1;
      return reads <= 2 ? Promise.resolve({ series: seriesFacts, items: [first, second] }) : new Promise(() => undefined);
    });
    show();
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));
    await userEvent.click(within(screen.getByTestId(`booking-${first.id}`)).getByTestId("managed-cancel"));
    await userEvent.click(screen.getByTestId("confirm-cancellation"));
    expect(await screen.findByTestId("managed-success")).toHaveTextContent(i18n.t("booking.cancelledSuccess"));
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));

    // when
    await userEvent.click(within(screen.getByTestId(`booking-${second.id}`)).getByTestId("managed-cancel"));

    // then
    expect(screen.queryByTestId("managed-success"), "a confirmation belongs to the action that produced it").not.toBeInTheDocument();

    // when
    await userEvent.click(screen.getByTestId("confirm-cancellation"));

    // then
    await waitFor(() => expect(reads).toBe(3));
    expect(screen.queryByTestId("managed-success"), "nothing is confirmed while the list is still reloading").not.toBeInTheDocument();
  });

  it("given a confirmed cancellation, when a move starts next, then the earlier confirmation leaves", async () => {
    // given
    vi.spyOn(api, "cancelSeries").mockResolvedValue(undefined);
    show();
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));
    await userEvent.click(within(screen.getByTestId(`booking-${first.id}`)).getByTestId("managed-cancel"));
    await userEvent.click(screen.getByTestId("confirm-cancellation"));
    await screen.findByTestId("managed-success");
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));

    // when
    await userEvent.click(within(screen.getByTestId(`booking-${second.id}`)).getByTestId("move-booking"));

    // then
    expect(screen.queryByTestId("managed-success"), "a confirmation belongs to the action that produced it").not.toBeInTheDocument();
  });

  it("given a confirmed cancellation, when a series is created next, then the earlier confirmation leaves before the reload", async () => {
    // given
    vi.spyOn(api, "cancelSeries").mockResolvedValue(undefined);
    vi.spyOn(api, "previewSeries").mockResolvedValue({
      creatableCount: 1, truncatedByHorizon: false, horizonLimit: null,
      occurrences: [{ startsAt: "2026-09-07T16:00:00Z", endsAt: "2026-09-07T17:00:00Z", blockedCourtIds: [], violations: [], creatable: true }]
    });
    vi.spyOn(api, "createSeries").mockResolvedValue({ seriesId: "series-2", bookingIds: ["booking-9"], skipped: [] });
    let reads = 0;
    vi.mocked(api.managedAppointments).mockImplementation(() => {
      reads += 1;
      return reads <= 2 ? Promise.resolve({ series: seriesFacts, items: [first, second] }) : new Promise(() => undefined);
    });
    show();
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));
    await userEvent.click(within(screen.getByTestId(`booking-${first.id}`)).getByTestId("managed-cancel"));
    await userEvent.click(screen.getByTestId("confirm-cancellation"));
    await screen.findByTestId("managed-success");
    await userEvent.click(screen.getByTestId("new-series"));
    await userEvent.selectOptions(await screen.findByTestId("series-courts"), ["court-1"]);
    await userEvent.selectOptions(await screen.findByTestId("series-card"), ["card-training"]);
    await userEvent.type(screen.getByTestId("series-starts-on"), "2026-09-07");
    await userEvent.type(screen.getByTestId("series-start-time"), "18:00");
    await userEvent.click(screen.getByTestId("series-weekday-MONDAY"));
    await userEvent.click(screen.getByTestId("preview-series"));

    // when
    await userEvent.click(await screen.findByTestId("confirm-series"));

    // then
    await waitFor(() => expect(reads).toBe(3));
    expect(screen.queryByTestId("managed-success"), "nothing is confirmed while the list is still reloading").not.toBeInTheDocument();
    expect(screen.queryByTestId("series-created"), "the series is confirmed once the list holds it").not.toBeInTheDocument();
  });

  async function createOneSeries() {
    vi.spyOn(api, "previewSeries").mockResolvedValue({
      creatableCount: 1, truncatedByHorizon: false, horizonLimit: null,
      occurrences: [{ startsAt: "2026-09-07T16:00:00Z", endsAt: "2026-09-07T17:00:00Z", blockedCourtIds: [], violations: [], creatable: true }]
    });
    vi.spyOn(api, "createSeries").mockResolvedValue({ seriesId: "series-2", bookingIds: ["booking-9"], skipped: [] });
    await userEvent.click(await screen.findByTestId("new-series"));
    await userEvent.selectOptions(await screen.findByTestId("series-courts"), ["court-1"]);
    await userEvent.selectOptions(await screen.findByTestId("series-card"), ["card-training"]);
    await userEvent.type(screen.getByTestId("series-starts-on"), "2026-09-07");
    await userEvent.type(screen.getByTestId("series-start-time"), "18:00");
    await userEvent.click(screen.getByTestId("series-weekday-MONDAY"));
    await userEvent.click(screen.getByTestId("preview-series"));
    await userEvent.click(await screen.findByTestId("confirm-series"));
  }

  it("given a described series, when it is created, then the form closes and one notice reports what was created", async () => {
    // given
    show();

    // when
    await createOneSeries();

    // then
    expect(await screen.findByTestId("series-created")).toHaveTextContent(i18n.t("series.created", { created: 1 }));
    expect(screen.queryByTestId("series-form"), "the form's work is done once the series exists").not.toBeInTheDocument();
    expect(screen.getByTestId("new-series"), "focus returns to where the form was opened").toHaveFocus();
    expect(screen.queryByTestId("managed-success"), "the creation is reported once, not twice").not.toBeInTheDocument();
  });

  it("given a created series, when an appointment is cancelled next, then the cancellation replaces the creation notice", async () => {
    // given
    vi.spyOn(api, "cancelSeries").mockResolvedValue(undefined);
    show();
    await createOneSeries();
    await screen.findByTestId("series-created");

    // when
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));
    await userEvent.click(within(screen.getByTestId(`booking-${first.id}`)).getByTestId("managed-cancel"));
    await userEvent.click(screen.getByTestId("confirm-cancellation"));

    // then
    expect(await screen.findByTestId("managed-success")).toHaveTextContent(i18n.t("booking.cancelledSuccess"));
    expect(screen.queryByTestId("series-created"), "a notice belongs to the action that produced it").not.toBeInTheDocument();
  });

  it("given the list reloads, when it shows its loading state, then load more is not offered", async () => {
    // given
    vi.mocked(api.managedAppointments).mockImplementation((options) => options?.courtId
      ? new Promise(() => undefined)
      : Promise.resolve({ series: seriesFacts, items: [first], nextCursor: first.id }));
    show();
    await screen.findByTestId("managed-load-more");

    // when
    await userEvent.selectOptions(screen.getByTestId("managed-court-filter"), "court-1");

    // then
    await waitFor(() => expect(api.managedAppointments).toHaveBeenLastCalledWith({
      view: "UPCOMING", courtId: "court-1", cardId: undefined, limit: 20
    }));
    expect(screen.queryByTestId("managed-load-more"), "the cursor belongs to the list before the reload").not.toBeInTheDocument();
  });

  it("given the first page is loading, when the active view is chosen again, then that load still completes", async () => {
    // given
    let resolveInitial!: (page: ManagedAppointmentPage) => void;
    vi.mocked(api.managedAppointments).mockReturnValue(new Promise((resolve) => { resolveInitial = resolve; }));
    show();

    // when
    await userEvent.click(screen.getByTestId("managed-view-UPCOMING"));
    await act(() => {
      resolveInitial({ series: seriesFacts, items: [first] });
      return Promise.resolve();
    });

    // then
    expect(await screen.findByTestId("managed-series-series-1")).toBeInTheDocument();
  });

  it("given an appointment in the history, when the club corrects its note, then the change is sent and confirmed", async () => {
    // given
    vi.spyOn(api, "correctableBooking").mockResolvedValue({ bookingId: first.id, seriesId: null, note: "Old", guests: [], guestNamesOpen: true, cardId: "c1", cardLabel: "Member booking", cardOpen: true });
    const correct = vi.spyOn(api, "correctBooking").mockResolvedValue(undefined);
    show();
    await userEvent.click(await screen.findByTestId("managed-view-HISTORY"));
    await userEvent.click(within(await screen.findByTestId("managed-series-series-1")).getByTestId("managed-series-summary"));

    // when
    await userEvent.click(within(await screen.findByTestId(`booking-${first.id}`)).getByTestId("correct-booking"));
    await userEvent.type(await screen.findByTestId("correct-note"), " and new");
    await userEvent.click(screen.getByTestId("save-correction"));

    // then
    await waitFor(() => expect(correct).toHaveBeenCalledWith(first.id, { scope: "THIS", note: "Old and new" }));
    expect(await screen.findByTestId("managed-success")).toBeVisible();
  });
});
