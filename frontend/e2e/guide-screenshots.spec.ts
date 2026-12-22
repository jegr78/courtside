import { readFileSync } from "node:fs";
import { type Page, type TestInfo } from "@playwright/test";
import { accessGrantsExample, connectionCheckExample, creditHoldersExample, creditLedgerExample, guestFeesExample, operatorHealthExample, payPalCaptureExample, payPalCheckExample, payPalRefundOptionsExample, payPalSettingsExample } from "./admin-examples";
import { backAtTheJourneyInstant, expect, expectAdministrationOverview, onTheVisualDay, selectPreference, test } from "./fixtures";

// The guides are read in the light theme on a page column, in the language its project names, and
// the height is the dialogue's bound: a shorter screen scrolls one and publishes it cut off.
test.use({ viewport: { width: 1280, height: 1000 } });

interface Capture {
  readonly name: string;
  readonly surface: string;
  readonly pages: Record<string, string>;
}

const catalogue = JSON.parse(readFileSync(
  new URL("../../site/screenshots/captures.json", import.meta.url), "utf8")) as {
    locales: string[];
    captures: Capture[];
  };

// The project decides the language, so one run produces both and neither depends on an
// environment variable somebody has to remember.
function localeOf(info: TestInfo): string {
  return info.project.name.replace(/^guides-/, "");
}

// A source offers the columns of the file the board picks, so the form stays empty until it has
// one, and the guide would otherwise show an empty form beside a passage about mapped columns.
const MEMBER_LIST = [
  "Number;Given;Family;Mail",
  "9001;Jane;Doe;jane.doe@example.org",
  "9002;John;Roe;john.roe@example.org"
].join("\n");

