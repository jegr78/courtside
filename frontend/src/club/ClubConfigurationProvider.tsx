import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { api, type ClubConfig } from "../api/client";
import { problemMessage } from "../api/problem-message";
import { retryTransient } from "../api/transientRetry";
import { rememberFractionDigits } from "../money";
import { rememberClubTimeZone } from "../time/clubZone";
import { ClubConfigurationContext } from "./registry";

function rememberFormats(club: ClubConfig): void {
  rememberFractionDigits(club.currency, club.currencyFractionDigits);
  rememberClubTimeZone(club.timeZone);
}

export function ClubConfigurationProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [club, setClub] = useState<ClubConfig>();
  const [failure, setFailure] = useState<{ thrown: unknown }>();
  const held = useRef(false);
  const asking = useRef(false);
  const mounted = useRef(new AbortController());

  useEffect(() => {
    if (mounted.current.signal.aborted) mounted.current = new AbortController();
    const lifetime = mounted.current;
    return () => lifetime.abort();
  }, []);

  // Refs rather than state, so several views mounting within one render pass cannot each walk past
  // the guard and send the same request.
  const load = useCallback(function ask() {
    if (held.current || asking.current) return;
    asking.current = true;
    setFailure(undefined);
    const { signal } = mounted.current;
    void retryTransient(() => api.config(), { signal })
      .then((value) => {
        held.current = true;
        rememberFormats(value);
        setClub(value);
      })
      .catch((thrown: unknown) => {
        if (!signal.aborted) setFailure({ thrown });
      })
      .finally(() => {
        asking.current = false;
        // A strict remount asks while the abandoned read still holds the guard.
        if (signal.aborted && !mounted.current.signal.aborted) ask();
      });
  }, []);

  // An administration page reports the stored logo, while the header reads the server's smaller variant.
  const refresh = useCallback(() => {
    void api.config()
      .then((value) => {
        rememberFormats(value);
        setClub((current) => current ? { ...current, logoUrl: value.logoUrl } : value);
      })
      .catch(() => undefined);
  }, []);

  const changed = useCallback((value: ClubConfig) => {
    held.current = true;
    rememberFormats(value);
    setClub(value);
    setFailure(undefined);
  }, []);

  // The failure is kept rather than its message, so a reader who switches language is answered in
  // the one they switched to.
  const error = failure ? problemMessage(failure.thrown, t) : undefined;
  const configuration = useMemo(() => ({ club, error, changed, load, refresh }), [club, error, changed, load, refresh]);
  return <ClubConfigurationContext value={configuration}>{children}</ClubConfigurationContext>;
}
