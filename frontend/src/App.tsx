import { LoadingStatus, LoadingTracker } from "./components/LoadingGroup";
import { Suspense, type ComponentProps, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { api, type ClubConfig, type SessionStatus, type SourceOffer } from "./api/client";
import { Alert } from "./components/Alert";
import { BuildIdentity, EnvironmentMarker } from "./components/BuildIdentity";
import { Preferences } from "./components/Preferences";
import { PrimaryNavigation } from "./components/PrimaryNavigation";
import { PwaLifecycle } from "./components/PwaLifecycle";
import { UnsavedChangesProvider } from "./unsaved/UnsavedChangesProvider";
import { UnsavedChangesGuard } from "./unsaved/UnsavedChangesGuard";
import { useClubConfiguration } from "./club/registry";
import { brandContrast } from "./brandColor";
import { applyAccountLocale, supportedLocale } from "./i18n";
import {
  clearPersonalBookingsOfflineData, listenForOtherClientSessionChanges, offlineMemberState
} from "./offlineBookings";
import { reachesAdministration, readsDoorCodes, readsGuestFees } from "./navigation/administrationAccess";
import { lazySurface } from "./navigation/lazySurface";
import { adminPageLoader } from "./views/adminPages";
import { currentSignInPath, returnQuery, returnSearch, returnTargetIn, signInPath } from "./navigation/returnTarget";
import { HomeView } from "./views/HomeView";
import type { AccountView as AccountSurface } from "./views/AccountView";
import type { MyBookingsPage as MyBookingsSurface } from "./views/MyBookingsPage";
import { InitialPasswordView } from "./views/InitialPasswordView";
import { LoginView } from "./views/LoginView";
import { clearRecoveryCodes } from "./security/recoveryCodes";
import { MfaProofContext, ProofOwnerContext, WebauthnProofContext } from "./security/reauthentication";
import { RecoveryCodesNotice } from "./components/RecoveryCodesNotice";
import { warnAbout } from "./api/failureWarning";
import { retryTransient } from "./api/transientRetry";

const DEFAULT_DOCUMENTATION_URL = "https://jegr78.github.io/courtside/";
const IDENTITY_PATIENCE_MS = 3_000;

// The page's own chunk starts with the router's rather than after it, which saves a round trip.
const AdminRoutes = lazySurface(() => {
  void adminPageLoader(window.location.pathname)?.().catch(() => undefined);
  return import("./views/AdminRoutes");
});
const AccountRecoveryView = lazySurface<Record<string, never>>(() =>
  import("./views/AccountRecoveryView").then((loaded) => ({ default: loaded.AccountRecoveryView })));
const RegisterView = lazySurface<Record<string, never>>(() =>
  import("./views/RegisterView").then((loaded) => ({ default: loaded.RegisterView })));
const RegistrationVerificationView = lazySurface<Record<string, never>>(() =>
  import("./views/RegistrationVerificationView").then((loaded) => ({ default: loaded.RegistrationVerificationView })));
const MyBookingsPage = lazySurface<ComponentProps<typeof MyBookingsSurface>>(() =>
  import("./views/MyBookingsPage").then((loaded) => ({ default: loaded.MyBookingsPage })));
const MyMessagesView = lazySurface<Record<string, never>>(() =>
  import("./views/MyMessagesView").then((loaded) => ({ default: loaded.MyMessagesView })));
const DependantsView = lazySurface<Record<string, never>>(() =>
  import("./views/DependantsView").then((loaded) => ({ default: loaded.DependantsView })));
const PayPalPaymentView = lazySurface<{ mode: "return" | "cancel" }>(() =>
  import("./views/PayPalPaymentView").then((loaded) => ({ default: loaded.PayPalPaymentView })));
const AccountView = lazySurface<ComponentProps<typeof AccountSurface>>(() =>
  import("./views/AccountView").then((loaded) => ({ default: loaded.AccountView })));

interface AppRoutesProps {
  session: SessionStatus;
  refreshSession: (signal?: AbortSignal) => Promise<void>;
  passwordChanged?: boolean;
  initialPasswordChanged?: (returnQuery?: string) => void;
  signedOut?: (preserveRecoveryCodes?: boolean) => void;
  configurationChanged?: (config: ClubConfig) => void;
  offline?: boolean;
}

export function AppRoutes({ session, refreshSession, passwordChanged, initialPasswordChanged, signedOut,
  configurationChanged, offline = false }: AppRoutesProps) {
  const address = useLocation();
  const { pathname } = address;
  const signInFirst = <Navigate to={signInPath(address)} replace />;
  const administrative = pathname === "/admin" || pathname.startsWith("/admin/");
  const administrator = session.roles.includes("ADMIN");
  const afterSignIn = passwordChanged && administrator ? "/admin" : "/";

  if (session.passwordChangeRequired) {
    return <Routes>
      <Route path="/initial-password" element={<InitialPasswordView changed={() => initialPasswordChanged?.(returnSearch(address.search))} />} />
      <Route path="*" element={<Navigate to={`/initial-password${returnQuery(address)}`} replace />} />
    </Routes>;
  }
  return <ProofOwnerContext value={session.username}><MfaProofContext value={Boolean(session.mfaEnabled)}><WebauthnProofContext value={Boolean(session.webauthnAvailable)}><UnsavedChangesProvider>
    <div key={session.username ?? "anonymous"} className="flex w-full flex-col items-center gap-4">
    <UnsavedChangesGuard />
    {!administrative && <PrimaryNavigation session={session} />}
    <Suspense fallback={<LoadingStatus />}>
    <Routes>
    <Route path="/" element={<HomeView session={session} offline={offline} />} />
    <Route path="/courts" element={<HomeView session={session} offline={offline} />} />
    <Route path="/account-recovery" element={session.authenticated
      ? <Navigate to="/" replace />
      : <AccountRecoveryView />} />
    <Route path="/register" element={session.authenticated
      ? <Navigate to="/" replace />
      : session.externalBookings ? <RegisterView /> : <Navigate to="/login" replace />} />
    <Route path="/registration/verify" element={session.authenticated
      ? <Navigate to="/" replace />
      : <RegistrationVerificationView />} />
    <Route path="/login" element={session.authenticated
      ? <Navigate to={returnTargetIn(address.search) ?? afterSignIn} replace />
      : <LoginView refreshSession={refreshSession} registration={Boolean(session.externalBookings)} passwordChanged={passwordChanged} mfaRequired={session.mfaRequired} totpAvailable={session.totpAvailable} webauthnAvailable={session.webauthnAvailable} />} />
    <Route path="/my-bookings" element={session.authenticated
      ? <MyBookingsPage session={session} offline={offline} />
      : signInFirst} />
    <Route path="/my-messages" element={session.authenticated
      ? <MyMessagesView />
      : signInFirst} />
    <Route path="/my-dependants" element={!session.authenticated
      ? signInFirst
      : session.memberFeatures === false ? <Navigate to="/my-bookings" replace /> : <DependantsView />} />
    <Route path="/payment/paypal/return" element={session.authenticated
      ? <PayPalPaymentView mode="return" />
      : signInFirst} />
    <Route path="/payment/paypal/cancel" element={session.authenticated
      ? <PayPalPaymentView mode="cancel" />
      : signInFirst} />
    <Route path="/account" element={session.authenticated
      ? <AccountView key={address.key} session={session} offline={offline} passwordChanged={() => initialPasswordChanged?.()}
        signedOut={(preserve) => signedOut?.(preserve)} />
      : signInFirst} />
    <Route path="/account/security" element={session.authenticated
      ? <AccountView key={address.key} session={session} offline={offline} focusSecurity passwordChanged={() => initialPasswordChanged?.()}
        signedOut={(preserve) => signedOut?.(preserve)} />
      : signInFirst} />
    {/* The role is asked once for the whole surface rather than once per destination. */}
    <Route path="/admin/*" element={!session.authenticated ? signInFirst : reachesAdministration(session)
      ? <Suspense fallback={<LoadingStatus />}>
        <AdminRoutes administrator={administrator} treasurer={readsGuestFees(session)} groundskeeper={readsDoorCodes(session)}
          managesAppointments={administrator || Boolean(session.managesAppointments)}
          createsSeries={administrator || Boolean(session.createsSeries)}
          configurationChanged={(changed) => configurationChanged?.(changed)} />
      </Suspense>
      : <Navigate to="/" replace />} />
    <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
    </div>
  </UnsavedChangesProvider></WebauthnProofContext></MfaProofContext></ProofOwnerContext>;
}

function applyBranding(config: ClubConfig) {
  document.title = config.clubName;
  document.documentElement.style.setProperty("--club-primary", config.primaryColor);
  document.documentElement.style.setProperty("--club-primary-text", contrastColor(config.primaryColor));
  document.documentElement.style.setProperty("--club-accent", config.accentColor);
  applyTabIcon(config.logoUrl ?? "/icon.svg");
  applyMeta("theme-color", config.primaryColor);
  applyMeta("apple-mobile-web-app-title", config.installedAppName ?? config.clubName);
}

function applyMeta(name: string, content: string) {
  let meta = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = name;
    document.head.appendChild(meta);
  }
  meta.content = content;
}