const drivers: Record<string, (page: Page, visualDate: string) => Promise<void>> = {
  "court-plan": async (page, visualDate) => {
    await page.goto("/");
    await expect(page.getByTestId("guest-guidance")).toBeVisible();
    await selectVisualDate(page, visualDate);
    await expectDesktopCourtPlanToFit(page);
  },
  "sign-in": async (page) => {
    await page.goto("/login");
    await expect(page.getByTestId("login-submit")).toBeVisible();
  },
  "account-recovery": async (page) => {
    await page.getByTestId("forgotten-credentials-link").click();
    await expect(page.getByTestId("recovery-password-submit")).toBeVisible();
  },
  "initial-password": async (page) => {
    await signIn(page, "bootstrap-admin", "password-submit");
  },
  "booking-dialog": async (page, visualDate) => {
    await selectVisualDate(page, visualDate);
    await page.locator('[data-testid="free-slot"][data-court-number="1"][data-slot="12:00"]').click();
    await expect(page.getByTestId("booking-dialog")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
  },
  "booking-kind": async (page) => {
    await expect(page.getByTestId("booking-card")).toBeVisible();
  },
  "booking-participants": async (page) => {
    await page.getByTestId("member-search").fill("Mary");
    await page.getByTestId("member-match").click();
    await page.getByTestId("booking-more-summary").click();
    await expect(page.getByTestId("guest-participants")).toBeVisible();
  },
  "waitlist-dialog": async (page, visualDate) => {
    await selectVisualDate(page, visualDate);
    await page.locator('button[data-testid="allocation"]').first().click();
    await expect(page.getByTestId("waitlist-explanation")).toBeVisible({ timeout: 10_000 });
    await page.evaluate(() => window.scrollTo(0, 0));
  },
  "my-bookings": async (page) => {
    await page.getByTestId("booking-submit").click();
    await expect(page.getByTestId("booking-dialog")).toHaveCount(0);
    await page.getByTestId("my-bookings-link").click();
    await expect(page.getByTestId("my-bookings-page")).toBeVisible();
    await expect(page.getByTestId("upcoming-bookings")).toBeVisible();
  },
  "partner-search": async (page, visualDate) => {
    await selectVisualDate(page, visualDate);
    await page.locator('[data-testid="free-slot"][data-court-number="1"][data-slot="15:00"]').click();
    await expect(page.getByTestId("booking-dialog")).toBeVisible();
    await page.getByTestId("booking-more-summary").click();
    await page.getByTestId("participant-card").first().selectOption("66666666-6666-6666-6666-666666666666");
    await page.getByTestId("booking-submit").click();
    await expect(page.getByTestId("booking-dialog")).toHaveCount(0);
    await page.getByTestId("my-bookings-link").click();
    await page.getByTestId("publish-open-place").first().click();
    await expect(page.getByTestId("withdraw-open-place").first()).toBeVisible({ timeout: 10_000 });
    await page.evaluate(() => window.scrollTo(0, 0));
  },
  "access-codes": async (page) => {
    await page.getByTestId("my-bookings-link").click();
    await expect(page.getByTestId("upcoming-bookings")).toBeVisible();
    await expect(page.getByTestId("access-code")).toHaveCount(1);
  },
  "members-door-codes": async (page) => {
    await page.getByTestId("my-bookings-link").click();
    await expect(page.getByTestId("members-door-code")).toHaveCount(1);
  },
  "paypal-return": async (page) => {
    await page.context().route("**/api/payments/paypal/orders/*/capture", (route) => route.fulfill({ json: payPalCaptureExample }));
    await page.goto("/payment/paypal/return?token=EXAMPLEORDER0000001");
    await expect(page.getByTestId("paypal-outcome")).toHaveAttribute("data-outcome", "CONFIRMED");
  },
  "correct-booking": async (page) => {
    await page.getByTestId("upcoming-bookings").getByTestId("correct-booking").first().click();
    await expect(page.getByTestId("correct-card")).toBeVisible();
  },
  "participations": async (page) => {
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("participations")).toBeVisible();
  },
  // A booking whose card has no players yet is refused before any rule is read, so the passage
  // about a rule needs a dialogue the card itself accepts.
  "refused-booking": async (page) => {
    await page.getByTestId("week-next").click();
    await page.getByTestId("week-next").click();
    await page.locator('[data-testid="free-slot"][data-court-number="1"][data-slot="12:00"]').first().click();
    await expect(page.getByTestId("booking-dialog")).toBeVisible();
    await page.getByTestId("member-search").fill("Mary");
    await page.getByTestId("member-match").click();
    await page.getByTestId("booking-submit").click();
    await expect(page.locator('[data-code="booking.rule.advanceWindow.exceeded"]')).toBeVisible();
    // The refusal also carries the reference a member would quote to their board, which is a
    // different string on every screen and belongs in no published picture.
    await page.evaluate(() => document.querySelector('[data-testid="booking-outcome"]')?.remove());
    await page.evaluate(() => window.scrollTo(0, 0));
  },
  "series-form": async (page) => {
    await page.getByTestId("administration-link").click();
    await expect(page.getByTestId("managed-appointments-page")).toBeVisible();
    await expect(page.getByTestId("new-series")).toBeVisible();
    await page.getByTestId("new-series").click();
    await expect(page.getByTestId("preview-series")).toBeVisible();
  },
  "notification-choices": async (page) => {
    await page.getByTestId("my-messages-link").click();
    await expect(page.getByTestId("my-messages-save")).toBeVisible();
    await expect(page.getByTestId("notifications-show-unread")).toBeVisible();
  },
  "account-profile": async (page) => {
    await page.getByTestId("preferences-menu").click();
    await page.getByTestId("account-link").click();
    await expect(page.getByTestId("account-profile")).toBeVisible();
  },
  "account-security": async (page) => {
    await page.getByTestId("preferences-menu").click();
    await page.getByTestId("account-link").click();
    await expect(page.getByTestId("current-password")).toBeVisible();
  },
  "admin-navigation": async (page) => {
    await page.getByTestId("administration-link").click();
    await expectAdministrationOverview(page);
    await showTheWholeNavigation(page);
  },
  // The bar appears only once something is unsaved, so a renamed court brings it on screen.
  "save-bar": async (page) => {
    await page.getByTestId("admin-courts-link").click();
    await page.locator('[data-testid^="edit-court-name-"]').first().fill("Centre Court");
    await expect(page.getByTestId("save-bar")).toBeVisible();
  },
  "admin-overview": async (page, visualDate) => {
    await onTheVisualDay(page, visualDate);
    await page.goto("/admin");
    await expectAdministrationOverview(page);
    await expect(page.getByTestId("overview-today-entry").first()).toBeVisible();
  },
  "admin-setup": async (page) => {
    await page.getByTestId("admin-setup-link").click();
    await expect(page.getByTestId("setup-progress")).toBeVisible();
  },
  "club-appearance": async (page) => {
    await page.getByTestId("admin-configuration-link").click();
    await expect(page.getByTestId("logo-url")).toBeEnabled();
  },
  "deadlines": async (page) => {
    await page.getByTestId("admin-deadlines-link").click();
    await expect(page.getByTestId("booking-reminder-hours")).toBeEnabled();
  },
  "booking-rules": async (page) => {
    await page.getByTestId("admin-rule-sets-link").click();
    await expect(page.getByTestId("rule-set-name")).toBeVisible();
  },
  "message-wording": async (page) => {
    await page.getByTestId("admin-message-wording-link").click();
    await expect(page.getByTestId("wording-body")).toBeEnabled();
  },
  "courts": async (page) => {
    await page.getByTestId("admin-courts-link").click();
    await expect(page.getByTestId("create-court")).toBeVisible();
  },
  "access-points": async (page) => {
    await page.getByTestId("admin-access-points-link").click();
    await expect(page.getByTestId("create-access-point")).toBeEnabled();
    await page.getByTestId("new-access-point-name").fill("North gate");
    await page.locator('[data-testid^="new-access-point-court-"]').first().check();
    await page.getByTestId("new-access-point-code").fill("135790");
    await page.getByTestId("create-access-point").click();
    await expect(page.locator('[data-testid^="access-point-name-"]')).toHaveText(["North gate"]);
  },
  // Winter hours scheduled ahead, so the guide shows the week list and a week that has not started.
  "opening-hours": async (page) => {
    await page.getByTestId("admin-opening-hours-link").click();
    await expect(page.getByTestId("hours-open-MONDAY")).toBeEnabled();
    await page.getByTestId("opening-hours-effective-from").fill("2026-11-02");
    for (const day of ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"]) {
      await page.getByTestId(`hours-close-${day}`).fill("20:00");
    }
    await page.getByTestId("save-opening-hours").click();
    await expect(page.getByTestId("opening-week-2026-11-02")).toBeVisible();
    await page.reload();
    await page.getByTestId("edit-opening-week-2026-11-02").click();
    await expect(page.getByTestId("hours-close-MONDAY")).toHaveValue(await page.locator("html").getAttribute("lang") === "en" ? "08:00 PM" : "20:00");
  },
  "availability": async (page) => {
    await page.getByTestId("admin-opening-hours-link").click();
    await page.getByTestId("opening-hours-exceptions-link").click();
    await expect(page.getByTestId("opening-period-form")).toBeVisible();
    await page.getByTestId("opening-period-name").fill("Winter break");
    await page.getByTestId("opening-period-starts-on").fill("2026-12-24");
    await page.getByTestId("opening-period-ends-on").fill("2026-12-26");
    await page.getByTestId("opening-period-closed-MONDAY").check();
    await page.getByTestId("save-opening-period").click();
    await expect(page.getByTestId("opening-periods")).toBeVisible();
    await page.getByTestId("court-closure-court").selectOption({ index: 1 });
    await page.getByTestId("court-closure-name").fill("Resurfacing");
    await page.getByTestId("court-closure-starts-on").fill("2026-11-16");
    await page.getByTestId("court-closure-ends-on").fill("2026-11-20");
    await page.getByTestId("save-court-closure").click();
    await expect(page.getByTestId("court-closures")).toBeVisible();
  },
  "booking-card": async (page) => {
    await page.getByTestId("admin-booking-cards-link").click();
    await expect(page.getByTestId("create-card")).toBeVisible();
    await page.getByTestId(/^card-link-/).first().click();
    await expect(page.getByTestId("card-preview")).toBeVisible();
  },
  "slot-fillers": async (page) => {
    await page.getByTestId("admin-slot-fillers-link").click();
    await expect(page.getByTestId("create-participant-card")).toBeVisible();
  },
  "membership-types": async (page) => {
    await page.getByTestId("admin-membership-types-link").click();
    await expect(page.getByTestId("create-membership-type")).toBeVisible();
  },
  "admin-roster": async (page) => {
    await page.getByTestId("admin-roster-link").click();
    await expect(page.locator('[data-testid^="roster-row-"]').first()).toBeVisible();
  },
  // The first row of the roster is the bootstrap administrator, who holds no membership, and an
  // empty panel would illustrate the passage with the one person it is not about.
  "person-membership": async (page) => {
    await page.getByTestId("roster-search").fill("Jane");
    await page.getByTestId("roster-search-submit").click();
    await expect(page.locator('[data-testid^="roster-row-"]')).toHaveCount(2);
    await page.locator('[data-testid^="person-link-"]').first().click();
    await expect(page.getByTestId("end-membership")).toBeVisible();
  },
  "import-source": async (page) => {
    await page.getByTestId("admin-import-link").click();
    await page.getByTestId("new-source").click();
    await page.getByTestId("source-file").setInputFiles({
      name: "members.csv", mimeType: "text/csv", buffer: Buffer.from(MEMBER_LIST, "utf8")
    });
    await expect(page.getByTestId("column-EXTERNAL_ID")).toContainText("Number");
    await page.getByTestId("source-key").fill("club-registry");
    await page.getByTestId("source-name").fill("Club registry");
    await page.getByTestId("column-EXTERNAL_ID").selectOption("Number");
    await page.getByTestId("column-FIRST_NAME").selectOption("Given");
    await page.getByTestId("column-LAST_NAME").selectOption("Family");
    await page.getByTestId("column-EMAIL").selectOption("Mail");
    // The typed source brings the sticky save bar, which would otherwise cover a field mid-form.
    await page.setViewportSize({ width: 1280, height: 2000 });
    await expect(page.getByTestId("save-bar")).toBeVisible();
  },
  "utilisation": async (page, visualDate) => {
    await page.getByTestId("admin-utilisation-link").click();
    await expect(page.getByTestId("utilisation-row-1")).toBeVisible();
    const lastMonth = await page.getByTestId("utilisation-period").textContent() ?? "";
    await page.getByTestId("utilisation-from").fill(visualDate);
    await page.getByTestId("utilisation-to").fill(visualDate);
    await page.getByTestId("utilisation-read").click();
    await expect(page.getByTestId("utilisation-period")).not.toHaveText(lastMonth);
    await expect(page.getByTestId("utilisation-row-1")).toBeVisible();
    await expect(page.getByTestId("statistics-confirmed")).toBeVisible();
    await expect(page.getByTestId("statistics-members-total")).toBeVisible();
    await expect(page.getByTestId("statistics-messages").getByRole("status")).toHaveCount(0);
    await expect(page.getByTestId("statistics-choice-1m")).toBeEnabled();
  },
  "operator-health": async (page) => {
    await page.context().route("**/api/admin/operator-health", (route) => route.fulfill({ json: operatorHealthExample }));
    await page.getByTestId("admin-operator-health-link").click();
    await expect(page.getByTestId("operator-check-mail"), "the example, not the live instance, is drawn").toHaveAttribute("data-state", "FAILING");
    await expect(page.getByTestId("operator-health-refresh")).toBeEnabled();
  },
  "access-grants": async (page) => {
    await page.context().route("**/api/admin/access-grants", (route) => route.fulfill({ json: accessGrantsExample }));
    await page.context().route("**/api/admin/access-control/check", (route) => route.fulfill({ json: connectionCheckExample }));
    await page.getByTestId("admin-access-grants-link").click();
    await expect(page.getByTestId("access-grant-example-failing"), "the example, not the live instance, is drawn").toHaveAttribute("data-status", "FAILING");
    await expect(page.getByTestId("access-check-keypad")).toHaveAttribute("data-outcome", "MANUAL");
  },
  "guest-fees": async (page) => {
    await page.context().route("**/api/treasury/guest-fees", (route) => route.fulfill({ json: guestFeesExample }));
    await page.getByTestId("admin-export-link").click();
    await page.getByTestId("guest-fees-open").click();
    await expect(page.getByTestId("guest-fees-row"), "the example, not the live instance, is drawn").toHaveCount(3);
    await expect(page.getByTestId("guest-fees-download")).toBeEnabled();
  },
  "credit": async (page) => {
    await page.context().route("**/api/treasury/credit/accounts", (route) => route.fulfill({ json: creditHoldersExample }));
    await page.context().route("**/api/treasury/credit/accounts/*/entries*", (route) => route.fulfill({ json: creditLedgerExample }));
    await page.context().route("**/api/treasury/paypal/refunds?*", (route) => route.fulfill({ json: payPalRefundOptionsExample }));
    await page.getByTestId("admin-credit-link").click();
    await expect(page.getByTestId("credit-holder"), "the example, not the live instance, is drawn").toHaveCount(2);
    await page.getByTestId("credit-holder-open").first().click();
    await expect(page.getByTestId("credit-entry")).toHaveCount(6);
    await expect(page.getByTestId("paypal-refund"), "the cancelled PayPal booking offers its return").toBeVisible();
    await expect(page.getByTestId("credit-form")).toBeVisible();
  },
  "paypal": async (page) => {
    await page.context().route("**/api/treasury/paypal", (route) => route.fulfill({ json: payPalSettingsExample }));
    await page.context().route("**/api/treasury/paypal/check", (route) => route.fulfill({ json: payPalCheckExample }));
    await page.getByTestId("admin-paypal-link").click();
    await expect(page.getByTestId("paypal-client-id"), "the example, not the live instance, is drawn")
      .toHaveValue("example-sandbox-client");
    await page.getByTestId("paypal-check").click();
    await expect(page.getByTestId("paypal-check-result")).toBeVisible();
  },
  "retention": async (page) => {
    await page.getByTestId("admin-retention-link").click();
    for (const [category, months] of [["BOOKINGS", "24"], ["FORMER_MEMBERS", "12"]]) {
      await page.getByTestId(`retention-months-${category}`).fill(months);
      await page.getByTestId(`retention-save-${category}`).click();
      await expect(page.getByTestId(`retention-state-${category}`)).toHaveAttribute("data-configured", "true");
    }
    await expect(page.getByTestId("retention-preview")).toBeEnabled();
    await expect(page.getByTestId("retention-success")).toBeVisible();
  }
};

