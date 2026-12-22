import { expect, test } from "../../fixtures";
import { activate, openTheApplication, openTheSlot, rewrite, signIn, walks, writeInto } from "../../journey-walking";

test("given a booking with a mistyped guest, when the member edits it, then the corrected name and the note are kept",
  walks("session-and-own-account", "booking-participation-and-series"), async ({ page, language }) => {
    // given
    await openTheApplication(page, language);
    await signIn(page, "doe.jane");
    await expect(page.getByTestId("court-plan-view")).toBeVisible();
    await openTheSlot(page, page.locator('[data-testid="free-slot"][data-state="free"]').last());
    await activate(page.getByTestId("booking-more-summary"));
    await writeInto(page.getByTestId("guest-name"), "Richrad Mles");
    const made = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname === "/api/bookings");
    await activate(page.getByTestId("booking-submit"));
    const { id } = await (await made).json() as { id: string };
    await expect(page.getByTestId("booking-dialog")).not.toBeVisible();
    await activate(page.getByTestId("my-bookings-link"));
    await expect(page.getByTestId("my-bookings-page")).toBeVisible();

    // when
    const edit = page.getByTestId(`booking-${id}`).getByTestId("correct-booking");
    await activate(edit);
    await rewrite(page.getByTestId("correct-guest"), "Richard Miles");
    await rewrite(page.getByTestId("correct-note"), "Bring balls");
    await activate(page.getByTestId("save-correction"));

    // then
    await expect(page.getByTestId("correction-dialog")).not.toBeVisible();
    await activate(edit);
    await expect(page.getByTestId("correct-guest")).toHaveValue("Richard Miles");
    await expect(page.getByTestId("correct-note")).toHaveValue("Bring balls");
  });
