import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { api, type ClubConfig, type MessageEntry } from "../api/client";
import i18n from "../i18n";
import { ClubConfigurationProvider } from "../club/ClubConfigurationProvider";
import { WithClubConfiguration } from "../test/ClubConfiguration";
import { expectTableRolesIndependentOfLayout } from "../test/tableRoles";
import { AdminMessagesView } from "./AdminMessagesView";

const handedOver: MessageEntry = {
  id: "11111111-1111-1111-1111-111111111111",
  queuedAt: "2026-08-20T12:00:00Z",
  settledAt: "2026-08-20T12:00:01Z",
  kind: "CREDENTIALS_NEW_ACCOUNT",
  state: "HANDED_OVER",
  messageId: "<a-message-id@example.org>",
  reason: null,
  statusCode: null,
  personId: "22222222-2222-2222-2222-222222222222",
  personName: "Jane Doe"
};

const refused: MessageEntry = {
  ...handedOver,
  id: "33333333-3333-3333-3333-333333333333",
  state: "REFUSED",
  messageId: "<another-message-id@example.org>",
  reason: "SendFailedException",
  statusCode: "550",
  personId: "44444444-4444-4444-4444-444444444444",
  personName: "John Roe"
};

const clubConfig: ClubConfig = {
  clubName: "Example Tennis Club", primaryColor: "#000000", accentColor: "#ffffff",
  logoUrl: null, imprintUrl: null, defaultLocale: "en", supportedLocales: ["de", "en"],
  slotMinutes: 60, timeZone: "Europe/Berlin", currency: "EUR", currencyFractionDigits: 2
};

function show() {
  render(<MemoryRouter><WithClubConfiguration club={clubConfig}><AdminMessagesView /></WithClubConfiguration></MemoryRouter>);
}

function row(entryId: string): HTMLElement {
  const found = screen.getAllByTestId("message-row")
    .find((element) => element.getAttribute("data-entry-id") === entryId);
  if (!found) throw new Error(`No message row rendered for entry ${entryId}`);
  return found;
}