test("the court plan every visitor sees is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));

  // when / then
  await capture(page, "court-plan", journeyService.visualDate);
});

test("every surface a member reaches without a password is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));

  // when / then
  await capture(page, "sign-in", journeyService.visualDate);
  await capture(page, "account-recovery", journeyService.visualDate);
  await capture(page, "initial-password", journeyService.visualDate);
});

test("every surface a booking passes through is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "doe.jane", "court-plan-view");

  // when / then
  await capture(page, "booking-dialog", journeyService.visualDate);
  await capture(page, "booking-kind", journeyService.visualDate);
  await capture(page, "booking-participants", journeyService.visualDate);
  await capture(page, "my-bookings", journeyService.visualDate);
  await capture(page, "correct-booking", journeyService.visualDate);
  await capture(page, "participations", journeyService.visualDate);
});

test("the access code a member receives with a booking is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "doe.jane", "court-plan-view");
  const cardId = await bookCourtThree(page, journeyService.visualDate);
  await signOut(page);
  await signIn(page, "configuration-admin", "court-plan-view");
  await grantAccessThroughNorthGate(page, cardId);
  await signOut(page);
  await signIn(page, "doe.jane", "court-plan-view");

  // when / then
  await capture(page, "access-codes", journeyService.visualDate);
});

