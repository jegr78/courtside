import { expect, selectPreference, test } from "./fixtures";

async function install(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
}

async function cachedApiPaths(page: import("@playwright/test").Page) {
  const cachedRequests = await page.evaluate(async () => {
    const names = await caches.keys();
    const requests = await Promise.all(names.map(async (name) => (await caches.open(name)).keys()));
    return requests.flat().map((request) => request.url);
  });
  return cachedRequests.filter((url) => new URL(url).pathname.startsWith("/api/"))
    .map((url) => new URL(url).pathname).toSorted();
}

async function cachedPersonalBookingContract(page: import("@playwright/test").Page, pathname = "/api/my/bookings") {
  return page.evaluate(async (cachedPath) => {
    const cache = await caches.open("courtside-personal-bookings");
    const control = await caches.open("courtside-personal-bookings-control");
    const requests = (await cache.keys()).filter((request) => new URL(request.url).pathname === cachedPath);
    const response = requests[0] ? await cache.match(requests[0]) : undefined;
    const marker = await control.match("/.courtside/personal-bookings-generation");
    const body: unknown = await response?.json();
    if (requests.length !== 1 || typeof body !== "object" || body === null
      || !("items" in body) || !Array.isArray(body.items)) return undefined;
    return {
      requestPath: `${new URL(requests[0].url).pathname}${new URL(requests[0].url).search}`,
      pageKeys: Object.keys(body).sort(),
      clubName: "clubName" in body ? body.clubName : undefined,
      cachedAt: Number(response?.headers.get("x-courtside-cached-at")),
      cachedGeneration: response?.headers.get("x-courtside-cache-generation"),
      currentGeneration: await marker?.text(),
      itemKeys: body.items.map((booking: unknown) =>
        typeof booking === "object" && booking !== null ? Object.keys(booking).sort() : []),
      readAt: Date.now(),
      itemEnds: body.items.map((booking: unknown) =>
        typeof booking === "object" && booking !== null && "endsAt" in booking ? Date.parse(String(booking.endsAt)) : Number.NaN)
    };
  }, pathname);
}

async function expectNoApiResponseInCache(page: import("@playwright/test").Page) {
  expect(await cachedApiPaths(page)).toEqual([]);
}

async function expectAnonymousSurface(page: import("@playwright/test").Page) {
  await expect(page.getByTestId("my-bookings-page")).not.toBeVisible();
  // Signing out lives in the account menu, so the menu has to be open for its absence to mean anything.
  await page.getByTestId("preferences-menu").click();
  await expect(page.getByTestId("logout")).toHaveCount(0);
  await page.getByTestId("preferences-menu").click();
  await expect(page.getByTestId("sign-in-link").or(page.getByTestId("login-submit"))).toBeVisible();
}