describe("AdminMessagesView", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
  });

  it("given the address asks for refused and failed messages, when the log is opened, then only those are read and the filter says so", async () => {
    // given
    vi.spyOn(api, "messages").mockResolvedValue({ entries: [refused], nextCursor: null });

    // when
    render(<MemoryRouter initialEntries={["/admin/messages?unsettled=true"]}>
      <WithClubConfiguration club={clubConfig}><AdminMessagesView /></WithClubConfiguration></MemoryRouter>);

    // then
    expect(await screen.findByTestId("message-row")).toHaveAttribute("data-state", "REFUSED");
    expect(api.messages).toHaveBeenCalledWith(undefined, 50, { unsettled: true });
    expect(api.messages).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("messages-unsettled-filter")).toBeChecked();
  });

  it("given an unsettled value in the address that is not true, when the log is opened, then every message is read", async () => {
    // given
    vi.spyOn(api, "messages").mockResolvedValue({ entries: [handedOver], nextCursor: null });

    // when
    render(<MemoryRouter initialEntries={["/admin/messages?unsettled=yes"]}>
      <WithClubConfiguration club={clubConfig}><AdminMessagesView /></WithClubConfiguration></MemoryRouter>);

    // then
    expect(await screen.findByTestId("message-row")).toBeInTheDocument();
    expect(api.messages).toHaveBeenCalledWith(undefined, 50, { unsettled: false });
    expect(screen.getByTestId("messages-unsettled-filter")).not.toBeChecked();
  });

  it("given a handed-over message, when the log is shown, then the row rests there and claims no delivery", async () => {
    // given
    vi.spyOn(api, "messages").mockResolvedValue({ entries: [handedOver], nextCursor: null });

    // when
    show();
    await screen.findByTestId("message-row");

    // then
    const entryRow = row(handedOver.id);
    expect(entryRow).toHaveAttribute("data-state", "HANDED_OVER");
    expect(within(entryRow).getByTestId("message-state")).toHaveTextContent("Handed over");
    expect(within(entryRow).getByTestId("message-kind"))
      .toHaveTextContent("Credentials for a new account");
    expect(within(entryRow).getByTestId("message-id")).toHaveTextContent("<a-message-id@example.org>");
    expect(screen.getByTestId("messages-handover-note")).toHaveTextContent(
      /club's mail server accepted the message.*confirm final delivery/s);
  });

  it.each([
    ["en", ["Time", "Recipient", "Message", "State", "Finding", "Message-ID"]],
    ["de", ["Zeitpunkt", "Empfänger", "Nachricht", "Stand", "Befund", "Message-ID"]]
  ])("given a message in %s, when its row is rendered, then every value shares its cell with a label hidden from screen readers", async (language, labels) => {
    // given
    await i18n.changeLanguage(language);
    vi.spyOn(api, "messages").mockResolvedValue({ entries: [refused], nextCursor: null });

    // when
    show();
    const entry = await screen.findByTestId("message-row");

    // then
    const fields = [
      ["message-label-queued-at", "message-queued-at"],
      ["message-label-recipient", "message-person-link"],
      ["message-label-kind", "message-kind"],
      ["message-label-state", "message-state"],
      ["message-label-outcome", "message-outcome"],
      ["message-label-message-id", "message-id"]
    ];
    fields.forEach(([labelId, valueId], index) => {
      const label = within(entry).getByTestId(labelId);
      expect(label, `${labelId} names its field`).toHaveTextContent(labels[index]);
      expect(label, `${labelId} is not read twice beside the column header`).toHaveAttribute("aria-hidden", "true");
      expect(label.closest("td"), `${labelId} shares its cell with ${valueId}`)
        .toContainElement(within(entry).getByTestId(valueId));
    });
  });

  it("given a message, when the log is rendered, then its table keeps its roles whatever layout the screen gives it", async () => {
    // given
    vi.spyOn(api, "messages").mockResolvedValue({ entries: [handedOver, refused], nextCursor: null });

    // when
    show();
    await screen.findAllByTestId("message-row");

    // then
    expectTableRolesIndependentOfLayout(screen.getByRole("table"));
  });

  it.each(["en", "de"])("given the state labels in %s, when they are read, then none of them claims delivery",
async (language) => {
    // given — the one claim this instance is in no position to make
    await i18n.changeLanguage(language);

    // when
    const labels = (["QUEUED", "HANDED_OVER", "REFUSED", "FAILED"] as const)
      .map((state) => i18n.t(`messages.state.${state}`));

    // then
    expect(labels).toHaveLength(4);
    labels.forEach((label) => expect(label).not.toMatch(/deliver|zugestellt|zustellung/i));
  });

  it("given a refused message, when the log is shown, then the row carries what the relay answered", async () => {
    // given
    vi.spyOn(api, "messages").mockResolvedValue({ entries: [refused], nextCursor: null });

    // when
    show();
    await screen.findByTestId("message-row");

    // then
    const entryRow = row(refused.id);
    expect(within(entryRow).getByTestId("message-outcome"))
      .toHaveTextContent("SendFailedException (550)");
  });

  it("given a refused message, when the log is shown, then the row points at the person to correct", async () => {
    // given
    vi.spyOn(api, "messages").mockResolvedValue({ entries: [refused], nextCursor: null });

    // when
    show();
    await screen.findByTestId("message-row");

    // then
    expect(within(row(refused.id)).getByTestId("message-person-link"))
      .toHaveAttribute("href", `/admin/roster/${refused.personId}`);
    expect(screen.getByTestId("messages-refused-hint")).toHaveTextContent(/check and correct it/i);
  });

  it("given a refusal on the page, when it is read, then nothing on it offers to send the message again", async () => {
    // given — a credential exists only as a hash once it has gone out, so a resend cannot work
    vi.spyOn(api, "messages").mockResolvedValue({ entries: [refused], nextCursor: null });

    // when
    show();
    await screen.findByTestId("message-row");

    // then — every control on the page navigates, and the only places it goes are readable pages
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryAllByRole("link").map((link) => link.getAttribute("href")))
      .toEqual([`/admin/roster/${refused.personId}`]);
  });

  it("given only what went wrong is asked, when the filter is set, then the log is read again for it", async () => {
    // given
    const messages = vi.spyOn(api, "messages")
      .mockResolvedValue({ entries: [handedOver], nextCursor: null });
    show();
    await screen.findByTestId("message-row");
    messages.mockResolvedValue({ entries: [refused], nextCursor: null });

    // when
    await userEvent.click(screen.getByTestId("messages-unsettled-filter"));

    // then
    await waitFor(() => expect(row(refused.id)).toBeInTheDocument());
    expect(messages).toHaveBeenLastCalledWith(undefined, 50, { unsettled: true });
    expect(screen.queryByTestId("message-row")).toHaveAttribute("data-state", "REFUSED");
  });

  it("given a further page, when more is asked for, then it is appended behind the cursor", async () => {
    // given
    const messages = vi.spyOn(api, "messages")
      .mockResolvedValue({ entries: [handedOver], nextCursor: "a-cursor" });
    show();
    await screen.findByTestId("message-row");
    messages.mockResolvedValue({ entries: [refused], nextCursor: null });

    // when
    await userEvent.click(screen.getByTestId("messages-load-more"));

    // then
    await waitFor(() => expect(screen.getAllByTestId("message-row")).toHaveLength(2));
    expect(messages).toHaveBeenLastCalledWith("a-cursor", 50, { unsettled: false });
  });

  it("given the log cannot be read, when the board tries again, then it appears without a reload", async () => {
    // given
    vi.spyOn(api, "messages").mockRejectedValueOnce(new Error("offline for a moment"))
      .mockResolvedValue({ entries: [handedOver], nextCursor: null });
    show();
    expect(await screen.findByTestId("load-failure")).toHaveTextContent(i18n.t("error.generic"));

    // when
    await userEvent.click(screen.getByTestId("retry-load"));

    // then
    expect(await screen.findByTestId("message-row")).toHaveAttribute("data-entry-id", handedOver.id);
    expect(screen.queryByTestId("load-failure"), "the failure leaves once the read succeeds").not.toBeInTheDocument();
  });

  it("given the club cannot be read, when the board tries again, then the club is asked for again", async () => {
    // given
    const config = vi.spyOn(api, "config").mockRejectedValueOnce(new Error("offline for a moment"))
      .mockResolvedValue(clubConfig);
    vi.spyOn(api, "messages").mockResolvedValue({ entries: [handedOver], nextCursor: null });
    render(<MemoryRouter><ClubConfigurationProvider><AdminMessagesView /></ClubConfigurationProvider></MemoryRouter>);
    expect(await screen.findByTestId("load-failure")).toHaveTextContent(i18n.t("error.generic"));

    // when
    await userEvent.click(screen.getByTestId("retry-load"));

    // then
    expect(await screen.findByTestId("message-row")).toHaveAttribute("data-entry-id", handedOver.id);
    expect(config, "the retry reaches the club, not only the log").toHaveBeenCalledTimes(2);
  });

  it("given nothing has been sent, when the log is shown, then it says so instead of rendering an empty table", async () => {
    // given
    vi.spyOn(api, "messages").mockResolvedValue({ entries: [], nextCursor: null });

    // when
    show();

    // then
    expect(await screen.findByTestId("messages-empty")).toHaveTextContent(
      "Messages sent by Courtside appear here. Create or change a booking to trigger the first notification."
    );
    expect(screen.queryByTestId("message-row")).not.toBeInTheDocument();
  });

  it("given no message needs attention, when filtering unsettled messages, then the empty state names how to see the log", async () => {
    // given
    vi.spyOn(api, "messages").mockResolvedValue({ entries: [], nextCursor: null });
    show();
    await screen.findByTestId("messages-empty");

    // when
    await userEvent.click(screen.getByTestId("messages-unsettled-filter"));

    // then
    expect(await screen.findByTestId("messages-empty")).toHaveTextContent(
      "Rejected or failed messages appear here. Clear the filter to view all messages."
    );
  });

  it("given the filter is ticked and unticked, when the first answer arrives last, then the list follows the checkbox", async () => {
    // given
    let answerUnsettled!: (page: { entries: MessageEntry[]; nextCursor: null }) => void;
    vi.spyOn(api, "messages")
      .mockResolvedValueOnce({ entries: [handedOver], nextCursor: null })
      .mockReturnValueOnce(new Promise((resolve) => { answerUnsettled = resolve; }))
      .mockResolvedValue({ entries: [handedOver], nextCursor: null });
    show();
    await screen.findByTestId("message-row");
    await userEvent.click(screen.getByTestId("messages-unsettled-filter"));
    await userEvent.click(screen.getByTestId("messages-unsettled-filter"));
    await screen.findByTestId("message-row");

    // when
    await act(async () => { answerUnsettled({ entries: [refused], nextCursor: null }); await Promise.resolve(); });

    // then
    expect(screen.getByTestId("message-row")).toHaveAttribute("data-entry-id", handedOver.id);
  });

  it("given a further page that failed, when the filter is ticked, then its failure does not stand in for the new read", async () => {
    // given
    vi.spyOn(api, "messages").mockResolvedValueOnce({ entries: [handedOver], nextCursor: "next" })
      .mockRejectedValueOnce(new Error("unavailable")).mockReturnValue(new Promise(() => undefined));
    show();
    await userEvent.click(await screen.findByTestId("messages-load-more"));
    await screen.findByRole("alert");

    // when
    await userEvent.click(screen.getByTestId("messages-unsettled-filter"));

    // then
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
