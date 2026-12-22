import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, type ClubConfig } from "../api/client";
import i18n from "../i18n";
import { parseMinor } from "../money";
import { knownClubTimeZone } from "../time/clubZone";
import { ClubConfigurationProvider } from "./ClubConfigurationProvider";
import { useClubConfiguration } from "./registry";

const club: ClubConfig = {
  clubName: "Example Tennis Club", primaryColor: "#b85c38", accentColor: "#d7e24b",
  defaultLocale: "en", supportedLocales: ["de", "en"], slotMinutes: 30, timeZone: "Pacific/Auckland", currency: "EUR", currencyFractionDigits: 2
};

// The element appears only once there is something to say, so a test that waits for it waits for
// the answer rather than for a placeholder that was on screen from the first render.
function Zone({ testId }: { testId: string }) {
  const { club: held, error } = useClubConfiguration();
  const answer = error ?? held?.timeZone;
  return answer ? <p data-testid={testId}>{answer}</p> : null;
}

function Saver() {
  const { changed } = useClubConfiguration();
  return <button data-testid="report-change" type="button" onClick={() => changed({ ...club, timeZone: "Europe/Berlin" })}>save</button>;
}

function Logo() {
  const { club: held } = useClubConfiguration();
  return held?.logoUrl ? <p data-testid="logo">{held.logoUrl}</p> : null;
}

function Refresher() {
  const { refresh } = useClubConfiguration();
  return <button data-testid="refresh" type="button" onClick={() => refresh()}>refresh</button>;
}

function show(children: ReactNode) {
  return render(<ClubConfigurationProvider>{children}</ClubConfigurationProvider>);
}