function applyTabIcon(href: string) {
  let icon = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!icon) {
    icon = document.createElement("link");
    icon.rel = "icon";
    document.head.appendChild(icon);
  }
  icon.removeAttribute("type");
  icon.setAttribute("href", href);
}

function contrastColor(color: string): string {
  return brandContrast(color)?.textColor ?? "#17211d";
}

function CourtsideMark({ testId = "courtside-mark", className = "h-10 w-10" }: { testId?: string; className?: string }) {
  return <svg viewBox="0 0 64 64" aria-hidden="true" data-testid={testId} className={className}>
    <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square">
      <rect x="1.25" y="1.25" width="61.5" height="61.5" rx="11" ry="11" />
      <rect x="11" y="9" width="42" height="46" />
      <line x1="20" y1="9" x2="20" y2="55" />
      <line x1="20" y1="31" x2="53" y2="31" />
      <line x1="36.5" y1="9" x2="36.5" y2="31" />
    </g>
    <path d="M11 9h9v46h-9z" fill="currentColor" />
  </svg>;
}

function FooterLink({ testId, href, label }: { testId: string; href: string; label: string }) {
  const { t } = useTranslation();
  return <a data-testid={testId} className="underline hover:no-underline" href={href} target="_blank"
    rel="noopener noreferrer">{label} <span className="sr-only">{t("footer.opensInNewTab")}</span></a>;
}

