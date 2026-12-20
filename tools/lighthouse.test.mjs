import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pinnedBrowserImage } from "../frontend/e2e/container-images.ts";
import { landingFailure, lighthousePlan, reportSummary, resolvedPath, summaryMarkdown } from "../lighthouse/pages.mjs";
import { lighthouseContainerPlan, lighthouseOutcome, runLighthouse } from "./courtside.lighthouse.mjs";

const json = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const routes = readFileSync(new URL("../frontend/src/views/AdminRoutes.tsx", import.meta.url), "utf8");

const report = ({ requested = "https://proxy/my-bookings", final = requested, runtimeError, scores = {} } = {}) => ({
  requestedUrl: requested,
  finalDisplayedUrl: final,
  ...(runtimeError ? { runtimeError } : {}),
  categories: Object.fromEntries(["performance", "accessibility", "best-practices", "seo"]
    .map((id) => [id, { score: scores[id] ?? 1 }])),
  audits: { ...Object.fromEntries(["first-contentful-paint", "largest-contentful-paint", "total-blocking-time"]
    .map((id) => [id, { numericValue: 100 }])), "cumulative-layout-shift": { numericValue: 0.1 } },
  environment: { benchmarkIndex: 1500 }
});

test("when the page plan is built, then every page runs on mobile and desktop and member pages run three times", () => {
  // when
  const plan = lighthousePlan();
  // then
  for (const path of ["/", "/login", "/my-bookings", "/my-messages"]) {
    for (const formFactor of ["mobile", "desktop"]) {
      assert.equal(plan.find((page) => page.path === path && page.formFactor === formFactor)?.runs, 3,
        `${path} on ${formFactor} reports a median of three runs`);
    }
  }
  assert.ok(plan.filter((page) => page.account === "admin").every((page) => page.runs === 1),
    "an administration route runs once");
  assert.deepEqual(plan.filter((page) => page.account === null).map((page) => page.path), ["/", "/login", "/", "/login"],
    "the court plan and sign-in are measured signed out");
});

