import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const setup = readFileSync(new URL("../frontend/e2e/global-setup.ts", import.meta.url), "utf8");
const frontendPackage = JSON.parse(readFileSync(new URL("../frontend/package.json", import.meta.url), "utf8"));
const fixtures = readFileSync(new URL("../frontend/e2e/fixtures.ts", import.meta.url), "utf8");
const playwright = readFileSync(new URL("../frontend/playwright.config.ts", import.meta.url), "utf8");
const pwaLifecycle = readFileSync(new URL("../frontend/e2e/pwa-lifecycle.spec.ts", import.meta.url), "utf8");
const processCommand = readFileSync(new URL("../frontend/e2e/process-command.ts", import.meta.url), "utf8");
const applicationReadiness = readFileSync(new URL(
  "../frontend/e2e/application-readiness.ts", import.meta.url), "utf8");
const webkitReliability = readFileSync(new URL("./webkit-reliability.mjs", import.meta.url), "utf8");
const resourceObservation = readFileSync(new URL("./browser-resource-observation.mjs", import.meta.url), "utf8");
const buildWorkflow = readFileSync(new URL("../.github/workflows/build.yml", import.meta.url), "utf8");
const stabilityWorkflow = readFileSync(new URL(
  "../.github/workflows/test-stability.yml", import.meta.url), "utf8");
const bookingReminders = readFileSync(new URL(
  "../src/main/java/org/courtside/booking/internal/BookingReminders.java", import.meta.url), "utf8");
const bookingReminderSchedule = readFileSync(new URL(
  "../src/main/java/org/courtside/booking/internal/BookingReminderSchedule.java", import.meta.url), "utf8");
const previewExpiry = readFileSync(new URL(
  "../src/main/java/org/courtside/dataexchange/internal/PreviewExpiry.java", import.meta.url), "utf8");
const previewExpirySchedule = readFileSync(new URL(
  "../src/main/java/org/courtside/dataexchange/internal/PreviewExpirySchedule.java", import.meta.url), "utf8");
const credentialIssueLimit = readFileSync(new URL(
  "../src/main/java/org/courtside/identity/internal/CredentialIssueLimit.java", import.meta.url), "utf8");
const loginAttemptCleanup = readFileSync(new URL(
  "../src/main/java/org/courtside/identity/internal/LoginAttemptCleanup.java", import.meta.url), "utf8");
const identityCleanupSchedule = readFileSync(new URL(
  "../src/main/java/org/courtside/identity/internal/IdentityCleanupSchedule.java", import.meta.url), "utf8");
const passwordResetMailLimit = readFileSync(new URL(
  "../src/main/java/org/courtside/identity/internal/PasswordResetMailLimit.java", import.meta.url), "utf8");
const passwordResetTokenService = readFileSync(new URL(
  "../src/main/java/org/courtside/identity/internal/PasswordResetTokenService.java", import.meta.url), "utf8");
const sessionCleanupCadence = readFileSync(new URL(
  "../src/main/java/org/courtside/identity/internal/SessionCleanupCadence.java", import.meta.url), "utf8");

function workflowJob(workflow, name) {
  const marker = `\n  ${name}:\n`;
  const start = workflow.indexOf(marker);
  assert.notEqual(start, -1, `workflow has no ${name} job`);
  const body = workflow.slice(start + marker.length);
  const nextJob = /^  [a-zA-Z0-9_-]+:\s*$/m.exec(body);
  return nextJob === null ? body : body.slice(0, nextJob.index);
}

test("given several browser projects, when Playwright runs them, then one global journey world serves every worker", () => {
  assert.match(setup, /const service = await startJourneyService\(\)/);
  assert.doesNotMatch(setup, /for \(const browserName of browserNames\)/);
  assert.match(fixtures, /journeyService\.releasePinnedBrowser\(browserName\)/);
  assert.match(setup, /process\.env\.COURTSIDE_JOURNEY_CONTROL/);
  assert.doesNotMatch(fixtures, /startJourneyService/);
  assert.doesNotMatch(fixtures, /service\.stop/);
  assert.match(playwright, /workers: 1/);
  assert.match(playwright, /Unsupported browser project order/);
});