const STARTUP_SESSION_DEADLINE_MS = 5_000;

export function App() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { club, changed: configurationChanged, load: loadClub, refresh: refreshClub } = useClubConfiguration();
  const [session, setSession] = useState<SessionStatus>();
  const [source, setSource] = useState<SourceOffer>();
  const [identityStatus, setIdentityStatus] = useState<"loading" | "available" | "unavailable">("loading");
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const [sessionSlow, setSessionSlow] = useState(false);
  const [identityPatienceOver, setIdentityPatienceOver] = useState(false);
  const [pageQuiet, setPageQuiet] = useState(false);
  const [offlineClub, setOfflineClub] = useState<string>();
  const [passwordChanged, setPasswordChanged] = useState(false);
  const sessionInvalidations = useRef(0);

  const identify = useCallback((signal?: AbortSignal, repeat = true) => {
    const unavailable = (failure: unknown) => {
      warnAbout("Build identity unavailable", failure);
      setIdentityStatus("unavailable");
    };
    return (repeat ? retryTransient(() => api.source(), { signal, refused: unavailable }) : api.source())
      .then((value) => {
        setSource(value);
        setIdentityStatus("available");
      })
      .catch((failure: unknown) => {
        if (!signal?.aborted) unavailable(failure);
      });
  }, []);

  useEffect(() => {
    const patience = setTimeout(() => setIdentityPatienceOver(true), IDENTITY_PATIENCE_MS);
    return () => clearTimeout(patience);
  }, []);

  // The account's language is applied before the session is published, so the signed-in navigation
  // is painted once instead of moving its links out from under whoever is already reaching for one.
  const refreshSession = useCallback(async (signal?: AbortSignal, answered?: () => void) => {
    const requestedBefore = sessionInvalidations.current;
    const current = await api.session(signal);
    answered?.();
    signal?.throwIfAborted();
    if (requestedBefore !== sessionInvalidations.current) return;
    const accountLocale = supportedLocale(current.locale);
    if (accountLocale) {
      await applyAccountLocale(accountLocale).catch(() => undefined);
    }
    signal?.throwIfAborted();
    if (requestedBefore !== sessionInvalidations.current) return;
    if (!current.authenticated) await clearPersonalBookingsOfflineData();
    signal?.throwIfAborted();
    if (requestedBefore !== sessionInvalidations.current) return;
    if (current.mfaRequired) clearRecoveryCodes();
    setSession(current);
    setOffline(false);
  }, []);

  useEffect(() => {
    const unauthenticated = () => {
      clearRecoveryCodes();
      sessionInvalidations.current += 1;
      setOfflineClub(undefined);
      setSession({ authenticated: false, roles: [], passwordChangeRequired: false });
      void navigate(currentSignInPath());
    };
    const startupInvalidations = sessionInvalidations.current;
    const startup = new AbortController();
    const current = () => !startup.signal.aborted && startupInvalidations === sessionInvalidations.current;
    let answered = false;
    let restoring = false;
    const restoreOffline = async (failure: unknown, onlyForAMember = false) => {
      if (restoring) return;
      const member = onlyForAMember ? await offlineMemberState() : undefined;
      if (restoring || answered || !current() || (onlyForAMember && !member)) return;
      restoring = true;
      warnAbout("Session refresh failed", failure);
      setOffline(true);
      const restored = onlyForAMember ? member : await offlineMemberState();
      if (answered || !current()) return;
      setOfflineClub(restored?.clubName);
      setSession(restored?.session ?? { authenticated: false, roles: [], passwordChangeRequired: false });
    };
    // Past the deadline a member with cached bookings sees them; anybody else keeps waiting, because
    // a slow answer is not a missing session.
    const deadline = window.setTimeout(() => {
      if (answered) return;
      setSessionSlow(true);
      void restoreOffline(new Error("no answer within the startup deadline"), true);
    }, STARTUP_SESSION_DEADLINE_MS);
    void Promise.all([
      retryTransient(() => current()
        ? refreshSession(undefined, () => { answered = true; })
        : Promise.reject(new DOMException("The session changed", "AbortError")), {
        signal: startup.signal,
        refused: (failure) => {
          warnAbout("Session refresh failed", failure);
          setSessionSlow(true);
        }
      })
        .then(() => setSessionSlow(false), (failure: unknown) => current() ? restoreOffline(failure) : undefined)
        .finally(() => window.clearTimeout(deadline)),
      identify(startup.signal)
    ]);
    const stopListeningForSessionChanges = listenForOtherClientSessionChanges(unauthenticated);
    window.addEventListener("courtside:unauthenticated", unauthenticated);
    return () => {
      startup.abort();
      window.clearTimeout(deadline);
      stopListeningForSessionChanges();
      window.removeEventListener("courtside:unauthenticated", unauthenticated);
    };
  }, [identify, navigate, refreshSession]);

  // Before the paint, not after it: the club's colours would otherwise show one frame of the
  // stylesheet's own.
  useLayoutEffect(() => {
    if (club) applyBranding(club);
  }, [club]);

  const returning = useRef<AbortController>(undefined);
  useEffect(() => () => returning.current?.abort(), []);

  useEffect(() => {
    const wentOffline = () => {
      returning.current?.abort();
      setOffline(true);
    };
    // Identified before the session lifts the offline state, so an unknown build is never shown in between.
    const cameOnline = () => {
      returning.current?.abort();
      const attempt = returning.current = new AbortController();
      const invalidations = sessionInvalidations.current;
      loadClub();
      void (source ? Promise.resolve() : identify(undefined, false))
        .then(() => retryTransient(() => invalidations === sessionInvalidations.current ? refreshSession(attempt.signal) : Promise.resolve(), {
          signal: attempt.signal, refused: (failure) => warnAbout("Session refresh failed", failure)
        }))
        .catch((failure: unknown) => {
          if (attempt.signal.aborted) return;
          warnAbout("Session refresh failed", failure);
          setOffline(true);
        });
    };
    window.addEventListener("offline", wentOffline);
    window.addEventListener("online", cameOnline);
    return () => {
      window.removeEventListener("offline", wentOffline);
      window.removeEventListener("online", cameOnline);
    };
  }, [identify, loadClub, refreshSession, source]);

  function initialPasswordChanged(returnQuery = "") {
    sessionInvalidations.current += 1;
    setOfflineClub(undefined);
    flushSync(() => {
      setPasswordChanged(true);
      setSession({ authenticated: false, roles: [], passwordChangeRequired: false });
    });
    void navigate(`/login${returnQuery}`);
  }

  // The session has to be gone before the route is chosen: signing out from a role-guarded page
  // would otherwise be sent home by that page's own redirect before this one is applied.
  function signOut(preserveRecoveryCodes = false) {
    if (!preserveRecoveryCodes) clearRecoveryCodes();
    sessionInvalidations.current += 1;
    setOfflineClub(undefined);
    flushSync(() => setSession({ authenticated: false, roles: [], passwordChangeRequired: false }));
    void navigate("/login");
  }

  const authenticated = session?.authenticated ?? false;
  // The environment bar changes height once the identity has answered, so the page waits for it a while.
  const identified = identityStatus !== "loading" || offline || identityPatienceOver;

  return <div className="flex min-h-screen flex-col bg-(--cs-page) text-(--cs-text)">
    <PwaLifecycle serverVersion={source?.version} />
    <RecoveryCodesNotice session={session} signedOut={signOut} />
    <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8">
      <div className="flex items-center gap-3">
        {club?.logoUrl ? <img src={club.logoUrl} alt="" data-testid="club-logo" className="h-10 w-10 rounded-lg object-contain" /> : <CourtsideMark />}
        <span data-testid="club-brand-name" className="text-xl font-bold">{club?.clubName ?? offlineClub ?? t("app.name")}</span>
      </div>
      <Preferences authenticated={authenticated} username={offline ? undefined : session?.username}
        supported={club?.supportedLocales} signedOut={signOut} />
    </header>
    <EnvironmentMarker source={source} identityStatus={identityStatus} offline={offline} />
    {identified ? <main className="flex flex-1 items-start justify-center px-4 py-8">
      <LoadingTracker quiet={setPageQuiet}>
      <div className="flex w-full max-w-7xl flex-col items-center gap-4">
      {offline && <div data-testid="offline-status" className="w-full max-w-7xl"><Alert tone="warning">{t("status.offline")}</Alert></div>}
      {session
        ? <AppRoutes session={session} refreshSession={refreshSession} passwordChanged={passwordChanged}
          initialPasswordChanged={initialPasswordChanged} signedOut={signOut}
          configurationChanged={(changed) => {
            configurationChanged(changed);
            refreshClub();
          }} offline={offline} />
        : <>
          {sessionSlow && <div data-testid="session-slow-status" className="w-full max-w-7xl"><Alert tone="info">{t("status.sessionSlow")}</Alert></div>}
          <LoadingStatus />
        </>}
      </div>
      </LoadingTracker>
    </main> : <div className="flex-1" />}
    <footer className={`${identified && pageQuiet ? "" : "invisible "}text-muted flex flex-wrap items-center justify-center gap-x-5 gap-y-2 px-5 pt-4 pb-[max(6rem,calc(4rem+env(safe-area-inset-bottom)))] text-sm sm:pb-4`}>
      <span data-testid="footer-product-identity" className="flex items-center gap-2 font-semibold">
        <CourtsideMark testId="footer-product-mark" className="h-6 w-6" />
        {t("app.name")}
      </span>
      <BuildIdentity source={source} />
      <FooterLink testId="footer-documentation" href={club?.documentationUrl || DEFAULT_DOCUMENTATION_URL}
        label={t("footer.documentation")} />
      {club?.imprintUrl && <FooterLink testId="footer-imprint" href={club.imprintUrl} label={t("footer.imprint")} />}
      {club?.privacyUrl && <FooterLink testId="footer-privacy" href={club.privacyUrl} label={t("footer.privacy")} />}
    </footer>
  </div>;
}