test("the door code every member sees is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "configuration-admin", "court-plan-view");
  await openClubhouseDoorToMembers(page);
  await signOut(page);
  await signIn(page, "doe.jane", "court-plan-view");

  // when / then
  await capture(page, "members-door-codes", journeyService.visualDate);
});

test("the waitlist a member joins for a taken court is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "doe.jane", "court-plan-view");

  // when / then
  await capture(page, "waitlist-dialog", journeyService.visualDate);
});

test("the open place a member offers from their booking is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "doe.jane", "court-plan-view");

  // when / then
  await capture(page, "partner-search", journeyService.visualDate);
});

test("the refusal a booking rule writes is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "doe.jane", "court-plan-view");

  // when / then
  await capture(page, "refused-booking", journeyService.visualDate);
});

test("the return from PayPal a player has paid at is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "doe.jane", "court-plan-view");

  // when / then
  await capture(page, "paypal-return", journeyService.visualDate);
});

test("the series a trainer arranges is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "trainer.doe", "court-plan-view");

  // when / then
  await capture(page, "series-form", journeyService.visualDate);
});

test("every surface a member decides about their own account on is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "doe.jane", "court-plan-view");

  // when / then
  await capture(page, "notification-choices", journeyService.visualDate);
  await capture(page, "account-profile", journeyService.visualDate);
  await capture(page, "account-security", journeyService.visualDate);
});