test("given hosted browser jobs have an outer deadline, when a test hangs, then it fails on its own bound naming its step while slow steps stay unbounded", () => {
  // given / when / then
  assert.match(workflowJob(buildWorkflow, "browser_visual"), /^    timeout-minutes: 25$/m);
  assert.match(workflowJob(buildWorkflow, "browser"), /^    timeout-minutes: 40$/m);
  assert.match(workflowJob(stabilityWorkflow, "browser-order"), /^    timeout-minutes: 90$/m);
  assert.match(workflowJob(stabilityWorkflow, "browser-compatibility"), /^    timeout-minutes: 90$/m);
  assert.match(playwright, /const stalledTestBound = 5 \* 60_000;/);
  assert.match(playwright, /\n  timeout: stalledTestBound,/,
    "every project shares one test bound, so a hang fails with its trace instead of the job being cancelled without one");
  assert.doesNotMatch(playwright, /timeout: (?!stalledTestBound|0)[\w\d]/,
    "no project carries a bound of its own beside the shared one");
  assert.match(playwright, /expect: \{ timeout: 0,/);
  assert.match(playwright, /actionTimeout: 0/);
  assert.match(playwright, /navigationTimeout: 0/);
});

test("given release-critical journey commands, when the runner is slow, then only the outer gate owns their deadline", () => {
  const serviceWorkerHandshake = pwaLifecycle.slice(
    pwaLifecycle.indexOf("const workerVersion"), pwaLifecycle.indexOf("expect(workerVersion)"));
  const dockerPrerequisite = webkitReliability.slice(
    webkitReliability.indexOf("export async function environmentPrerequisites"),
    webkitReliability.indexOf("async function runAttempt"));

  // when / then
  assert.doesNotMatch(setup, /executeFile/);
  assert.doesNotMatch(processCommand, /\btimeout\b/);
  assert.match(applicationReadiness, /for \(;;\)/);
  assert.doesNotMatch(applicationReadiness, /ATTEMPTS|readinessBudget|Date\.now|setTimeout/);
  assert.doesNotMatch(serviceWorkerHandshake, /setTimeout/);
  assert.match(dockerPrerequisite, /execute = runProcessToCompletion/);
  assert.doesNotMatch(dockerPrerequisite, /deadlineMs|terminationGraceMs/);
  assert.doesNotMatch(resourceObservation, /intervalMs\s*\*\s*\d/);
});

test("given a reliability browser starts, when its tests run, then resource evidence begins at its lifecycle boundary", () => {
  assert.match(setup, /browserLifecycle\.start\([^;]+;[\s\S]{0,300}await captureResourceBoundary\(\)/);
  assert.match(setup, /await captureResourceBoundary\(\);[\s\S]{0,500}browserLifecycle\.finish\(/);
});

test("given a mutable PWA asset and database, when the next test starts, then both return to their baseline", () => {
  // The club a journey installs into and the club it books in are different starts, and both are
  // snapshots the world captured rather than states a test builds.
  assert.match(setup, /snapshotJourneyData\(postgres, JOURNEY_EMPTY\)/);
  assert.match(setup, /snapshotJourneyData\(postgres, JOURNEY_SEEDED\)/);
  assert.match(setup, /resetStaticAssets\(\)/);
  // The world a project is restored to is the one its own language was taken in, never a default.
  assert.match(setup, /resetJourneyData\(postgres!, tables,\s*journeyWorldIn\(start \?\? "seeded", seededPerLanguage, language, shippedLanguage\)\)/);
});

test("given journey data is restored while the application stays live, when the test world starts, then scheduled database work never falls due", () => {
  assert.match(setup, /SPRING_PROFILES_ACTIVE: "journey"/);
  assert.match(setup, /const JOURNEY_SESSION_CLEANUP_CRON = "0 0 0 29 2 \*"/);
  assert.doesNotMatch(bookingReminders, /@Scheduled/);
  assert.doesNotMatch(previewExpiry, /@Scheduled/);
  assert.match(bookingReminderSchedule, /@Profile\("!journey"\)/);
  assert.match(bookingReminderSchedule, /@Scheduled/);
  assert.match(previewExpirySchedule, /@Profile\("!journey"\)/);
  assert.match(previewExpirySchedule, /@Scheduled/);
  assert.doesNotMatch(credentialIssueLimit, /@Scheduled/);
  assert.doesNotMatch(loginAttemptCleanup, /@Scheduled/);
  assert.doesNotMatch(passwordResetMailLimit, /@Scheduled/);
  assert.doesNotMatch(passwordResetTokenService, /@Scheduled/);
  assert.match(identityCleanupSchedule, /@Profile\("!journey"\)\s+(?:@\w+(?:\([^)]*\))?\s+)*class /,
    "the profile covers every scheduled method of the class");
  assert.match(identityCleanupSchedule, /@Scheduled/);
  assert.doesNotMatch(sessionCleanupCadence, /@Profile/);
  assert.doesNotMatch(setup, /COURTSIDE_SESSION_CLEANUP_CRON: "-"/);
  assert.match(setup, /Scheduled preview expiry ran in the shared journey world/);
});

test("given a browser server starts, when its container is built, then it runs the npm release's browsers read-only", () => {
  // given
  const server = /new ObservableGenericContainer\(pinnedBrowserImage\(\), created\)[\s\S]*?launch-server/.exec(setup)?.[0] ?? "";

  // when
  const mount = /\.withBindMounts\(\[\{ source: (\w+), target: "\/ms-playwright", mode: "ro" \}\]\)/.exec(server);

  // then
  assert.ok(mount, "the image's own browsers are hidden behind the cache");
  assert.match(setup, new RegExp(`const ${mount[1]} = ensureBrowsers\\(resolve\\("node_modules"\\), \\{ image: pinnedBrowserImage\\(\\) \\}\\)`),
    "the mounted directory holds the browsers of the frontend's own Playwright release");
});
