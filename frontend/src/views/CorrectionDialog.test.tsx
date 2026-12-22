import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CorrectableBooking, PublicBookingCard } from "../api/client";
import i18n from "../i18n";
import { CorrectionDialog } from "./CorrectionDialog";

const booking: CorrectableBooking = {
  bookingId: "b1", seriesId: null, note: "Old note", guestNamesOpen: true, cardId: "c1", cardLabel: "Member booking", cardOpen: true,
  guests: [{ participantId: "g1", guestName: "Richrad Mles" }, { participantId: "g2", guestName: "Mary Major" }]
};

const card = (id: string, label: string): PublicBookingCard => ({
  id, label, color: "#176b55", allowedPlayerCounts: [2, 4], guestAllowed: true, guestFeeMinor: 500, externalPriceMinor: 0
});

function show(found: Partial<CorrectableBooking> = {}, save = vi.fn().mockResolvedValue(undefined)) {
  const completed = vi.fn().mockResolvedValue(undefined);
  render(<CorrectionDialog read={() => Promise.resolve({ ...booking, ...found })} readCards={() => Promise.resolve([card("c1", "Member booking"), card("c2", "Training")])} save={save} closed={vi.fn()} completed={completed} />);
  return { save, completed };
}

describe("CorrectionDialog", () => {
  beforeEach(() => i18n.changeLanguage("en"));
  afterEach(() => vi.restoreAllMocks());

  it("given a mistyped guest, when only that name is corrected, then nothing else is sent", async () => {
    // given
    const { save, completed } = show();
    const [guest] = await screen.findAllByTestId("correct-guest");
    expect(screen.getByTestId("save-correction")).toBeDisabled();

    // when
    await userEvent.clear(guest);
    expect(screen.getByTestId("save-correction"), "a guest keeps a name").toBeDisabled();
    await userEvent.type(guest, " Richard Miles ");
    await userEvent.click(screen.getByTestId("save-correction"));

    // then
    await waitFor(() => expect(completed).toHaveBeenCalled());
    expect(save).toHaveBeenCalledExactlyOnceWith({ scope: "THIS", guests: [{ participantId: "g1", guestName: "Richard Miles" }] });
  });

  it("given a note, when it is emptied, then the empty text is sent and removes it", async () => {
    // given
    const { save } = show();

    // when
    await userEvent.clear(await screen.findByTestId("correct-note"));
    await userEvent.click(screen.getByTestId("save-correction"));

    // then
    expect(save).toHaveBeenCalledExactlyOnceWith({ scope: "THIS", note: "" });
  });

  it("given a date of a series, when the whole series is chosen, then its note can be spread unchanged", async () => {
    // given
    const { save } = show({ seriesId: "s1", guests: [] });

    // when
    await userEvent.click(await screen.findByTestId("scope-WHOLE_SERIES"));
    await userEvent.click(screen.getByTestId("save-correction"));

    // then
    expect(save).toHaveBeenCalledExactlyOnceWith({ scope: "WHOLE_SERIES", note: "Old note" });
  });

  it("given a booking that has started, when its booker opens it, then the note is open and the guests are not", async () => {
    // when
    show({ guestNamesOpen: false });

    // then
    expect(await screen.findByTestId("correct-note")).toBeEnabled();
    screen.getAllByTestId("correct-guest").forEach((guest) => expect(guest).toBeDisabled());
    expect(screen.getByTestId("guest-names-closed")).toBeVisible();
    expect(screen.queryByTestId("scope-THIS")).not.toBeInTheDocument();
  });

  it("given a refused correction, when it is saved, then the dialog keeps the text and says why", async () => {
    // given
    const { completed } = show({}, vi.fn().mockRejectedValue(new Error("offline")));
    await userEvent.type(await screen.findByTestId("correct-note"), " and shoes");

    // when
    await userEvent.click(screen.getByTestId("save-correction"));

    // then
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByTestId("correct-note")).toHaveValue("Old note and shoes");
    expect(completed).not.toHaveBeenCalled();
  });

  it("given a stored name with a space at its end, when only the note is corrected after the start, then no guest is sent", async () => {
    // given
    const { save } = show({ guestNamesOpen: false, guests: [{ participantId: "g1", guestName: "Richard Miles " }] });

    // when
    await userEvent.type(await screen.findByTestId("correct-note"), "!");
    await userEvent.click(screen.getByTestId("save-correction"));

    // then
    expect(save).toHaveBeenCalledExactlyOnceWith({ scope: "THIS", note: "Old note!" });
  });

  it("given a save that has not answered, when Escape is pressed, then the dialog stays until it has", async () => {
    // given
    const closed = vi.fn();
    render(<CorrectionDialog read={() => Promise.resolve(booking)} readCards={() => Promise.resolve([])} save={() => new Promise(() => undefined)} closed={closed} completed={vi.fn()} />);
    await userEvent.type(await screen.findByTestId("correct-note"), "!");
    await userEvent.click(screen.getByTestId("save-correction"));

    // when
    await userEvent.keyboard("{Escape}");

    // then
    expect(closed).not.toHaveBeenCalled();
  });

  it("given a date of a series, when only the card changes for the whole series, then the notes of the other dates are not sent along", async () => {
    // given
    const { save } = show({ seriesId: "s1" });

    // when
    await userEvent.selectOptions(await screen.findByTestId("correct-card"), "c2");
    expect(screen.getByTestId("correct-card-fee"), "the guests owe another fee").toBeVisible();
    await userEvent.click(screen.getByTestId("scope-WHOLE_SERIES"));
    await userEvent.click(screen.getByTestId("save-correction"));

    // then
    expect(save).toHaveBeenCalledExactlyOnceWith({ scope: "WHOLE_SERIES", cardId: "c2" });
  });

  it("given a booking whose card is fixed, when it is opened, then its card is shown and closed", async () => {
    // when
    show({ cardOpen: false });

    // then
    expect(await screen.findByTestId("correct-card")).toBeDisabled();
    expect(screen.getByTestId("correct-card-charged"), "the reason is said").toBeVisible();
    expect(screen.getByTestId("correct-card")).toHaveValue("c1");
  });

  it("given a date of a series that has started, when its booker chooses the following ones, then their card can change and going back drops the choice", async () => {
    // given
    show({ seriesId: "s1", guestNamesOpen: false, cardOpen: false, guests: [] });
    expect(await screen.findByTestId("correct-card")).toBeDisabled();

    // when
    await userEvent.click(screen.getByTestId("scope-THIS_AND_FOLLOWING"));
    await userEvent.selectOptions(screen.getByTestId("correct-card"), "c2");

    // then
    expect(screen.getByTestId("correct-card")).toHaveValue("c2");

    // when
    await userEvent.click(screen.getByTestId("scope-THIS"));

    // then
    expect(screen.getByTestId("correct-card")).toBeDisabled();
    expect(screen.getByTestId("correct-card")).toHaveValue("c1");
  });
});
