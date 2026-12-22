import { LoadingStatus } from "../components/LoadingGroup";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type AccessCode, type AccessGrant, type BookingGrid, type DoorHold, type EmergencyAccess, type Participation, type PersonalBooking, type PublicCourt } from "../api/client";
import { useReportedFailure } from "../failures/useReportedFailure";
import { Alert } from "../components/Alert";
import { LoadFailure } from "../components/LoadFailure";
import { Button } from "../components/Button";
import { SuccessFeedback } from "../components/SuccessFeedback";
import { formatMinor } from "../money";
import { formatBookingPeriod, formatClockTime, formatDateTime, formatTime } from "../time/clubZone";
import { CancelDialog, MoveDialog } from "./AppointmentDialogs";
import { CorrectionDialog } from "./CorrectionDialog";
import { OpenPlacesSection } from "./OpenPlacesSection";
import { WaitlistSection } from "./WaitlistSection";
import { payPalOutcomeKey, payPalOutcomeTone } from "./payPalOutcome";

import { warnAbout } from "../api/failureWarning";
function offlineBookingGrid(): BookingGrid {
  return {
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", slotMinutes: 30, openingWeeks: [], openingPeriods: [], courtClosures: [], openingHours: []
  };
}

export function MyBookingsView({ now, offline = false, memberFeatures = true }: {
  now?: Date; offline?: boolean; memberFeatures?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [openedAt] = useState(() => now ?? new Date());
  const [mountedAt] = useState(() => Date.now());
  const [reference, setReference] = useState(openedAt);
  const tick = useCallback(() =>
    setReference(new Date(openedAt.getTime() + Date.now() - mountedAt)), [mountedAt, openedAt]);
  useEffect(() => {
    const ticking = window.setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(ticking);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [tick]);
  const [bookings, setBookings] = useState<PersonalBooking[]>([]);
  const [cancelled, setCancelled] = useState<PersonalBooking[]>([]);
  const [correcting, setCorrecting] = useState<PersonalBooking>();
  const [cancelledNextCursor, setCancelledNextCursor] = useState<string>();
  const [history, setHistory] = useState<PersonalBooking[]>([]);
  const [historyNextCursor, setHistoryNextCursor] = useState<string>();
  const [participations, setParticipations] = useState<Participation[]>([]);
  const [doorCodes, setDoorCodes] = useState<AccessCode[]>([]);
  const [courts, setCourts] = useState<PublicCourt[]>([]);
  const [grid, setGrid] = useState<BookingGrid | undefined>(() => offline ? offlineBookingGrid() : undefined);
  const [refreshedAt, setRefreshedAt] = useState<string>();
  const [kept, setKept] = useState(offline);
  const [maxBookingMinutes, setMaxBookingMinutes] = useState<number>();
  const [nextCursor, setNextCursor] = useState<string>();
  const [participationsNextCursor, setParticipationsNextCursor] = useState<string>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const { message: error, report, clear } = useReportedFailure();
  const { message: loadError, report: reportLoad, clear: clearLoad } = useReportedFailure();
  const [success, setSuccess] = useState<string>();
  const [payPalAbandoned, setPayPalAbandoned] = useState(false);
  const [action, setAction] = useState<{ kind: "cancel" | "move"; booking: PersonalBooking }>();
  const loadVersion = useRef(0);

  const load = useCallback(async () => {
    loadVersion.current += 1;
    setLoading(true);
    setLoadingMore(false);
    setNextCursor(undefined);
    try {
      const page = await (offline ? api.personalBookings({ kept: true }) : api.personalBookings());
      tick();
      setBookings(page.items);
      setRefreshedAt(page.refreshedAt);
      setKept(offline || page.kept === true);
      setNextCursor(page.nextCursor ?? undefined);
      if (page.courts) setCourts(page.courts);
      const cachedTimeZone = page.timeZone;
      if (cachedTimeZone) setGrid((current) => ({ ...(current ?? offlineBookingGrid()), timeZone: cachedTimeZone }));
      if (offline) {
        const cachedParticipations = await api.participations(undefined, undefined, true).catch(() => undefined);
        setParticipations(cachedParticipations?.items ?? []);
        clearLoad();
        return;
      }
      const [cancelledPage, historyPage, participationPage, availableCourts, bookingGrid] = await Promise.all([
        api.personalBookings({ view: "CANCELLED" }), api.personalBookings({ view: "HISTORY" }),
        api.participations(), api.courts(), api.bookingGrid()
      ]);
      setCancelled(cancelledPage.items);
      setCancelledNextCursor(cancelledPage.nextCursor ?? undefined);
      setHistory(historyPage.items);
      setHistoryNextCursor(historyPage.nextCursor ?? undefined);
      setParticipations(participationPage.items);
      setParticipationsNextCursor(participationPage.nextCursor ?? undefined);
      setCourts(availableCourts);
      setGrid(bookingGrid);
      clearLoad();
    } catch (failure) {
      reportLoad(failure);
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, [clearLoad, offline, reportLoad, tick]);

  useEffect(() => { void load(); }, [load]);

  // A reload replaces the button that was pressed, so the booking it belongs to takes the focus.
  const actedOn = useRef<string>(undefined);
  useEffect(() => {
    if (loading || !actedOn.current) return;
    const booking = document.getElementById(`booking-${actedOn.current}`);
    actedOn.current = undefined;
    if (document.activeElement === document.body) booking?.focus({ preventScroll: true });
  }, [loading]);

  // A link is followed once, so a reload after an action leaves the member where they are.
  const followedFragment = useRef<string>(undefined);
  useEffect(() => {
    const fragment = window.location.hash;
    if (loading || !fragment.startsWith("#booking-") || followedFragment.current === fragment) return;
    const target = document.getElementById(fragment.slice(1));
    if (!target) return;
    followedFragment.current = fragment;
    const folded = target.closest("details");
    if (folded) folded.open = true;
    target.scrollIntoView({ block: "center" });
    target.focus({ preventScroll: true });
  }, [loading]);

  useEffect(() => {
    void api.doorCodes(offline).then(setDoorCodes).catch((failure: unknown) => {
      warnAbout("Door codes unavailable", failure);
      setDoorCodes([]);
    });
  }, [offline]);

  // The bound only fills in a field's maximum, and the server holds the rule either way, so a
  // reading that fails leaves the maximum unset rather than taking the bookings down with it.
  useEffect(() => {
    if (offline) return;
    void api.bookingEligibility()
      .then((eligibility) => setMaxBookingMinutes(eligibility.maxBookingMinutes ?? undefined))
      .catch((failure: unknown) => {
        warnAbout("Booking eligibility unavailable", failure);
        setMaxBookingMinutes(undefined);
      });
  }, [offline]);

  async function loadNextPage<T>(
    read: () => Promise<{ items: T[]; nextCursor?: string | null }>,
    append: (items: T[]) => void,
    advance: (cursor?: string) => void
  ) {
    const version = loadVersion.current;
    setLoadingMore(true);
    try {
      const page = await read();
      if (version !== loadVersion.current) return;
      append(page.items);
      advance(page.nextCursor ?? undefined);
      clear();
    } catch (failure) {
      if (version === loadVersion.current) report(failure);
    } finally {
      if (version === loadVersion.current) setLoadingMore(false);
    }
  }

  async function loadMore() {
    if (!nextCursor) return;
    await loadNextPage(() => api.personalBookings({ cursor: nextCursor }),
      (items) => setBookings((current) => [...current, ...items]), setNextCursor);
  }

  async function loadMoreCancelled() {
    if (!cancelledNextCursor) return;
    await loadNextPage(() => api.personalBookings({ view: "CANCELLED", cursor: cancelledNextCursor }),
      (items) => setCancelled((current) => [...current, ...items]), setCancelledNextCursor);
  }

  async function loadMoreHistory() {
    if (!historyNextCursor) return;
    await loadNextPage(() => api.personalBookings({ view: "HISTORY", cursor: historyNextCursor }),
      (items) => setHistory((current) => [...current, ...items]), setHistoryNextCursor);
  }

  async function loadMoreParticipations() {
    if (!participationsNextCursor) return;
    await loadNextPage(() => api.participations(participationsNextCursor),
      (items) => setParticipations((current) => [...current, ...items]), setParticipationsNextCursor);
  }

  const sections = useMemo(() => ({
    upcoming: bookings
      .filter((booking) => new Date(booking.endsAt) >= reference)
      .toSorted((left, right) => left.startsAt.localeCompare(right.startsAt)),
    past: [...history, ...bookings.filter((booking) => new Date(booking.endsAt) < reference
      && !history.some((known) => known.id === booking.id))].toSorted((left, right) => right.startsAt.localeCompare(left.startsAt))
  }), [bookings, history, reference]);

  const courtNames = new Map(courts.map((court) => [court.id, court.name ?? t("court.number", { number: court.number })]));
  const searchPartner = async (booking: PersonalBooking, publish: boolean) => {
    setSuccess(undefined);
    try {
      await (publish ? api.publishOpenPlace(booking.id) : api.withdrawOpenPlace(booking.id));
      actedOn.current = booking.id;
      clear();
      await load();
      setSuccess(t(publish ? "myBookings.partnerSearchStarted" : "myBookings.partnerSearchStopped"));
    } catch (failure) {
      report(failure);
    }
  };
  const checkIn = async (booking: PersonalBooking) => {
    setSuccess(undefined);
    try {
      await api.checkIn(booking.id);
      actedOn.current = booking.id;
      clear();
      await load();
      setSuccess(t("myBookings.checkedInSuccess"));
    } catch (failure) {
      report(failure);
    }
  };
  const doorHold = async (booking: HeldBooking, hold: boolean, failed: (failure: unknown) => void = report) => {
    setSuccess(undefined);
    try {
      await (hold ? api.holdDoorsOpen(booking.id) : api.endDoorHold(booking.id));
      actedOn.current = booking.id;
      clear();
      await load();
      setSuccess(t(hold ? "myBookings.doorsHeldOpenSuccess" : "myBookings.doorHoldEndedSuccess"));
    } catch (failure) {
      failed(failure);
    }
  };
  const extendHeld = async (booking: HeldBooking, failed: (failure: unknown) => void = report) => {
    const endsAt = booking.doorHold?.extensionEndsAt;
    if (!endsAt) return;
    setSuccess(undefined);
    try {
      await api.extendHeldBooking(booking.id, endsAt);
      actedOn.current = booking.id;
      clear();
      await load();
      setSuccess(t("myBookings.bookingExtendedSuccess"));
    } catch (failure) {
      failed(failure);
    }
  };
  const payPal = {
    proceed: async (booking: PersonalBooking) => {
      setSuccess(undefined);
      setPayPalAbandoned(false);
      try {
        const order = await api.createPayPalOrder(booking.id);
        clear();
        window.location.assign(order.approveUrl);
      } catch (failure) {
        report(failure);
      }
    },
    abandon: async (booking: PersonalBooking) => {
      setSuccess(undefined);
      setPayPalAbandoned(false);
      try {
        // Cancelling the booking needs no PayPal, and reconciliation voids or credits its order afterwards.
        await api.cancelBooking(booking.id);
        clear();
        setPayPalAbandoned(true);
        await load();
      } catch (failure) {
        report(failure);
      }
    }
  };
  const chooseAction = (chosen: { kind: "cancel" | "move"; booking: PersonalBooking }) => {
    setSuccess(undefined);
    setPayPalAbandoned(false);
    setAction(chosen);
  };
  const startCorrecting = (booking: PersonalBooking) => {
    setSuccess(undefined);
    setPayPalAbandoned(false);
    setCorrecting(booking);
  };
  return <section className="mt-4 sm:mt-8" aria-labelledby="my-bookings-title">
    <h1 id="my-bookings-title" data-testid="my-bookings-title" className="text-2xl font-bold">{t("myBookings.title")}</h1>
    {kept && refreshedAt && grid && <p data-testid="bookings-offline-as-of" role="status"
      className="surface-raised border-structural mt-4 rounded-xl border px-4 py-3">
      {t("myBookings.offlineAsOf", { time: formatDateTime(refreshedAt, i18n.language, grid.timeZone) })}
    </p>}
    {doorCodes.length > 0 && <section data-testid="members-door-codes" aria-labelledby="members-door-codes-title"
      className="surface-raised border-structural mt-4 rounded-xl border px-4 py-3">
      <h2 id="members-door-codes-title" className="text-lg font-semibold">{t("myBookings.doorCodes")}</h2>
      <p data-testid="door-codes-hint" className="text-muted text-sm">{t(memberFeatures ? "myBookings.doorCodesHint" : "myBookings.doorCodesHintBooking")}</p>
      <ul className="mt-2 grid gap-1">{doorCodes.map((door) => <li key={door.accessPointName} data-testid="members-door-code">
        {door.accessPointName}: <span className="font-mono text-base font-semibold">{door.code}</span>
      </li>)}</ul>
    </section>}
    {loadError && <LoadFailure message={loadError} retry={() => { clearLoad(); void load(); }} />}
    {error && <Alert>{error}</Alert>}
    {success && <SuccessFeedback>{success}</SuccessFeedback>}
    {payPalAbandoned && <div data-testid="paypal-outcome" data-outcome="REJECTED" className="mt-4">
      <Alert tone={payPalOutcomeTone("cancel", "REJECTED")}>{t(payPalOutcomeKey("cancel", "REJECTED"))}</Alert>
    </div>}
    {loading && !loaded ? <LoadingStatus /> : grid && <div className="mt-4 grid gap-6">
      <BookingSection testId="upcoming-bookings" title={t("myBookings.upcoming")} titleHidden empty={t("myBookings.noUpcoming")} bookings={sections.upcoming} courtNames={courtNames} locale={i18n.language} timeZone={grid.timeZone} actionable={!offline && !loading} busy={loading} action={chooseAction} correct={offline ? undefined : startCorrecting} searchPartner={memberFeatures ? searchPartner : undefined} checkIn={checkIn} doorHold={doorHold} extendHeld={extendHeld} payPal={payPal} reference={reference} t={t} />
      {!offline && nextCursor && <Button variant="secondary" data-testid="load-more-bookings" className="justify-self-start" disabled={loadingMore} onClick={() => void loadMore()}>{t("myBookings.loadMore")}</Button>}
      {cancelled.length > 0 && <details data-testid="cancelled-bookings">
        <summary data-testid="cancelled-bookings-summary" className="cursor-pointer font-semibold">{t(cancelledNextCursor ? "myBookings.cancelledCountMore" : "myBookings.cancelledCount", { count: cancelled.length })}</summary>
        <div className="mt-3"><BookingSection testId="cancelled-booking-list" empty="" bookings={cancelled} courtNames={courtNames} locale={i18n.language} timeZone={grid.timeZone} action={chooseAction} t={t} /></div>
        {cancelledNextCursor && <Button variant="secondary" data-testid="load-more-cancelled-bookings" className="mt-4" disabled={loadingMore} onClick={() => void loadMoreCancelled()}>{t("myBookings.loadMoreCancelled")}</Button>}
      </details>}
      {!offline && (sections.past.length === 0 && !historyNextCursor
        ? <p data-testid="past-bookings" className="text-muted">{t("myBookings.noPast")}</p>
        : <details data-testid="past-bookings">
          <summary data-testid="past-bookings-summary" className="cursor-pointer font-semibold">{t(historyNextCursor ? "myBookings.pastCountMore" : "myBookings.pastCount", { count: sections.past.length })}</summary>
          <div className="mt-3"><BookingSection testId="past-booking-list" empty={t("myBookings.noPast")} bookings={sections.past} courtNames={courtNames} locale={i18n.language} timeZone={grid.timeZone} action={chooseAction} correct={offline ? undefined : startCorrecting} t={t} /></div>
          {historyNextCursor && <Button variant="secondary" data-testid="load-more-past-bookings" className="mt-4" disabled={loadingMore} onClick={() => void loadMoreHistory()}>{t("myBookings.loadMorePast")}</Button>}
        </details>)}
    </div>}
    {memberFeatures && !offline && !loading && grid && <WaitlistSection courtNames={courtNames} locale={i18n.language} timeZone={grid.timeZone}
      booked={async () => { await load(); setSuccess(t("myWaitlist.booked")); }}
      left={(declined) => setSuccess(t(declined ? "myWaitlist.declined" : "myWaitlist.left"))} />}
    {memberFeatures && !offline && !loading && grid && <OpenPlacesSection courtNames={courtNames} locale={i18n.language} timeZone={grid.timeZone}
      taken={async () => { await load(); setSuccess(t("openPlaces.taken")); }} />}
    {!loading && grid && (!offline || participations.length > 0) && <ParticipationSection participations={participations} doorHold={doorHold} extendHeld={extendHeld} courtNames={courtNames} locale={i18n.language} timeZone={grid.timeZone} reference={reference} actionable={!offline} withdrawn={async () => { await load(); setSuccess(t("participations.withdrawn")); }} nextCursor={offline ? undefined : participationsNextCursor} loadingMore={loadingMore} loadMore={loadMoreParticipations} t={t} />}
    {grid && action?.kind === "cancel" && <CancelDialog booking={action.booking} seriesBookings={bookings.filter((booking) => booking.seriesId === action.booking.seriesId && booking.status === "CONFIRMED")} incompleteSeries={nextCursor !== undefined} timeZone={grid.timeZone} closed={() => setAction(undefined)} completed={async () => { setAction(undefined); await load(); setSuccess(t("booking.cancelledSuccess")); }} />}
    {correcting && <CorrectionDialog read={() => api.correctableBooking(correcting.id)} readCards={() => api.bookingCards()} save={(correction) => api.correctBooking(correcting.id, correction)}
      closed={() => setCorrecting(undefined)}
      completed={async () => {
        setCorrecting(undefined);
        await load();
        setSuccess(t("booking.corrected"));
      }} />}
    {grid && action?.kind === "move" && <MoveDialog booking={action.booking} courts={courts} timeZone={grid.timeZone} maxBookingMinutes={maxBookingMinutes} closed={() => setAction(undefined)} completed={async () => { setAction(undefined); await load(); setSuccess(t("booking.moved")); }} />}
  </section>;
}

function ParticipationSection({ participations, doorHold, extendHeld, courtNames, locale, timeZone, reference, actionable, withdrawn, nextCursor, loadingMore, loadMore, t }: {
  participations: Participation[]; doorHold: (booking: HeldBooking, hold: boolean, failed: (failure: unknown) => void) => Promise<void>;
  extendHeld: (booking: HeldBooking, failed: (failure: unknown) => void) => Promise<void>; courtNames: Map<string, string>; locale: string; timeZone: string; reference: Date; actionable: boolean;
  withdrawn: () => Promise<void>; nextCursor?: string; loadingMore: boolean;
  loadMore: () => Promise<void>; t: Translate;
}) {
  const [leaving, setLeaving] = useState<string>();
  const { message: error, report, clear } = useReportedFailure();

  async function withdraw(bookingId: string) {
    setLeaving(bookingId);
    try {
      await api.withdrawParticipation(bookingId);
      clear();
      await withdrawn();
    } catch (failure) {
      report(failure);
    } finally {
      setLeaving(undefined);
    }
  }

  if (participations.length === 0 && !nextCursor) {
    return <p data-testid="participations" className="text-muted mt-8">{t("participations.empty")}</p>;
  }

  return <section className="border-structural mt-10 border-t pt-8" aria-labelledby="participations-title">
    <h2 id="participations-title" data-testid="participations-title" className="text-2xl font-bold">{t("participations.title")}</h2>
    <p className="text-muted mt-2">{t("participations.description")}</p>
    {error && <Alert>{error}</Alert>}
    <div data-testid="participations" className="mt-4">
      {participations.length === 0 ? <p className="text-muted">{t("participations.empty")}</p>
        : <ul className="grid gap-3">{participations.map((participation) =>
          <li key={participation.id} id={`booking-${participation.id}`} tabIndex={-1} data-testid={`participation-${participation.id}`} data-status={participation.status} className="focus-ring border-structural grid gap-1 rounded-xl border p-4">
            <span data-testid="booking-title" className="grid font-semibold">
              <span>{formatBookingPeriod(participation.startsAt, participation.endsAt, locale, timeZone)}</span>
              <span>{participation.courtIds.map((id) => courtNames.get(id) ?? t("myBookings.unknownCourt")).join(", ")}</span>
            </span>
            <span data-testid="booking-card-label" className="text-muted text-sm">{participation.cardLabel}</span>
            {participation.doorHold?.heldSince && <span data-testid="doors-held-open">{t("myBookings.doorsHeldOpen", { time: formatClockTime(formatTime(participation.doorHold.heldSince, timeZone), locale) })}</span>}
            {participation.access && <AccessCodes access={participation.access} reference={reference} locale={locale} timeZone={timeZone} t={t}
              emergency={actionable && participation.status === "CONFIRMED" ? () => api.participationEmergencyCode(participation.id) : undefined} />}
            {participation.status === "CANCELLED" ? <span>{t("myBookings.cancelled")}</span>
              : actionable && <div className="flex flex-wrap gap-2 pt-1">
                {participation.status === "CONFIRMED" && <DoorHoldActions booking={participation} doorHold={(held, hold) => { clear(); return doorHold(held, hold, report); }} extendHeld={(held) => { clear(); return extendHeld(held, report); }} courtNames={courtNames} locale={locale} timeZone={timeZone} reference={reference} t={t} />}
                <Button variant="destructive" data-testid="withdraw-participation" data-booking-id={participation.id} className="px-3 py-2" disabled={leaving === participation.id} onClick={() => void withdraw(participation.id)}>{t("participations.withdraw")}</Button>
              </div>}
          </li>)}</ul>}
    </div>
    {nextCursor && <Button variant="secondary" data-testid="load-more-participations" className="mt-6" disabled={loadingMore} onClick={() => void loadMore()}>{t("participations.loadMore")}</Button>}
  </section>;
}

type Translate = ReturnType<typeof useTranslation>["t"];

export function BookingSection({ testId, title, titleHidden = false, empty, bookings, courtNames, locale, timeZone, actionable = false, movable = true, busy = false, action, correct, searchPartner, checkIn, doorHold, extendHeld, payPal, reference, t }: {
  correct?: (booking: PersonalBooking) => void;
  testId: string; title?: string; titleHidden?: boolean; empty: string; bookings: PersonalBooking[]; courtNames: Map<string, string>;
  locale: string; timeZone: string; actionable?: boolean; movable?: boolean; busy?: boolean; action: (value: { kind: "cancel" | "move"; booking: PersonalBooking }) => void;
  searchPartner?: (booking: PersonalBooking, publish: boolean) => Promise<void>; checkIn?: (booking: PersonalBooking) => Promise<void>;
  doorHold?: (booking: HeldBooking, hold: boolean) => Promise<void>;
  extendHeld?: (booking: HeldBooking) => Promise<void>;
  payPal?: { proceed: (booking: PersonalBooking) => Promise<void>; abandon: (booking: PersonalBooking) => Promise<void> };
  reference?: Date; t: Translate;
}) {
  const groups = groupBookings(bookings);
  return <section data-testid={testId} aria-busy={busy || undefined}>
    {title && <h2 className={titleHidden ? "sr-only" : "text-xl font-semibold"}>{title}</h2>}
    {groups.length === 0 ? <p className={titleHidden ? "text-muted" : "text-muted mt-3"}>{empty}</p> : <div className={`grid gap-3 sm:gap-4 ${titleHidden ? "" : "mt-3"}`}>{groups.map((group) =>
      <article key={group.key} className="border-structural rounded-xl border p-3 sm:p-4">
        <ul className="grid gap-3">{group.bookings.map((booking) => <li key={booking.id} id={`booking-${booking.id}`} tabIndex={-1} data-testid={`booking-${booking.id}`} data-status={booking.status} className="focus-ring border-structural grid gap-1 border-b pb-3 last:border-0 last:pb-0">
          <span data-testid="booking-title" className="grid font-semibold">
            <span>{formatBookingPeriod(booking.startsAt, booking.endsAt, locale, timeZone)}</span>
            <span>{booking.courtIds.map((id) => courtNames.get(id) ?? t("myBookings.unknownCourt")).join(", ")}</span>
          </span>
          <span data-testid="booking-card-label" className="text-muted flex items-center gap-2 text-sm">
            <span aria-hidden="true" className="inline-block size-3 shrink-0 rounded-sm border" style={{ backgroundColor: booking.cardColor }} />
            {booking.cardLabel}
            {group.series && <span data-testid="series-marker" className="rounded-full border px-2 font-semibold">{t("myBookings.series")}</span>}
          </span>
          {booking.status === "CANCELLED" && <span>{t(booking.released ? "myBookings.released" : "myBookings.cancelled")}</span>}
          {booking.amount && booking.amount.minor > 0 && <span data-testid="booking-amount">{t("myBookings.amount", { amount: formatMinor(booking.amount.minor, locale, booking.amount.currency) })}</span>}
          {booking.status === "PENDING_PAYMENT" && <PaymentPending booking={booking} reference={reference} t={t} />}
          {booking.partnerSearch === "PUBLISHED" && <span data-testid="partner-search-published">{t("myBookings.partnerSearchPublished")}</span>}
          {booking.checkIn?.checkedIn && <span data-testid="checked-in">{t("myBookings.checkedIn")}</span>}
          {booking.doorHold?.heldSince && <span data-testid="doors-held-open">{t("myBookings.doorsHeldOpen", { time: formatClockTime(formatTime(booking.doorHold.heldSince, timeZone), locale) })}</span>}
          {booking.access && <AccessCodes access={booking.access} reference={reference} locale={locale} timeZone={timeZone} t={t}
            emergency={actionable && booking.status === "CONFIRMED" ? () => api.emergencyCode(booking.id) : undefined} />}
          {booking.checkIn && !booking.checkIn.checkedIn && reference && checkInWithinDay(booking.checkIn, reference)
            && <span data-testid="check-in-from" className="text-muted text-sm">{t("myBookings.checkInFrom", { time: formatClockTime(formatTime(booking.checkIn.opensAt, timeZone), locale) })}</span>}
          {(actionable || (correct && booking.status === "CONFIRMED")) && <div className="flex flex-wrap gap-2 pt-1">
            {actionable && booking.status === "PENDING_PAYMENT" && payPal && <>
              <Button variant="primary" aria-label={bookingActionName("myBookings.continuePayPalAccessible", booking, courtNames, locale, timeZone, t)} data-testid="continue-paypal" data-booking-id={booking.id} className="px-3 py-2" onClick={() => void payPal.proceed(booking)}>{t("myBookings.continuePayPal")}</Button>
              <Button variant="secondary" aria-label={bookingActionName("myBookings.abandonPayPalAccessible", booking, courtNames, locale, timeZone, t)} data-testid="abandon-paypal" data-booking-id={booking.id} className="px-3 py-2" onClick={() => void payPal.abandon(booking)}>{t("myBookings.abandonPayPal")}</Button>
            </>}
            {actionable && booking.status === "CONFIRMED" && <>
              {checkIn && reference && booking.checkIn && !booking.checkIn.checkedIn && checkInOpen(booking.checkIn, reference)
                && <Button variant="primary" aria-label={bookingActionName("myBookings.checkInAccessible", booking, courtNames, locale, timeZone, t)} data-testid="check-in" data-booking-id={booking.id} className="px-3 py-2" onClick={() => void checkIn(booking)}>{t("myBookings.checkIn")}</Button>}
              <DoorHoldActions booking={booking} doorHold={doorHold} extendHeld={extendHeld} courtNames={courtNames} locale={locale} timeZone={timeZone} reference={reference} t={t} />
              <Button variant="destructive" aria-label={bookingActionName("myBookings.cancelAccessible", booking, courtNames, locale, timeZone, t)} data-testid="personal-cancel" data-booking-id={booking.id} className="px-3 py-2" onClick={() => action({ kind: "cancel", booking })}>{t("myBookings.cancel")}</Button>
              {movable && booking.seriesId && <Button variant="secondary" aria-label={bookingActionName("myBookings.moveAccessible", booking, courtNames, locale, timeZone, t)} data-testid="move-booking" data-booking-id={booking.id} className="px-3 py-2" onClick={() => action({ kind: "move", booking })}>{t("myBookings.move")}</Button>}
              {searchPartner && booking.partnerSearch && <Button variant="secondary"
                aria-label={bookingActionName(booking.partnerSearch === "AVAILABLE" ? "myBookings.searchPartnerAccessible" : "myBookings.stopPartnerSearchAccessible", booking, courtNames, locale, timeZone, t)}
                data-testid={booking.partnerSearch === "AVAILABLE" ? "publish-open-place" : "withdraw-open-place"} data-booking-id={booking.id}
                className="px-3 py-2" onClick={() => void searchPartner(booking, booking.partnerSearch === "AVAILABLE")}>
                {t(booking.partnerSearch === "AVAILABLE" ? "myBookings.searchPartner" : "myBookings.stopPartnerSearch")}
              </Button>}
            </>}
            {correct && booking.status === "CONFIRMED" && <Button variant="secondary" aria-label={bookingActionName("myBookings.correctAccessible", booking, courtNames, locale, timeZone, t)} data-testid="correct-booking" data-booking-id={booking.id} className="px-3 py-2" onClick={() => correct(booking)}>{t("myBookings.correct")}</Button>}
          </div>}
        </li>)}</ul>
      </article>)}</div>}
  </section>;
}

// The job releases an overdue hold within a minute, so a deadline already passed reads as expiring rather than negative.
function PaymentPending({ booking, reference, t }: { booking: PersonalBooking; reference?: Date; t: Translate }) {
  const deadline = booking.paymentExpiresAt ? Date.parse(booking.paymentExpiresAt) : Number.NaN;
  const minutes = Number.isNaN(deadline) ? 0 : Math.max(0, Math.ceil((deadline - (reference ?? new Date()).getTime()) / 60_000));
  return <span data-testid="booking-payment-pending" className="font-semibold">
    {minutes > 0 ? t("myBookings.paymentPending", { count: minutes }) : t("myBookings.paymentExpiring")}
  </span>;
}

function AccessCodes({ access, reference, locale, timeZone, t, emergency }: {
  access: AccessGrant; reference?: Date; locale: string; timeZone: string; t: Translate;
  emergency?: () => Promise<EmergencyAccess>;
}) {
  const [emergencyCodes, setEmergencyCodes] = useState<AccessCode[]>();
  const { message: error, report, clear } = useReportedFailure();
  if (reference && reference.getTime() >= Date.parse(access.validUntil)) return null;
  const windowOpen = !reference || reference.getTime() >= Date.parse(access.validFrom);
  const ask = async () => {
    if (!emergency) return;
    try {
      const answer = await emergency();
      clear();
      setEmergencyCodes(answer.codes);
    } catch (failure) {
      report(failure);
    }
  };
  return <div data-testid="access-codes" className="grid gap-1 text-sm">
    <span className="font-semibold">{t("myBookings.access", {
      from: formatClockTime(formatTime(access.validFrom, timeZone), locale),
      until: formatClockTime(formatTime(access.validUntil, timeZone), locale)
    })}</span>
    <ul className="grid gap-1">{access.codes.map((code) => <li key={code.accessPointName} data-testid="access-code">
      {code.accessPointName}: <span className="font-mono text-base font-semibold">{code.code}</span>
    </li>)}</ul>
    {access.codePending && <span data-testid="access-code-pending" className="text-muted">{t("myBookings.accessPending")}</span>}
    {emergencyCodes ? <ul className="grid gap-1">{emergencyCodes.map((code) => <li key={code.accessPointName} data-testid="emergency-code">
      {t("myBookings.emergencyCodeFor", { accessPoint: code.accessPointName })} <span className="font-mono text-base font-semibold">{code.code}</span>
    </li>)}</ul>
      : emergency && access.emergencyCodeKept && windowOpen && <div className="pt-1">
        <Button variant="secondary" data-testid="request-emergency-code" className="px-3 py-2" onClick={() => void ask()}>{t("myBookings.emergencyCode")}</Button>
      </div>}
    {error && <Alert>{error}</Alert>}
  </div>;
}

function checkInWithinDay(checkIn: NonNullable<PersonalBooking["checkIn"]>, reference: Date) {
  const opensIn = Date.parse(checkIn.opensAt) - reference.getTime();
  return opensIn > 0 && opensIn < 24 * 60 * 60 * 1000;
}

function checkInOpen(checkIn: NonNullable<PersonalBooking["checkIn"]>, reference: Date) {
  return Date.parse(checkIn.opensAt) <= reference.getTime() && reference.getTime() < Date.parse(checkIn.closesAt);
}

function doorHoldOpen(doorHold: DoorHold, reference: Date) {
  return Date.parse(doorHold.opensAt) <= reference.getTime() && reference.getTime() < Date.parse(doorHold.closesAt);
}

type HeldBooking = Pick<PersonalBooking, "id" | "cardLabel" | "startsAt" | "endsAt" | "courtIds" | "doorHold">;

function DoorHoldActions({ booking, doorHold, extendHeld, courtNames, locale, timeZone, reference, t }: {
  booking: HeldBooking; doorHold?: (booking: HeldBooking, hold: boolean) => Promise<void>;
  extendHeld?: (booking: HeldBooking) => Promise<void>; courtNames: Map<string, string>; locale: string; timeZone: string;
  reference?: Date; t: Translate;
}) {
  const hold = booking.doorHold;
  if (!hold) return null;
  const extensionEnd = hold.extensionEndsAt ? formatClockTime(formatTime(hold.extensionEndsAt, timeZone), locale) : undefined;
  return <>
    {doorHold && reference && !hold.heldSince && doorHoldOpen(hold, reference)
      && <Button variant="primary" aria-label={bookingActionName("myBookings.holdDoorsOpenAccessible", booking, courtNames, locale, timeZone, t)} data-testid="hold-doors-open" data-booking-id={booking.id} className="px-3 py-2" onClick={() => void doorHold(booking, true)}>{t("myBookings.holdDoorsOpen")}</Button>}
    {doorHold && hold.heldSince && hold.heldByMe
      && <Button variant="secondary" aria-label={bookingActionName("myBookings.endDoorHoldAccessible", booking, courtNames, locale, timeZone, t)} data-testid="end-door-hold" data-booking-id={booking.id} className="px-3 py-2" onClick={() => void doorHold(booking, false)}>{t("myBookings.endDoorHold")}</Button>}
    {extendHeld && hold.heldSince && extensionEnd
      && <Button variant="secondary" aria-label={bookingActionName("myBookings.extendHeldBookingAccessible", booking, courtNames, locale, timeZone, t, { time: extensionEnd })} data-testid="extend-held-booking" data-booking-id={booking.id} className="px-3 py-2" onClick={() => void extendHeld(booking)}>{t("myBookings.extendHeldBooking", { time: extensionEnd })}</Button>}
  </>;
}

function bookingActionName(key: string, booking: Pick<PersonalBooking, "cardLabel" | "startsAt" | "endsAt" | "courtIds">, courtNames: Map<string, string>, locale: string, timeZone: string, t: Translate, extra: Record<string, string> = {}) {
  return t(key, {
    ...extra,
    label: booking.cardLabel,
    period: formatBookingPeriod(booking.startsAt, booking.endsAt, locale, timeZone),
    courts: booking.courtIds.map((id) => courtNames.get(id) ?? t("myBookings.unknownCourt")).join(", ")
  });
}

function groupBookings(bookings: PersonalBooking[]) {
  const groups = new Map<string, PersonalBooking[]>();
  for (const booking of bookings) {
    const key = booking.seriesId ?? booking.id;
    groups.set(key, [...(groups.get(key) ?? []), booking]);
  }
  return [...groups].map(([key, entries]) => ({ key, series: entries[0].seriesId !== null && entries[0].seriesId !== undefined, bookings: entries }));
}