for (const locale of ["de", "en"] as const) {
  test(`the installed ${locale} shell keeps personal bookings readable during an offline launch`, async ({ context, page, journeyService }) => {
    // given
    await journeyService.executeSql("UPDATE club_config SET club_name = 'Example Tennis Club'");
    await install(page);
    await selectPreference(page, "#locale-preference", locale);
    await page.goto("/login");
    await page.getByTestId("username").fill("doe.jane");
    await page.getByTestId("password").fill("temporary-password");
    await page.getByTestId("login-submit").click();
    await expect(page.getByTestId("court-plan-view")).toBeVisible();
    await page.getByTestId("my-bookings-link").click();
    await expect(page.getByTestId("my-bookings-page")).toBeVisible();
    await expect(page.locator('[data-testid^="booking-"]').first()).toBeVisible();
    await expect.poll(() => cachedApiPaths(page)).toEqual(["/api/my/bookings", "/api/my/door-codes", "/api/my/participations"]);
    await expect(page.getByTestId("club-brand-name")).toHaveText("Example Tennis Club");
    const cachedContract = await cachedPersonalBookingContract(page);
    expect(cachedContract?.requestPath).toBe("/api/my/bookings?limit=50");
    expect(cachedContract?.cachedGeneration).toBe(cachedContract?.currentGeneration);
    expect(cachedContract?.itemEnds.length, "the history page read after it must not replace the upcoming page").toBeGreaterThan(0);
    expect(cachedContract?.itemEnds.every((end) => end >= cachedContract.readAt), "only the upcoming view is kept offline").toBe(true);

    // when
    await context.setOffline(true);
    const identityRefused = page.waitForEvent("requestfailed", (request) => new URL(request.url()).pathname === "/api/source");
    await page.reload({ waitUntil: "domcontentloaded" });

    // then
    const offlineContract = await cachedPersonalBookingContract(page);
    expect(offlineContract?.requestPath).toBe("/api/my/bookings?limit=50");
    expect(offlineContract?.cachedAt).toBeGreaterThan(0);
    expect(offlineContract?.cachedGeneration).toBe(offlineContract?.currentGeneration);
    expect(offlineContract?.clubName, "the cached bookings carry the club's name").toBe("Example Tennis Club");
    await expect(page.getByTestId("offline-status")).toBeVisible();
    await expect(page.getByTestId("club-brand-name"), "offline, the header still names the club").toHaveText("Example Tennis Club");
    await identityRefused;
    await expect(page.getByTestId("environment-warning"), "being offline is not a fault of the build").toHaveCount(0);
    await expect(page.getByTestId("my-bookings-page")).toBeVisible();
    await expect(page.locator('[data-testid^="booking-"]').first()).toBeVisible();
    await expect(page.getByTestId("bookings-offline-as-of")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    expect(await cachedApiPaths(page)).toEqual(["/api/my/bookings", "/api/my/door-codes", "/api/my/participations"]);

    // when
    await page.getByTestId("court-plan-link").click();

    // then
    await expect(page.getByTestId("court-plan-offline")).toBeVisible();
    await expect(page.getByTestId("week-grid")).toHaveCount(0);
    await expect(page.getByTestId("week-date"), "offline, the desk plan offers no date to choose").toHaveCount(0);
    await expect(page.getByTestId("week-next"), "offline, the desk plan offers no later week").toHaveCount(0);

    // when
    await context.setOffline(false);
    await page.reload();

    // then
    await expect(page.getByTestId("court-plan-view")).toBeVisible();
    await expect(page.getByTestId("week-next"), "back online, the desk plan moves between weeks again").toBeVisible();
  });
}

test("a signed-in member whose browser dropped its storage keeps every personal view offline from the first visit", async ({ context, page }) => {
  // given
  await install(page);
  await page.goto("/login");
  await page.getByTestId("username").fill("doe.jane");
  await page.getByTestId("password").fill("temporary-password");
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("court-plan-view")).toBeVisible();

  for (let visit = 1; visit <= 8; visit++) {
    // given
    await page.goto("/");
    await expect(page.getByTestId("my-bookings-link")).toBeVisible();
    await page.evaluate(() => Promise.all(["courtside-personal-bookings", "courtside-personal-bookings-control"]
      .map((name) => caches.delete(name))));

    // when
    await page.getByTestId("my-bookings-link").click();
    await expect(page.locator('[data-testid^="booking-"]').first()).toBeVisible();

    // then
    await expect.poll(() => cachedApiPaths(page), `visit ${visit} keeps all three answers`)
      .toEqual(["/api/my/bookings", "/api/my/door-codes", "/api/my/participations"]);
  }

  // when
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });

  // then
  await expect(page.getByTestId("offline-status")).toBeVisible();
  await expect(page.locator('[data-testid^="booking-"]').first(), "the bookings are readable offline").toBeVisible();
});

test("a second visit online reads the current bookings with their actions", async ({ page, journeyService }) => {
  // given
  await install(page);
  await page.goto("/login");
  await page.getByTestId("username").fill("doe.jane");
  await page.getByTestId("password").fill("temporary-password");
  await page.getByTestId("login-submit").click();
  await page.getByTestId("my-bookings-link").click();
  const cancel = page.getByTestId("personal-cancel").first();
  await expect(cancel).toBeVisible();
  const bookingId = await cancel.getAttribute("data-booking-id");
  if (!bookingId) throw new Error("The journey needs a booking to change");
  await expect.poll(() => cachedApiPaths(page)).toContain("/api/my/bookings");
  await page.getByTestId("court-plan-link").click();
  await expect(page.getByTestId("court-plan-view")).toBeVisible();

  // when
  await journeyService.executeSql(`UPDATE booking SET note = 'Changed elsewhere' WHERE id = '${bookingId}'`);
  const answer = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/my/bookings"
    && new URL(response.url()).search === "?limit=50");
  await page.getByTestId("my-bookings-link").click();

  // then
  const read = await (await answer).json() as { items: { id: string; note?: string }[] };
  expect(read.items.find((booking) => booking.id === bookingId)?.note, "the page reads the server, not the reduced copy")
    .toBe("Changed elsewhere");
  await expect(page.getByTestId("personal-cancel").first(), "the actions are still offered").toBeVisible();
});

