import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, type PublicCourt, type SeriesPreview } from "../api/client";
import i18n from "../i18n";
import { UnsavedChangesProvider } from "../unsaved/UnsavedChangesProvider";
import { UnsavedCount } from "../test/UnsavedCount";
import { SeriesCreatedNotice, SeriesForm } from "./SeriesForm";

const courts: PublicCourt[] = [
  { id: "court-1", number: 1, name: "Centre Court" },
  { id: "court-2", number: 2, name: null }
];

const preview: SeriesPreview = {
  creatableCount: 2, truncatedByHorizon: false, horizonLimit: null,
  occurrences: [
    { startsAt: "2026-09-07T16:00:00Z", endsAt: "2026-09-07T17:00:00Z", blockedCourtIds: [], violations: [], creatable: true },
    { startsAt: "2026-09-14T16:00:00Z", endsAt: "2026-09-14T17:00:00Z", blockedCourtIds: [], violations: [], creatable: true }
  ]
};

function show(created = vi.fn().mockResolvedValue(undefined)) {
  render(<UnsavedChangesProvider><UnsavedCount />
    <SeriesForm timeZone="Europe/Berlin" courts={courts} opened={vi.fn()} created={created} />
  </UnsavedChangesProvider>);
  return created;
}

async function describeRule(): Promise<void> {
  await userEvent.click(await screen.findByTestId("new-series"));
  await userEvent.selectOptions(await screen.findByTestId("series-courts"), ["court-1"]);
  await userEvent.selectOptions(await screen.findByTestId("series-card"), ["card-1"]);
  await userEvent.type(screen.getByTestId("series-starts-on"), "2026-09-07");
  await userEvent.type(screen.getByTestId("series-start-time"), "18:00");
  await userEvent.click(screen.getByTestId("series-weekday-MONDAY"));
}

