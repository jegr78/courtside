import { clearRecoveryCodes, currentRecoveryCodes, showRecoveryCodes } from "./security/recoveryCodes";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { createBrowserRouter, createMemoryRouter, RouterProvider, useLocation } from "react-router-dom";
import { useMemo, type ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App, AppRoutes } from "./App";
import { api, ApiError, type SessionStatus } from "./api/client";
import { ClubConfigurationProvider } from "./club/ClubConfigurationProvider";
import { Preferences } from "./components/Preferences";
import i18n from "./i18n";

const anonymous: SessionStatus = {
  authenticated: false,
  roles: [],
  passwordChangeRequired: false
};

// The application runs on a data router, and the navigation guard inside it refuses anything else.
function RoutedShell({ initialEntries = ["/"], children }: { initialEntries?: string[]; children: ReactNode }) {
  const router = useMemo(
    () => createMemoryRouter([{ path: "*", element: children }], { initialEntries }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);
  return <ClubConfigurationProvider><RouterProvider router={router} /></ClubConfigurationProvider>;
}

function CurrentAddress() {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="current-address">{`${pathname}${search}${hash}`}</output>;
}

const signedInMember: SessionStatus = {
  authenticated: true,
  username: "doe.jane",
  displayName: "Jane Doe",
  roles: ["MEMBER"],
  passwordChangeRequired: false
};

function busyDatabase(retryAfterSeconds?: number) {
  return new ApiError(503, { type: "urn:courtside:error:database-lock-unavailable", title: "Busy", status: 503 }, retryAfterSeconds);
}

function stubCachedMemberBookings() {
  const generation = "generation-1";
  const request = new Request("http://localhost/api/my/bookings?limit=50");
  const cached = () => Promise.resolve(new Response(JSON.stringify({ refreshedAt: new Date().toISOString(), clubName: "Example Tennis Club" }), {
    headers: { "content-type": "application/json", "x-courtside-cache-generation": generation }
  }));
  vi.stubGlobal("caches", {
    delete: vi.fn().mockResolvedValue(true),
    open: vi.fn().mockImplementation((name: string) => Promise.resolve(name === "courtside-personal-bookings"
      ? { keys: () => Promise.resolve([request]), match: cached, delete: () => Promise.resolve(true), put: () => Promise.resolve() }
      : { match: vi.fn().mockResolvedValue({ text: () => Promise.resolve(generation) }), keys: () => Promise.resolve([]), delete: () => Promise.resolve(true), put: () => Promise.resolve() }))
  });
}

function holdMemberPages() {
  const pending = () => new Promise<never>(() => undefined);
  vi.spyOn(api, "personalBookings").mockImplementation(pending);
  vi.spyOn(api, "participations").mockImplementation(pending);
  vi.spyOn(api, "courts").mockImplementation(pending);
  vi.spyOn(api, "bookingGrid").mockImplementation(pending);
  vi.spyOn(api, "bookingEligibility").mockImplementation(pending);
  vi.spyOn(api, "waitlistEntries").mockImplementation(pending);
  vi.spyOn(api, "ownNotifications").mockImplementation(pending);
}

// The administration arrives as its own chunk, so it is compiled once here rather than inside a test's wait.
beforeAll(() => import("./views/AdminRoutes"));

describe("AppRoutes", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("de");
  });

  it("given an anonymous visitor, when opening the landing page, then the public court plan and sign-in action are shown", async () => {
    // given
    vi.spyOn(api, "bookingGrid").mockResolvedValue({
      timeZone: "Europe/Berlin",
      slotMinutes: 30,
      openingWeeks: [], openingPeriods: [], courtClosures: [],
      openingHours: []
    });
    vi.spyOn(api, "courts").mockResolvedValue([]);

    // when
    render(
      <RoutedShell initialEntries={["/"]}>
        <AppRoutes session={anonymous} refreshSession={() => Promise.resolve()} />
      </RoutedShell>
    );

    // then
    const plan = await screen.findByTestId("court-plan-view");
    expect(screen.getByTestId("sign-in-link")).toHaveAttribute("href", "/login");
    expect(within(plan).getAllByRole("heading", { level: 1 }).map((heading) => heading.textContent),
      "the plan heading is the page's only h1 and repeats neither the club nor the page name")
      .toEqual(["Platzbelegung"]);
    expect(screen.queryByTestId("public-club-name")).not.toBeInTheDocument();
    expect(screen.getByTestId("guest-guidance")).toHaveTextContent("öffentliche Belegung");
    expect(screen.getAllByRole("link").filter((link) => link.getAttribute("href") === "/login"),
      "sign-in is offered once, in the navigation bar").toEqual([screen.getByTestId("sign-in-link")]);
  });

  it("given a member, when opening the landing page, then guest guidance stays out of the member workflow", async () => {
    // given
    vi.spyOn(api, "bookingGrid").mockResolvedValue({
      timeZone: "Europe/Berlin",
      slotMinutes: 30,
      openingWeeks: [], openingPeriods: [], courtClosures: [],
      openingHours: []
    });
    vi.spyOn(api, "courts").mockResolvedValue([]);

    // when
    render(
      <RoutedShell initialEntries={["/"]}>
        <AppRoutes session={{ ...anonymous, authenticated: true }} refreshSession={() => Promise.resolve()}
          />
      </RoutedShell>
    );

    // then
    const plan = await screen.findByTestId("court-plan-view");
    expect(within(plan).getAllByRole("heading", { level: 1 }).map((heading) => heading.textContent),
      "a member reads the plan heading once, not a second page title above it")
      .toEqual(["Platzbelegung"]);
    expect(screen.queryByTestId("guest-guidance")).not.toBeInTheDocument();
  });

  it("given an anonymous visitor, when opening personal bookings, then sign in is required", () => {
    // when
    render(
      <RoutedShell initialEntries={["/my-bookings"]}>
        <AppRoutes session={anonymous} refreshSession={() => Promise.resolve()} />
      </RoutedShell>
    );

    // then
    expect(screen.getByTestId("login-view")).toBeInTheDocument();
  });

  it("given an anonymous visitor, when opening a booking link, then sign-in keeps the booking's address", () => {
    // when
    render(
      <RoutedShell initialEntries={["/my-bookings#booking-42"]}>
        <AppRoutes session={anonymous} refreshSession={() => Promise.resolve()} />
        <CurrentAddress />
      </RoutedShell>
    );

    // then
    expect(screen.getByTestId("login-view")).toBeInTheDocument();
    expect(screen.getByTestId("current-address"), "the booking's path and fragment wait in the sign-in address").toHaveTextContent("/login?returnTo=%2Fmy-bookings%23booking-42");
  });

  it("given a sign-in that carries a booking's address, when the member is signed in, then that booking's address is shown", async () => {
    // given
    holdMemberPages();

    // when
    render(
      <RoutedShell initialEntries={["/login?returnTo=%2Fmy-bookings%23booking-42"]}>
        <AppRoutes session={signedInMember} refreshSession={() => Promise.resolve()} />
        <CurrentAddress />
      </RoutedShell>
    );

    // then
    expect(await screen.findByTestId("my-bookings-page")).toBeInTheDocument();
    expect(screen.getByTestId("current-address"), "sign-in follows the carried target").toHaveTextContent(/^\/my-bookings#booking-42$/);
  });

  it("given a sign-in whose target could leave this origin, when the member is signed in, then the start page is shown", () => {
    for (const target of ["%2F%2Fattacker.example", "%2F%5Cattacker.example", "https%3A%2F%2Fattacker.example",
      "%2F%09%2Fattacker.example", "%2F%0A%2Fattacker.example"]) {
      // when
      const { unmount } = render(
        <RoutedShell initialEntries={[`/login?returnTo=${target}`]}>
          <AppRoutes session={signedInMember} refreshSession={() => Promise.resolve()} />
          <CurrentAddress />
        </RoutedShell>
      );

      // then
      expect(screen.getByTestId("current-address"), `${target} must not decide where sign-in leads`)
        .toHaveTextContent(/^\/$/);
      unmount();
    }
  });

  it("given an administrator who just replaced the password, when a link was opened, then the link wins over administration", async () => {
    // given
    holdMemberPages();

    // when
    render(
      <RoutedShell initialEntries={["/login?returnTo=%2Fmy-bookings"]}>
        <AppRoutes session={{ ...signedInMember, roles: ["ADMIN"] }} passwordChanged refreshSession={() => Promise.resolve()} />
        <CurrentAddress />
      </RoutedShell>
    );

    // then
    expect(await screen.findByTestId("my-bookings-page")).toBeInTheDocument();
    expect(screen.getByTestId("current-address"), "an opened link outranks administration as the landing page").toHaveTextContent(/^\/my-bookings$/);
  });

  it("given a sign-in that carries an address, when the password has to be replaced first, then the address travels to that form", () => {
    // when
    render(
      <RoutedShell initialEntries={["/login?returnTo=%2Fmy-bookings%23booking-42"]}>
        <AppRoutes session={{ ...signedInMember, passwordChangeRequired: true }} refreshSession={() => Promise.resolve()} />
        <CurrentAddress />
      </RoutedShell>
    );

    // then
    expect(screen.getByTestId("initial-password-view")).toBeInTheDocument();
    expect(screen.getByTestId("current-address"), "the target travels from sign-in to the password form")
      .toHaveTextContent(/^\/initial-password\?returnTo=%2Fmy-bookings%23booking-42$/);
  });

  it("given an anonymous visitor, when opening an administrative page, then sign-in keeps its address", () => {
    // when
    render(
      <RoutedShell initialEntries={["/admin/roster?q=doe"]}>
        <AppRoutes session={anonymous} refreshSession={() => Promise.resolve()} />
        <CurrentAddress />
      </RoutedShell>
    );

    // then
    expect(screen.getByTestId("login-view"), "administration asks who is there instead of sending them home").toBeInTheDocument();
    expect(screen.getByTestId("current-address"), "the administrative address waits in the sign-in address").toHaveTextContent(/^\/login\?returnTo=%2Fadmin%2Froster%3Fq%3Ddoe$/);
  });

  it("given a member without administrative roles, when opening an administrative page, then the start page is shown", () => {
    // when
    render(
      <RoutedShell initialEntries={["/admin/roster"]}>
        <AppRoutes session={signedInMember} refreshSession={() => Promise.resolve()} />
        <CurrentAddress />
      </RoutedShell>
    );

    // then
    expect(screen.getByTestId("current-address"), "a signed-in member without the role is not asked to sign in again")
      .toHaveTextContent(/^\/$/);
  });

  it("given a one-time password session, when a link to another page is opened, then the password form keeps that page as the target", () => {
    // when
    render(
      <RoutedShell initialEntries={["/my-messages"]}>
        <AppRoutes session={{ ...signedInMember, passwordChangeRequired: true }} refreshSession={() => Promise.resolve()} />
        <CurrentAddress />
      </RoutedShell>
    );

    // then
    expect(screen.getByTestId("initial-password-view")).toBeInTheDocument();
    expect(screen.getByTestId("current-address"), "the opened page waits behind the password form")
      .toHaveTextContent(/^\/initial-password\?returnTo=%2Fmy-messages$/);
  });

  it("given a member ends this browser session, when account security completes, then it signs out without reporting a password change", async () => {
    // given
    vi.spyOn(api, "accountSessions").mockResolvedValue([{
      handle: "A234567890123456789012",
      createdAt: "2026-09-07T10:00:00Z",
      lastActivityAt: "2026-09-07T11:00:00Z",
      current: true,
      browserFamily: "FIREFOX"
    }]);
    vi.spyOn(api, "endAccountSession").mockResolvedValue(undefined);
    const passwordChanged = vi.fn();
    const signedOut = vi.fn();
    render(<RoutedShell initialEntries={["/account/security"]}><AppRoutes session={{
      authenticated: true,
      username: "doe.jane",
      displayName: "Jane Doe",
      roles: ["MEMBER"],
      passwordChangeRequired: false
    }} refreshSession={() => Promise.resolve()} initialPasswordChanged={passwordChanged}
    signedOut={signedOut} /></RoutedShell>);

    // when
    await userEvent.click(await screen.findByTestId("end-current-session"));

    // then
    await waitFor(() => expect(signedOut).toHaveBeenCalledOnce());
    expect(passwordChanged).not.toHaveBeenCalled();
  });

  it("given an anonymous visitor, when opening the court alias, then the public plan remains directly addressable", async () => {
    // given
    vi.spyOn(api, "bookingGrid").mockResolvedValue({
      timeZone: "Europe/Berlin",
      slotMinutes: 30,
      openingWeeks: [], openingPeriods: [], courtClosures: [],
      openingHours: []
    });
    vi.spyOn(api, "courts").mockResolvedValue([]);

    // when
    render(
      <RoutedShell initialEntries={["/courts"]}>
        <AppRoutes session={anonymous} refreshSession={() => Promise.resolve()} />
      </RoutedShell>
    );

    // then
    expect(await screen.findByTestId("court-plan-view")).toBeInTheDocument();
    expect(screen.getByTestId("court-plan-link")).toHaveAttribute("aria-current", "page");
  });

  it("given a member session, when opening sign in, then it anchors the app shell at the top", () => {
    render(
      <RoutedShell initialEntries={["/login"]}>
        <AppRoutes
          session={{
            authenticated: true,
            username: "doe.jane",
            displayName: "Jane Doe",
            roles: ["MEMBER"],
            passwordChangeRequired: false
          }}
          refreshSession={() => Promise.resolve()}
        />
      </RoutedShell>
    );

    expect(screen.getByTestId("court-plan-view")).toHaveClass("self-start");
    expect(screen.getByTestId("court-plan-link")).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("my-bookings-link")).toHaveAttribute("href", "/my-bookings");
  });

  it("given an initial password session, when opening the app, then it requires a new password", () => {
    render(
      <RoutedShell initialEntries={["/"]}>
        <AppRoutes
          session={{
            authenticated: true,
            username: "admin",
            displayName: "Ada Admin",
            roles: ["ADMIN"],
            passwordChangeRequired: true
          }}
          refreshSession={() => Promise.resolve()}
        />
      </RoutedShell>
    );

    expect(screen.getByTestId("initial-password-view")).toBeInTheDocument();
  });

  // The control sits in the account menu and the shell reacts to the session it leaves behind, so
  // the two are rendered together the way the application arranges them.
  it("given a member session, when sign out succeeds, then the public plan offers sign in without another session request", async () => {
    // given
    vi.spyOn(api, "logout").mockResolvedValue();
    const member: SessionStatus = {
      authenticated: true,
      username: "doe.jane",
      displayName: "Jane Doe",
      roles: ["MEMBER"],
      passwordChangeRequired: false
    };
    function Harness() {
      const [session, setSession] = useState(member);
      return <>
        <Preferences authenticated={session.authenticated} signedOut={() => setSession(anonymous)} />
        <AppRoutes
          session={session}
          refreshSession={() => Promise.reject(new Error("must not be called"))}
        />
      </>;
    }
    render(<RoutedShell><Harness /></RoutedShell>);
    await userEvent.click(screen.getByTestId("preferences-menu"));

    // when
    await userEvent.click(screen.getByTestId("logout"));

    // then
    expect(await screen.findByTestId("sign-in-link")).toHaveAttribute("href", "/login");
  });

  it.each([
    ["/admin/configuration", "admin-configuration-view"],
    ["/admin/deadlines", "admin-deadlines-view"],
    ["/admin/rule-sets", "admin-rule-sets-view"]
  ])("given an admin session, when opening %s, then the protected admin view is available", async (address, view) => {
    // given
    vi.spyOn(api, "adminConfig").mockReturnValue(new Promise<never>(() => undefined));
    vi.spyOn(api, "ruleSets").mockReturnValue(new Promise<never>(() => undefined));
    vi.spyOn(api, "ruleTypes").mockReturnValue(new Promise<never>(() => undefined));
    vi.spyOn(api, "membershipTypes").mockReturnValue(new Promise<never>(() => undefined));

    // when
    render(<RoutedShell initialEntries={[address]}><AppRoutes session={{
      authenticated: true,
      username: "admin",
      displayName: "Example Administrator",
      roles: ["ADMIN"],
      passwordChangeRequired: false
    }} refreshSession={() => Promise.resolve()} /></RoutedShell>);

    // then
    expect(await screen.findByTestId(view)).toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  // The two audiences do not share a layout: inside administration the surface carries its own
  // navigation, and the member bar would offer a second, competing way back to the court plan.
  it("given an admin session, when opening an administrative page, then the member bar gives way to it", async () => {
    // given
    vi.spyOn(api, "adminConfig").mockReturnValue(new Promise<never>(() => undefined));
    vi.spyOn(api, "ruleSets").mockReturnValue(new Promise<never>(() => undefined));
    vi.spyOn(api, "ruleTypes").mockReturnValue(new Promise<never>(() => undefined));
    vi.spyOn(api, "membershipTypes").mockReturnValue(new Promise<never>(() => undefined));

    // when
    render(<RoutedShell initialEntries={["/admin/configuration"]}><AppRoutes session={{
      authenticated: true,
      username: "admin",
      displayName: "Example Administrator",
      roles: ["ADMIN"],
      passwordChangeRequired: false
    }} refreshSession={() => Promise.resolve()} /></RoutedShell>);

    // then
    expect(await screen.findByTestId("admin-navigation")).toBeInTheDocument();
    expect(screen.queryByTestId("primary-navigation")).not.toBeInTheDocument();
    expect(screen.getByTestId("court-plan-link")).toHaveAttribute("href", "/");
  });

  // One guard on /admin stands for every destination below it, however deep — the facility routes
  // sit a level further down than the rest, and a guard that only reached its children would let
  // them through.
  it.each([
    ["/admin/setup", "admin-setup-view"],
    ["/admin/configuration", "admin-configuration-view"],
    ["/admin/facility/opening-hours", "admin-opening-hours-view"],
    ["/admin/credit", "admin-credit-view"],
    ["/admin/paypal", "admin-paypal-view"]
  ])("given a member session, when opening %s, then it is not served", (address, view) => {
    // when
    render(<RoutedShell initialEntries={[address]}><AppRoutes session={{
      authenticated: true,
      username: "doe.jane",
      displayName: "Jane Doe",
      roles: ["MEMBER"],
      passwordChangeRequired: false
    }} refreshSession={() => Promise.resolve()} /></RoutedShell>);

    // then
    expect(screen.queryByTestId("admin-navigation")).not.toBeInTheDocument();
    expect(screen.queryByTestId(view)).not.toBeInTheDocument();
    expect(screen.getByTestId("court-plan-view")).toBeInTheDocument();
  });

  it("given a trainer, when club appointments open, then the workspace is available without other administration pages", async () => {
    // given
    vi.spyOn(api, "managedAppointments").mockResolvedValue({ items: [], series: [] });
    vi.spyOn(api, "courts").mockResolvedValue([]);
    vi.spyOn(api, "bookingCards").mockResolvedValue([]);
    vi.spyOn(api, "bookingGrid").mockResolvedValue({ timeZone: "Europe/Berlin", slotMinutes: 30, openingWeeks: [], openingPeriods: [], courtClosures: [], openingHours: [] });
    vi.spyOn(api, "bookingEligibility").mockResolvedValue({ violations: [] });

    // when
    render(<RoutedShell initialEntries={["/admin/appointments"]}><AppRoutes session={{
      authenticated: true, username: "coach", displayName: "Casey Coach",
      roles: ["MEMBER", "TRAINER"], passwordChangeRequired: false, managesAppointments: true, createsSeries: true
    }} refreshSession={() => Promise.resolve()} /></RoutedShell>);

    // then
    expect(await screen.findByTestId("managed-appointments-page")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-overview-link")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-configuration-link")).not.toBeInTheDocument();
  });

  it("given a treasurer no active card lets book or manage, when opening club appointments, then the guest fees are served instead", async () => {
    // given
    vi.spyOn(api, "guestFees").mockResolvedValue({ from: "2026-01-01", to: "2026-12-31", sources: [], members: [], unassignedGuestPlaces: 0 });

    // when
    render(<RoutedShell initialEntries={["/admin/appointments"]}><AppRoutes session={{
      authenticated: true, username: "roe.john", displayName: "John Roe",
      roles: ["MEMBER", "TREASURER"], passwordChangeRequired: false, managesAppointments: false, createsSeries: false
    }} refreshSession={() => Promise.resolve()} /></RoutedShell>);

    // then
    expect(await screen.findByTestId("admin-guest-fees-view")).toBeInTheDocument();
    expect(screen.queryByTestId("managed-appointments-page")).not.toBeInTheDocument();
  });

  it("given a groundskeeper, when opening the administration, then the door codes are served and the access points are not", async () => {
    // given
    vi.spyOn(api, "groundsDoorCodes").mockResolvedValue([]);

    // when
    render(<RoutedShell initialEntries={["/admin/facility/access-points"]}><AppRoutes session={{
      authenticated: true, username: "roe.john", displayName: "John Roe",
      roles: ["MEMBER", "GROUNDSKEEPER"], passwordChangeRequired: false, managesAppointments: false, createsSeries: false
    }} refreshSession={() => Promise.resolve()} /></RoutedShell>);

    // then
    expect(await screen.findByTestId("admin-door-codes-view")).toBeInTheDocument();
    expect(screen.getByTestId("admin-door-codes-link")).toHaveAttribute("aria-current", "page");
  });

  it("given a treasurer, when opening the credit accounts, then they are served", async () => {
    // given
    vi.spyOn(api, "creditHolders").mockResolvedValue([]);

    // when
    render(<RoutedShell initialEntries={["/admin/credit"]}><AppRoutes session={{
      authenticated: true, username: "roe.john", displayName: "John Roe",
      roles: ["MEMBER", "TREASURER"], passwordChangeRequired: false, managesAppointments: false, createsSeries: false
    }} refreshSession={() => Promise.resolve()} /></RoutedShell>);

    // then
    expect(await screen.findByTestId("admin-credit-view")).toBeInTheDocument();
    expect(screen.getByTestId("admin-credit-link")).toHaveAttribute("aria-current", "page");
  });

  it("given a treasurer, when opening the PayPal settings, then they are served", async () => {
    // given
    vi.spyOn(api, "payPalSettings").mockResolvedValue({ clientId: null, environment: "SANDBOX", enabled: false, secretStoredAt: null });

    // when
    render(<RoutedShell initialEntries={["/admin/paypal"]}><AppRoutes session={{
      authenticated: true, username: "roe.john", displayName: "John Roe",
      roles: ["MEMBER", "TREASURER"], passwordChangeRequired: false, managesAppointments: false, createsSeries: false
    }} refreshSession={() => Promise.resolve()} /></RoutedShell>);

    // then
    expect(await screen.findByTestId("admin-paypal-view")).toBeInTheDocument();
    expect(screen.getByTestId("admin-paypal-link")).toHaveAttribute("aria-current", "page");
  });

  it("given a treasurer a card names as managing role, when opening club appointments, then the list is served without the series form", async () => {
    // given
    vi.spyOn(api, "managedAppointments").mockResolvedValue({ items: [], series: [] });
    vi.spyOn(api, "courts").mockResolvedValue([]);
    vi.spyOn(api, "bookingCards").mockResolvedValue([]);
    vi.spyOn(api, "bookingGrid").mockResolvedValue({ timeZone: "Europe/Berlin", slotMinutes: 30, openingWeeks: [], openingPeriods: [], courtClosures: [], openingHours: [] });
    vi.spyOn(api, "bookingEligibility").mockResolvedValue({ violations: [] });

    // when
    render(<RoutedShell initialEntries={["/admin/appointments"]}><AppRoutes session={{
      authenticated: true, username: "roe.john", displayName: "John Roe",
      roles: ["MEMBER", "TREASURER"], passwordChangeRequired: false, managesAppointments: true, createsSeries: false
    }} refreshSession={() => Promise.resolve()} /></RoutedShell>);

    // then
    expect(await screen.findByTestId("managed-court-filter")).toBeInTheDocument();
    expect(screen.queryByTestId("new-series")).not.toBeInTheDocument();
  });

  it("given an admin session, when opening the court plan, then the member bar carries administration", () => {
    // when
    render(<RoutedShell initialEntries={["/"]}><AppRoutes session={{
      authenticated: true,
      username: "admin",
      displayName: "Example Administrator",
      roles: ["ADMIN"],
      passwordChangeRequired: false
    }} refreshSession={() => Promise.resolve()} /></RoutedShell>);

    // then
    expect(screen.getByTestId("primary-navigation")).toBeInTheDocument();
    expect(screen.getByTestId("administration-link")).toHaveAttribute("href", "/admin");
  });

  it.each([
    ["/login", "admin-overview-view"],
    ["/admin", "admin-overview-view"],
    ["/admin/setup", "admin-setup-view"]
  ])("given an administrator of an unfinished instance, when opening %s, then setup is the next step", async (address, view) => {
    // given
    vi.spyOn(api, "adminConfig").mockResolvedValue({
      clubName: "Example Tennis Club", primaryColor: "#b85c38", accentColor: "#d7e24b",
      logoUrl: null, imprintUrl: null, privacyUrl: null, defaultLocale: "en", supportedLocales: ["de", "en"],
      slotMinutes: 30, timeZone: "Europe/Berlin", newAccountCredentialHours: 168,
      passwordResetCredentialHours: 24, passwordResetTokenMinutes: 60, bookingReminderHours: 24, waitlistOfferMinutes: 15, readNotificationDays: 90, accessLeadMinutes: 15, accessLagMinutes: 15, accessCodeLength: 6, logoUploaded: false, externalBookings: false,
      logoFallbackUrl: null, noMembershipTypeRuleSetId: null, currency: "EUR", currencyFractionDigits: 2
    });
    vi.spyOn(api, "adminCourts").mockResolvedValue([]);
    vi.spyOn(api, "adminOpeningHours").mockResolvedValue([]);
    vi.spyOn(api, "membershipTypes").mockResolvedValue([]);
    vi.spyOn(api, "roster").mockResolvedValue({ entries: [], nextCursor: null, matching: 0 });
    vi.spyOn(api, "importSources").mockResolvedValue([]);
    vi.spyOn(api, "allocations").mockReturnValue(new Promise<never>(() => undefined));
    vi.spyOn(api, "courts").mockReturnValue(new Promise<never>(() => undefined));
    vi.spyOn(api, "messages").mockReturnValue(new Promise<never>(() => undefined));
    vi.spyOn(api, "audit").mockReturnValue(new Promise<never>(() => undefined));

    // when
    render(<RoutedShell initialEntries={[address]}><AppRoutes session={{
      authenticated: true,
      username: "admin",
      displayName: "Example Administrator",
      roles: ["ADMIN"],
      passwordChangeRequired: false
    }} refreshSession={() => Promise.resolve()} passwordChanged={address === "/login"} /></RoutedShell>);

    // then
    expect(await screen.findByTestId(view)).toBeInTheDocument();
    expect(await screen.findByTestId("setup-progress"), "an unfinished setup is on screen, not folded away").toBeVisible();
    expect(screen.getByTestId("setup-progress")).toHaveTextContent("1 von 4");
  });

  // The four subjects of the facility are pages of their own, so a link can point at one of them.
  it.each([
    ["/admin/facility", "admin-courts-view"],
    ["/admin/facility/courts", "admin-courts-view"],
    ["/admin/facility/opening-hours", "admin-opening-hours-view"],
    ["/admin/facility/booking-cards", "admin-booking-cards-view"],
    ["/admin/facility/slot-fillers", "admin-slot-fillers-view"]
  ])("given an admin session, when opening %s, then %s is the page", async (address, view) => {
    // given
    vi.spyOn(api, "adminCourts").mockReturnValue(new Promise<never>(() => undefined));
    vi.spyOn(api, "adminOpeningSchedule").mockReturnValue(new Promise<never>(() => undefined));
    vi.spyOn(api, "adminBookingCards").mockReturnValue(new Promise<never>(() => undefined));
    vi.spyOn(api, "adminParticipantCards").mockReturnValue(new Promise<never>(() => undefined));
    vi.spyOn(api, "config").mockReturnValue(new Promise<never>(() => undefined));

    // when
    render(<RoutedShell initialEntries={[address]}><AppRoutes session={{
      authenticated: true,
      username: "admin",
      displayName: "Example Administrator",
      roles: ["ADMIN"],
      passwordChangeRequired: false
    }} refreshSession={() => Promise.resolve()} /></RoutedShell>);

    // then
    expect(await screen.findByTestId(view)).toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  // The club's configuration belongs to the shell, not to each page: walking the facility must not
  // make the instance answer the same question once per page.
  it("given an admin on the courts, when the opening hours are opened, then the club is not asked for a second time", async () => {
    // given
    const asked = vi.spyOn(api, "config").mockResolvedValue({
      clubName: "Example Tennis Club", primaryColor: "#b85c38", accentColor: "#d7e24b",
      defaultLocale: "en", supportedLocales: ["de", "en"], slotMinutes: 30, timeZone: "Pacific/Auckland", currency: "EUR", currencyFractionDigits: 2
    });
    vi.spyOn(api, "adminCourts").mockResolvedValue([{ id: "court-1", number: 1, name: "Centre Court", active: true }]);
    vi.spyOn(api, "adminOpeningSchedule").mockResolvedValue([{ id: "week-1", effectiveFrom: null, days: [{ dayOfWeek: "MONDAY", opensAt: "08:00:00", closesAt: "22:00:00" }] }]);
    render(<RoutedShell initialEntries={["/admin/facility/courts"]}><AppRoutes session={{
      authenticated: true,
      username: "admin",
      displayName: "Example Administrator",
      roles: ["ADMIN"],
      passwordChangeRequired: false
    }} refreshSession={() => Promise.resolve()} /></RoutedShell>);
    await screen.findByTestId("court-row-court-1");

    // when
    await userEvent.click(screen.getByTestId("admin-opening-hours-link"));

    // then
    expect(await screen.findByTestId("hours-open-MONDAY")).toBeInTheDocument();
    expect(asked).toHaveBeenCalledTimes(1);
  });
});

describe("App build identity", () => {
  const club = {
    clubName: "Example Tennis Club", primaryColor: "#b85c38", accentColor: "#d7e24b",
    defaultLocale: "en", supportedLocales: ["de", "en"], slotMinutes: 30, timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
  };

  afterEach(() => { vi.useRealTimers(); clearRecoveryCodes(); vi.unstubAllGlobals(); });

  it("given a sign-in session refresh finishes after cancellation, when its late authority arrives, then never publish the cancelled session", async () => {
    // given
    let resolveSession!: (value: SessionStatus) => void;
    const pending = new Promise<SessionStatus>((resolve) => { resolveSession = resolve; });
    const session = vi.spyOn(api, "session").mockResolvedValueOnce(anonymous).mockReturnValue(pending);
    const login = vi.spyOn(api, "login").mockResolvedValue(undefined);
    vi.spyOn(api, "config").mockResolvedValue(club);
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "courts").mockResolvedValue([]);
    vi.spyOn(api, "bookingGrid").mockResolvedValue({ timeZone: "Europe/Berlin", slotMinutes: 30, openingWeeks: [], openingPeriods: [], courtClosures: [], openingHours: [] });
    vi.spyOn(api, "bookingEligibility").mockResolvedValue({ violations: [] });
    render(<RoutedShell initialEntries={["/login"]}><App /></RoutedShell>);
    await screen.findByTestId("login-view");
    await userEvent.type(screen.getByTestId("username"), "doe.jane");
    await userEvent.type(screen.getByTestId("password"), "secret");
    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId("login-submit"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(session).toHaveBeenCalledTimes(2);
    // when
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    await act(async () => {
      resolveSession({ authenticated: true, roles: ["MEMBER"], passwordChangeRequired: false });
      await pending;
    });
    // then
    expect(session.mock.calls[1][0]?.aborted).toBe(true);
    expect(screen.getByTestId("login-view")).toBeInTheDocument();
    expect(screen.queryByTestId("logout")).not.toBeInTheDocument();
    expect(screen.getByTestId("login-submit")).toBeEnabled();
    expect(login).toHaveBeenCalledOnce();
  });
  const adminClub = {
    ...club, newAccountCredentialHours: 168, passwordResetCredentialHours: 24, passwordResetTokenMinutes: 60,
    bookingReminderHours: 24, waitlistOfferMinutes: 15, readNotificationDays: 90, accessLeadMinutes: 15, accessLagMinutes: 15, accessCodeLength: 6, logoUploaded: false, externalBookings: false, currency: "EUR", currencyFractionDigits: 2
  };

  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await i18n.changeLanguage("en");
  });

  it("given the session check is refused while the database is busy, when the app opens, then the refusal is named and the check repeats", async () => {
    // given
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const session = vi.spyOn(api, "session").mockRejectedValueOnce(busyDatabase(1)).mockResolvedValue(signedInMember);
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    holdMemberPages();

    // when
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(0));

    // then
    expect(warn).toHaveBeenCalledWith("Session refresh failed: status 503 urn:courtside:error:database-lock-unavailable");
    expect(screen.getByTestId("session-slow-status"), "a busy server is reported as busy, not as offline").toBeVisible();
    expect(screen.queryByTestId("offline-status")).not.toBeInTheDocument();
    expect(screen.queryByTestId("login-view"), "a refusal the server calls passing does not sign anybody out").not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(session, "the check repeats after the wait the server named").toHaveBeenCalledTimes(2);
    expect(screen.getAllByTestId("my-bookings-link")[0], "the repeated check's session is the one shown").toBeInTheDocument();
    expect(screen.queryByTestId("session-slow-status")).not.toBeInTheDocument();
  });

  it("given the session check keeps being refused, when the repeats run, then they slow down and the member stays signed in", async () => {
    // given
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const session = vi.spyOn(api, "session").mockRejectedValue(new ApiError(502));
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);

    // when
    await act(() => vi.advanceTimersByTimeAsync(2_000 + 4_000 + 8_000 + 30_000));

    // then
    expect(session, "two, four, eight and thirty seconds apart").toHaveBeenCalledTimes(5);
    expect(screen.getByTestId("session-slow-status")).toBeVisible();
    expect(screen.queryByTestId("login-view")).not.toBeInTheDocument();
  });

  it("given the session check is refused as unauthenticated, when the app opens, then it is not repeated", async () => {
    // given
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const session = vi.spyOn(api, "session").mockImplementation(async () => {
      await Promise.resolve();
      window.dispatchEvent(new Event("courtside:unauthenticated"));
      throw new ApiError(401);
    });
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));

    // when
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);

    // then
    expect(await screen.findByTestId("login-view"), "an unauthenticated answer still ends at sign-in").toBeVisible();
    expect(session).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("session-slow-status")).not.toBeInTheDocument();
    expect(screen.queryByTestId("offline-status"), "an ended session is not an unreachable server").not.toBeInTheDocument();
  });

  it("given the network fails, when the app opens, then it goes offline without repeating the check", async () => {
    // given
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const session = vi.spyOn(api, "session").mockRejectedValue(new TypeError("Failed to fetch"));
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));

    // when
    render(<RoutedShell initialEntries={["/"]}><App /></RoutedShell>);

    // then
    expect(await screen.findByTestId("offline-status")).toBeVisible();
    expect(session).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("session-slow-status")).not.toBeInTheDocument();
  });

  it("given an offline launch, when the network returns while the build identity is refused, then the session check does not wait for it", async () => {
    // given
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const session = vi.spyOn(api, "session").mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue(signedInMember);
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new TypeError("Failed to fetch"));
    holdMemberPages();
    render(<RoutedShell initialEntries={["/"]}><App /></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByTestId("offline-status")).toBeVisible();
    vi.spyOn(api, "source").mockRejectedValue(busyDatabase(1));

    // when
    await act(async () => { window.dispatchEvent(new Event("online")); await vi.advanceTimersByTimeAsync(0); });

    // then
    expect(session, "the session is asked at once, not after the identity's repeats").toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("offline-status")).not.toBeInTheDocument();
  });

  it("given an offline launch, when the network returns while the session is briefly refused, then the refusal is repeated", async () => {
    // given
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(api, "session").mockRejectedValueOnce(new TypeError("Failed to fetch")).mockRejectedValueOnce(busyDatabase(1))
      .mockResolvedValue(signedInMember);
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new TypeError("Failed to fetch"));
    holdMemberPages();
    render(<RoutedShell initialEntries={["/"]}><App /></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(0));

    // when
    await act(async () => { window.dispatchEvent(new Event("online")); await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByTestId("offline-status")).toBeVisible();
    await act(() => vi.advanceTimersByTimeAsync(1_000));

    // then
    expect(screen.queryByTestId("offline-status")).not.toBeInTheDocument();
  });

  it("given a repeat is pending, when the session ends in another tab, then the repeat does not publish a session", async () => {
    // given
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const session = vi.spyOn(api, "session").mockRejectedValueOnce(busyDatabase(1)).mockResolvedValue(signedInMember);
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(0));

    // when
    act(() => { window.dispatchEvent(new Event("courtside:unauthenticated")); });
    await act(() => vi.advanceTimersByTimeAsync(60_000));

    // then
    expect(session, "a repeat for a session that ended would bring its authority back").toHaveBeenCalledOnce();
    expect(screen.getByTestId("login-view")).toBeVisible();
  });

  it("given the deadline showed a member's cached bookings, when the check is refused and then answers, then the live session replaces them", async () => {
    // given
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    stubCachedMemberBookings();
    let fail!: (reason: unknown) => void;
    const session = vi.spyOn(api, "session")
      .mockReturnValueOnce(new Promise<SessionStatus>((_, reject) => { fail = reject; }))
      .mockResolvedValue(signedInMember);
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    holdMemberPages();
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.getByTestId("offline-status"), "past the deadline the member reads the cached bookings").toBeVisible();

    // when
    await act(async () => { fail(busyDatabase(1)); await vi.advanceTimersByTimeAsync(0); });
    await act(() => vi.advanceTimersByTimeAsync(1_000));

    // then
    expect(session, "a refusal after the fallback is repeated, not swallowed").toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("offline-status"), "the live answer replaces the cached fallback").not.toBeInTheDocument();
    expect(screen.getAllByTestId("my-bookings-link")[0]).toBeInTheDocument();
  });

  it("given the deadline showed the slow notice, when the check is then refused, then it repeats until it answers", async () => {
    // given
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let fail!: (reason: unknown) => void;
    const session = vi.spyOn(api, "session")
      .mockReturnValueOnce(new Promise<SessionStatus>((_, reject) => { fail = reject; }))
      .mockResolvedValue(signedInMember);
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    holdMemberPages();
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(5_000));

    // when
    await act(async () => { fail(busyDatabase(1)); await vi.advanceTimersByTimeAsync(0); });
    await act(() => vi.advanceTimersByTimeAsync(1_000));

    // then
    expect(session).toHaveBeenCalledTimes(2);
    expect(screen.getAllByTestId("my-bookings-link")[0]).toBeInTheDocument();
    expect(screen.queryByTestId("offline-status")).not.toBeInTheDocument();
  });

  it("given the session request never answers, when the startup deadline passes, then the page says the server is slow and keeps the member", async () => {
    // given
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(api, "session").mockReturnValue(new Promise<SessionStatus>(() => {}));
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(4_900));
    expect(screen.queryByTestId("session-slow-status"), "a slow answer is still awaited quietly before the deadline").not.toBeInTheDocument();

    // when
    await act(() => vi.advanceTimersByTimeAsync(100));

    // then
    expect(screen.getByTestId("session-slow-status"), "after five seconds the page says why it is still waiting").toBeVisible();
    expect(screen.queryByTestId("login-view"), "the deadline alone never signs anybody out").not.toBeInTheDocument();
    expect(screen.queryByTestId("offline-status")).not.toBeInTheDocument();
  });

  it("given the session answers after six seconds, when it arrives, then the member's page is shown and sign-in never was", async () => {
    // given
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let answer!: (value: SessionStatus) => void;
    vi.spyOn(api, "session").mockReturnValue(new Promise<SessionStatus>((resolve) => { answer = resolve; }));
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    holdMemberPages();
    const addresses: string[] = [];
    function RecordedAddress() {
      const { pathname } = useLocation();
      addresses.push(pathname);
      return null;
    }
    render(<RoutedShell initialEntries={["/my-bookings"]}><><App /><RecordedAddress /></></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(6_000));

    // when
    await act(async () => { answer(signedInMember); await vi.advanceTimersByTimeAsync(0); });

    // then
    expect(screen.getAllByTestId("my-bookings-link")[0]).toBeInTheDocument();
    expect(addresses, "the shell never routed to sign-in while it waited").not.toContain("/login");
    expect(screen.queryByTestId("session-slow-status")).not.toBeInTheDocument();
  });

  it("given the session answers at once, when the startup deadline passes later, then the app stays online", async () => {
    // given
    vi.useFakeTimers();
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    render(<RoutedShell initialEntries={["/"]}><App /></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(0));

    // when
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    // then
    expect(screen.queryByTestId("offline-status"), "an answered startup never falls back to offline").not.toBeInTheDocument();
  });

  it("given the deadline showed the slow notice, when the request then fails, then the failure is restored and named once", async () => {
    // given
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let fail!: (reason: Error) => void;
    vi.spyOn(api, "session").mockReturnValue(new Promise<SessionStatus>((_, reject) => { fail = reject; }));
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(5_000));

    // when
    await act(async () => { fail(new Error("refused")); await vi.advanceTimersByTimeAsync(0); });

    // then
    expect(screen.getByTestId("offline-status")).toBeVisible();
    expect(warn.mock.calls.filter(([line]) => String(line).startsWith("Session refresh failed")), "one offline fallback per launch").toHaveLength(1);
  });

  it("given the deadline showed the slow notice, when the session answers late, then the app shows it", async () => {
    // given
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let answer!: (value: SessionStatus) => void;
    vi.spyOn(api, "session").mockReturnValue(new Promise<SessionStatus>((resolve) => { answer = resolve; }));
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.getByTestId("session-slow-status")).toBeVisible();

    // when
    await act(async () => { answer({ authenticated: true, roles: ["MEMBER"], passwordChangeRequired: false }); await vi.advanceTimersByTimeAsync(0); });

    // then
    expect(screen.queryByTestId("session-slow-status"), "the late answer lifts the notice").not.toBeInTheDocument();
    expect(screen.getAllByTestId("my-bookings-link")[0], "the late answer's session is the one shown").toBeInTheDocument();
  });

  it("given the deadline started an offline restore, when the session answers before the cache, then the cached club name does not return", async () => {
    // given
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const generation = "generation-1";
    const request = new Request("http://localhost/api/my/bookings?limit=50");
    let resolveCached!: (response: Response) => void;
    const cached = new Promise<Response>((resolve) => { resolveCached = resolve; });
    const matchBooking = vi.fn().mockReturnValue(cached);
    vi.stubGlobal("caches", {
      delete: vi.fn().mockResolvedValue(true),
      open: vi.fn().mockImplementation((name: string) => Promise.resolve(name === "courtside-personal-bookings" ? {
        keys: () => Promise.resolve([request]), match: matchBooking
      } : { match: vi.fn().mockResolvedValue({ text: () => Promise.resolve(generation) }), delete: () => Promise.resolve(true), put: () => Promise.resolve() }))
    });
    let answer!: (value: SessionStatus) => void;
    vi.spyOn(api, "session").mockReturnValue(new Promise<SessionStatus>((resolve) => { answer = resolve; }));
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(matchBooking, "the deadline started the offline restore").toHaveBeenCalledOnce();

    // when
    await act(async () => { answer(anonymous); await vi.advanceTimersByTimeAsync(0); });
    await act(async () => {
      resolveCached(new Response(JSON.stringify({ refreshedAt: new Date().toISOString(), clubName: "Example Tennis Club" }), {
        headers: { "content-type": "application/json", "x-courtside-cache-generation": generation }
      }));
      await vi.advanceTimersByTimeAsync(0);
    });

    // then
    expect(screen.queryByTestId("offline-status")).not.toBeInTheDocument();
    expect(screen.getByTestId("club-brand-name"), "a restore the live answer overtook is not shown").toHaveTextContent("Courtside");
    expect(screen.queryAllByTestId("my-bookings-link"), "the cached member session does not replace the live anonymous one").toHaveLength(0);
  });

  it("given the session answers before the deadline, when clearing the offline data outlasts it, then the offline view never appears", async () => {
    // given
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let cleared!: () => void;
    const clearing = new Promise<void>((resolve) => { cleared = resolve; });
    vi.stubGlobal("caches", {
      open: vi.fn().mockResolvedValue({ match: () => Promise.resolve({ text: () => Promise.resolve("generation-1") }), keys: () => Promise.resolve([]), delete: () => Promise.resolve(true), put: () => Promise.resolve() }),
      delete: vi.fn().mockReturnValue(clearing.then(() => true))
    });
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    render(<RoutedShell initialEntries={["/"]}><App /></RoutedShell>);

    // when
    await act(() => vi.advanceTimersByTimeAsync(6_000));
    const offlineBeforeCleared = screen.queryByTestId("offline-status") !== null;
    await act(async () => { cleared(); await vi.advanceTimersByTimeAsync(0); });

    // then
    expect(offlineBeforeCleared, "an answered session never shows the offline view while the app finishes").toBe(false);
    expect(screen.queryByTestId("offline-status"), "the answered session keeps the app online").not.toBeInTheDocument();
    expect(warn.mock.calls.filter(([line]) => String(line).startsWith("Session refresh failed")), "no fallback is reported").toHaveLength(0);
  });

  it("given the shell unmounts before the deadline, when the deadline passes, then no offline fallback starts", async () => {
    // given
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(api, "session").mockReturnValue(new Promise<SessionStatus>(() => {}));
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    const { unmount } = render(<RoutedShell initialEntries={["/"]}><App /></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(1_000));

    // when
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    // then
    expect(warn.mock.calls.filter(([line]) => String(line).startsWith("Session refresh failed")), "a shell that is gone starts no fallback").toHaveLength(0);
  });

  it("given a member's cached bookings, when the app opens offline, then the header names the club they came from", async () => {
    // given
    const request = new Request("http://localhost/api/my/bookings?limit=50");
    const generation = "generation-1";
    vi.stubGlobal("caches", {
      delete: vi.fn().mockResolvedValue(true),
      open: vi.fn().mockImplementation((name: string) => Promise.resolve(name === "courtside-personal-bookings" ? {
        keys: () => Promise.resolve([request]), match: () => Promise.resolve({
          headers: new Headers({ "x-courtside-cache-generation": generation }),
          clone: () => ({ json: () => Promise.resolve({ refreshedAt: new Date().toISOString(), clubName: "Example Tennis Club" }) })
        })
      } : {
        match: () => Promise.resolve(new Response(generation)),
        delete: () => Promise.resolve(true),
        put: () => Promise.resolve()
      }))
    });
    vi.spyOn(api, "session").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));

    // when
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);

    // then
    expect(await screen.findByTestId("offline-status")).toBeVisible();
    await waitFor(() => expect(screen.getByTestId("club-brand-name"), "the cached bookings carry the club's name")
      .toHaveTextContent("Example Tennis Club"));
  });

  it("given offline restoration is pending, when the session is invalidated, then the cached club name does not return either", async () => {
    // given
    const generation = "generation-1";
    const request = new Request("http://localhost/api/my/bookings?limit=50");
    let resolveCached!: (response: Response) => void;
    const cached = new Promise<Response>((resolve) => { resolveCached = resolve; });
    const matchBooking = vi.fn().mockReturnValue(cached);
    const readGeneration = vi.fn().mockResolvedValue(generation);
    const matchControl = vi.fn().mockResolvedValue({ text: readGeneration });
    vi.stubGlobal("caches", {
      delete: vi.fn().mockResolvedValue(true),
      open: vi.fn().mockImplementation((name: string) => Promise.resolve(name === "courtside-personal-bookings" ? {
        keys: () => Promise.resolve([request]), match: matchBooking
      } : { match: matchControl, delete: () => Promise.resolve(true), put: () => Promise.resolve() }))
    });
    vi.spyOn(api, "session").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);
    await waitFor(() => expect(matchBooking).toHaveBeenCalledOnce());

    // when
    window.dispatchEvent(new Event("courtside:unauthenticated"));
    resolveCached(new Response(JSON.stringify({ refreshedAt: new Date().toISOString(), clubName: "Example Tennis Club" }), {
      headers: { "content-type": "application/json", "x-courtside-cache-generation": generation }
    }));

    // then
    expect(await screen.findByTestId("login-view")).toBeInTheDocument();
    await waitFor(() => expect(readGeneration, "the restore has read the generation a second time").toHaveBeenCalledTimes(2));
    await act(async () => { await new Promise((settled) => setTimeout(settled)); });
    expect(screen.getByTestId("club-brand-name"), "a name read for an invalidated session is not shown").toHaveTextContent("Courtside");
  });

  it("given an offline launch showing the cached club name, when the network returns, then the club's current name replaces it", async () => {
    // given
    const request = new Request("http://localhost/api/my/bookings?limit=50");
    const generation = "generation-1";
    vi.stubGlobal("caches", {
      delete: vi.fn().mockResolvedValue(true),
      open: vi.fn().mockImplementation((name: string) => Promise.resolve(name === "courtside-personal-bookings" ? {
        keys: () => Promise.resolve([request]), match: () => Promise.resolve({
          headers: new Headers({ "x-courtside-cache-generation": generation }),
          clone: () => ({ json: () => Promise.resolve({ refreshedAt: new Date().toISOString(), clubName: "Example Racket Club" }) })
        })
      } : { match: () => Promise.resolve(new Response(generation)), delete: () => Promise.resolve(true), put: () => Promise.resolve() }))
    });
    vi.spyOn(api, "session").mockRejectedValueOnce(new Error("offline")).mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockRejectedValueOnce(new Error("offline")).mockResolvedValue(club);
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);
    await waitFor(() => expect(screen.getByTestId("club-brand-name")).toHaveTextContent("Example Racket Club"));

    // when
    act(() => { window.dispatchEvent(new Event("online")); });

    // then
    await waitFor(() => expect(screen.getByTestId("club-brand-name"), "the club may have been renamed since the cache was written")
      .toHaveTextContent("Example Tennis Club"));
  });

  it("given a cached member view, when the session endpoint reports anonymous, then a later offline launch stays anonymous", async () => {
    // given
    let cached = true;
    const request = new Request("http://localhost/api/my/bookings?limit=50");
    const remove = vi.fn().mockImplementation(() => {
      cached = false;
      return Promise.resolve(true);
    });
    const generation = "generation-1";
    vi.stubGlobal("caches", {
      delete: remove,
      open: vi.fn().mockImplementation((name: string) => Promise.resolve(name === "courtside-personal-bookings" ? {
        keys: () => Promise.resolve(cached ? [request] : []), match: () => Promise.resolve({
          headers: new Headers({ "x-courtside-cache-generation": generation }),
          clone: () => ({ json: () => Promise.resolve({ refreshedAt: new Date().toISOString() }) })
        })
      } : {
        match: () => Promise.resolve(new Response(generation)),
        delete: () => Promise.resolve(true),
        put: () => Promise.resolve()
      }))
    });
    vi.spyOn(api, "session").mockResolvedValueOnce(anonymous).mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(api, "config").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    const first = render(<RoutedShell><App /></RoutedShell>);
    await waitFor(() => expect(remove).toHaveBeenCalledWith("courtside-personal-bookings"));
    first.unmount();

    // when
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);

    // then
    expect(await screen.findByTestId("login-view")).toBeInTheDocument();
    expect(screen.queryByTestId("my-bookings-page")).not.toBeInTheDocument();
  });

  it("given offline restoration is pending, when the session is invalidated, then cached authority cannot return", async () => {
    // given
    const generation = "generation-1";
    const request = new Request("http://localhost/api/my/bookings?limit=50");
    let resolveCached!: (response: Response) => void;
    const cached = new Promise<Response>((resolve) => {
      resolveCached = resolve;
    });
    const matchBooking = vi.fn().mockReturnValue(cached);
    const matchControl = vi.fn().mockResolvedValue(new Response(generation));
    vi.stubGlobal("caches", {
      delete: vi.fn().mockResolvedValue(true),
      open: vi.fn().mockImplementation((name: string) => Promise.resolve(name === "courtside-personal-bookings" ? {
        keys: () => Promise.resolve([request]), match: matchBooking
      } : {
        match: matchControl,
        delete: () => Promise.resolve(true),
        put: () => Promise.resolve()
      }))
    });
    vi.spyOn(api, "session").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "config").mockResolvedValue(club);
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);
    await waitFor(() => expect(matchBooking).toHaveBeenCalledOnce());

    // when
    window.dispatchEvent(new Event("courtside:unauthenticated"));
    resolveCached(new Response(JSON.stringify({ refreshedAt: new Date().toISOString() }), {
      headers: {
        "content-type": "application/json",
        "x-courtside-cache-generation": generation
      }
    }));

    // then
    await waitFor(() => expect(matchControl).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId("login-view")).toBeInTheDocument();
    expect(screen.queryByTestId("logout")).not.toBeInTheDocument();
  });

  it("given session refresh is pending, when the session is invalidated, then its old authority cannot return", async () => {
    // given
    let resolveSession!: (session: SessionStatus) => void;
    const pendingSession = new Promise<SessionStatus>((resolve) => {
      resolveSession = resolve;
    });
    const session = vi.spyOn(api, "session").mockReturnValue(pendingSession);
    vi.spyOn(api, "config").mockResolvedValue(club);
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    render(<RoutedShell initialEntries={["/my-bookings"]}><App /></RoutedShell>);
    await waitFor(() => expect(session).toHaveBeenCalledOnce());

    // when
    window.dispatchEvent(new Event("courtside:unauthenticated"));
    await act(async () => {
      resolveSession({
        authenticated: true,
        roles: ["MEMBER"],
        passwordChangeRequired: false,
        displayName: "Jane Doe"
      });
      await Promise.resolve();
    });

    // then
    expect(await screen.findByTestId("login-view")).toBeInTheDocument();
    expect(screen.queryByTestId("logout")).not.toBeInTheDocument();
  });

  it("given an authenticated shell, when sign out succeeds, then build identity stays public and the session ends", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue({
      authenticated: true,
      roles: ["MEMBER"],
      passwordChangeRequired: false,
      displayName: "Jane Doe"
    });
    vi.spyOn(api, "config").mockResolvedValue(club);
    const source = vi.spyOn(api, "source").mockResolvedValue({
      version: "0.1.0-rc.2",
      commit: "f8b8268d97ab42be77e3cbe553869af085c6f687",
      environment: "PRODUCTION",
      sourceUrl: "https://github.com/jegr78/courtside"
    });
    vi.spyOn(api, "bookingGrid").mockResolvedValue({
      timeZone: "Europe/Berlin", slotMinutes: 30, openingWeeks: [], openingPeriods: [], courtClosures: [], openingHours: []
    });
    vi.spyOn(api, "courts").mockResolvedValue([]);
    vi.spyOn(api, "logout").mockResolvedValue();
    render(<RoutedShell><App /></RoutedShell>);
    expect(await screen.findByTestId("build-identity")).toHaveTextContent("f8b8268");
    await userEvent.click(screen.getByTestId("preferences-menu"));

    // when
    await userEvent.click(screen.getByTestId("logout"));

    // then
    expect(await screen.findByTestId("login-view")).toBeInTheDocument();
    expect(screen.queryByTestId("logout")).not.toBeInTheDocument();
    expect(screen.getByTestId("build-identity")).toHaveTextContent("f8b8268");
    expect(source).toHaveBeenCalledOnce();
  });

  it("given a failure raised while signed in, when the session ends and the shell returns to sign-in, then the message does not outlive it", async () => {
    // given — a sign-out that failed on the network leaves its message standing beside the menu
    vi.spyOn(api, "session").mockResolvedValue({
      authenticated: true, roles: ["MEMBER"], passwordChangeRequired: true, displayName: "Jane Doe"
    });
    vi.spyOn(api, "config").mockResolvedValue(club);
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "logout").mockRejectedValue(new Error("network"));
    vi.spyOn(api, "changeInitialPassword").mockResolvedValue();
    render(<RoutedShell><App /></RoutedShell>);
    await userEvent.click(await screen.findByTestId("preferences-menu"));
    await userEvent.click(screen.getByTestId("logout"));
    expect(await screen.findByTestId("preferences-failure")).toBeInTheDocument();

    // when — the account sets its own password, which ends the session it was signed in with
    await userEvent.type(screen.getByTestId("new-password"), "permanent-password");
    await userEvent.type(screen.getByTestId("confirm-password"), "permanent-password");
    await userEvent.click(screen.getByTestId("password-submit"));

    // then
    expect(await screen.findByTestId("login-view")).toBeInTheDocument();
    expect(screen.queryByTestId("preferences-failure")).not.toBeInTheDocument();
  });

  it("given a signed-out member who opened a booking link, when the one-time password is replaced and they sign in again, then the booking's address is shown", async () => {
    // given
    vi.spyOn(api, "session")
      .mockResolvedValueOnce(anonymous)
      .mockResolvedValueOnce({ ...signedInMember, passwordChangeRequired: true })
      .mockResolvedValue(signedInMember);
    vi.spyOn(api, "login").mockResolvedValue(undefined);
    vi.spyOn(api, "changeInitialPassword").mockResolvedValue();
    vi.spyOn(api, "config").mockResolvedValue(club);
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    holdMemberPages();
    render(<RoutedShell initialEntries={["/my-bookings#booking-42"]}><App /><CurrentAddress /></RoutedShell>);
    await userEvent.type(await screen.findByTestId("username"), "doe.jane");
    await userEvent.type(screen.getByTestId("password"), "one-time-password");
    await userEvent.click(screen.getByTestId("login-submit"));
    await userEvent.type(await screen.findByTestId("new-password"), "permanent-password");
    await userEvent.type(screen.getByTestId("confirm-password"), "permanent-password");
    await userEvent.click(screen.getByTestId("password-submit"));

    // when
    await userEvent.type(await screen.findByTestId("username"), "doe.jane");
    await userEvent.type(screen.getByTestId("password"), "permanent-password");
    await userEvent.click(screen.getByTestId("login-submit"));

    // then
    expect(await screen.findByTestId("my-bookings-page")).toBeInTheDocument();
    expect(screen.getByTestId("current-address"), "the target survives the one-time password and the second sign-in").toHaveTextContent(/^\/my-bookings#booking-42$/);
  });

  it("given a member on the court plan of another week, when the session ends elsewhere, then sign-in keeps that page as the target", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue(signedInMember);
    vi.spyOn(api, "config").mockResolvedValue(club);
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    holdMemberPages();
    window.history.replaceState(null, "", "/courts?week=2026-10-19");
    const router = createBrowserRouter([{ path: "*", element: <><App /><CurrentAddress /></> }]);
    render(<ClubConfigurationProvider><RouterProvider router={router} /></ClubConfigurationProvider>);
    await screen.findByTestId("logout");

    // when
    act(() => { window.dispatchEvent(new Event("courtside:unauthenticated")); });

    // then
    expect(await screen.findByTestId("login-view")).toBeInTheDocument();
    expect(screen.getByTestId("current-address"), "an expired session sends the member back where they were")
      .toHaveTextContent(/^\/login\?returnTo=%2Fcourts%3Fweek%3D2026-10-19$/);
    router.dispose();
    window.history.replaceState(null, "", "/");
  });

  it("given the account menu opened before the session arrives, when it arrives, then the menu stays open under the hand that opened it", async () => {
    // given — the header paints before the session is known, so the menu can be opened ahead of it
    let publishSession: (status: SessionStatus) => void = () => undefined;
    vi.spyOn(api, "session").mockReturnValue(new Promise<SessionStatus>((resolve) => { publishSession = resolve; }));
    vi.spyOn(api, "config").mockResolvedValue(club);
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "bookingGrid").mockResolvedValue({ timeZone: "Europe/Berlin", slotMinutes: 30, openingWeeks: [], openingPeriods: [], courtClosures: [], openingHours: [] });
    vi.spyOn(api, "courts").mockResolvedValue([]);
    render(<RoutedShell><App /></RoutedShell>);
    await userEvent.click(await screen.findByTestId("preferences-menu"));

    // when
    publishSession({ authenticated: true, roles: ["MEMBER"], passwordChangeRequired: false, displayName: "Jane Doe" });

    // then
    expect(await screen.findByTestId("logout")).toBeVisible();
  });

  it("given an account that reads another language, when it signs in, then the navigation never appears in the language it is about to leave", async () => {
    // given — the shell starts in the club's default language and the account reads English
    await i18n.changeLanguage("de");
    let applyLanguage: () => void = () => undefined;
    vi.spyOn(i18n, "changeLanguage")
      .mockImplementation(() => new Promise((resolve) => { applyLanguage = () => resolve(i18n.t); }) as never);
    vi.spyOn(api, "session").mockResolvedValue({
      authenticated: true, roles: ["MEMBER"], passwordChangeRequired: false, locale: "en", displayName: "Jane Doe"
    });
    vi.spyOn(api, "config").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);
    await screen.findByTestId("environment-warning");

    // then — publishing the session first paints the signed-in navigation twice, and the second
    // painting moves every link out from under whoever was already reaching for one
    expect(screen.queryByTestId("logout")).not.toBeInTheDocument();
    applyLanguage();
    expect(await screen.findByTestId("logout")).toBeInTheDocument();
  });

  it("given a language that cannot be applied, when an account signs in, then it is signed in anyway", async () => {
    // given
    await i18n.changeLanguage("de");
    vi.spyOn(i18n, "changeLanguage").mockRejectedValue(new Error("no bundle"));
    vi.spyOn(api, "session").mockResolvedValue({
      authenticated: true, roles: ["MEMBER"], passwordChangeRequired: false, locale: "en", displayName: "Jane Doe"
    });
    vi.spyOn(api, "config").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then — a language is a preference, and no preference may cost somebody their session
    expect(await screen.findByTestId("logout")).toBeInTheDocument();
  });

  it("given the source endpoint fails, when the app loads, then an identity warning remains visible", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then
    expect(await screen.findByTestId("environment-warning")).toHaveAttribute("role", "alert");
  });

  it("given the source endpoint is refused while the database is busy, when it answers again, then the build is identified", async () => {
    // given
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockRejectedValue(new Error("unavailable"));
    const source = vi.spyOn(api, "source").mockRejectedValueOnce(busyDatabase(1))
      .mockResolvedValue({ version: "0.1.0-rc.2", commit: "f8b8268d97ab42be77e3cbe553869af085c6f687", environment: "PRODUCTION", sourceUrl: "https://example.org/source" });
    render(<RoutedShell><App /></RoutedShell>);
    await act(() => vi.advanceTimersByTimeAsync(0));

    // when
    await act(() => vi.advanceTimersByTimeAsync(1_000));

    // then
    expect(source, "the build identity is asked for again after the named wait").toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("environment-warning"), "the identified build lifts the warning").not.toBeInTheDocument();
  });

  it("given the app opens without a network, when its build cannot be identified, then only the offline notice speaks", async () => {
    // given
    vi.spyOn(api, "session").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("offline"));

    // when
    render(<RoutedShell><App /></RoutedShell>);
    await waitFor(() => expect(api.source).toHaveBeenCalled());
    await act(async () => { await (vi.mocked(api.source).mock.results[0].value as Promise<unknown>).catch(() => undefined); });

    // then
    expect(await screen.findByTestId("offline-status")).toBeVisible();
    expect(screen.queryByTestId("environment-warning"), "being offline is expected, not a fault of the build").not.toBeInTheDocument();
  });

  it.each([
    ["is identified", true],
    ["still cannot be identified", false]
  ])("given an offline launch, when the network returns and the build %s, then the alarm follows only an unknown build", async (_, identified) => {
    // given
    vi.spyOn(api, "session").mockRejectedValueOnce(new Error("offline")).mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "source").mockRejectedValueOnce(new Error("offline"));
    if (identified) vi.mocked(api.source).mockResolvedValue({
      version: "0.1.0", environment: "PRODUCTION", sourceUrl: "https://github.com/jegr78/courtside"
    });
    else vi.mocked(api.source).mockRejectedValue(new Error("unavailable"));
    render(<RoutedShell><App /></RoutedShell>);
    expect(await screen.findByTestId("offline-status")).toBeVisible();

    // when
    act(() => { window.dispatchEvent(new Event("online")); });

    // then
    await waitFor(() => expect(screen.queryByTestId("offline-status")).not.toBeInTheDocument());
    expect(api.source).toHaveBeenCalledTimes(2);
    if (identified) {
      expect(screen.queryByTestId("environment-warning"), "a build identified on reconnecting raises no alarm").not.toBeInTheDocument();
      expect(screen.getByTestId("build-identity")).toBeEnabled();
    } else {
      expect(screen.getByTestId("environment-warning"), "an unknown build online is still a fault").toHaveAttribute("role", "alert");
    }
  });

  it("given the source endpoint hangs, when the app becomes usable, then its identity stays marked as unknown", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "source").mockReturnValue(new Promise<never>(() => undefined));

    // when
    render(<RoutedShell><App /></RoutedShell>);
    await screen.findByTestId("court-plan-view", {}, { timeout: 5_000 });

    // then
    expect(screen.getByTestId("environment-warning")).toHaveAttribute("role", "alert");
  });

  it("given the source endpoint has not answered yet, when the session has, then the page waits so the environment bar cannot move it", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockRejectedValue(new Error("unavailable"));
    let identify: (value: Awaited<ReturnType<typeof api.source>>) => void = () => undefined;
    vi.spyOn(api, "source").mockReturnValue(new Promise((resolve) => { identify = resolve; }));
    render(<RoutedShell><App /></RoutedShell>);
    await waitFor(() => expect(api.session).toHaveBeenCalled());
    await act(() => Promise.resolve());
    expect(screen.queryByTestId("court-plan-view"), "no page while the identity is pending").toBeNull();

    // when
    act(() => identify({ version: "0.1.0", commit: "f8b8268d97ab42be77e3cbe553869af085c6f687", environment: "PRODUCTION",
      sourceUrl: "https://github.com/jegr78/courtside" }));

    // then
    expect(await screen.findByTestId("court-plan-view"), "the page follows the identity").toBeInTheDocument();
  });

  it("given short route, when shell renders, then the shell anchors content to the top", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell initialEntries={["/login"]}><App /></RoutedShell>);
    await screen.findByTestId("login-view");

    // then
    expect(screen.getByRole("main")).toHaveClass("items-start");
    expect(screen.getByRole("main")).not.toHaveClass("items-center");
  });

  it("given no club logo, when the shell loads, then the Courtside mark is the neutral fallback", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockResolvedValue({
      clubName: "Example Tennis Club",
      primaryColor: "#b85c38",
      accentColor: "#d7e24b",
      defaultLocale: "de",
      supportedLocales: ["de", "en"],
      slotMinutes: 30,
      timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
    });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then
    expect(await screen.findByTestId("courtside-mark")).toBeInTheDocument();
    expect(screen.getByTestId("club-brand-name")).toHaveTextContent("Example Tennis Club");
  });

  it("given a club logo, when the shell loads, then the club owns the header", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockResolvedValue({
      clubName: "Example Tennis Club",
      primaryColor: "#d7e24b",
      accentColor: "#b85c38",
      logoUrl: "/example-logo.svg",
      defaultLocale: "en",
      supportedLocales: ["de", "en"],
      slotMinutes: 30,
      timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
    });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then
    expect(await screen.findByTestId("club-logo")).toHaveAttribute("src", "/example-logo.svg");
    expect(document.documentElement.style.getPropertyValue("--club-primary-text")).toBe("#17211d");
  });

  it("given a club logo, when the shell loads, then the browser tab shows the club logo", async () => {
    // given
    removeTabIcons();
    document.head.insertAdjacentHTML("beforeend", '<link rel="icon" type="image/svg+xml" href="/icon.svg">');
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockResolvedValue({
      clubName: "Example Tennis Club",
      primaryColor: "#b85c38",
      accentColor: "#d7e24b",
      logoUrl: "/api/public/config/logo?v=1",
      defaultLocale: "en",
      supportedLocales: ["de", "en"],
      slotMinutes: 30,
      timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
    });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then
    await waitFor(() => expect(tabIcon()?.getAttribute("href")).toBe("/api/public/config/logo?v=1"));
    expect(tabIcon()).not.toHaveAttribute("type");
    expect(document.head.querySelectorAll('link[rel="icon"]')).toHaveLength(1);
  });

  it("given no club logo, when the shell loads, then the browser tab shows the Courtside mark", async () => {
    // given
    removeTabIcons();
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockResolvedValue({
      clubName: "Example Tennis Club",
      primaryColor: "#b85c38",
      accentColor: "#d7e24b",
      defaultLocale: "en",
      supportedLocales: ["de", "en"],
      slotMinutes: 30,
      timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
    });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then
    await waitFor(() => expect(tabIcon()?.getAttribute("href")).toBe("/icon.svg"));
    expect(document.head.querySelectorAll('link[rel="icon"]')).toHaveLength(1);
  });

  it("given a club brand, when the shell loads, then the footer still names the product", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockResolvedValue({
      clubName: "Example Tennis Club",
      primaryColor: "#d7e24b",
      accentColor: "#b85c38",
      logoUrl: "/example-logo.svg",
      defaultLocale: "en",
      supportedLocales: ["de", "en"],
      slotMinutes: 30,
      timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
    });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then
    const productIdentity = await screen.findByTestId("footer-product-identity");
    expect(productIdentity).toHaveTextContent("Courtside");
    expect(within(productIdentity).getByTestId("footer-product-mark")).toBeInTheDocument();
  });

  it("given both legal links, when the shell loads, then the privacy policy sits beside the imprint", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockResolvedValue({
      clubName: "Example Tennis Club",
      primaryColor: "#b85c38",
      accentColor: "#d7e24b",
      imprintUrl: "/imprint",
      privacyUrl: "https://example-tennis-club.example/privacy",
      defaultLocale: "en",
      supportedLocales: ["de", "en"],
      slotMinutes: 30,
      timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
    });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then
    expect(await screen.findByTestId("footer-privacy"))
      .toHaveAttribute("href", "https://example-tennis-club.example/privacy");
    expect(screen.getByTestId("footer-imprint")).toHaveAttribute("href", "/imprint");
    for (const link of [screen.getByTestId("footer-imprint"), screen.getByTestId("footer-privacy")]) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    expect(screen.getByTestId("footer-imprint")).toHaveAccessibleName("Legal notice (opens in a new tab)");
    expect(screen.getByTestId("footer-privacy")).toHaveAccessibleName("Privacy policy (opens in a new tab)");
  });

  it("given no privacy policy link, when the shell loads, then the footer offers no empty target", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockResolvedValue({
      clubName: "Example Tennis Club",
      primaryColor: "#b85c38",
      accentColor: "#d7e24b",
      imprintUrl: "/imprint",
      defaultLocale: "en",
      supportedLocales: ["de", "en"],
      slotMinutes: 30,
      timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
    });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then
    expect(await screen.findByTestId("footer-imprint")).toBeInTheDocument();
    expect(screen.queryByTestId("footer-privacy")).not.toBeInTheDocument();
  });

  it("given no documentation override, when the shell loads, then the footer links to the published documentation", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockResolvedValue({
      clubName: "Example Tennis Club",
      primaryColor: "#b85c38",
      accentColor: "#d7e24b",
      defaultLocale: "en",
      supportedLocales: ["de", "en"],
      slotMinutes: 30,
      timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
    });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then — the club has to have arrived, or this would assert the pre-load fallback instead
    await waitFor(() => expect(screen.getByTestId("club-brand-name"))
      .toHaveTextContent("Example Tennis Club"));
    expect(screen.getByTestId("footer-documentation"))
      .toHaveAttribute("href", "https://jegr78.github.io/courtside/");
    expect(screen.getByTestId("footer-documentation")).toHaveTextContent("Documentation");
    expect(screen.getByTestId("footer-documentation")).toHaveAttribute("target", "_blank");
    expect(screen.getByTestId("footer-documentation")).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByTestId("footer-documentation")).toHaveAccessibleName("Documentation (opens in a new tab)");
  });

  it("given a club documentation override, when the shell loads, then the footer uses it", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockResolvedValue({
      clubName: "Example Tennis Club",
      primaryColor: "#b85c38",
      accentColor: "#d7e24b",
      documentationUrl: "https://docs.example.org/courtside",
      defaultLocale: "en",
      supportedLocales: ["de", "en"],
      slotMinutes: 30,
      timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
    });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then
    await waitFor(() => expect(screen.getByTestId("footer-documentation"))
      .toHaveAttribute("href", "https://docs.example.org/courtside"));
  });

  // Nothing else holds this wire: cutting the callback in App leaves every other test green, and
  // only the browser journey would notice.
  it("given a saved club name, when the configuration page reports it, then the shell carries it without a reload", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue({
      authenticated: true, username: "admin", displayName: "Example Administrator",
      roles: ["ADMIN"], passwordChangeRequired: false
    });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "config").mockResolvedValue(club);
    vi.spyOn(api, "adminConfig").mockResolvedValue(adminClub);
    vi.spyOn(api, "ruleSets").mockResolvedValue([{ id: "rule-set", name: "Standard", active: true }]);
    vi.spyOn(api, "ruleTypes").mockResolvedValue([]);
    vi.spyOn(api, "rules").mockResolvedValue([]);
    vi.spyOn(api, "membershipTypes").mockResolvedValue([]);
    vi.spyOn(api, "changeAdminConfig").mockResolvedValue({ ...adminClub, clubName: "Example Racquet Club" });
    render(<RoutedShell initialEntries={["/admin/configuration"]}><App /></RoutedShell>);
    await waitFor(() => expect(screen.getByTestId("club-brand-name")).toHaveTextContent("Example Tennis Club"));

    // when
    fireEvent.change(await screen.findByTestId("club-name"), { target: { value: "Example Racquet Club" } });
    fireEvent.click(screen.getByTestId("save-club-config"));

    // then
    expect(await screen.findByTestId("admin-save-success")).toBeInTheDocument();
    expect(screen.getByTestId("club-brand-name")).toHaveTextContent("Example Racquet Club");
  });

  it("given the colour the page ships with, when the club arrives, then the status bar takes the club's primary colour", async () => {
    // given
    document.head.querySelectorAll('meta[name="theme-color"], meta[name="apple-mobile-web-app-title"]')
      .forEach((meta) => meta.remove());
    document.head.insertAdjacentHTML("beforeend", '<meta name="theme-color" content="#AF5030" />'
      + '<meta name="apple-mobile-web-app-title" content="Courtside" />');
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockResolvedValue({ ...club, primaryColor: "#1a4d8f" });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then
    await waitFor(() => expect(screen.getByTestId("club-brand-name")).toHaveTextContent("Example Tennis Club"));
    expect(document.head.querySelectorAll('meta[name="theme-color"]')).toHaveLength(1);
    expect(document.head.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#1a4d8f");
    expect(document.head.querySelector('meta[name="apple-mobile-web-app-title"]'))
      .toHaveAttribute("content", "Example Tennis Club");
  });

  it("given a name for the installed app, when the club arrives, then the home-screen title takes it over the full club name", async () => {
    // given
    document.head.querySelectorAll('meta[name="apple-mobile-web-app-title"]').forEach((meta) => meta.remove());
    document.head.insertAdjacentHTML("beforeend", '<meta name="apple-mobile-web-app-title" content="Courtside" />');
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockResolvedValue({ ...club, installedAppName: "Example TC" });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then
    await waitFor(() => expect(screen.getByTestId("club-brand-name")).toHaveTextContent("Example Tennis Club"));
    expect(document.head.querySelector('meta[name="apple-mobile-web-app-title"]'))
      .toHaveAttribute("content", "Example TC");
  });

  it("given a board saving a new primary colour, when the configuration page reports it, then the status bar follows without a release", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue({
      authenticated: true, username: "admin", displayName: "Example Administrator",
      roles: ["ADMIN"], passwordChangeRequired: false
    });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "config").mockResolvedValue(club);
    vi.spyOn(api, "adminConfig").mockResolvedValue(adminClub);
    vi.spyOn(api, "ruleSets").mockResolvedValue([{ id: "rule-set", name: "Standard", active: true }]);
    vi.spyOn(api, "ruleTypes").mockResolvedValue([]);
    vi.spyOn(api, "rules").mockResolvedValue([]);
    vi.spyOn(api, "membershipTypes").mockResolvedValue([]);
    vi.spyOn(api, "changeAdminConfig").mockResolvedValue({ ...adminClub, primaryColor: "#1a4d8f" });
    render(<RoutedShell initialEntries={["/admin/configuration"]}><App /></RoutedShell>);
    await waitFor(() => expect(document.head.querySelector('meta[name="theme-color"]'))
      .toHaveAttribute("content", "#b85c38"));

    // when
    fireEvent.change(await screen.findByTestId("primary-color-value"), { target: { value: "#1a4d8f" } });
    fireEvent.click(await screen.findByTestId("save-club-config"));

    // then
    expect(await screen.findByTestId("admin-save-success")).toBeInTheDocument();
    expect(document.head.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#1a4d8f");
  });

  it("given a mid luminance club colour, when the shell loads, then the higher contrast text colour is used", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue(anonymous);
    vi.spyOn(api, "config").mockResolvedValue({
      clubName: "Example Tennis Club",
      primaryColor: "#009688",
      accentColor: "#d7e24b",
      defaultLocale: "de",
      supportedLocales: ["de", "en"],
      slotMinutes: 30,
      timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
    });
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));

    // when
    render(<RoutedShell><App /></RoutedShell>);

    // then
    await waitFor(() => expect(screen.getByTestId("club-brand-name")).toHaveTextContent("Example Tennis Club"));
    expect(document.documentElement.style.getPropertyValue("--club-primary-text")).toBe("#17211d");
  });
  it("given saved-once codes in this tab, when another tab changes the session and begins MFA, then discard the codes before the pending challenge appears", async () => {
    // given
    const channels: EventTarget[] = [];
    vi.stubGlobal("BroadcastChannel", class extends EventTarget {
      constructor() { super(); channels.push(this); }
      postMessage() {}
      close() {}
    });
    const session = vi.spyOn(api, "session").mockResolvedValue(signedInMember);
    vi.spyOn(api, "config").mockResolvedValue(club);
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    holdMemberPages();
    render(<RoutedShell initialEntries={["/login"]}><App /></RoutedShell>);
    await screen.findByTestId("logout");
    act(() => showRecoveryCodes(["JANE-PRIVATE-RECOVERY-CODE"], "doe.jane"));
    expect(screen.getByTestId("mfa-recovery-codes")).toHaveTextContent("JANE-PRIVATE-RECOVERY-CODE");
    session.mockResolvedValue({ ...anonymous, mfaRequired: true, totpAvailable: true });
    // when
    act(() => {
      channels[0].dispatchEvent(new MessageEvent("message", { data: "changed" }));
      expect(currentRecoveryCodes()).toBeUndefined();
    });
    // then
    expect(screen.queryByTestId("mfa-recovery-codes")).toBeNull();
    await act(async () => { window.dispatchEvent(new Event("online")); await Promise.resolve(); });
    expect(await screen.findByTestId("login-mfa-code")).toBeInTheDocument();
    expect(screen.queryByTestId("mfa-recovery-codes")).toBeNull();
  });

  it("given recovery codes generated by this account, when its expected sign-out runs, then preserve them until acknowledgement", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue({ ...signedInMember, mfaEnabled: true });
    vi.spyOn(api, "config").mockResolvedValue(club);
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "accountSessions").mockResolvedValue([]);
    vi.spyOn(api, "ownMfa").mockResolvedValue({ enabled: true, totpEnabled: true, recoveryCodesRemaining: 4 });
    vi.spyOn(api, "replaceRecoveryCodes").mockResolvedValue({ codes: ["NEW-PRIVATE-RECOVERY-CODE"] });
    holdMemberPages();
    render(<RoutedShell initialEntries={["/account"]}><App /></RoutedShell>);
    // when
    await userEvent.click(await screen.findByTestId("mfa-replace-recovery"));
    // then
    expect(await screen.findByTestId("login-view")).toBeInTheDocument();
    expect(screen.getByTestId("mfa-recovery-codes")).toHaveTextContent("NEW-PRIVATE-RECOVERY-CODE");
    await act(async () => { window.dispatchEvent(new Event("courtside:unauthenticated")); await Promise.resolve(); });
    expect(currentRecoveryCodes()).toBeUndefined();
    expect(screen.queryByTestId("mfa-recovery-codes")).toBeNull();
  });

  it("given replaced recovery codes, when the expected sign-out opens sign-in, then focus stays inside the codes dialog", async () => {
    // given
    vi.spyOn(api, "session").mockResolvedValue({ ...signedInMember, mfaEnabled: true });
    vi.spyOn(api, "config").mockResolvedValue(club);
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "accountSessions").mockResolvedValue([]);
    vi.spyOn(api, "ownMfa").mockResolvedValue({ enabled: true, totpEnabled: true, recoveryCodesRemaining: 4 });
    vi.spyOn(api, "replaceRecoveryCodes").mockResolvedValue({ codes: ["NEW-PRIVATE-RECOVERY-CODE"] });
    holdMemberPages();
    render(<RoutedShell initialEntries={["/account"]}><App /></RoutedShell>);
    // when
    await userEvent.click(await screen.findByTestId("mfa-replace-recovery"));
    await screen.findByTestId("login-view");
    // then
    const dialog = screen.getByRole("dialog");
    expect(dialog, "the one-time codes dialog keeps focus over the sign-in form").toContainElement(document.activeElement as HTMLElement);
    await userEvent.tab();
    expect(dialog, "Tab cycles within the codes dialog").toContainElement(document.activeElement as HTMLElement);
    await userEvent.tab({ shift: true });
    expect(dialog, "Shift+Tab cycles within the codes dialog").toContainElement(document.activeElement as HTMLElement);
  });

  it("given recovery codes awaiting acknowledgement, when session refresh reports another pending MFA login, then clear the codes without relying on a tab message", async () => {
    // given
    const session = vi.spyOn(api, "session").mockResolvedValue(signedInMember);
    vi.spyOn(api, "config").mockResolvedValue(club);
    vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
    holdMemberPages();
    render(<RoutedShell><App /></RoutedShell>);
    await screen.findByTestId("logout");
    act(() => showRecoveryCodes(["JANE-PRIVATE-RECOVERY-CODE"], "doe.jane"));
    session.mockResolvedValue({ ...anonymous, mfaRequired: true, totpAvailable: true });
    // when
    await act(async () => { window.dispatchEvent(new Event("online")); await Promise.resolve(); });
    // then
    await waitFor(() => expect(currentRecoveryCodes()).toBeUndefined());
    expect(screen.queryByTestId("mfa-recovery-codes")).toBeNull();
  });

});

function removeTabIcons() {
  document.head.querySelectorAll('link[rel="icon"]').forEach((link) => link.remove());
}

function tabIcon() {
  return document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
}

it("given an account without member features, when it opens the dependants address, then it lands on its bookings without asking for dependants", async () => {
  // given
  vi.spyOn(api, "session").mockResolvedValue({ ...signedInMember, roles: ["EXTERNAL"], memberFeatures: false });
  vi.spyOn(api, "config").mockResolvedValue({
    clubName: "Example Tennis Club", primaryColor: "#b85c38", accentColor: "#d7e24b",
    defaultLocale: "en", supportedLocales: ["de", "en"], slotMinutes: 30, timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
  });
  vi.spyOn(api, "source").mockRejectedValue(new Error("unavailable"));
  const dependants = vi.spyOn(api, "dependants").mockResolvedValue([]);
  holdMemberPages();

  // when
  render(<RoutedShell initialEntries={["/my-dependants"]}><App /><CurrentAddress /></RoutedShell>);

  // then
  await waitFor(() => expect(screen.getByTestId("current-address")).toHaveTextContent("/my-bookings"));
  expect(dependants).not.toHaveBeenCalled();
});