test("logout, another tab and browser history cannot reveal a cached personal view", async ({ context, page }) => {
  // given
  await install(page);
  await page.goto("/login");
  await page.getByTestId("username").fill("doe.jane");
  await page.getByTestId("password").fill("temporary-password");
  await page.getByTestId("login-submit").click();
  await page.getByTestId("my-bookings-link").click();
  await expect(page.getByTestId("my-bookings-page")).toBeVisible();
  const otherPage = await context.newPage();
  await otherPage.goto("/");
  await expect(otherPage.getByTestId("court-plan-view")).toBeVisible();
  await otherPage.getByTestId("my-bookings-link").click();
  await expect(otherPage.getByTestId("my-bookings-page")).toBeVisible();

  // when
  const logoutResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/session/logout") && response.request().method() === "POST");
  await page.getByTestId("preferences-menu").click();
  await page.getByTestId("logout").click();
  expect((await logoutResponse).status()).toBe(204);
  await page.goBack();

  // then
  await expectAnonymousSurface(page);
  await expectAnonymousSurface(otherPage);
  await page.goForward();
  await expectAnonymousSurface(page);
  await expectNoApiResponseInCache(page);
});

test("ending the current session removes a personal view from every open tab", async ({ context, page }) => {
  // given
  await install(page);
  await page.goto("/login");
  await page.getByTestId("username").fill("doe.jane");
  await page.getByTestId("password").fill("temporary-password");
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("court-plan-view")).toBeVisible();
  const otherPage = await context.newPage();
  await otherPage.goto("/");
  await expect(otherPage.getByTestId("court-plan-view")).toBeVisible();
  await otherPage.getByTestId("my-bookings-link").click();
  await expect(otherPage.getByTestId("my-bookings-page")).toBeVisible();
  await page.getByTestId("preferences-menu").click();
  await page.getByTestId("account-link").click();
  await expect(page.getByTestId("end-current-session")).toHaveCount(1);

  // when
  await page.getByTestId("end-current-session").click();

  // then
  await expectAnonymousSurface(page);
  await expectAnonymousSurface(otherPage);
  await expectNoApiResponseInCache(page);
});

test("logout outranks a delayed personal-booking revalidation and the cache contains only display data", async ({ context, page }) => {
  // given
  await install(page);
  await page.goto("/login");
  await page.getByTestId("username").fill("doe.jane");
  await page.getByTestId("password").fill("temporary-password");
  await page.getByTestId("login-submit").click();
  await page.getByTestId("my-bookings-link").click();
  await expect(page.getByTestId("my-bookings-page")).toBeVisible();
  await expect.poll(() => cachedApiPaths(page)).toEqual(["/api/my/bookings", "/api/my/door-codes", "/api/my/participations"]);
  const cachedContract = await cachedPersonalBookingContract(page);
  expect(cachedContract?.pageKeys).toEqual(["clubName", "courts", "items", "kept", "refreshedAt", "timeZone"]);
  const allowedItemKeys = new Set([
    "access", "cardColor", "cardLabel", "courtIds", "endsAt", "id", "seriesId", "startsAt", "status"
  ]);
  expect(cachedContract?.itemKeys.length).toBeGreaterThan(0);
  expect(cachedContract?.itemKeys.every((keys) => keys.every((key) => allowedItemKeys.has(key)))).toBe(true);
  const cachedParticipations = await cachedPersonalBookingContract(page, "/api/my/participations");
  expect(cachedParticipations?.requestPath, "a player's first page is kept beside the bookings").toBe("/api/my/participations?limit=50");
  expect(cachedParticipations?.pageKeys).toEqual(["items", "kept"]);
  expect(cachedParticipations?.itemKeys.every((keys) => keys.every((key) => allowedItemKeys.has(key)))).toBe(true);
  let releaseRevalidation: () => void = () => undefined;
  const revalidationReleased = new Promise<void>((resolve) => { releaseRevalidation = resolve; });
  let observeRevalidation: () => void = () => undefined;
  const revalidationObserved = new Promise<void>((resolve) => { observeRevalidation = resolve; });
  let delayNextPage = true;
  await context.route("**/api/my/bookings?limit=50", async (route) => {
    if (!delayNextPage) {
      await route.continue();
      return;
    }
    delayNextPage = false;
    observeRevalidation();
    await revalidationReleased;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [{ note: "private revalidation note" }], refreshedAt: new Date().toISOString() })
    });
  });
  await page.evaluate(() => { void fetch("/api/my/bookings?limit=50").catch(() => undefined); });
  await revalidationObserved;

  // when
  const logoutResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/session/logout") && response.request().method() === "POST");
  await page.getByTestId("preferences-menu").click();
  const logout = page.getByTestId("logout").click();
  expect((await logoutResponse).status()).toBe(204);
  releaseRevalidation();
  await logout;

  // then
  await expectAnonymousSurface(page);
  await expectNoApiResponseInCache(page);
});