test("every surface the club's own configuration shows is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "configuration-admin", "court-plan-view");

  // when / then
  await capture(page, "admin-navigation", journeyService.visualDate);
  await capture(page, "admin-overview", journeyService.visualDate);
  await backAtTheJourneyInstant(page);
  await capture(page, "admin-setup", journeyService.visualDate);
  await capture(page, "club-appearance", journeyService.visualDate);
  await capture(page, "deadlines", journeyService.visualDate);
  await capture(page, "booking-rules", journeyService.visualDate);
  await capture(page, "message-wording", journeyService.visualDate);
});

test("every surface the facility is described on is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "configuration-admin", "court-plan-view");
  await page.getByTestId("administration-link").click();

  // when / then
  await capture(page, "courts", journeyService.visualDate);
  await capture(page, "access-points", journeyService.visualDate);
  await capture(page, "opening-hours", journeyService.visualDate);
  await capture(page, "availability", journeyService.visualDate);
  await capture(page, "booking-card", journeyService.visualDate);
  await capture(page, "slot-fillers", journeyService.visualDate);
  await capture(page, "save-bar", journeyService.visualDate);
});

test("every surface the members are kept on is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "configuration-admin", "court-plan-view");
  await page.getByTestId("administration-link").click();

  // when / then
  await capture(page, "membership-types", journeyService.visualDate);
  await capture(page, "admin-roster", journeyService.visualDate);
  await capture(page, "person-membership", journeyService.visualDate);
});