describe("SeriesForm", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
    vi.spyOn(api, "bookingCards").mockResolvedValue([
      { id: "card-1", label: "Training", color: "#b85c38", allowedPlayerCounts: [], guestAllowed: false, guestFeeMinor: 0, externalPriceMinor: 0 }
    ]);
  });

  it("given a court without a name, when the form opens, then its number uses the product vocabulary", async () => {
    // given
    show();

    // when
    await userEvent.click(await screen.findByTestId("new-series"));

    // then
    const unnamed = screen.getByTestId("series-courts")
      .querySelector<HTMLOptionElement>('option[value="court-2"]');
    expect(unnamed).toHaveTextContent("Court 2");
    expect(unnamed).not.toHaveTextContent(/^2$/);
  });

  it("given the booking cards cannot be read, when the board tries again, then the typed series stays and the cards arrive", async () => {
    // given
    vi.mocked(api.bookingCards).mockRejectedValueOnce(new Error("unavailable"));
    show();
    await userEvent.click(await screen.findByTestId("new-series"));
    await userEvent.type(screen.getByTestId("series-start-time"), "18:00");

    // when
    await userEvent.click(await screen.findByTestId("retry-load"));

    // then
    await waitFor(() => expect(screen.getByTestId("series-card").querySelector('option[value="card-1"]')).not.toBeNull());
    expect(screen.getByTestId("series-start-time")).toHaveValue("06:00 PM");
    expect(screen.queryByTestId("load-failure")).not.toBeInTheDocument();
  });

  it("given a described series, when it is neither created nor cancelled, then it counts as unsaved work", async () => {
    // given
    show();
    await userEvent.click(await screen.findByTestId("new-series"));
    expect(screen.getByTestId("unsaved-count"), "an untouched form holds nothing").toHaveTextContent("0");

    // when
    await userEvent.click(screen.getByTestId("series-weekday-MONDAY"));

    // then
    expect(screen.getByTestId("unsaved-count")).toHaveTextContent("1");

    // when
    await userEvent.click(screen.getByTestId("cancel-series"));

    // then
    expect(screen.getByTestId("unsaved-count")).toHaveTextContent("0");
  });

  it("given the page's level-one heading, when the form opens, then its title follows one level below", async () => {
    // given
    show();

    // when
    await userEvent.click(await screen.findByTestId("new-series"));

    // then
    expect(screen.getByTestId("series-form").querySelector("#series-title"), "the form's title sits directly under the page heading").toHaveRole("heading");
    expect(screen.getByTestId("series-form").querySelector("#series-title")?.tagName, "a level skipped is a page a screen reader cannot outline").toBe("H2");
  });

  it("given focus inside the series form, when the form is cancelled, then focus returns to its opener", async () => {
    // given
    show();
    const opener = await screen.findByTestId("new-series");
    await userEvent.click(opener);
    const cancel = screen.getByTestId("cancel-series");
    cancel.focus();

    // when
    await userEvent.click(cancel);

    // then
    expect(screen.getByTestId("new-series")).toHaveFocus();
  });

  it("given the form opens, when the note is read, then it stops where the server stops", async () => {
    // when
    show();
    await userEvent.click(await screen.findByTestId("new-series"));

    // then
    expect(await screen.findByTestId("series-note")).toHaveAttribute("maxLength", "500");
  });

  it("given a rule set bounds the booking duration, when the form opens, then the duration field carries that ceiling", async () => {
    // given
    vi.spyOn(api, "bookingEligibility").mockResolvedValue({ violations: [], maxBookingMinutes: 90 });

    // when
    show();
    await userEvent.click(await screen.findByTestId("new-series"));

    // then
    await waitFor(() => expect(screen.getByTestId("series-duration")).toHaveAttribute("max", "90"));
  });

  it("given no bound is reported, when the form opens, then the duration field keeps the day-long ceiling", async () => {
    // given — absence must leave the form exactly as it was
    vi.spyOn(api, "bookingEligibility").mockResolvedValue({ violations: [] });

    // when
    show();
    await userEvent.click(await screen.findByTestId("new-series"));

    // then
    await waitFor(() => expect(screen.getByTestId("series-duration")).toHaveAttribute("max", "1440"));
  });

  it("given a rule nobody has previewed, when the form is read, then there is nothing to confirm", async () => {
    // given / when
    show();
    await describeRule();

    // then — previewing is mandatory, so the create control does not exist before one was read
    expect(screen.queryByTestId("confirm-series")).not.toBeInTheDocument();
    expect(screen.getByTestId("preview-series")).toBeEnabled();
  });

  it("given previewed occurrences, when one is dropped, then only the confirmed starts are created", async () => {
    // given
    vi.spyOn(api, "previewSeries").mockResolvedValue(preview);
    const creating = vi.spyOn(api, "createSeries")
      .mockResolvedValue({ seriesId: "series-1", bookingIds: ["booking-1"], skipped: [] });
    show();
    await describeRule();
    await userEvent.click(screen.getByTestId("preview-series"));

    // when
    await userEvent.click(await screen.findByTestId("series-occurrence-chosen-1"));
    await userEvent.click(screen.getByTestId("confirm-series"));

    // then — the rule travels again, but what is written is exactly what was offered and kept
    expect(creating).toHaveBeenCalledWith(expect.objectContaining({
      cardId: "card-1", courtIds: ["court-1"], confirmedStarts: ["2026-09-07T16:00:00Z"]
    }));
  });

  it("given an occurrence a rule blocks, when the preview is read, then it names the rule and cannot be confirmed", async () => {
    // given
    vi.spyOn(api, "previewSeries").mockResolvedValue({
      creatableCount: 1, truncatedByHorizon: false, horizonLimit: null,
      occurrences: [
        preview.occurrences[0],
        {
          startsAt: "2026-09-14T16:00:00Z", endsAt: "2026-09-14T17:00:00Z", blockedCourtIds: ["court-1"],
          violations: [{ code: "booking.rule.advanceWindow.exceeded", params: { maxDays: 14 } }], creatable: false
        }
      ]
    });
    show();
    await describeRule();

    // when
    await userEvent.click(screen.getByTestId("preview-series"));

    // then
    expect(await screen.findByTestId("series-occurrence-chosen-1")).toBeDisabled();
    expect(screen.getByTestId("series-occurrence-1")).toHaveTextContent("14");
  });

  it("given an unknown rule violation, when the preview is read, then it says this page does not know the reason yet", async () => {
    // given
    vi.spyOn(api, "previewSeries").mockResolvedValue({
      creatableCount: 0, truncatedByHorizon: false, horizonLimit: null,
      occurrences: [{
        startsAt: "2026-09-14T16:00:00Z", endsAt: "2026-09-14T17:00:00Z", blockedCourtIds: ["court-1"],
        violations: [{ code: "booking.rule.unknown", params: {} }], creatable: false
      }]
    });
    show();
    await describeRule();

    // when
    await userEvent.click(screen.getByTestId("preview-series"));

    // then
    const occurrence = await screen.findByTestId("series-occurrence-0");
    expect(occurrence).toHaveTextContent("This version of the page does not know the reason for the refusal yet.");
    expect(occurrence, "an untranslated code is not presented as a generic failure").not.toHaveTextContent("That did not work.");
  });

  it("given a date the court is already taken on, when the preview is read, then it says so rather than staying blank", async () => {
    // given — the common case carries no rule violation at all, only a court that is not free
    vi.spyOn(api, "previewSeries").mockResolvedValue({
      creatableCount: 1, truncatedByHorizon: false, horizonLimit: null,
      occurrences: [
        preview.occurrences[0],
        {
          startsAt: "2026-09-14T16:00:00Z", endsAt: "2026-09-14T17:00:00Z",
          blockedCourtIds: ["court-1"], violations: [], creatable: false
        }
      ]
    });
    show();
    await describeRule();

    // when
    await userEvent.click(screen.getByTestId("preview-series"));

    // then
    const blocked = await screen.findByTestId("series-occurrence-1");
    expect(blocked).toHaveTextContent("taken");
    expect(screen.getByTestId("series-occurrence-chosen-1")).toBeDisabled();
  });

  it("given a recurrence that runs past the horizon, when it is previewed, then the limit is named", async () => {
    // given
    vi.spyOn(api, "previewSeries").mockResolvedValue({
      ...preview, truncatedByHorizon: true, horizonLimit: "2026-12-31"
    });
    show();
    await describeRule();

    // when
    await userEvent.click(screen.getByTestId("preview-series"));

    // then — a list quietly cut short is what this refuses
    expect(await screen.findByTestId("series-truncated")).toHaveTextContent("2026-12-31");
  });

  it("given occurrences a conflict kept out, when the series is created, then the caller receives each skipped date and the duration to name them", async () => {
    // given
    const answer = { seriesId: "series-1", bookingIds: ["booking-1"], skipped: ["2026-09-14T16:00:00Z"] };
    vi.spyOn(api, "previewSeries").mockResolvedValue(preview);
    vi.spyOn(api, "createSeries").mockResolvedValue(answer);
    const created = show();
    await describeRule();
    await userEvent.click(screen.getByTestId("preview-series"));

    // when
    await userEvent.click(await screen.findByTestId("confirm-series"));

    // then
    await waitFor(() => expect(created).toHaveBeenCalledWith(answer, 60));
    expect(screen.queryByTestId("series-form"), "the form closes once the series exists").not.toBeInTheDocument();
  });

  it("given a series with a skipped date, when its notice is shown, then each skipped date is named", () => {
    // when
    const { container } = render(<SeriesCreatedNotice result={{ seriesId: "series-1", bookingIds: ["booking-1"], skipped: ["2026-09-14T16:00:00Z"] }}
      durationMinutes={60} timeZone="Europe/Berlin" />);

    // then — one blocked date does not undo the rest, and the caller has to see which one it was
    expect(container).toHaveTextContent(i18n.t("series.created", { created: 1 }));
    expect(screen.getByTestId("series-skipped")).toHaveTextContent("14");
  });

  it("given a preview already read, when the rule is changed afterwards, then it must be previewed again", async () => {
    // given
    vi.spyOn(api, "previewSeries").mockResolvedValue(preview);
    show();
    await describeRule();
    await userEvent.click(screen.getByTestId("preview-series"));
    await screen.findByTestId("confirm-series");

    // when
    await userEvent.click(screen.getByTestId("series-weekday-WEDNESDAY"));

    // then — a confirmation belongs to the rule it answered, not to the one that replaced it
    expect(screen.queryByTestId("confirm-series")).not.toBeInTheDocument();
  });

  it("given a created series, when it is done, then the list that holds it is read again", async () => {
    // given
    vi.spyOn(api, "previewSeries").mockResolvedValue(preview);
    vi.spyOn(api, "createSeries").mockResolvedValue({ seriesId: "series-1", bookingIds: ["booking-1", "booking-2"], skipped: [] });
    const created = show();
    await describeRule();
    await userEvent.click(screen.getByTestId("preview-series"));

    // when
    await userEvent.click(await screen.findByTestId("confirm-series"));

    // then
    expect(created).toHaveBeenCalled();
    expect(screen.queryByTestId("series-skipped")).not.toBeInTheDocument();
  });

  it("given exactly one occurrence chosen, when the preview offers to create it, then the button speaks of one appointment", async () => {
    // given
    vi.spyOn(api, "previewSeries").mockResolvedValue(preview);
    show();
    await describeRule();
    await userEvent.click(screen.getByTestId("preview-series"));
    await screen.findByTestId("confirm-series");

    // when
    await userEvent.click(screen.getByTestId("series-occurrence-chosen-1"));

    // then
    expect(screen.getByTestId("confirm-series")).toHaveTextContent(/^Create one appointment$/);
    await i18n.changeLanguage("de");
    expect(screen.getByTestId("confirm-series")).toHaveTextContent(/^Einen Termin anlegen$/);
    await i18n.changeLanguage("en");
  });

  it("given several occurrences chosen, when the preview offers to create them, then the button counts them", async () => {
    // given
    vi.spyOn(api, "previewSeries").mockResolvedValue(preview);
    show();
    await describeRule();

    // when
    await userEvent.click(screen.getByTestId("preview-series"));

    // then
    expect(await screen.findByTestId("confirm-series")).toHaveTextContent(/^Create 2 appointments$/);
  });

  it("given a refused preview, when the corrected rule is previewed, then the refusal leaves the form", async () => {
    // given
    vi.spyOn(api, "previewSeries").mockRejectedValueOnce(new Error("unavailable")).mockResolvedValue(preview);
    show();
    await describeRule();
    await userEvent.click(screen.getByTestId("preview-series"));
    expect(await screen.findByTestId("series-error")).toBeInTheDocument();
    expect(screen.queryByTestId("retry-load"), "the preview button repeats a refused preview").not.toBeInTheDocument();

    // when
    await userEvent.click(screen.getByTestId("preview-series"));

    // then
    expect(await screen.findByTestId("series-creatable-count")).toBeInTheDocument();
    expect(screen.queryByTestId("series-error")).not.toBeInTheDocument();
  });
});