test("a waiting service-worker update activates once and reloads one coherent application version", async ({ journeyService, page }) => {
  // given
  await install(page);
  await expect(page.getByTestId("build-identity")).toBeEnabled();
  const buildIdentity = await page.getByTestId("build-identity").textContent();
  await journeyService.publishServiceWorkerUpdate();

  // when
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((registration) => registration?.update()));

  // then
  await expect(page.getByTestId("pwa-update-prompt")).toBeVisible();

  // when
  const [, updatedShell] = await Promise.all([
    page.waitForEvent("load"),
    page.waitForResponse((response) =>
      new URL(response.url()).pathname === "/" && response.request().resourceType() === "document"),
    page.getByTestId("pwa-update").click()
  ]);

  // then
  await expect(page.getByTestId("build-identity")).toHaveText(buildIdentity ?? "");
  await expect(page.getByTestId("pwa-update-prompt")).not.toBeVisible();
  const workerVersion = await page.evaluate(() => new Promise<number>((resolveVersion) => {
    const receiveVersion = (event: MessageEvent<unknown>) => {
      const data: unknown = event.data;
      if (typeof data === "object" && data !== null && "courtsideVersion" in data && data.courtsideVersion === 2) {
        navigator.serviceWorker.removeEventListener("message", receiveVersion);
        resolveVersion(data.courtsideVersion);
      }
    };
    navigator.serviceWorker.addEventListener("message", receiveVersion);
    navigator.serviceWorker.controller?.postMessage("COURTSIDE_TEST_VERSION");
  }));
  expect(workerVersion).toBe(2);
  expect(updatedShell.headers()["content-security-policy"]).toContain("script-src 'self'");
  await expectNoApiResponseInCache(page);
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((registration) => registration?.update()));
  await expect(page.getByTestId("pwa-update-prompt")).not.toBeVisible();
});

async function runningBundles(page: import("@playwright/test").Page) {
  return page.evaluate(() => [...document.scripts].map((script) => new URL(script.src || location.href).pathname.split("/").pop() ?? "")
    .filter((file) => /^index-.*\.js$/.test(file)));
}

function recordedBundles(page: import("@playwright/test").Page) {
  const bundles: string[] = [];
  page.on("request", (request) => {
    const file = new URL(request.url()).pathname.split("/").pop() ?? "";
    if (/^(index|AdminRoutes|AdminOverviewView)-.*\.js$/.test(file)) bundles.push(file);
  });
  return bundles;
}

async function requestUpdate(page: import("@playwright/test").Page) {
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((registration) => registration?.update()));
}

test("confirming the update notice runs the build the server ships, not an older one still waiting", async ({ context, page, journeyService }) => {
  // given
  await install(page);
  await journeyService.serveInterfaceBuild("waiting");
  await requestUpdate(page);
  await expect(page.getByTestId("pwa-update-prompt"), "the first tab keeps the waiting build from activating").toBeVisible();
  const shipped = await journeyService.serveInterfaceBuild("shipped");
  let releaseInstall: () => void = () => undefined;
  const installReleased = new Promise<void>((resolve) => { releaseInstall = resolve; });
  await context.route((url) => url.pathname === `/assets/${shipped.index}`, async (route) => {
    await installReleased;
    await route.continue();
  });
  const later = await context.newPage();
  await later.goto("/");
  await expect(later.getByTestId("pwa-update-prompt")).toBeVisible();

  // when
  const loaded = recordedBundles(later);
  const reloaded = later.waitForEvent("load");
  await later.getByTestId("pwa-update").click();
  releaseInstall();
  await reloaded;

  // then
  await expect.poll(() => runningBundles(later), "the reload ends on the server's entry bundle").toEqual([shipped.index]);
  await later.goto("/login");
  await later.getByTestId("username").fill("configuration-admin");
  await later.getByTestId("password").fill("temporary-password");
  await later.getByTestId("login-submit").click();
  await later.getByTestId("administration-link").click();
  await expect(later.getByTestId("admin-shell")).toBeVisible();
  await expect(later.getByTestId("admin-overview-view")).toBeVisible();
  expect(new Set(loaded), "no bundle of an older build is loaded")
    .toEqual(new Set([shipped.index, shipped.adminRoutes, shipped.adminPage]));
  expect(await later.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    await registration?.update();
    return Boolean(registration?.installing ?? registration?.waiting);
  }), "nothing newer waits").toBe(false);
  await expect(later.getByTestId("pwa-update-prompt")).not.toBeVisible();
});

test("an interface of another version than the server reports both and ends on the server's interface", async ({ page, journeyService }) => {
  // given
  await journeyService.serveInterfaceBuild("stale", "0.0.1-stale");
  await install(page);
  const prompt = page.getByTestId("pwa-update-prompt");
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText("0.0.1-stale");
  const current = await journeyService.serveInterfaceBuild("current");

  // when
  const reloaded = page.waitForEvent("load");
  await page.getByTestId("pwa-update").click();
  await reloaded;

  // then
  await expect.poll(() => runningBundles(page)).toEqual([current.index]);
  await expect(prompt).not.toBeVisible();
});