test("given the administration routes, when the plan is read, then it measures every route the admin surface declares", () => {
  // given
  const declared = [...routes.matchAll(/<Route (?:index|path="([^"*]+)")/g)]
    .map(([, path]) => path ?? "")
    .filter((path) => path !== "facility");
  const facility = routes.slice(routes.indexOf('<Route path="facility">'), routes.indexOf("</Route>", routes.indexOf('<Route path="facility">')));
  const children = new Set([...facility.matchAll(/<Route path="([^"]+)"/g)].map(([, path]) => path));
  const nested = [...new Set(declared.map((path) => children.has(path) ? `/admin/facility/${path}` : `/admin/${path}`)
    .map((path) => path.replace(/\/$/, "")))];
  // when
  const measured = new Set(lighthousePlan().filter((page) => page.account === "admin").map((page) => page.path));
  // then
  assert.equal(nested.length, 31, "the admin surface declares 31 routes");
  for (const path of nested) {
    assert.ok(measured.has(path), `${path} is measured`);
  }
});

test("given a route with an identifier, when it is resolved, then the identifier is filled and a missing one is refused", () => {
  // when / then
  assert.equal(resolvedPath("/admin/roster/:personId", { personId: "p-1" }), "/admin/roster/p-1");
  assert.equal(resolvedPath("/my-bookings", {}), "/my-bookings");
  assert.throws(() => resolvedPath("/admin/roster/:personId", {}), /No personId for \/admin\/roster\/:personId/);
});

test("given a report, when the page landed elsewhere or failed, then the failure names what happened", () => {
  // when / then
  assert.equal(landingFailure(report(), "/my-bookings"), undefined);
  assert.match(landingFailure(report({ final: "https://proxy/initial-password" }), "/my-bookings"),
    /landed on \/initial-password instead of \/my-bookings/);
  assert.match(landingFailure(report({ runtimeError: { code: "ERRORED_DOCUMENT_REQUEST", message: "Status 502" } }),
    "/my-bookings"), /ERRORED_DOCUMENT_REQUEST: Status 502/);
});

test("given measured pages and a failure, when the summary is written, then it lists scores, metrics and the failure", () => {
  // given
  const results = [
    { path: "/", formFactor: "mobile", runs: 3, report: report({ requested: "https://proxy/", scores: { performance: 0.95 } }) },
    { path: "/admin/audit", formFactor: "desktop", runs: 1, failure: "landed on / instead of /admin/audit" }
  ];
  // when
  const markdown = summaryMarkdown(results, { image: "ghcr.io/jegr78/courtside@sha256:abc", revision: "f1faef0f" });
  // then
  assert.match(markdown, /ghcr\.io\/jegr78\/courtside@sha256:abc/);
  assert.match(markdown, /\| `\/` \| mobile \| 3 \| 95 \| 100 \| 100 \| 100 \| 100 ms \| 100 ms \| 100 ms \| 0\.100 \| 1500 \|/);
  assert.match(markdown, /\| `\/admin\/audit` \| desktop \| 1 \| failed: landed on \/ instead of \/admin\/audit \|/);
});

test("given the Lighthouse package, when its browser driver is read, then it is pinned exactly as its lockfile resolves it", () => {
  // given
  const manifest = json("lighthouse/package.json");
  const lock = json("lighthouse/package-lock.json");
  // when
  const locked = lock.packages["node_modules/playwright-core"].version;
  // then
  assert.equal(manifest.dependencies["playwright-core"], locked, "the driver names the release whose browsers are cached");
  assert.match(manifest.dependencies.lighthouse, /^\d+\.\d+\.\d+$/, "Lighthouse is pinned exactly");
});

test("given a verified performance target, when the Lighthouse container is planned, then it runs the pinned browser on the load network", () => {
  // when
  const plan = lighthouseContainerPlan({ root: "/repo", output: "/repo/build/lighthouse",
    stateFile: "/repo/build/perf-environment.json", administratorFile: "/repo/build/lighthouse-administrator.json",
    certificatePin: "pin=", name: "courtside-lighthouse-test", user: ["--user", "1000:1000"],
    browsers: "/cache/ms-playwright/1.66.0-0123456789abcdef" });
  // then
  assert.equal(plan.args.at(-3), pinnedBrowserImage());
  assert.deepEqual(plan.args.slice(plan.args.indexOf("--network"), plan.args.indexOf("--network") + 2),
    ["--network", "courtside-perf_load"]);
  assert.ok(plan.args.includes("/repo/lighthouse:/lighthouse:ro"), "the runner's code is mounted read-only");
  assert.ok(plan.args.includes("/cache/ms-playwright/1.66.0-0123456789abcdef:/ms-playwright:ro"),
    "Chromium comes from the npm release's browsers, not the base image's own");
  assert.ok(plan.args.includes("/repo/build/perf-environment.json:/run/courtside/perf.json:ro"),
    "the shared password stays in its private file");
  assert.ok(plan.args.includes("/repo/build/lighthouse-administrator.json:/run/courtside/administrator.json"),
    "a second run signs in with the password the first one set, outside the uploaded results");
  assert.ok(plan.args.includes("LIGHTHOUSE_CERTIFICATE_PIN=pin="), "the browser trusts only the verified certificate");
  assert.ok(plan.args.includes("--init"), "a stop signal reaches the runner instead of an unhandled PID 1");
  assert.deepEqual(plan.args.slice(plan.args.indexOf("--name"), plan.args.indexOf("--name") + 2),
    ["--name", "courtside-lighthouse-test"]);
});

test("given page results and the container's exit, when the outcome is read, then every failure is named and none is dropped", () => {
  // when / then
  assert.deepEqual(lighthouseOutcome([{ path: "/", formFactor: "mobile", report: {} }], { status: 0 }), []);
  assert.deepEqual(lighthouseOutcome([{ path: "/admin", formFactor: "desktop", failure: "landed on /" }], { status: 1 }),
    ["desktop /admin: landed on /", "the Lighthouse container exited with 1"]);
});

const performanceSource = { environment: "PERFORMANCE", commit: "f1faef0f" };

function orchestration({ source = performanceSource, results, timedOut = false, calls = [], options = [] }) {
  const root = mkdtempSync(join(tmpdir(), "lighthouse-orchestration-"));
  mkdirSync(join(root, "build"));
  writeFileSync(join(root, "build", "perf-environment.json"), JSON.stringify({ password: "placeholder-password" }));
  const summary = join(root, "step-summary.md");
  const execute = (command, args, settings) => {
    calls.push(args);
    options.push(settings);
    if (args.includes("cp")) writeFileSync(args.at(-1), "certificate");
    if (args[0] === "run" && timedOut) return { status: null, signal: "SIGTERM", error: Object.assign(new Error("spawnSync docker ETIMEDOUT"), { code: "ETIMEDOUT" }) };
    if (args[0] === "run" && results) writeFileSync(join(root, "build", "lighthouse", "results.json"), JSON.stringify(results));
    return { status: 0 };
  };
  const request = async () => ({ statusCode: 200, certificatePin: "pin=", body: JSON.stringify(source) });
  const run = () => runLighthouse({ args: ["--image", "image@sha256:abc"], environment: { GITHUB_STEP_SUMMARY: summary },
    root, execute, request, browsersFor: () => join(root, "browsers") });
  return { root, summary, run };
}

test("given a target that is not the performance environment, when Lighthouse starts, then it refuses before measuring", async () => {
  // given
  const { root, run } = orchestration({ source: { environment: "UAT" }, results: [] });
  // when / then
  try {
    await assert.rejects(run, /did not identify itself as the disposable PERFORMANCE environment/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("given a container that wrote no results, when the run ends, then it fails although the container exited cleanly", async () => {
  // given
  const { root, run } = orchestration({});
  // when / then
  try {
    await assert.rejects(run, /Lighthouse wrote no results/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("given one page that failed, when the run ends, then the summary lists it and the run fails naming it", async () => {
  // given
  const { root, summary, run } = orchestration({ results: [
    { path: "/", formFactor: "mobile", runs: 3, report: report({ requested: "https://proxy/" }) },
    { path: "/admin/audit", formFactor: "desktop", runs: 1, failure: "landed on / instead of /admin/audit" }] });
  // when / then
  try {
    await assert.rejects(run, /desktop \/admin\/audit: landed on \/ instead of \/admin\/audit/);
    assert.match(readFileSync(summary, "utf8"), /\| `\/` \| mobile \| 3 \| 100 \|/, "the measured page reaches the job summary");
    assert.match(readFileSync(join(root, "build", "lighthouse", "summary.md"), "utf8"), /failed: landed on \//);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("given a Lighthouse report, when it is summarised, then only scores, the four metrics and the benchmark remain", () => {
  // given
  const full = { ...report(), audits: { ...report().audits, "unused-javascript": { details: { items: [] } } },
    categories: { performance: { score: 0.9, auditRefs: [{ id: "x" }] } } };
  // when
  const summary = reportSummary(full);
  // then
  assert.deepEqual(summary.categories, { performance: { score: 0.9 } });
  assert.deepEqual(Object.keys(summary.audits), ["first-contentful-paint", "largest-contentful-paint",
    "total-blocking-time", "cumulative-layout-shift"]);
  assert.equal(summary.environment.benchmarkIndex, 1500);
});

test("given a run that exceeds its limit, when the run ends, then the container is removed and the timeout is named", async () => {
  // given
  const calls = [];
  const { root, run } = orchestration({ timedOut: true, calls });
  // when / then
  try {
    await assert.rejects(run, /the Lighthouse container exceeded 20 minutes/);
    const removal = calls.find((args) => args[0] === "rm");
    assert.deepEqual(removal?.slice(0, 2), ["rm", "-f"], "the hung container leaves the load network");
    assert.match(removal[2], /^courtside-lighthouse-[a-f0-9]{16}$/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("given the measured runs of about twelve minutes, when the budgets are read, then the container limit ends before the job budget", async () => {
  // given
  const workflow = readFileSync(new URL("../.github/workflows/lighthouse.yml", import.meta.url), "utf8");
  const calls = [];
  const options = [];
  const { root, run } = orchestration({ results: [{ path: "/", formFactor: "mobile", report: report() }], calls, options });
  // when
  try {
    await run();
  } finally { rmSync(root, { recursive: true, force: true }); }
  // then
  const containerMinutes = options[calls.findIndex((args) => args[0] === "run")].timeout / 60000;
  const jobMinutes = Number(workflow.match(/^    timeout-minutes: (\d+)$/m)?.[1]);
  assert.equal(jobMinutes, 25, "the job budget is about twice the measured run");
  assert.equal(containerMinutes, 20, "the container limit leaves the job time to upload the reports");
});
