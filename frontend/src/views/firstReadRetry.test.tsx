import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { api } from "../api/client";
import i18n from "../i18n";
import { WithClubConfiguration } from "../test/ClubConfiguration";
import { UnsavedChangesProvider } from "../unsaved/UnsavedChangesProvider";
import { AdminDoorCodesView } from "./AdminDoorCodesView";
import { AdminGuestFeesView } from "./AdminGuestFeesView";
import { AdminImportView } from "./AdminImportView";
import { AdminAccessPointsView } from "./facility/AdminAccessPointsView";
import { AdminAvailabilityView } from "./facility/AdminAvailabilityView";
import { AdminBookingCardView } from "./facility/AdminBookingCardView";
import { AdminBookingCardsView } from "./facility/AdminBookingCardsView";
import { AdminCourtsView } from "./facility/AdminCourtsView";
import { AdminOpeningHoursView } from "./facility/AdminOpeningHoursView";
import { AdminSlotFillersView } from "./facility/AdminSlotFillersView";

type Read = "adminAccessPoints" | "adminOpeningPeriods" | "adminBookingCards" | "adminCourts" | "adminOpeningSchedule"
  | "adminParticipantCards" | "groundsDoorCodes" | "guestFees" | "importSources";

const pages: [string, Read, ReactNode][] = [
  ["access points", "adminAccessPoints", <AdminAccessPointsView configurationChanged={() => undefined} />],
  ["availability", "adminOpeningPeriods", <AdminAvailabilityView />],
  ["one booking card", "adminBookingCards", <AdminBookingCardView />],
  ["booking cards", "adminBookingCards", <AdminBookingCardsView />],
  ["courts", "adminCourts", <AdminCourtsView />],
  ["opening hours", "adminOpeningSchedule", <AdminOpeningHoursView />],
  ["slot fillers", "adminParticipantCards", <AdminSlotFillersView />],
  ["door codes", "groundsDoorCodes", <AdminDoorCodesView />],
  ["guest fees", "guestFees", <AdminGuestFeesView />],
  ["import", "importSources", <AdminImportView />]
];

beforeEach(async () => {
  vi.restoreAllMocks();
  await i18n.changeLanguage("en");
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
});

it.each(pages)("given the first read of %s fails, when the board tries again, then the page reads it again", async (_, read, page) => {
  // given
  const reading = vi.spyOn(api, read).mockRejectedValue(new Error("unavailable"));
  render(<MemoryRouter initialEntries={["/page/card-1"]}><WithClubConfiguration><UnsavedChangesProvider>
    <Routes><Route path="/page/:cardId" element={page} /></Routes>
  </UnsavedChangesProvider></WithClubConfiguration></MemoryRouter>);
  await screen.findByTestId("load-failure");
  expect(screen.queryAllByRole("status").map((status) => status.textContent), "a failed read is not still loading")
    .not.toContain(i18n.t("status.loading"));

  // when
  await userEvent.click(screen.getByTestId("retry-load"));

  // then
  await waitFor(() => expect(reading).toHaveBeenCalledTimes(2));
});