describe("ClubConfiguration", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
  });

  it("given a club in another time zone, when its configuration arrives, then texts outside a component use the club's", async () => {
    // given
    vi.spyOn(api, "config").mockResolvedValue(club);

    // when
    show(<Zone testId="zone" />);
    await screen.findByTestId("zone");

    // then
    expect(knownClubTimeZone()).toBe("Pacific/Auckland");
  });

  it("given a club charging in leks, when its configuration arrives, then amounts are read with the server's fraction digits", async () => {
    // given
    vi.spyOn(api, "config").mockResolvedValue({ ...club, currency: "ALL", currencyFractionDigits: 2 });

    // when
    show(<Zone testId="zone" />);
    await screen.findByTestId("zone");

    // then
    expect(parseMinor("15,50", "ALL"), "the browser alone knows no fraction for leks").toBe(1550);
  });

  it("given two views that need the club, when both are shown, then the configuration is asked for once", async () => {
    // given
    const asked = vi.spyOn(api, "config").mockResolvedValue(club);

    // when
    show(<><Zone testId="first" /><Zone testId="second" /></>);

    // then
    expect(await screen.findByTestId("first")).toHaveTextContent("Pacific/Auckland");
    expect(screen.getByTestId("second")).toHaveTextContent("Pacific/Auckland");
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("given a saved configuration, when the page that saved it reports the change, then every view reads it without asking again", async () => {
    // given
    const asked = vi.spyOn(api, "config").mockResolvedValue(club);
    show(<><Zone testId="first" /><Saver /></>);
    expect(await screen.findByTestId("first")).toHaveTextContent("Pacific/Auckland");

    // when
    await userEvent.click(screen.getByTestId("report-change"));

    // then
    expect(screen.getByTestId("first")).toHaveTextContent("Europe/Berlin");
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("given a change an administration page reported, when the club is refreshed, then the URLs only the server derives replace the reported ones", async () => {
    // given
    const asked = vi.spyOn(api, "config").mockResolvedValue(club);
    show(<><Logo /><Saver /><Refresher /></>);
    await waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByTestId("report-change"));
    asked.mockResolvedValue({ ...club, logoUrl: "/api/public/config/logo/header?v=variant" });

    // when
    await userEvent.click(screen.getByTestId("refresh"));

    // then
    expect(await screen.findByTestId("logo")).toHaveTextContent("/api/public/config/logo/header?v=variant");
    expect(asked, "a refresh reads the public configuration again").toHaveBeenCalledTimes(2);
  });

  it("given a club nobody can read, when a view needs it, then the failure is reported rather than a substitute time zone", async () => {
    // given
    vi.spyOn(api, "config").mockRejectedValue(new Error("unreachable"));

    // when
    show(<Zone testId="first" />);

    // then
    expect(await screen.findByTestId("first")).toHaveTextContent(i18n.t("error.generic"));
  });

  it("given a reported failure, when the reader changes language, then the message follows them", async () => {
    // given
    vi.spyOn(api, "config").mockRejectedValue(new Error("unreachable"));
    show(<Zone testId="first" />);
    expect(await screen.findByTestId("first")).toHaveTextContent("That did not work. Please try again.");

    // when
    await act(() => i18n.changeLanguage("de"));

    // then
    expect(screen.getByTestId("first")).toHaveTextContent("Das hat nicht funktioniert. Bitte versuche es erneut.");
  });

  it("given a load that failed, when the next view is shown, then the club is asked for again", async () => {
    // given
    const asked = vi.spyOn(api, "config").mockRejectedValue(new Error("unreachable"));
    const { rerender } = show(<Zone testId="first" />);
    expect(await screen.findByTestId("first")).toHaveTextContent(i18n.t("error.generic"));
    asked.mockResolvedValue(club);

    // when
    rerender(<ClubConfigurationProvider><Zone testId="first" /><Zone testId="second" /></ClubConfigurationProvider>);

    // then
    await waitFor(() => expect(screen.getByTestId("second")).toHaveTextContent("Pacific/Auckland"));
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("given the server refuses the club for a passing reason, when it answers again, then the club arrives without another view asking", async () => {
    // given
    vi.useFakeTimers();
    const asked = vi.spyOn(api, "config")
      .mockRejectedValueOnce(new ApiError(503, { type: "urn:courtside:error:database-lock-unavailable", title: "Busy", status: 503 }, 1))
      .mockResolvedValue(club);
    show(<Zone testId="first" />);
    await act(() => vi.advanceTimersByTimeAsync(0));

    // when
    await act(() => vi.advanceTimersByTimeAsync(1_000));

    // then
    expect(screen.getByTestId("first"), "the repeated read replaces the refusal").toHaveTextContent("Pacific/Auckland");
    expect(asked).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("given a pending repeat, when the provider goes away, then the club is not asked for again", async () => {
    // given
    vi.useFakeTimers();
    const asked = vi.spyOn(api, "config").mockRejectedValue(new ApiError(503));
    const { unmount } = show(<Zone testId="first" />);
    await act(() => vi.advanceTimersByTimeAsync(0));

    // when
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(60_000));

    // then
    expect(asked, "a repeat for a provider that is gone answers nobody").toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it("given a strict development render, when the first read is refused, then the club still arrives", async () => {
    // given
    vi.useFakeTimers();
    const asked = vi.spyOn(api, "config").mockRejectedValueOnce(new ApiError(503, undefined, 1)).mockResolvedValue(club);

    // when
    render(<StrictMode><ClubConfigurationProvider><Zone testId="first" /></ClubConfigurationProvider></StrictMode>);
    await act(() => vi.advanceTimersByTimeAsync(1_000));

    // then
    expect(screen.getByTestId("first"), "a read the remount abandoned is asked again").toHaveTextContent("Pacific/Auckland");
    expect(asked).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("given a passing refusal, when the club is repeated, then no failure is shown meanwhile", async () => {
    // given
    vi.useFakeTimers();
    vi.spyOn(api, "config").mockRejectedValueOnce(new ApiError(503, undefined, 1)).mockResolvedValue(club);

    // when
    show(<Zone testId="first" />);
    await act(() => vi.advanceTimersByTimeAsync(0));

    // then
    expect(screen.queryByTestId("first"), "a failure with a retry button would offer a retry that is already under way").not.toBeInTheDocument();
    vi.useRealTimers();
  });
});