test("the source a board reads its member list from is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "configuration-admin", "court-plan-view");
  await page.getByTestId("administration-link").click();

  // when / then
  await capture(page, "import-source", journeyService.visualDate);
});

test("the record a board reads its own club from is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "configuration-admin", "court-plan-view");
  await page.getByTestId("administration-link").click();

  // when / then
  await capture(page, "utilisation", journeyService.visualDate);
});

test("the overview a board reads the instance's own health from is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "configuration-admin", "court-plan-view");
  await page.getByTestId("administration-link").click();

  // when / then
  await capture(page, "operator-health", journeyService.visualDate);
});

test("the grants an access-control system holds per booking are captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "configuration-admin", "court-plan-view");
  await page.getByTestId("administration-link").click();

  // when / then
  await capture(page, "access-grants", journeyService.visualDate);
});

test("the guest fees a treasurer settles are captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "configuration-admin", "court-plan-view");
  await page.getByTestId("administration-link").click();

  // when / then
  await capture(page, "guest-fees", journeyService.visualDate);
});

test("the credit a treasurer keeps for external players is captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "configuration-admin", "court-plan-view");
  await page.getByTestId("administration-link").click();

  // when / then
  await capture(page, "credit", journeyService.visualDate);
});

test("the PayPal credentials a treasurer keeps are captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "configuration-admin", "court-plan-view");
  await page.getByTestId("administration-link").click();

  // when / then
  await capture(page, "paypal", journeyService.visualDate);
});

test("the periods a board keeps personal records for are captured", async ({ page, journeyService }, info) => {
  // given
  await prepare(page, localeOf(info));
  await signIn(page, "configuration-admin", "court-plan-view");
  await page.getByTestId("administration-link").click();

  // when / then
  await capture(page, "retention", journeyService.visualDate);
});

async function prepare(page: Page, locale: string): Promise<void> {
  await page.goto("/");
  await selectPreference(page, "#locale-preference", locale);
  await selectPreference(page, "#theme-preference", "light");
}

async function capture(page: Page, name: string, visualDate: string): Promise<void> {
  const declared = catalogue.captures.find((entry) => entry.name === name);
  if (declared === undefined) throw new Error(`No catalogue entry for ${name}`);
  const size = page.viewportSize();
  await drivers[name](page, visualDate);
  const surface = page.getByTestId(declared.surface);
  await surface.page().evaluate(() => document.fonts.ready);
  await expect(surface).toHaveScreenshot(`${name}.png`, { animations: "disabled", caret: "hide" });
  if (size !== null) await page.setViewportSize(size);
}

// A guide shows every destination, so the window grows until the navigation's own frame no longer scrolls.
async function showTheWholeNavigation(page: Page): Promise<void> {
  const body = page.getByTestId("admin-navigation-scroll");
  const hidden = () => body.evaluate((element) => element.scrollHeight - element.clientHeight);
  for (let overflow = await hidden(), grown = 0; overflow > 0 && grown < 5; overflow = await hidden(), grown++) {
    const size = page.viewportSize();
    if (size === null) break;
    await page.setViewportSize({ width: size.width, height: size.height + overflow });
  }
  await expect.poll(hidden, { message: "every destination is in the picture", timeout: 10_000 }).toBe(0);
}

// A one-time password leads to the page that replaces it and nowhere else, so what the sign-in
// reaches is the account's own answer rather than always the plan.
async function signIn(page: Page, username: string, landing: string): Promise<void> {
  await page.goto("/login");
  await page.getByTestId("username").fill(username);
  await page.getByTestId("password").fill("temporary-password");
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId(landing)).toBeVisible();
}

async function signOut(page: Page): Promise<void> {
  await page.getByTestId("preferences-menu").click();
  await page.getByTestId("logout").click();
  await expect(page.getByTestId("login-view").or(page.getByTestId("court-plan-view"))).toBeVisible();
}

// Court 3 carries no other booking of this member, so the code reaches exactly one booking.
async function bookCourtThree(page: Page, visualDate: string): Promise<string> {
  await selectVisualDate(page, visualDate);
  await page.locator('[data-testid="free-slot"][data-court-number="3"][data-slot="15:00"]').click();
  await expect(page.getByTestId("booking-dialog")).toBeVisible();
  await expect(page.getByTestId("booking-card")).not.toHaveValue("");
  const cardId = await page.getByTestId("booking-card").inputValue();
  await page.getByTestId("member-search").fill("Mary");
  await page.getByTestId("member-match").click();
  await page.getByTestId("booking-submit").click();
  await expect(page.getByTestId("booking-dialog")).toHaveCount(0);
  return cardId;
}

async function grantAccessThroughNorthGate(page: Page, cardId: string): Promise<void> {
  await page.getByTestId("administration-link").click();
  await page.getByTestId("admin-access-points-link").click();
  await expect(page.getByTestId("create-access-point")).toBeEnabled();
  const courts = await page.evaluate(async () =>
    (await fetch("/api/admin/courts")).json() as Promise<{ id: string; number: number }[]>);
  const courtThree = courts.find((court) => court.number === 3);
  if (courtThree === undefined) throw new Error("The journey club has no court 3");
  await page.getByTestId("new-access-point-name").fill("North gate");
  await page.getByTestId(`new-access-point-court-${courtThree.id}`).check();
  await page.getByTestId("new-access-point-code").fill("135790");
  await page.getByTestId("create-access-point").click();
  await expect(page.locator('[data-testid^="access-point-name-"]')).toHaveText(["North gate"]);
  await page.getByTestId("admin-booking-cards-link").click();
  await page.getByTestId(`card-link-${cardId}`).click();
  await page.getByTestId("card-grants-access").check();
  await page.getByTestId("save-card").click();
  await expect(page.getByTestId("admin-save-success")).toBeVisible();
}

async function openClubhouseDoorToMembers(page: Page): Promise<void> {
  await page.getByTestId("administration-link").click();
  await page.getByTestId("admin-access-points-link").click();
  await expect(page.getByTestId("create-access-point")).toBeEnabled();
  await page.getByTestId("new-access-point-name").fill("Clubhouse door");
  await page.getByTestId("new-access-point-code").fill("246802");
  await page.getByTestId("new-access-point-open-to-members").check();
  await page.getByTestId("create-access-point").click();
  await expect(page.locator('[data-testid^="access-point-open-to-members-"]')).toHaveCount(1);
}

async function selectVisualDate(page: Page, date: string): Promise<void> {
  await expect(page.getByTestId("week-grid")).toBeVisible();
  const day = page.getByTestId(`day-selector-${date}`);
  if (await day.count() === 0) {
    await page.getByTestId("week-next").click();
  }
  await day.click();
}

async function expectDesktopCourtPlanToFit(page: Page): Promise<void> {
  const layout = await page.getByTestId("court-plan-view").evaluate((plan) => {
    const planBounds = plan.getBoundingClientRect();
    const elements = [
      plan.querySelector('[data-testid="week-date"]'),
      ...plan.querySelectorAll('[data-testid^="day-selector-"]'),
      plan.querySelector('[data-testid="week-grid"]')
    ].filter((element): element is Element => element !== null);
    return {
      documentFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      elementsFit: elements.every((element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.left >= planBounds.left && bounds.right <= planBounds.right;
      })
    };
  });
  expect(layout).toEqual({ documentFits: true, elementsFit: true });
}
