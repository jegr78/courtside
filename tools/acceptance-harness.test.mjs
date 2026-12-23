import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pinnedBrowserImage } from "../frontend/e2e/container-images.ts";

const json = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const yaml = createRequire(new URL("../frontend/package.json", import.meta.url))("js-yaml");

test("given the acceptance package, when its browser dependencies are read, then they equal the frontend's pins", () => {
  // given
  const acceptance = json("acceptance/package.json");
  const frontend = json("frontend/package.json");
  // when
  const pins = ["@playwright/test", "@axe-core/playwright"].map((name) =>
    [acceptance.dependencies?.[name], frontend.devDependencies?.[name] ?? frontend.dependencies?.[name]]);
  // then
  for (const [own, theirs] of pins) assert.equal(own, theirs, "acceptance pins the frontend's exact version");
});

test("given the acceptance package, when axe's Playwright core is read, then it is the pinned Playwright version", () => {
  // given
  const acceptance = json("acceptance/package.json");
  const lock = json("acceptance/package-lock.json");
  // when
  const resolved = lock.packages["node_modules/@axe-core/playwright/node_modules/playwright-core"]?.version
    ?? lock.packages["node_modules/playwright-core"]?.version;
  // then
  assert.equal(resolved, acceptance.dependencies["@playwright/test"], "axe drives the same Playwright the journeys use");
});

import { ConfigError, parseConfig, PERSONA_KEYS } from "../acceptance/config/schema.mjs";

const valid = () => ({
  baseUrl: "https://club.example.org",
  expectedVersion: "1.2.3-rc.4",
  personas: Object.fromEntries(PERSONA_KEYS.map((key) => [key, `jane.${key.toLowerCase()}`]))
});
const env = { ACCEPTANCE_PASSWORD: "placeholder-secret" };
const field = (raw, environment = env) => {
  try { parseConfig(raw, environment); } catch (error) { assert.ok(error instanceof ConfigError, error.message); return error.field; }
  return null;
};

test("given a minimal configuration, when parsed, then defaults are filled and the password comes from the environment", () => {
  // when
  const config = parseConfig(valid(), env);
  // then
  assert.equal(config.password, "placeholder-secret");
  assert.equal(config.loadLimit, 5.5);
  assert.deepEqual(config.window, {});
  assert.deepEqual(config.logs, {});
  assert.equal(config.notifyClubBookings, false, "club bookings are protected unless the operator says otherwise");
});

test("given a PayPal buyer with an external persona and its password in the environment, when parsed, then both are kept", () => {
  // given
  const raw = { ...valid(), personas: { ...valid().personas, external: "jane.external" }, paypal: { buyer: "buyer@example.org" } };
  // when
  const config = parseConfig(raw, { ...env, ACCEPTANCE_PAYPAL_BUYER_PASSWORD: "buyer-secret" });
  // then
  assert.equal(config.personas.external, "jane.external");
  assert.deepEqual(config.paypal, { buyer: "buyer@example.org", password: "buyer-secret" });
});

test("given a PayPal buyer without its password, without an external persona or without an address, when parsed, then each refusal names the field", () => {
  // given
  const withExternal = { ...valid(), personas: { ...valid().personas, external: "jane.external" } };
  // when / then
  assert.equal(field({ ...withExternal, paypal: { buyer: "buyer@example.org" } }), "ACCEPTANCE_PAYPAL_BUYER_PASSWORD");
  assert.equal(field({ ...valid(), paypal: { buyer: "buyer@example.org" } }, { ...env, ACCEPTANCE_PAYPAL_BUYER_PASSWORD: "buyer-secret" }), "paypal");
  assert.equal(field({ ...withExternal, paypal: { buyer: "not an address" } }, { ...env, ACCEPTANCE_PAYPAL_BUYER_PASSWORD: "buyer-secret" }), "paypal.buyer");
  assert.equal(field({ ...valid(), personas: { ...valid().personas, external: "jane.admin" } }), "personas.external");
});

test("given notifyClubBookings, when parsed, then true is kept and anything but a boolean is refused", () => {
  // when / then
  assert.equal(parseConfig({ ...valid(), notifyClubBookings: true }, env).notifyClubBookings, true);
  assert.equal(field({ ...valid(), notifyClubBookings: "yes" }), "notifyClubBookings");
});

test("given a configuration without baseUrl, when parsed, then the refusal names the field", () => {
  // given
  const raw = valid(); delete raw.baseUrl;
  // when / then
  assert.equal(field(raw), "baseUrl");
});

test("given no password in the environment, when parsed, then the refusal names ACCEPTANCE_PASSWORD", () => {
  // when / then
  assert.equal(field(valid(), {}), "ACCEPTANCE_PASSWORD");
});

test("given two actors with one username, when parsed, then the refusal names the second actor", () => {
  // given
  const raw = valid(); raw.personas.memberB = raw.personas.memberA;
  // when / then
  assert.equal(field(raw), "personas.memberB");
});

test("given a missing actor, when parsed, then the refusal names it", () => {
  // given
  const raw = valid(); delete raw.personas.grounds;
  // when / then
  assert.equal(field(raw), "personas.grounds");
});

test("given a window start that is not a Monday, when parsed, then the refusal names window.start", () => {
  // given
  const raw = { ...valid(), window: { start: "2030-01-02" } };
  // when / then
  assert.equal(field(raw), "window.start");
});

test("given fewer than two courts or a repeated court, when parsed, then the refusal names courts", () => {
  // when / then
  assert.equal(field({ ...valid(), courts: [1] }), "courts");
  assert.equal(field({ ...valid(), courts: [1, 1] }), "courts");
});

test("given an unknown time zone, an unknown key or a non-websocket Firefox endpoint, when parsed, then each is refused by name", () => {
  // when / then
  assert.equal(field({ ...valid(), timeZone: "Mars/Olympus" }), "timeZone");
  assert.equal(field({ ...valid(), baseURL: "https://club.example.org" }), "baseURL");
  assert.equal(field({ ...valid(), browsers: { firefox: { wsEndpoint: "http://127.0.0.1:1" } } }), "browsers.firefox.wsEndpoint");
});

test("given the example configuration, when parsed, then it is valid", () => {
  // given
  const example = JSON.parse(readFileSync(new URL("../acceptance/config.example.json", import.meta.url), "utf8"));
  // when / then
  assert.doesNotThrow(() => parseConfig(example, { ...env, ACCEPTANCE_PAYPAL_BUYER_PASSWORD: "buyer-secret" }));
});

import { addDays, defaultWindowStart, localDate, resolveWindowStart, windowDays, weekdayOf, zonedInstant } from "../acceptance/config/calendar.mjs";

test("given an instant after UTC midnight's eve, when the club day is read in a zone ahead of UTC, then it is the club's next day", () => {
  // given
  const lateEvening = new Date(Date.UTC(2030, 2, 3, 23, 30));
  // when / then
  assert.equal(localDate(lateEvening, "UTC"), "2030-03-03");
  assert.equal(localDate(lateEvening, "Europe/Berlin"), "2030-03-04");
});

test("when the default window is asked for on each weekday, then it starts on the first Monday after today", () => {
  // when / then
  assert.equal(defaultWindowStart(new Date(Date.UTC(2030, 2, 6, 12)), "UTC"), "2030-03-11");
  assert.equal(defaultWindowStart(new Date(Date.UTC(2030, 2, 10, 12)), "UTC"), "2030-03-11");
  assert.equal(defaultWindowStart(new Date(Date.UTC(2030, 2, 11, 12)), "UTC"), "2030-03-18");
});

test("given a configured start on today or earlier, when resolved, then it is refused by name, and a later Monday is kept", () => {
  // given
  const now = new Date(Date.UTC(2030, 2, 11, 12));
  // when / then
  assert.throws(() => resolveWindowStart("2030-03-11", now, "UTC"), /window\.start/);
  assert.equal(resolveWindowStart("2030-03-25", now, "UTC"), "2030-03-25");
  assert.equal(resolveWindowStart(undefined, now, "UTC"), "2030-03-18");
});

test("when a window is laid out, then it holds seven consecutive days from Monday to Sunday across a month end", () => {
  // when
  const days = windowDays("2030-04-29");
  // then
  assert.deepEqual(days, ["2030-04-29", "2030-04-30", "2030-05-01", "2030-05-02", "2030-05-03", "2030-05-04", "2030-05-05"]);
  assert.deepEqual([weekdayOf(days[0]), weekdayOf(days[6])], ["MONDAY", "SUNDAY"]);
  assert.equal(addDays("2030-12-31", 1), "2031-01-01");
});

test("given a week that ends with the change from summer time, when local hours become instants, then each keeps its local hour", () => {
  // when
  const saturday = zonedInstant("2026-10-24", "10:00", "Europe/Berlin");
  const sunday = zonedInstant("2026-10-25", "10:00", "Europe/Berlin");
  // then
  assert.equal(saturday.toISOString(), "2026-10-24T08:00:00.000Z");
  assert.equal(sunday.toISOString(), "2026-10-25T09:00:00.000Z");
});

import { availabilityConflicts, courtRotations, firstUsableWeek, governingHours, journeysOf, LaneError, lastBookableDay, laterOpeningOf, PAYPAL_JOURNEYS, shortestAdvanceWindow, PAYPAL_PROFILE, planLanes, PROFILE_NAMES, slotIn, weekInForce, weekendConflicts } from "../acceptance/config/lanes.mjs";
import { zonedInstant as at } from "../acceptance/config/calendar.mjs";

const open = (opensAt, closesAt) => () => ({ opensAt, closesAt });
const plan = (hoursOf = open("06:00", "23:00"), courts = [1, 3, 2]) => planLanes({ start: "2030-03-11", courts, hoursOf });
const overlap = (a, b) => a.date === b.date && a.court === b.court && a.start < b.end && b.start < a.end;

test("when the lanes are planned, then no two slots overlap and each lies inside the day's opening hours", () => {
  // when
  const { slots } = plan(open("07:30", "23:00"));
  // then
  assert.deepEqual(slots.flatMap((a, i) => slots.slice(i + 1).filter((b) => overlap(a, b)).map((b) => `${a.profile}/${a.journey}x${b.profile}/${b.journey}`)), []);
  assert.deepEqual(slots.filter((slot) => slot.start < "08:00" || slot.end > "23:00"), []);
});

test("when the lanes are planned, then weekday lanes use the first two courts, the PayPal lanes the third, and only the opening journey uses the weekend", () => {
  // when
  const lanes = plan();
  // then
  const paypal = lanes.slots.filter((s) => PAYPAL_JOURNEYS.includes(s.journey));
  assert.deepEqual([...new Set(lanes.slots.filter((s) => s.date < lanes.saturday && !paypal.includes(s)).map((s) => s.court))].sort(), [1, 3]);
  assert.deepEqual(paypal.map((s) => [s.profile, s.journey, s.date, s.court]), [
    [PAYPAL_PROFILE, "paypal-pay", lanes.days[0], 2], [PAYPAL_PROFILE, "paypal-credit", lanes.days[0], 2]]);
  assert.deepEqual([...new Set(lanes.slots.filter((s) => s.date >= lanes.saturday).map((s) => s.journey))], ["saturday-opening"]);
  assert.deepEqual([...new Set(lanes.slots.filter((s) => s.journey === "saturday-opening").map((s) => s.court))].sort(), [1, 2, 3]);
});

test("given weeks with occupied lanes, when the window is chosen, then the first free week inside the advance window wins", () => {
  // given
  const weeks = [
    { start: "2030-03-11", courts: [1, 2, 3], lastDay: "2030-03-27", occupied: ["desktop-chrome/rebook 2030-03-11 10:00 court 1: seed"] },
    { start: "2030-03-11", courts: [2, 3, 1], lastDay: "2030-03-27", occupied: [] },
    { start: "2030-03-18", courts: [1, 2, 3], lastDay: "2030-04-03", occupied: [] }
  ];
  // when / then
  assert.deepEqual(firstUsableWeek(weeks, "2030-04-05"), { start: "2030-03-11", courts: [2, 3, 1] });
  assert.deepEqual(firstUsableWeek(weeks.slice(2), null), { start: "2030-03-18", courts: [1, 2, 3] }, "a club without an advance window takes the first free week");
});

test("given a club booking that holds one court every Monday at 10:00 and every Wednesday at 08:00 and 14:00, when the courts are rotated, then for each court one order keeps every lane off it", () => {
  // given
  const hoursOf = () => ({ opensAt: "07:00:00", closesAt: "23:00:00" });
  const held = (slot) => (slot.date === "2030-03-11" && slot.start === "10:00") || (slot.date === "2030-03-13" && ["08:00", "14:00"].includes(slot.start));
  // when / then
  for (const court of [1, 2, 3]) {
    const free = courtRotations([1, 2, 3]).filter((order) => !planLanes({ start: "2030-03-11", courts: order, hoursOf }).slots.some((slot) => slot.court === court && held(slot)));
    assert.ok(free.length > 0, `some court order keeps the lanes off court ${court} at the club's own hours`);
  }
});

test("given an advance window of 21 days, when the last bookable day is read, then it is the twentieth day ahead because the rule refuses the twenty-first", () => {
  // when / then
  assert.equal(lastBookableDay("2030-03-01", 21, addDays), "2030-03-21");
  assert.equal(lastBookableDay("2030-03-01", null, addDays), null, "a club without an advance window has no last bookable day");
  assert.throws(() => firstUsableWeek([{ start: "2030-03-04", courts: [1, 2, 3], lastDay: "2030-03-22", occupied: [] }], lastBookableDay("2030-03-01", 21, addDays)), LaneError,
    "a week whose last journey day is the twenty-first day ahead is refused");
});

test("given free weeks beyond the advance window only, when the window is chosen, then the refusal names each week and why", () => {
  // given
  const weeks = [
    { start: "2030-03-11", courts: [1, 2, 3], lastDay: "2030-03-27", occupied: ["ipad/youth 2030-03-13 09:00 court 3: seed"] },
    { start: "2030-03-18", courts: [1, 2, 3], lastDay: "2030-04-03", occupied: [] }
  ];
  // when / then
  assert.throws(() => firstUsableWeek(weeks, "2030-03-30"), (error) => error instanceof LaneError
    && /2030-03-11 courts 1\/2\/3: occupied ipad\/youth/.test(error.message) && /2030-03-18 courts 1\/2\/3: its last journey day 2030-04-03 is after the last bookable day 2030-03-30/.test(error.message));
});

test("given rule sets with and without advance windows, when the shortest is read, then only active sets count", () => {
  // given
  const sets = [
    { active: true, rules: [{ ruleType: "ADVANCE_WINDOW", params: { maxDays: 30 } }] },
    { active: true, rules: [{ ruleType: "ADVANCE_WINDOW", params: { maxDays: 21 } }, { ruleType: "NO_COURT_BOOKING", params: {} }] },
    { active: false, rules: [{ ruleType: "ADVANCE_WINDOW", params: { maxDays: 7 } }] }
  ];
  // when / then
  assert.equal(shortestAdvanceWindow(sets), 21);
  assert.equal(shortestAdvanceWindow([{ active: true, rules: [] }]), null);
});

test("given every profile, when its journeys are resolved, then each has a slot and unknown pairs are refused", () => {
  // given
  const lanes = plan();
  // when / then
  for (const profile of PROFILE_NAMES) for (const journey of journeysOf(profile)) assert.equal(slotIn(lanes, profile, journey).journey, journey);
  assert.throws(() => slotIn(lanes, "iphone-se", "trainer"), /trainer does not run on iphone-se/);
});

test("given a lane day too short for its journeys, when planned, then the refusal names the profile and the day", () => {
  // when / then
  assert.throws(() => plan(open("06:00", "12:00")), (error) => error instanceof LaneError && /desktop-chrome/.test(error.message) && /2030-03-11/.test(error.message));
});

test("given a closed lane day, when planned, then the refusal names the day", () => {
  // when / then
  assert.throws(() => plan((date) => date === "2030-03-13" ? { opensAt: null, closesAt: null } : { opensAt: "06:00", closesAt: "23:00" }), /2030-03-13 is closed/);
});

const day = (dayOfWeek, opensAt) => ({ dayOfWeek, opensAt, closesAt: "22:00" });
const week = (effectiveFrom, opensAt) => ({ effectiveFrom, days: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"].map((d) => day(d, opensAt)) });

test("given a booking grid with a later week, when the governing hours of a date are read, then the last started week decides", () => {
  // given
  const grid = { openingWeeks: [week(null, "06:00"), week("2030-03-13", "09:00")] };
  // when / then
  assert.equal(governingHours(grid, "2030-03-12").opensAt, "06:00");
  assert.equal(governingHours(grid, "2030-03-13").opensAt, "09:00");
});

test("given windows before and after the change from summer time, when the first lane becomes an instant, then both keep their local hour", () => {
  // given
  const before = planLanes({ start: "2026-10-19", courts: [1, 3, 2], hoursOf: open("06:00", "23:00") });
  const after = planLanes({ start: "2026-10-26", courts: [1, 3, 2], hoursOf: open("06:00", "23:00") });
  // when
  const instant = (plan) => at(plan.slots[0].date, plan.slots[0].start, "Europe/Berlin").toISOString();
  // then
  assert.equal(instant(before), "2026-10-19T04:00:00.000Z", "summer time is two hours ahead");
  assert.equal(instant(after), "2026-10-26T05:00:00.000Z", "winter time is one hour ahead");
});

test("given a later week in the schedule, when the week in force on a day is read, then its seven days come back without its start", () => {
  // given
  const grid = { openingWeeks: [week(null, "06:00"), week("2030-03-13", "09:00")] };
  // when
  const days = weekInForce(grid, "2030-03-16");
  // then
  assert.equal(days.length, 7);
  assert.ok(days.every((day) => day.opensAt === "09:00"), "the later week governs");
  assert.ok(days.every((day) => !("effectiveFrom" in day)));
});

const lanePlanOf = (slots) => ({ saturday: "2030-03-16", sunday: "2030-03-17", slots });
const lane = { profile: "desktop-chrome", journey: "singles", date: "2030-03-13", court: 2, start: "08:00", end: "09:00" };
const everyDay = (opensAt, closesAt) => ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]
  .map((dayOfWeek) => ({ dayOfWeek, opensAt, closesAt }));
const courtsOf = [{ id: "court-1", number: 1 }, { id: "court-2", number: 2 }];

test("given a holiday that closes a lane's day, when the lanes are checked, then the holiday and the lane are named", () => {
  // given
  const grid = { openingPeriods: [{ kind: "HOLIDAY", name: "Founding day", startsOn: "2030-03-13", endsOn: "2030-03-13", days: everyDay(null, null) }], courtClosures: [] };
  // when
  const conflicts = availabilityConflicts(grid, lanePlanOf([lane]), courtsOf);
  // then
  assert.deepEqual(conflicts, ['holiday "Founding day" closes 2030-03-13, the day of lane desktop-chrome/singles 08:00-09:00']);
});

test("given a season whose hours leave out a lane, when the lanes are checked, then its hours are named", () => {
  // given
  const grid = { openingPeriods: [{ kind: "SEASON", name: "Winter", startsOn: "2030-03-01", endsOn: "2030-03-31", days: everyDay("09:00:00", "20:00:00") }], courtClosures: [] };
  // when
  const conflicts = availabilityConflicts(grid, { ...lanePlanOf([lane]), saturday: "2030-04-06", sunday: "2030-04-07" }, courtsOf);
  // then
  assert.deepEqual(conflicts, ['season "Winter" opens 2030-03-13 only 09:00 to 20:00, outside lane desktop-chrome/singles 08:00-09:00']);
});

test("given a season with longer hours and a holiday inside it that keeps the lane open, when the lanes are checked, then the holiday decides and nothing conflicts", () => {
  // given
  const grid = { openingPeriods: [
    { kind: "SEASON", name: "Winter", startsOn: "2030-03-01", endsOn: "2030-03-12", days: everyDay("09:00:00", "20:00:00") },
    { kind: "HOLIDAY", name: "Open day", startsOn: "2030-03-13", endsOn: "2030-03-13", days: everyDay("07:00:00", "21:00:00") }], courtClosures: [] };
  // when / then
  assert.deepEqual(availabilityConflicts(grid, lanePlanOf([lane]), courtsOf), []);
});

test("given a closure of a lane's court and one of another court, when the lanes are checked, then only the lane's court is named", () => {
  // given
  const grid = { openingPeriods: [], courtClosures: [
    { courtId: "court-2", name: "Resurfacing", startsOn: "2030-03-10", endsOn: "2030-03-14" },
    { courtId: "court-1", name: "Lights", startsOn: "2030-03-13", endsOn: "2030-03-13" }] };
  // when
  const conflicts = availabilityConflicts(grid, lanePlanOf([lane]), courtsOf);
  // then
  assert.deepEqual(conflicts, ['court closure "Resurfacing" closes court 2 on 2030-03-13, lane desktop-chrome/singles 08:00-09:00']);
});

test("given a season over the window's weekend, when the lanes are checked, then it is named for the weekend journeys", () => {
  // given
  const grid = { openingPeriods: [{ kind: "SEASON", name: "Spring", startsOn: "2030-03-17", endsOn: "2030-04-30", days: everyDay("06:00:00", "23:00:00") }], courtClosures: [] };
  // when
  const conflicts = availabilityConflicts(grid, lanePlanOf([]), courtsOf);
  // then
  assert.deepEqual(conflicts, ['season "Spring" covers 2030-03-17 and would override the weekly hours the weekend journeys change']);
});

test("given a Saturday slot, when its later opening is read, then it is one hour after the slot ends", () => {
  // when / then
  assert.equal(laterOpeningOf({ start: "08:00", end: "09:00" }), "10:00");
});

test("given club bookings on the window's weekend, when the weekend journeys are checked, then those a later opening or a closed Sunday would displace are named", () => {
  // given
  const plan = { saturday: "2030-03-16", sunday: "2030-03-17", timeZone: "UTC", slots: [
    { journey: "saturday-opening", date: "2030-03-16", start: "08:00", end: "09:00" },
    { journey: "saturday-opening", date: "2030-03-16", start: "09:00", end: "10:00" }] };
  const saturday = [
    { bookingId: "early", startsAt: "2030-03-16T10:00:00Z", endsAt: "2030-03-16T11:00:00Z" },
    { bookingId: "late", startsAt: "2030-03-16T11:00:00Z", endsAt: "2030-03-16T12:00:00Z" }];
  const sunday = [{ bookingId: "sunday", startsAt: "2030-03-17T15:00:00Z", endsAt: "2030-03-17T16:00:00Z" }];
  // when
  const conflicts = weekendConflicts({ plan, saturday, sunday });
  // then
  assert.deepEqual(conflicts, ["early", "sunday"], "a booking before the latest later opening and every Sunday booking would be displaced");
});

import { admitted, answers, bookingsBeyondWindow, sweepSlots, weeksToClear, attribute, levelOf, logWindow, classify, classifyErrors, foreignImportSources, foreignWordings, IMPORT_SOURCE_PREFIX, occupying, replayEntries } from "../acceptance/lib/core.mjs";
import { claimRunDirectory, harnessCommit } from "../acceptance/lib/run-directory.mjs";
import { findExecutable } from "../acceptance/lib/executable.mjs";
import { mkdtempSync, writeFileSync, mkdirSync, chmodSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const utc = (time) => `2030-03-11T${time}:00Z`;

test("given allocations on several courts and times, when one slot is swept, then only bookings overlapping it on that court are chosen", () => {
  // given
  const allocations = [
    { bookingId: "inside", courtId: "c1", startsAt: utc("08:00"), endsAt: utc("08:30") },
    { bookingId: "straddling", courtId: "c1", startsAt: utc("07:30"), endsAt: utc("08:30") },
    { bookingId: "touching", courtId: "c1", startsAt: utc("09:00"), endsAt: utc("10:00") },
    { bookingId: "other-court", courtId: "c2", startsAt: utc("08:00"), endsAt: utc("09:00") },
    { bookingId: "inside", courtId: "c1", startsAt: utc("08:30"), endsAt: utc("09:00") }
  ];
  // when
  const chosen = occupying(allocations, "c1", new Date(utc("08:00")), new Date(utc("09:00")));
  // then
  assert.deepEqual(chosen, ["inside", "straddling"]);
});

test("given a reserved slot holding a booking of this run and one of somebody else, when swept, then only the run's booking is cancelled", async () => {
  // given
  const occupants = { rebook: ["ours", "foreign"] };
  const cancelled = [];
  // when
  const outcome = await sweepSlots({
    slots: [{ journey: "rebook" }],
    read: async (slot) => occupants[slot.journey].filter((id) => !cancelled.includes(id)),
    cancel: async (id) => { cancelled.push(id); return 204; },
    ours: new Set(["ours"])
  });
  // then
  assert.deepEqual(cancelled, ["ours"], "a foreign booking is never cancelled");
  assert.deepEqual(outcome, { removed: [{ journey: "rebook", id: "ours", status: 204 }], left: [], foreign: [{ journey: "rebook", id: "foreign" }] });
});

test("given a booking of this run that could not be cancelled, when swept, then it is reported as left", async () => {
  // when
  const outcome = await sweepSlots({ slots: [{ journey: "guest" }], read: async () => ["ours"], cancel: async () => 409, ours: new Set(["ours"]) });
  // then
  assert.deepEqual(outcome.left, [{ journey: "guest", id: "ours" }]);
});

test("given future weeks of the run and of the club, when the weekend is cleared, then only the run's weeks are removed and the club's are named", () => {
  // when
  const plan = weeksToClear({ scheduled: ["2030-03-16", "2030-04-01"], ours: new Set(["2030-03-16", "2030-03-17"]) });
  // then
  assert.deepEqual(plan, { remove: ["2030-03-16"], foreign: ["2030-04-01"] });
});

test("given a ledger with an opening week, when replayed, then that week's schedule entry is removed", async () => {
  // given
  const paths = [];
  // when
  await replayEntries([{ kind: "opening-week", id: "2030-03-16" }], async (path) => { paths.push(path); return { status: () => 204 }; });
  // then
  assert.deepEqual(paths, ["/api/admin/opening-hours/schedule/2030-03-16"]);
});

test("given a ledger with a season and a court closure, when replayed, then each is removed through its own path", async () => {
  // given
  const paths = [];
  // when
  await replayEntries([{ kind: "opening-period", id: "p-1" }, { kind: "court-closure", id: "c-1" }], async (path) => { paths.push(path); return { status: () => 204 }; });
  // then
  assert.deepEqual(paths, ["/api/admin/opening-periods/p-1", "/api/admin/court-closures/c-1"]);
});

test("given bookings in and beyond the window, when the postflight picks what the window sweep cannot reach, then only dated bookings outside it are chosen", () => {
  // given
  const entries = [
    { kind: "booking", id: "inside", date: "2030-03-11" },
    { kind: "booking", id: "beyond", date: "2030-03-21" },
    { kind: "booking", id: "undated" },
    { kind: "court-closure", id: "closure", date: "2030-03-21" }
  ];

  // when
  const chosen = bookingsBeyondWindow(entries, ["2030-03-11", "2030-03-12"]);

  // then
  assert.deepEqual(chosen.map((entry) => entry.id), ["beyond"], "a booking beyond the window is replayed, the window's own are swept");
});

test("given a ledger with a message wording, when replayed, then that wording is reset", async () => {
  // given
  const paths = [];
  // when
  await replayEntries([{ kind: "template", id: "ACCOUNT_USERNAME_REMINDER/de" }], async (path) => { paths.push(path); return { status: () => 204 }; });
  // then
  assert.deepEqual(paths, ["/api/admin/message-templates/ACCOUNT_USERNAME_REMINDER/de"]);
});

test("given a ledger with an import source, when replayed, then that source is removed", async () => {
  // given
  const paths = [];
  // when
  await replayEntries([{ kind: "import-source", id: "s-1" }], async (path) => { paths.push(path); return { status: () => 204 }; });
  // then
  assert.deepEqual(paths, ["/api/admin/import/sources/s-1"]);
});

test("given import sources, when the run's own are known, then only an acceptance source of another run is named as foreign", () => {
  // given
  const sources = [
    { id: "ours", sourceKey: `${IMPORT_SOURCE_PREFIX}a1` },
    { id: "earlier", sourceKey: `${IMPORT_SOURCE_PREFIX}b2` },
    { id: "club", sourceKey: "club-registry" }
  ];
  // when
  const foreign = foreignImportSources(sources, [{ kind: "import-source", id: "ours" }]);
  // then
  assert.deepEqual(foreign, [`${IMPORT_SOURCE_PREFIX}b2`], "the club's own source is never touched or named");
});

test("given stored wordings, when the run's own are known, then only the others are named as foreign", () => {
  // given
  const templates = [
    { kind: "ACCOUNT_USERNAME_REMINDER", languages: [{ language: "de", own: { subject: "s", body: "b" } }, { language: "en", own: null }] },
    { kind: "BOOKING_CONFIRMED", languages: [{ language: "de", own: null }, { language: "en", own: { subject: "s", body: "b" } }] }
  ];
  // when
  const foreign = foreignWordings(templates, [{ kind: "template", id: "ACCOUNT_USERNAME_REMINDER/de" }]);
  // then
  assert.deepEqual(foreign, ["BOOKING_CONFIRMED/en"]);
});

const answer = (status, retryAfter) => ({ status: () => status, headers: () => (retryAfter ? { "retry-after": retryAfter } : {}) });

test("given a sign-in refused for capacity, when admitted, then it is sent again after the Retry-After the instance named", async () => {
  // given
  const answers = [answer(429, "2"), answer(200)];
  const waits = [];
  // when
  const response = await admitted(async () => answers.shift(), async (ms) => { waits.push(ms); });
  // then
  assert.equal(response.status(), 200, "the second attempt's answer is returned");
  assert.deepEqual(waits, [2000], "the wait follows Retry-After");
});

test("given an instance that keeps refusing, when admitted, then the fifth refusal is returned instead of waiting forever", async () => {
  // given
  let calls = 0;
  // when
  const response = await admitted(async () => { calls++; return answer(429); }, async () => undefined);
  // then
  assert.equal(response.status(), 429);
  assert.equal(calls, 5, "five attempts and no more");
});

test("given an answer that is not a list, when swept, then the refusal says what came back", () => {
  // when / then
  assert.throws(() => occupying({ type: "urn:courtside:error:request-rate-limited" }, "c1", new Date(), new Date()), /request-rate-limited/);
});

test("given a ledger with a booking already cancelled, when replayed, then it is reported as gone and the rest cancelled", async () => {
  // given
  const statuses = { a: 204, b: 404, c: 500 };
  const remove = async (path) => ({ status: () => statuses[path.split("/").at(-1).split("?")[0]] });
  // when
  const outcome = await replayEntries([{ kind: "booking", id: "a" }, { kind: "booking", id: "b" }, { kind: "booking", id: "c" }], remove);
  // then
  assert.deepEqual(outcome.map((item) => item.outcome), ["cancelled", "gone", "failed"]);
});

test("when failure messages are classified, then a timeout makes it harness and otherwise the first prefix decides", () => {
  // when / then
  assert.equal(classify("Error: PRECONDITION: slot singles could not be cleared"), "precondition");
  assert.equal(classify("Error: product: the booking in singles is accepted"), "product");
  assert.equal(classify("Error: expect(locator).toBeVisible() failed"), "harness");
  assert.equal(classifyErrors(["Test timeout of 60000ms exceeded.", "Error: product: the series is created"]), "harness");
  assert.equal(classifyErrors(["Error: product: the scheduled week is removed", "Error: PRECONDITION: removing answered 500"]), "product");
  assert.equal(classifyErrors([]), "harness");
});

test("given two overlapping steps, when an error falls in both windows, then it is attributed to both and marked ambiguous", () => {
  // given
  const steps = [
    { project: "p1", persona: "memberA", name: "book", start: utc("10:00"), end: "2030-03-11T10:00:10Z" },
    { project: "p2", persona: "admin", name: "roster", start: "2030-03-11T10:00:05Z", end: "2030-03-11T10:00:20Z" }
  ];
  const lines = ["2030-03-11T10:00:07.123456789Z ERROR o.c.Booking boom", "2030-03-11T10:00:30.000Z WARN later", "2030-03-11T10:00:08Z INFO fine"];
  // when
  const result = attribute(lines, steps);
  // then
  assert.equal(result.length, 2);
  assert.deepEqual(result[0].steps.map((step) => step.name), ["book", "roster"]);
  assert.equal(result[0].ambiguous, true);
  assert.deepEqual(result[1].steps, [], "a line outside every step stays unattributed");
});

test("given an ECS JSON line, when its level is read, then it comes from log.level and not from words in the message", () => {
  // given
  const info = '2030-03-11T10:00:07.123456789Z {"@timestamp":"2030-03-11T10:00:07Z","log":{"level":"INFO"},"message":"Answering 422 for urn:courtside:error:booking-rules-violated"}';
  const warn = '2030-03-11T10:00:08Z {"log":{"level":"WARN"},"message":"Security event"}';
  const plain = "2030-03-11T10:00:09Z [warn] upstream timed out";
  // when, then
  assert.equal(levelOf(info), null, "an INFO line naming an error URN is no error");
  assert.equal(levelOf(warn), "WARN");
  assert.equal(levelOf(plain), "warn", "a plain line falls back to the text pattern");
  assert.deepEqual(attribute([info, warn], []).map((line) => line.level), ["WARN"]);
});

test("given log files with and without the docker timestamp, when the run window is read, then an untimestamped file is named unread instead of counting zero", () => {
  // given
  const files = { app: "app.log", proxy: "proxy.log", gone: "gone.log" };
  const contents = {
    "app.log": '{"@timestamp":"2030-03-11T10:00:07Z","log":{"level":"WARN"},"message":"Security event"}\n{"log":{"level":"INFO"}}\n',
    "proxy.log": "2030-03-11T09:59:00Z before\n2030-03-11T10:00:05.5Z [warn] inside\n2030-03-11T10:00:06 [warn] local time without a zone\n2030-03-11T11:00:00Z after\n"
  };
  // when
  const window = logWindow(files, "2030-03-11T10:00:00Z", "2030-03-11T10:30:00Z", (path) => contents[path] ?? null);
  // then
  assert.deepEqual(window.sources, [
    { name: "app", state: "unread", lines: 2, inWindow: 0 },
    { name: "proxy", state: "read", lines: 4, inWindow: 1 },
    { name: "gone", state: "missing", lines: 0, inWindow: 0 }
  ]);
  assert.deepEqual(window.lines, ["2030-03-11T10:00:05.5Z [warn] inside"], "only stamped lines inside the window are attributed");
});

test("given a run directory that already holds results, when claimed, then it is refused, and a fresh one is created", () => {
  // given
  const root = mkdtempSync(join(tmpdir(), "acceptance-run-"));
  const used = join(root, "used");
  mkdirSync(used); writeFileSync(join(used, "results.json"), "{}");
  // when / then
  assert.throws(() => claimRunDirectory(used), /already holds results/);
  claimRunDirectory(join(root, "fresh"));
  rmSync(root, { recursive: true, force: true });
});

test("given a source stamp beside the harness, when the commit is read, then the stamp wins over the repository head", () => {
  // given
  const root = mkdtempSync(join(tmpdir(), "acceptance-source-"));
  writeFileSync(join(root, "source.json"), JSON.stringify({ commit: "0123456789abcdef0123456789abcdef01234567" }));
  // when / then
  assert.equal(harnessCommit(new URL(`file://${root}/`)), "0123456789abcdef0123456789abcdef01234567");
  rmSync(root, { recursive: true, force: true });
});

test("given a PATH with a relative entry and an executable in an absolute one, when looked up, then only the absolute match is returned", () => {
  // given
  const root = mkdtempSync(join(tmpdir(), "acceptance-path-"));
  const binary = join(root, "probe-tool");
  writeFileSync(binary, "#!/bin/sh\n"); chmodSync(binary, 0o755);
  // when / then
  assert.equal(findExecutable("probe-tool", `relative-dir:${root}`), binary);
  assert.equal(findExecutable("probe-tool", "relative-dir"), null);
  rmSync(root, { recursive: true, force: true });
});

import { collectFindings } from "../acceptance/report/findings.mjs";
import { applyReview, validateReview } from "../acceptance/report/review.mjs";

const row = (overrides) => ({ project: "pixel-7", persona: "admin", label: "overview", url: "https://club.example.org/admin", shot: "shots/a.png", axe: [], console: [], httpErrors: [], ...overrides });

test("given the same findings in two runs with other ids and dates, when collected, then their keys are equal", () => {
  // given
  const first = [row({ console: ["pageerror: /api/bookings?date=2030-03-11 due to access control checks."], httpErrors: [{ url: "https://club.example.org/api/bookings/3f2b6c1e-0000-4000-8000-000000000001", status: 500 }], axe: [{ id: "heading-order", impact: "moderate", targets: ["#series-title"] }] })];
  const second = [row({ console: ["pageerror: /api/bookings?date=2030-04-08 due to access control checks."], httpErrors: [{ url: "https://club.example.org/api/bookings/aa11bb22-0000-4000-8000-000000000002", status: 500 }], axe: [{ id: "heading-order", impact: "moderate", targets: ["#series-title"] }] })];
  const failures = [{ project: "ipad", file: "journeys/40-admin.spec.ts", title: "when the admin visits every administration page, then each renders", class: "product", error: "Error: product: x" }];
  // when
  const keys = (metrics) => collectFindings({ metrics, failures }).map((finding) => finding.key).sort();
  // then
  assert.deepEqual(keys(first), keys(second));
  assert.ok(keys(first).includes("axe:heading-order"));
  assert.ok(keys(first).includes("http:500:/api/bookings/:id"));
  assert.ok(keys(first).includes("failure:journeys/40-admin.spec.ts:when the admin visits every administration page, then each renders:ipad"));
});

test("given a harness or precondition failure, when collected, then it is not a product finding", () => {
  // when
  const findings = collectFindings({ metrics: [], failures: [{ project: "ipad", file: "f", title: "t", class: "harness", error: "timeout" }] });
  // then
  assert.deepEqual(findings, []);
});

test("given a finding without an assessment, when the review is applied, then the report is a draft that names it", () => {
  // given
  const findings = collectFindings({ metrics: [row({ axe: [{ id: "heading-order", impact: "moderate", targets: [] }, { id: "color-contrast", impact: "serious", targets: [] }] })], failures: [] });
  const review = { assessments: { "axe:heading-order": { assessment: "known-issue", reason: "tracked", followUp: "none", issue: 1243 } }, manual: [] };
  // when
  const applied = applyReview(findings, review);
  // then
  assert.equal(applied.status, "draft");
  assert.deepEqual(applied.unassessed, ["axe:color-contrast"]);
});

test("given every finding assessed and a manual finding, when the review is applied, then the report is final and lists the manual one", () => {
  // given
  const findings = collectFindings({ metrics: [row({ axe: [{ id: "heading-order", impact: "moderate", targets: [] }] })], failures: [] });
  const review = {
    assessments: {
      "axe:heading-order": { assessment: "known-issue", reason: "tracked", followUp: "none", issue: 1243 },
      "manual:update-notice": { assessment: "product-defect", reason: "shown without a deployment", followUp: "open an issue" }
    },
    manual: [{ key: "manual:update-notice", severity: "major", kind: "PWA", title: "Update notice without a deployment", detail: "", where: [{ project: "desktop-firefox" }] }]
  };
  // when
  const applied = applyReview(findings, review);
  // then
  assert.equal(applied.status, "final");
  assert.deepEqual(applied.findings.map((finding) => finding.key).sort(), ["axe:heading-order", "manual:update-notice"]);
});

test("given an assessment for a key this run did not produce, when applied, then it is reported stale", () => {
  // when
  const applied = applyReview([], { assessments: { "axe:gone": { assessment: "capture-artefact", reason: "r", followUp: "none" } }, manual: [] });
  // then
  assert.deepEqual(applied.stale, ["axe:gone"]);
});

test("given a known issue without an issue number or an unknown assessment, when validated, then each is refused", () => {
  // when / then
  assert.throws(() => validateReview({ assessments: { k: { assessment: "known-issue", reason: "r", followUp: "f" } }, manual: [] }), /issue/);
  assert.throws(() => validateReview({ assessments: { k: { assessment: "fine", reason: "r", followUp: "f" } }, manual: [] }), /assessment/);
  assert.throws(() => validateReview({ assessments: { k: { assessment: "harness-gap", reason: "", followUp: "f" } }, manual: [] }), /reason/);
});

const assessed = { "axe:heading-order": { assessment: "known-issue", reason: "tracked", followUp: "none", issue: 1243 } };
const sheetFindings = () => collectFindings({ metrics: [row({ axe: [{ id: "heading-order", impact: "moderate", targets: [] }] })], failures: [] });

test("given every finding assessed and one contact sheet without a verdict, when the review is applied, then the report is a draft that names the sheet", () => {
  // given
  const review = { assessments: assessed, manual: [], sheets: { "admin--overview": { verdict: "clean", by: "reviewer" } } };
  // when
  const applied = applyReview(sheetFindings(), review, { names: ["admin--overview", "admin--usage"] });
  // then
  assert.equal(applied.status, "draft", "a sheet nobody judged keeps the report a draft");
  assert.deepEqual(applied.sheets.unreviewed, ["admin--usage"]);
});

test("given every contact sheet with a verdict and every finding assessed, when the review is applied, then the report is final", () => {
  // given
  const review = { assessments: assessed, manual: [], sheets: {
    "admin--overview": { verdict: ["axe:heading-order"], by: "reviewer" }, "admin--usage": { verdict: "clean", by: "reviewer" } } };
  // when
  const applied = applyReview(sheetFindings(), review, { names: ["admin--overview", "admin--usage"] });
  // then
  assert.equal(applied.status, "final");
  assert.deepEqual(applied.sheets.unreviewed, []);
  assert.deepEqual(applied.sheets.reviewed, ["admin--overview", "admin--usage"]);
});

test("given a verdict for a sheet this run did not produce, when applied, then it is reported stale", () => {
  // when
  const applied = applyReview([], { assessments: {}, manual: [], sheets: { "admin--gone": { verdict: "clean", by: "reviewer" } } }, { names: [] });
  // then
  assert.deepEqual(applied.sheets.stale, ["admin--gone"]);
});

test("given screenshots but no contact sheets, when applied, then the report stays a draft and says why", () => {
  // when
  const applied = applyReview([], { assessments: {}, manual: [] }, { names: [], unavailable: "ImageMagick not found on PATH" });
  // then
  assert.equal(applied.status, "draft", "a run whose sheets could not be made cannot have been reviewed");
  assert.equal(applied.sheets.unavailable, "ImageMagick not found on PATH");
});

test("given a sheet verdict that is neither clean nor finding keys, lacks its reviewer or names an unknown finding, when applied, then each is refused", () => {
  // given
  const apply = (entry) => () => applyReview(sheetFindings(), { assessments: assessed, manual: [], sheets: { "admin--overview": entry } }, { names: ["admin--overview"] });
  // when / then
  assert.throws(apply({ verdict: "fine", by: "reviewer" }), /verdict/);
  assert.throws(apply({ verdict: [], by: "reviewer" }), /verdict/);
  assert.throws(apply({ verdict: "clean", by: "" }), /by/);
  assert.throws(apply({ verdict: ["axe:color-contrast"], by: "reviewer" }), /axe:color-contrast/);
});

const clean = { verdict: "clean", by: "reviewer" };
const produced = { names: ["admin--overview--desktop--01", "admin--overview--portrait--01", "admin--usage--desktop--01", "memberA--plan--desktop--01"] };
const scoped = (sheets, scope = { basis: "Changelog v0.4.0-rc.2..v0.4.0-rc.3", sheets: ["admin--overview--*", "admin--usage--desktop--01"] }) =>
  ({ assessments: assessed, manual: [], scope, sheets });

test("given a scope that is not a closed object with a basis and sheet entries, when the review is validated, then each shape is refused by name", () => {
  // given
  const validate = (scope) => () => validateReview({ assessments: {}, manual: [], scope });
  // when / then
  assert.throws(validate(null), /scope must be an object/);
  assert.throws(validate(["admin--overview"]), /scope must be an object/);
  assert.throws(validate({ basis: "Changelog", sheets: ["admin--overview"], extra: true }), /scope: unknown field extra/);
  assert.throws(validate({ sheets: ["admin--overview"] }), /scope: basis names what defines the scope/);
  assert.throws(validate({ basis: "  ", sheets: ["admin--overview"] }), /scope: basis names what defines the scope/);
  assert.throws(validate({ basis: "Changelog" }), /scope: sheets lists at least one sheet/);
  assert.throws(validate({ basis: "Changelog", sheets: [] }), /scope: sheets lists at least one sheet/, "an empty scope would make a report final with nothing read");
  assert.throws(validate({ basis: "Changelog", sheets: [""] }), /scope sheet "": a sheet name or a prefix ending in \*/);
  assert.throws(validate({ basis: "Changelog", sheets: [7] }), /scope sheet 7: a sheet name or a prefix ending in \*/);
  assert.throws(validate({ basis: "Changelog", sheets: ["admin--*--desktop"] }), /scope sheet "admin--\*--desktop": a sheet name or a prefix ending in \*/);
  assert.throws(validate({ basis: "Changelog", sheets: ["admin--overview", "admin--overview"] }), /scope sheet "admin--overview": listed twice/);
  assert.doesNotThrow(validate({ basis: "Changelog", sheets: ["admin--overview--*", "memberA--plan--desktop--01"] }));
});

test("given every sheet in the scope with a verdict and sheets outside it without one, when the review is applied, then the report is final and lists the outside sheets", () => {
  // given
  const review = scoped({ "admin--overview--desktop--01": clean, "admin--overview--portrait--01": clean, "admin--usage--desktop--01": clean });
  // when
  const applied = applyReview(sheetFindings(), review, produced);
  // then
  assert.equal(applied.status, "final", "sheets outside the scope do not keep the report a draft");
  assert.deepEqual(applied.sheets.reviewed, ["admin--overview--desktop--01", "admin--overview--portrait--01", "admin--usage--desktop--01"]);
  assert.deepEqual(applied.sheets.outsideScope, ["memberA--plan--desktop--01"], "a sheet outside the scope is named, not dropped");
  assert.deepEqual(applied.sheets.scope, { basis: "Changelog v0.4.0-rc.2..v0.4.0-rc.3", stale: [] });
});

test("given one sheet in the scope without a verdict, when the review is applied, then the report is a draft that names only that sheet", () => {
  // given
  const review = scoped({ "admin--overview--desktop--01": clean, "admin--usage--desktop--01": clean });
  // when
  const applied = applyReview(sheetFindings(), review, produced);
  // then
  assert.equal(applied.status, "draft");
  assert.deepEqual(applied.sheets.unreviewed, ["admin--overview--portrait--01"], "a prefix entry covers every sheet it matches, and only those are open");
});

test("given a verdict on a sheet outside the scope, when the review is applied, then it is not counted as reviewed", () => {
  // given
  const review = scoped({ "admin--overview--desktop--01": clean, "admin--overview--portrait--01": clean, "admin--usage--desktop--01": clean,
    "memberA--plan--desktop--01": clean });
  // when
  const applied = applyReview(sheetFindings(), review, produced);
  // then
  assert.equal(applied.sheets.reviewed.includes("memberA--plan--desktop--01"), false, "a verdict outside the scope never counts as a reading");
  assert.deepEqual(applied.sheets.outsideScope, ["memberA--plan--desktop--01"]);
});

test("given no scope, when one sheet has no verdict, then every produced sheet is required and the report is a draft", () => {
  // given
  const review = { assessments: assessed, manual: [], sheets: { "admin--overview--desktop--01": clean, "admin--overview--portrait--01": clean, "admin--usage--desktop--01": clean } };
  // when
  const applied = applyReview(sheetFindings(), review, produced);
  // then
  assert.equal(applied.status, "draft", "without a scope nothing becomes final by omission");
  assert.deepEqual(applied.sheets.unreviewed, ["memberA--plan--desktop--01"]);
  assert.deepEqual(applied.sheets.outsideScope, []);
  assert.equal(applied.sheets.scope, null);
});

test("given a scope entry that matches no produced sheet, when the review is applied, then it is reported stale and keeps the report a draft", () => {
  // given
  const review = scoped({ "admin--usage--desktop--01": clean }, { basis: "Changelog", sheets: ["admin--usage--desktop--01", "admin--audit--*", "admin--overvew--desktop--01"] });
  // when
  const applied = applyReview(sheetFindings(), review, produced);
  // then
  assert.deepEqual(applied.sheets.scope.stale, ["admin--audit--*", "admin--overvew--desktop--01"]);
  assert.deepEqual(applied.sheets.outsideScope, ["admin--overview--desktop--01", "admin--overview--portrait--01", "memberA--plan--desktop--01"]);
  assert.equal(applied.status, "draft", "a mistyped scope entry would otherwise shrink the review without anyone noticing");
});

test("given verdicts from several reviewers, when the review is applied, then the reviewers of the sheets in scope are counted", () => {
  // given
  const review = scoped({ "admin--overview--desktop--01": { verdict: "clean", by: "maintainer" }, "admin--overview--portrait--01": clean,
    "admin--usage--desktop--01": clean, "memberA--plan--desktop--01": { verdict: "clean", by: "outsider" } });
  // when
  const applied = applyReview(sheetFindings(), review, produced);
  // then
  assert.deepEqual(applied.sheets.reviewers, [{ by: "reviewer", sheets: 2 }, { by: "maintainer", sheets: 1 }],
    "only verdicts inside the scope are attributed, most frequent first");
});

import { reviewBatches, sheetSection } from "../acceptance/report/html.mjs";

test("given sheets in and outside the scope, when the report section is rendered, then it states the basis, counts both and lists the outside sheets", () => {
  // given
  const { sheets } = applyReview(sheetFindings(), scoped({ "admin--overview--desktop--01": clean, "admin--usage--desktop--01": clean, "admin--gone": clean },
    { basis: "Changelog v0.4.0-rc.2..v0.4.0-rc.3", sheets: ["admin--overview--*", "admin--usage--desktop--01", "admin--audit--*"] }), produced);
  // when
  const html = sheetSection(sheets);
  // then
  assert.match(html, /Review scope: Changelog v0\.4\.0-rc\.2\.\.v0\.4\.0-rc\.3\./);
  assert.match(html, /2 of 3 contact sheets in the review scope carry a verdict; 1 of 4 is outside the review scope\./);
  assert.match(html, /Without a verdict:<\/p><ul><li><code>admin--overview--portrait--01<\/code>/, "every sheet in scope without a verdict is listed");
  assert.match(html, /<summary>Outside the review scope<\/summary><ul><li><code>memberA--plan--desktop--01<\/code>/);
  assert.match(html, /did not produce:<\/p><ul><li><code>admin--gone<\/code>/);
  assert.match(html, /Scope entries that match no sheet this run produced:<\/p><ul><li><code>admin--audit--\*<\/code>/);
  assert.match(html, /Verdicts by reviewer \(2\)\./);
});

test("given sheets without a scope, when the report section is rendered, then it counts every sheet and names those without a verdict", () => {
  // given
  const { sheets } = applyReview([], { assessments: {}, manual: [], sheets: { "admin--overview": clean, "admin--gone": clean } }, { names: ["admin--overview", "admin--usage", "admin--audit"] });
  // when
  const html = sheetSection(sheets);
  // then
  assert.match(html, /1 of 3 contact sheets carry a verdict\./);
  assert.match(html, /Without a verdict:<\/p><ul><li><code>admin--audit<\/code><\/li><li><code>admin--usage<\/code>/);
  assert.doesNotMatch(html, /review scope/i);
});

test("given ten sheets in the scope still needing a verdict, when the reading is scheduled, then each batch holds at most eight and every sheet appears once", () => {
  // given
  const pending = Array.from({ length: 10 }, (_, index) => `admin--overview--${index}`);
  // when
  const queue = reviewBatches({ unreviewed: pending });
  // then
  assert.equal(queue.batchSize, 8);
  assert.deepEqual(queue.batches.map((batch) => batch.length), [8, 2]);
  assert.deepEqual(queue.batches.flat(), pending);
  assert.deepEqual(reviewBatches(null).batches, [], "a run without sheets schedules nothing");
});

import { assertPrivacySafe, forbiddenTerms, releaseSummary } from "../acceptance/report/release-summary.mjs";

const forbidden = { usernames: ["jane.doe"], hosts: ["club.example.org"], names: ["Jane Doe"] };
const reviewed = {
  status: "final", unassessed: [], stale: [],
  findings: [{ key: "axe:heading-order", severity: "hint", kind: "accessibility", title: "axe heading-order (moderate)",
    review: { assessment: "known-issue", reason: "The series form skips a heading level.", followUp: "Planned in 0.2.0.", issue: 1243 } }]
};

test("given a final review, when summarised, then version, run, cells and each finding with its issue are listed", () => {
  // when
  const summary = releaseSummary({ version: "1.2.3", runId: "20300311T090000Z", harnessCommit: "abc1234", cells: { passed: 188, failed: 0, skipped: 144 }, reviewed, forbidden });
  // then
  assert.match(summary, /1\.2\.3/);
  assert.match(summary, /188 passed, 0 failed, 144 skipped/);
  assert.match(summary, /`axe:heading-order`.*known issue.*#1243/);
  assert.doesNotMatch(summary, /draft/i);
});

test("given a draft review, when summarised, then the summary says it is not final and names the open keys", () => {
  // when
  const summary = releaseSummary({ version: "1.2.3", runId: "r", harnessCommit: "c", cells: { passed: 1, failed: 0, skipped: 0 }, reviewed: { ...reviewed, status: "draft", unassessed: ["axe:color-contrast"] }, forbidden });
  // then
  assert.match(summary, /Draft/);
  assert.match(summary, /axe:color-contrast/);
});

test("given contact sheets without a verdict, when summarised, then the summary is a draft that counts and names them", () => {
  // given
  const sheets = { total: 3, reviewed: ["admin--overview"], unreviewed: ["admin--audit", "admin--usage"], stale: [], unavailable: null };
  // when
  const summary = releaseSummary({ version: "1.2.3", runId: "r", harnessCommit: "c", cells: { passed: 1, failed: 0, skipped: 0 },
    reviewed: { ...reviewed, status: "draft", sheets }, forbidden });
  // then
  assert.match(summary, /Draft/);
  assert.match(summary, /2 of 3 contact sheet\(s\) without a verdict/, "the summary counts the sheets nobody judged");
  assert.match(summary, /`admin--audit`, `admin--usage`/);
});

test("given every contact sheet judged, when summarised, then the summary says so", () => {
  // when
  const summary = releaseSummary({ version: "1.2.3", runId: "r", harnessCommit: "c", cells: { passed: 1, failed: 0, skipped: 0 },
    reviewed: { ...reviewed, sheets: { total: 2, reviewed: ["a", "b"], unreviewed: [], stale: [], unavailable: null } }, forbidden });
  // then
  assert.match(summary, /Every finding is assessed and all 2 contact sheets carry a verdict\./);
  assert.match(summary, /- Review scope: none, every contact sheet needs a verdict\n/);
});

const summarised = (review, terms = forbidden) => {
  const applied = applyReview(sheetFindings(), review, produced);
  return releaseSummary({ version: "1.2.3", runId: "r", harnessCommit: "c", cells: { passed: 1, failed: 0, skipped: 0 },
    reviewed: { ...applied, findings: reviewed.findings }, forbidden: terms });
};

test("given every sheet in the scope judged, when summarised, then the summary states the basis, both counts and who gave the verdicts", () => {
  // when
  const summary = summarised(scoped({ "admin--overview--desktop--01": { verdict: "clean", by: "maintainer" }, "admin--overview--portrait--01": clean,
    "admin--usage--desktop--01": clean, "memberA--plan--desktop--01": { verdict: "clean", by: "outsider" } }));
  // then
  assert.match(summary, /Every finding is assessed and all 3 contact sheets in the review scope carry a verdict\./);
  assert.match(summary, /- Review scope: Changelog v0\.4\.0-rc\.2\.\.v0\.4\.0-rc\.3\n/);
  assert.match(summary, /- Contact sheets: 3 in the review scope with a verdict, 1 outside the scope not counted as read\n/,
    "the summary separates the reviewed sheets from those outside the scope");
  assert.match(summary, /- Verdicts by: reviewer \(2\), maintainer \(1\)\n/, "the summary says who read the sheets");
  assert.doesNotMatch(summary, /outsider/, "a verdict outside the scope is not attributed");
});

test("given a sheet in the scope without a verdict, when summarised, then the summary is a draft that names it as part of the scope", () => {
  // when
  const summary = summarised(scoped({ "admin--overview--desktop--01": clean, "admin--usage--desktop--01": clean }));
  // then
  assert.match(summary, /Draft: 1 of 3 contact sheet\(s\) in the review scope without a verdict \(`admin--overview--portrait--01`\)\./);
});

test("given a scope entry that matches no sheet, when summarised, then the summary names it", () => {
  // when
  const summary = summarised(scoped({ "admin--usage--desktop--01": clean }, { basis: "Changelog", sheets: ["admin--usage--desktop--01", "admin--audit--*"] }));
  // then
  assert.match(summary, /- Scope entries that match no sheet: `admin--audit--\*`\n/);
});

test("given a scope basis or a reviewer that names a person from the roster, when summarised, then the summary is refused", () => {
  // given
  const terms = { ...forbidden, nameParts: ["Richard"] };
  const verdicts = { "admin--overview--desktop--01": clean, "admin--overview--portrait--01": clean, "admin--usage--desktop--01": clean };
  // when / then
  assert.throws(() => summarised(scoped(verdicts, { basis: "Surfaces Jane Doe asked for", sheets: ["admin--overview--*", "admin--usage--desktop--01"] })), /person/);
  assert.throws(() => summarised(scoped({ ...verdicts, "admin--usage--desktop--01": { verdict: "clean", by: "Richard" } }), terms), /person/,
    "a reviewer's name is review text and checked like a reason");
  assert.throws(() => summarised(scoped(verdicts, { basis: "Changelog", sheets: ["admin--overview--*", "admin--usage--desktop--01", "Richard*"] }), terms), /person/,
    "a stale scope entry is review text and checked like a reason");
});

const inScopeVerdicts = { "admin--overview--desktop--01": clean, "admin--overview--portrait--01": clean, "admin--usage--desktop--01": clean };

test("given every sheet in the scope judged and one scope entry matching no sheet, when summarised, then the draft line names that entry", () => {
  // when
  const summary = summarised(scoped(inScopeVerdicts, { basis: "Changelog", sheets: ["admin--overview--*", "admin--usage--desktop--01", "admin--audit--*"] }));
  // then
  assert.match(summary, /\nDraft: 1 scope entry matches no sheet \(`admin--audit--\*`\)\.\n/);
});

test("given two scope entries matching no sheet, when summarised, then the draft line counts and names both", () => {
  // when
  const summary = summarised(scoped(inScopeVerdicts, { basis: "Changelog", sheets: ["admin--overview--*", "admin--usage--desktop--01", "admin--audit--*", "admin--gone"] }));
  // then
  assert.match(summary, /\nDraft: 2 scope entries match no sheet \(`admin--audit--\*`, `admin--gone`\)\.\n/);
});

test("given a scope and no contact sheets, when the report is applied and summarised, then only the unavailability is named and no scope entry is stale", () => {
  // given
  const unavailable = { names: [], unavailable: "ImageMagick not found on PATH" };
  // when
  const applied = applyReview(sheetFindings(), scoped(inScopeVerdicts), unavailable);
  const html = sheetSection(applied.sheets);
  const summary = releaseSummary({ version: "1.2.3", runId: "r", harnessCommit: "c", cells: { passed: 1, failed: 0, skipped: 0 },
    reviewed: { ...applied, findings: reviewed.findings }, forbidden });
  // then
  assert.equal(applied.status, "draft");
  assert.deepEqual(applied.sheets.scope.stale, [], "without sheets no entry can be judged stale");
  assert.match(html, /No contact sheets to review: ImageMagick not found on PATH\./);
  assert.doesNotMatch(html, /Scope entries/);
  assert.match(summary, /\nDraft: No contact sheets to review: ImageMagick not found on PATH\.\n/);
  assert.doesNotMatch(summary, /Scope entries/);
});

test("given a run whose only open point is a stale scope entry, when the report renders, then its head and summary name the reason", () => {
  // given
  const root = mkdtempSync(join(tmpdir(), "courtside-scope-report-"));
  writeFileSync(join(root, "review.json"), JSON.stringify({ assessments: {}, manual: [], sheets: inScopeVerdicts,
    scope: { basis: "Changelog", sheets: ["admin--overview--*", "admin--usage--desktop--01", "admin--audit--*"] } }));
  try {
    // when
    const result = renderReport(root, valid(), { harnessCommit: "a".repeat(40), sheets: produced });
    // then
    assert.equal(result.status, "draft");
    assert.ok(readFileSync(join(root, "report/index.html"), "utf8").includes('<p class="lede">Draft: 1 scope entry matches no sheet (`admin--audit--*`).</p>'),
      "the report head names why it is a draft");
    assert.match(readFileSync(join(root, "release-summary.md"), "utf8"), /\nDraft: 1 scope entry matches no sheet \(`admin--audit--\*`\)\.\n/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("given a run without screenshots, when the report renders, then it stays a draft and its head and summary say why", () => {
  // given
  const root = mkdtempSync(join(tmpdir(), "courtside-no-shots-"));
  try {
    const sheets = contactSheets(root);
    // when
    const result = renderReport(root, valid(), { harnessCommit: "a".repeat(40), sheets });
    // then
    assert.equal(sheets.skipped, "no screenshots", "the runner's output keeps naming the skip");
    assert.equal(result.status, "draft", "a run that captured nothing has not been reviewed");
    assert.ok(readFileSync(join(root, "report/index.html"), "utf8").includes('<p class="lede">Draft: No contact sheets to review: the run produced no screenshots.</p>'));
    assert.match(readFileSync(join(root, "release-summary.md"), "utf8"), /\nDraft: No contact sheets to review: the run produced no screenshots\.\n/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("given a verdict for a sheet the run did not produce that names an unknown finding, when applied, then it is listed stale instead of stopping the report", () => {
  // given
  const review = { assessments: assessed, manual: [], sheets: { ...inScopeVerdicts, "memberA--plan--desktop--01": clean,
    "admin--gone--desktop--01": { verdict: ["axe:from-an-earlier-run"], by: "reviewer" } } };
  // when
  const applied = applyReview(sheetFindings(), review, produced);
  // then
  assert.deepEqual(applied.sheets.stale, ["admin--gone--desktop--01"]);
  assert.equal(applied.status, "final", "a stale verdict does not keep the report a draft");
  assert.throws(() => applyReview(sheetFindings(), { ...review, sheets: { "admin--gone--desktop--01": { verdict: "fine", by: "reviewer" } } }, produced), /verdict/,
    "a stale verdict still has to be well formed");
  assert.throws(() => applyReview(sheetFindings(), { ...review, sheets: { "admin--usage--desktop--01": { verdict: ["axe:from-an-earlier-run"], by: "reviewer" } } }, produced),
    /axe:from-an-earlier-run/, "a produced sheet may name only findings this run holds");
});

test("given a reason that names a username, an address, a host, a person or an image, when summarised, then each is refused without echoing it", () => {
  // given
  const leaking = (reason) => ({ ...reviewed, findings: [{ ...reviewed.findings[0], review: { ...reviewed.findings[0].review, reason } }] });
  const summarise = (reason) => releaseSummary({ version: "1", runId: "r", harnessCommit: "c", cells: { passed: 1, failed: 0, skipped: 0 }, reviewed: leaking(reason), forbidden });
  // when / then
  for (const [reason, kind] of [["seen for jane.doe", /username/], ["mail to someone@example.org", /email/], ["on club.example.org", /host/], ["Jane Doe saw it", /name/], ["![shot](a.png)", /image/]]) {
    assert.throws(() => summarise(reason), (error) => kind.test(error.message) && !error.message.includes(reason));
  }
});

test("given an unread and a read log file, when the server logs are summarised, then the unread file is named and the count is limited to the files read", () => {
  // given
  const logs = [{ steps: [{ name: "book" }] }, { steps: [] }];
  const sources = [{ name: "app", state: "unread", lines: 757, inWindow: 0 }, { name: "proxy", state: "read", lines: 3, inWindow: 1 }, { name: "gone", state: "missing", lines: 0, inWindow: 0 }];
  // when
  const summary = serverLogSummary(logs, sources);
  // then
  assert.equal(summary.counted, "2 WARN or ERROR lines in the files read, 1 not attributed to a step.");
  assert.deepEqual(summary.files, ["app: 757 lines without the timestamp docker logs --timestamps writes, not read", "proxy: 3 lines, 1 in the run window", "gone: file missing, not read"]);
  assert.deepEqual(summary.unread, ["app", "gone"], "the report lists every file it could not read");
});

test("given every log file read, when the server logs are summarised, then the count stands for the whole run", () => {
  // when
  const summary = serverLogSummary([], [{ name: "app", state: "read", lines: 759, inWindow: 640 }]);
  // then
  assert.equal(summary.counted, "0 WARN or ERROR lines, 0 not attributed to a step.");
  assert.deepEqual(summary.unread, []);
  assert.equal(serverLogSummary([], []).counted, "No log files were configured.", "without files nothing is counted");
});

test("given a configuration and a roster, when the forbidden terms are built, then every disposable, every roster name and the bare host are in them", () => {
  // given
  const config = { baseUrl: "https://club.example.org:8443", personas: { admin: "jane.doe", disposable: "john.major" }, disposables: ["john.major", "mary.roe"] };
  const discovery = { roster: [{ username: "richard.doe", firstName: "Richard", lastName: "Doe" }, { username: null, firstName: "Mary", lastName: "Major" }] };
  // when
  const terms = forbiddenTerms(config, discovery);
  // then
  assert.ok(terms.usernames.includes("mary.roe"), "the second disposable is forbidden");
  assert.ok(terms.usernames.includes("richard.doe"), "a roster username is forbidden");
  assert.deepEqual(terms.hosts, ["club.example.org"], "the host without its port");
  assert.deepEqual(terms.names, ["Richard Doe", "Doe, Richard", "Mary Major", "Major, Mary"], "full names in both orders are forbidden");
  assert.deepEqual(terms.nameParts, ["Richard", "Doe", "Mary", "Major"], "each name part is forbidden as written");
});

test("given a roster surname that the summary template uses, when summarised, then only the written review text is checked for it", () => {
  // given
  const terms = { usernames: [], hosts: [], names: [], nameParts: ["Acceptance", "Admin"] };
  const summarise = (reason) => releaseSummary({ version: "1", runId: "r", harnessCommit: "c", cells: { passed: 1, failed: 0, skipped: 0 },
    reviewed: { ...reviewed, findings: [{ ...reviewed.findings[0], review: { ...reviewed.findings[0].review, reason } }] }, forbidden: terms });
  // when / then
  assert.match(summarise("A heading level is skipped."), /Acceptance of 1/, "the template's own heading is not a name");
  assert.throws(() => summarise("Seen by Admin only."), /person/, "a name in the review text is refused");
});

test("given roster entries named like ordinary words, when the summary uses those words, then it is not refused", () => {
  // given
  const terms = forbiddenTerms({ baseUrl: "https://club.example.org", personas: {}, disposables: [] }, { roster: [{ username: "test.admin", firstName: "Test", lastName: "Admin" }] });
  // when / then
  assert.doesNotThrow(() => assertPrivacySafe("The admin signs in again before saving.", terms));
  assert.throws(() => assertPrivacySafe("Reported by Test Admin.", terms), /person/);
  assert.throws(() => assertPrivacySafe("Seen by Admin only.", terms), /person/, "a capitalised name part alone is refused");
});

import { coverageOf, renderReport, residueSentence, serverLogSummary } from "../acceptance/report/html.mjs";

test("given repeated observer warnings in different phases, when collected, then one stable finding retains each observation", () => {
  // given
  const message = "pageerror: ResizeObserver loop completed with undelivered notifications.";
  const consoleEvents = [
    { kind: "pageerror", message, observedAt: "2030-03-11T09:00:00.000Z", phase: "journey", stack: null, location: null },
    { kind: "pageerror", message, observedAt: "2030-03-11T09:00:01.000Z", phase: "axe", stack: "observer@/assets/app.js:10:20", location: null }
  ];

  // when
  const findings = collectFindings({ metrics: [row({ console: [message, message], consoleEvents })], failures: [] });

  // then
  assert.equal(findings.length, 1, "phase metadata does not split the historical finding key");
  assert.equal(findings[0].key, "console:3971f57666f3");
  assert.deepEqual(findings[0].where.map((where) => where.consoleEvent), consoleEvents);
  assert.equal(findings[0].severity, "minor", "capture-phase warnings still require an assessment");
});

test("given a stylesheet refusal, when collected, then only WebKit's own screenshot style is expected", () => {
  // given
  const refusal = "Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive of the Content Security Policy.";

  // when
  const keys = (engine) => collectFindings({ metrics: [row({ engine, console: [refusal] })], failures: [] }).map((finding) => finding.key);

  // then
  assert.deepEqual(keys("webkit"), [], "Playwright's WebKit screenshotter inserts a style the policy refuses");
  assert.equal(keys("chromium").length, 1, "the same refusal in another engine is a stylesheet of the page");
  assert.equal(keys(undefined).length, 1, "a row that does not name its engine cannot be waved through");
  const unauthenticated = (engine) => collectFindings({ metrics: [row({ engine, console: ["Failed to load resource: the server responded with a status of 401 ()"] })], failures: [] });
  assert.deepEqual([unauthenticated("chromium"), unauthenticated(undefined)], [[], []], "a 401 stays expected in every engine");
});

const REAUTH = "urn:courtside:error:recent-authentication-required";
const refusedMessage = "Failed to load resource: the server responded with a status of 403 ()";
const unreachable = "Failed to load resource: net::ERR_FAILED";
const observed = (message, path, extra = {}) => ({ kind: "console", message, observedAt: "2030-03-11T09:00:00.000Z", phase: "journey", stack: null,
  location: path ? { url: path, lineNumber: 0, columnNumber: 0 } : null, offline: false, ...extra });

test("given 403 responses, when collected, then only the one that asks for the password again is expected", () => {
  // given
  const problems = [{ url: "https://club.example.org/api/treasury/refunds", status: 403, type: REAUTH },
    { url: "https://club.example.org/api/admin/roster", status: 403, type: "urn:courtside:error:forbidden" }];
  const keys = (paths, rows = problems) => collectFindings({ metrics: [row({ console: paths.map(() => refusedMessage),
    consoleEvents: paths.map((path) => observed(refusedMessage, path)), problemResponses: rows })], failures: [] }).flatMap((finding) => finding.where.map(() => finding.key));

  // then
  assert.deepEqual(keys(["/api/treasury/refunds"]), [], "a request for recent authentication is the password prompt");
  assert.equal(keys(["/api/admin/roster"]).length, 1, "a 403 with another problem type stays a finding");
  assert.equal(keys(["/api/treasury/refunds", "/api/treasury/refunds"]).length, 1, "one re-authentication answer explains one console message");
  assert.equal(keys(["/api/treasury/refunds"], []).length, 1, "a 403 whose answer was not read stays a finding");
  assert.equal(keys([null]).length, 1, "a 403 without a source cannot be matched");
  assert.equal(collectFindings({ metrics: [row({ console: [refusedMessage], problemResponses: problems })], failures: [] }).length, 1, "a row without observations fails closed");
});

test("given a refusal the capture declared, when collected, then its console message is expected only with a read answer of that status", () => {
  // given
  const refused = "Failed to load resource: the server responded with a status of 400 ()";
  const answer = { url: "/api/admin/import/sources/a/previews", status: 400, type: "urn:courtside:error:import-snapshot-unreadable" };

  // when
  const keys = (declared, answers = [answer], sources = [answer.url], events = true) => collectFindings({ metrics: [row({ expectedStatuses: declared,
    console: sources.map(() => refused), consoleEvents: events ? sources.map((path) => observed(refused, path)) : undefined, problemResponses: answers })], failures: [] })
    .flatMap((finding) => finding.where.map(() => finding.key));

  // then
  assert.deepEqual(keys([400]), [], "the journey provoked and declared this refusal");
  assert.equal(keys([]).length, 1, "an undeclared 400 stays a finding");
  assert.equal(keys(undefined).length, 1, "a row that declares nothing fails closed");
  assert.equal(keys([400], []).length, 1, "a declared status without a read answer stays a finding");
  assert.equal(keys([400], [{ ...answer, status: 422 }]).length, 1, "an answer of another status does not explain it");
  assert.equal(keys([400], [answer], ["/api/admin/roster"]).length, 1, "an answer for another path does not explain it");
  assert.equal(keys([400], [answer], [answer.url], false).length, 1, "a message without an observation fails closed");
  assert.equal(keys([400], [answer], [answer.url, answer.url]).length, 1, "one answer explains one message");
});

test("given failed requests, when collected, then only those while the journey took the network away are expected", () => {
  // when
  const keys = (extra) => collectFindings({ metrics: [row({ console: [unreachable], consoleEvents: [observed(unreachable, "/api/session", extra)] })], failures: [] }).map((finding) => finding.key);

  // then
  assert.deepEqual(keys({ offline: true }), [], "the offline journey cut the network on purpose");
  assert.equal(keys({}).length, 1, "a failed request to the instance while online stays a finding");
  assert.equal(keys({ offline: undefined }).length, 1, "an observation that does not say it was offline fails closed");
});

test("given browser context with unsafe markup, when the report is rendered, then reviewers see escaped phase and source evidence", () => {
  // given
  const root = mkdtempSync(join(tmpdir(), "courtside-console-report-"));
  const message = "pageerror: ResizeObserver loop completed with undelivered notifications.";
  const stack = "observer@/assets/app.js:10:20 <img src=x onerror=alert(1)>";
  const metric = row({ console: [message], consoleEvents: [
    { kind: "pageerror", message, observedAt: "2030-03-11T09:00:01.000Z", phase: "axe", stack,
      location: { url: "/assets/app.js", lineNumber: 0, columnNumber: 0 } }
  ], documentOverflow: false, overflow: [], occluded: [], i18nKeys: [], germanOnEn: [], truncated: [], smallTargets: [] });
  writeFileSync(join(root, "metrics.jsonl"), `${JSON.stringify(metric)}\n`);

  // when
  try {
    const result = renderReport(root, valid(), { harnessCommit: "a".repeat(40) });
    const html = readFileSync(join(root, "report/index.html"), "utf8");

    // then
    assert.ok(html.includes("2030-03-11T09:00:01.000Z"), "the observation time reaches the rendered report");
    assert.ok(html.includes("axe"), "the observed phase reaches the rendered report");
    assert.ok(html.includes("/assets/app.js:0:0"), "zero-based source positions remain available");
    assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"), "stack text is escaped");
    assert.ok(!html.includes("<img src=x onerror=alert(1)>"), "browser text cannot inject report markup");
    assert.deepEqual(result.unassessed, ["console:3971f57666f3"], "phase alone never dismisses an observer warning");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("given Playwright results with passed, skipped and failed cells, when coverage is read, then setup and discovery are left out and each cell keeps its status", () => {
  // given
  const results = { suites: [{ file: "journeys/20-member.spec.ts", specs: [{ title: "t", tests: [
    { projectName: "pixel-7", status: "expected", results: [{ status: "passed" }] },
    { projectName: "ipad", status: "skipped", results: [{ status: "skipped" }], annotations: [{ type: "skip", description: "member journeys run on phones" }] },
    { projectName: "narrow", status: "unexpected", results: [{ status: "failed", errors: [{ message: "Error: product: x" }] }] }
  ] }] }, { file: "journeys/00-setup.spec.ts", specs: [{ title: "s", tests: [{ projectName: "setup-chromium", status: "expected", results: [{ status: "passed" }] }] }] }] };
  // when
  const { rows, cells } = coverageOf(results);
  // then
  assert.deepEqual(cells, { passed: 1, failed: 1, skipped: 1 });
  assert.deepEqual(rows.map((row) => row.flow), ["t"]);
  assert.equal(rows[0].cells.ipad.reason, "member journeys run on phones");
});

test("given the same WebKit page error from two instances, when collected, then the key and title carry no host", () => {
  // given
  const message = (host) => [row({ console: [`pageerror: /${host}/api/bookings?date=2030-03-11 due to access control checks.`] })];
  // when
  const first = collectFindings({ metrics: message("club.example.org"), failures: [] });
  const second = collectFindings({ metrics: message("courts.example.org"), failures: [] });
  // then
  assert.equal(first[0].key, second[0].key);
  assert.equal(first[0].title, second[0].title, "the host is not part of the title");
});

import { parseArguments, secretsOf, waitForLoad } from "../acceptance/run.mjs";

test("when arguments are parsed, then a later phase needs an existing run and projects narrow the matrix", () => {
  // when / then
  assert.deepEqual(parseArguments([]), { phase: "all", run: null, projects: [] });
  assert.deepEqual(parseArguments(["--phase", "matrix", "--project", "ipad", "--project", "narrow"]), { phase: "matrix", run: null, projects: ["ipad", "narrow"] });
  assert.throws(() => parseArguments(["--phase", "report"]), /--run/);
  assert.throws(() => parseArguments(["--phase", "everything"]), /phase/);
  assert.throws(() => parseArguments(["--phase", "report", "--run", "b", "--previous", "a"]), /unknown argument --previous/, "no run inherits verdicts from another");
});

test("given a load that falls below the limit, when waited for, then it returns, and a load that never falls stops at the deadline", async () => {
  // given
  const loads = [7, 6, 4];
  // when / then
  await waitForLoad({ limit: 5.5, loadavg: () => [loads.shift() ?? 4], sleep: async () => {}, deadlineMs: 1_000, now: (() => { let t = 0; return () => (t += 1); })() });
  await assert.rejects(waitForLoad({ limit: 5.5, loadavg: () => [9], sleep: async () => {}, deadlineMs: 3, now: (() => { let t = 0; return () => (t += 1); })() }), /load stayed above 5.5/);
});

import { contactSheets, findFont } from "../acceptance/report/sheets.mjs";

test("given font directories, when a font for the sheet labels is looked up, then a TrueType file is found and a missing directory is skipped", () => {
  // given
  const root = mkdtempSync(join(tmpdir(), "acceptance-fonts-"));
  mkdirSync(join(root, "nested"));
  writeFileSync(join(root, "nested", "Sans.ttf"), "");
  writeFileSync(join(root, "readme.txt"), "");
  // when / then
  assert.equal(findFont([join(root, "missing"), root]), join(root, "nested", "Sans.ttf"));
  assert.equal(findFont([join(root, "missing")]), null);
  rmSync(root, { recursive: true, force: true });
});

import { resultsFileFor } from "../acceptance/run.mjs";

test("when the postflight runs alone, then it writes its own results file and the matrix keeps results.json", () => {
  // when / then
  assert.equal(resultsFileFor(["postflight"]), "postflight-results.json");
  assert.equal(resultsFileFor(["desktop-chrome", "ipad"]), "results.json");
});

import { disposableFor, DISPOSABLE_PROFILES, resetQuota } from "../acceptance/config/disposables.mjs";

test("given several disposable accounts, when parsed, then all are kept in order and the first stands for the role", () => {
  // given
  const raw = valid(); raw.personas.disposable = ["jane.spare", "john.spare", "mary.spare"];
  // when
  const config = parseConfig(raw, env);
  // then
  assert.deepEqual(config.disposables, ["jane.spare", "john.spare", "mary.spare"]);
  assert.equal(config.personas.disposable, "jane.spare");
  assert.deepEqual(parseConfig(valid(), env).disposables, ["jane.disposable"]);
});

test("given an empty disposable list or a disposable account that repeats another actor, when parsed, then personas.disposable is refused", () => {
  // given
  const empty = valid(); empty.personas.disposable = [];
  const repeated = valid(); repeated.personas.disposable = ["jane.spare", "jane.spare"];
  const shared = valid(); shared.personas.disposable = ["jane.spare", shared.personas.memberA];
  // when / then
  for (const raw of [empty, repeated, shared]) assert.equal(field(raw), "personas.disposable");
});

test("given three accounts, when the disposable profiles ask for theirs, then each gets its own and other profiles get the first", () => {
  // given
  const accounts = ["jane.spare", "john.spare", "mary.spare"];
  // when
  const assigned = DISPOSABLE_PROFILES.map((profile) => disposableFor(profile, accounts));
  // then
  assert.deepEqual(new Set(assigned).size, 3);
  assert.equal(disposableFor("pixel-7", accounts), "jane.spare");
  assert.equal(disposableFor(DISPOSABLE_PROFILES[2], ["jane.spare"]), "jane.spare");
});

test("given reset codes sent in the last hour, when the quota is asked, then a run starts only if its codes fit and otherwise names when they will", () => {
  // given
  const now = Date.parse("2030-03-11T10:00:00Z");
  const sent = ["2030-03-11T09:10:00Z", "2030-03-11T09:20:00Z", "2030-03-11T09:30:00Z", "2030-03-11T08:30:00Z"].map(Date.parse);
  // when
  const fits = resetQuota({ sentAt: sent, now, perHour: 5, needed: 2 });
  const tight = resetQuota({ sentAt: sent, now, perHour: 5, needed: 4 });
  // then
  assert.deepEqual(fits, { ok: true, sentInLastHour: 3, freeAt: null });
  assert.deepEqual(tight, { ok: false, sentInLastHour: 3, freeAt: "2030-03-11T10:20:00.000Z" });
});

test("given no reset limit or a configured one, when parsed, then the instance default of five applies or the configured one, and a non-positive one is refused", () => {
  // when / then
  assert.equal(parseConfig(valid(), env).resetCodesPerHour, 5);
  assert.equal(parseConfig({ ...valid(), resetCodesPerHour: 8 }, env).resetCodesPerHour, 8);
  assert.equal(field({ ...valid(), resetCodesPerHour: 0 }), "resetCodesPerHour");
});


const response = (method, url) => ({ url: () => url, request: () => ({ method: () => method }) });

test("given a request the client sends with a query, when a journey waits for its path, then the answer is recognised", () => {
  // given
  const cancel = answers("DELETE", "/api/bookings/42");
  // when / then
  assert.equal(cancel(response("DELETE", "https://club.example.org/api/bookings/42?")), true, "an empty query still names the booking");
  assert.equal(cancel(response("DELETE", "https://club.example.org/api/bookings/42?reason=RAIN")), true, "a reason in the query still names the booking");
  assert.equal(cancel(response("DELETE", "https://club.example.org/api/bookings/42")), true, "a request without query still names the booking");
});

test("given another path or method, when a journey waits for an answer, then it is not taken for the awaited one", () => {
  // given
  const cancel = answers("DELETE", "/api/bookings/42");
  // when / then
  assert.equal(cancel(response("GET", "https://club.example.org/api/bookings/42")), false, "a read is no cancellation");
  assert.equal(cancel(response("DELETE", "https://club.example.org/api/bookings/420")), false, "another booking is not this one");
  assert.equal(cancel(response("DELETE", "https://club.example.org/archive/api/bookings/42")), false, "a path that only ends alike is not this one");
  assert.equal(answers("POST", /\/move$/)(response("POST", "https://club.example.org/api/booking-series/7/move?scope=THIS")), true,
    "a pattern matches the path without the query");
});

test("given the acceptance journeys, when they wait for an answer, then they name it by method and path", () => {
  // given
  const directory = new URL("../acceptance/journeys/", import.meta.url);
  const waits = readdirSync(directory).filter((name) => name.endsWith(".ts"))
    .flatMap((name) => [...readFileSync(new URL(name, directory), "utf8").matchAll(/waitForResponse\(([^\n]*)/g)]
      .map((match) => `${name}: ${match[1]}`));
  // when
  const handWritten = waits.filter((wait) => !/: answers\(/.test(wait));
  // then
  assert.ok(waits.length >= 5, "the journeys wait for their answers");
  assert.deepEqual(handWritten, [], "a hand-written URL comparison breaks on the next query the client adds");
});

test("given an account in a category with booking hours, when the restricted persona is configured, then it is kept and an account another actor uses is refused", () => {
  // when / then
  assert.equal(parseConfig({ ...valid(), personas: { ...valid().personas, restricted: "jane.restricted" } }, env).personas.restricted, "jane.restricted");
  assert.equal(parseConfig(valid(), env).personas.restricted, undefined, "the booking-hours journey is optional");
  assert.equal(field({ ...valid(), personas: { ...valid().personas, restricted: "jane.membera" } }), "personas.restricted");
});

test("given welcomeAccounts, when parsed, then it is off unless the operator turns it on and anything but a boolean is refused", () => {
  // when / then
  assert.equal(parseConfig(valid(), env).welcomeAccounts, false, "a run creates no account unless asked to");
  assert.equal(parseConfig({ ...valid(), welcomeAccounts: true }, env).welcomeAccounts, true);
  assert.equal(field({ ...valid(), welcomeAccounts: "yes" }), "welcomeAccounts");
});

import { leavesBookingHours } from "../acceptance/lib/core.mjs";

test("given booking hours, when a lane slot is judged, then a slot that starts before or ends after them leaves them and one inside does not", () => {
  // given
  const hours = { earliestStart: "16:00:00", latestEnd: "21:00:00" };
  // when / then
  assert.equal(leavesBookingHours({ start: "08:00", end: "09:00" }, hours), true, "a morning slot starts before the window");
  assert.equal(leavesBookingHours({ start: "20:00", end: "21:00" }, hours), false, "a slot that ends with the window lies inside it");
  assert.equal(leavesBookingHours({ start: "16:00", end: "17:00" }, hours), false, "a slot that starts with the window lies inside it");
  assert.equal(leavesBookingHours({ start: "20:30", end: "21:30" }, hours), true, "a slot that runs past the window leaves it");
});

import { laneLimitConflicts, limitRefusals } from "../acceptance/lib/core.mjs";

test("given the personas' eligibility, when the lanes are checked, then a weekly limit or a minimum longer than a lane is named and absent limits pass", () => {
  // given
  const eligibility = {
    memberA: { violations: [] },
    memberB: { violations: [], maxWeeklyBookedHours: 40 },
    memberC: { violations: [], minBookingMinutes: 90 },
    trainer: { violations: [], minBookingMinutes: 60, maxBookingMinutes: 120 }
  };
  // when
  const conflicts = laneLimitConflicts(eligibility, 60);
  // then
  assert.deepEqual(conflicts, ["memberB: at most 40 h a week", "memberC: at least 90 minutes per booking"],
    "a weekly limit can stop a later lane and a minimum longer than a lane stops every one; a minimum a lane meets passes");
});

test("given a weekly limit and a minimum, when the journey plans its refused requests, then one is short of the minimum and one passes the week", () => {
  // when
  const refusals = limitRefusals({ maxWeeklyBookedHours: 1, minBookingMinutes: 60 }, 30);
  // then
  assert.deepEqual(refusals, { shortMinutes: 30, longMinutes: 90 }, "30 minutes miss a 60-minute minimum and 90 pass a one-hour week");
  assert.equal(limitRefusals({ maxWeeklyBookedHours: 1, minBookingMinutes: 30 }, 30), null,
    "a minimum of one grid cell leaves no shorter period on the grid, so the journey cannot ask for one");
  assert.equal(limitRefusals({ minBookingMinutes: 60 }, 30), null, "without a weekly limit the journey has nothing to pass");
});

test("given an erasure target, when parsed, then host and container are kept, and a host that could pass for an option or carries a shell character is refused", () => {
  // when / then
  assert.deepEqual(parseConfig({ ...valid(), erasure: { ssh: "ops-host", container: "club-db-1" } }, env).erasure, { ssh: "ops-host", container: "club-db-1" });
  assert.equal(parseConfig(valid(), env).erasure, undefined, "without a target nothing is erased");
  assert.equal(field({ ...valid(), erasure: { ssh: "-oProxyCommand=x", container: "club-db-1" } }), "erasure.ssh");
  assert.equal(field({ ...valid(), erasure: { ssh: "ops-host", container: "db;rm" } }), "erasure.container");
  assert.equal(field({ ...valid(), erasure: { ssh: "ops-host", container: "club-db-1", user: "root" } }), "erasure.user");
});

import { attendanceErasureSql, deactivationLeftover, pendingOf, pendingPublicationsSql, personaResidueSql, residueOf, erasureCommand, erasedCount, noShowLimitOf, NO_SHOW_SEED_NOTE, seededBookingId, startedBookingSql, violationCodes, waitlistErasureSql, welcomeErasureSql } from "../acceptance/lib/core.mjs";

test("given the persons a run recorded, when the erasure is written, then it names exactly them and erases only a deactivated welcome account nothing depends on", () => {
  // given
  const ids = ["3f2b1c4d-0000-4000-8000-000000000001", "3f2b1c4d-0000-4000-8000-000000000002"];
  // when
  const sql = welcomeErasureSql(ids);
  // then
  for (const id of ids) assert.ok(sql.includes(`'${id}'`), `the erasure names ${id}`);
  assert.match(sql, /^BEGIN;[\s\S]*COMMIT;\s*$/, "the erasure is one transaction");
  for (const guard of ["NOT ua.enabled", "ua.username LIKE 'acceptance-welcome-%'", "p.email LIKE 'acceptance-welcome-%'", "booking b WHERE b.booked_by", "member m WHERE", "booking_participant", "waitlist_participant", "import_external_reference"]) {
    assert.ok(sql.includes(guard), `the erasure keeps the guard ${guard}`);
  }
  assert.match(sql, /LEFT JOIN user_account ua ON ua\.person_id = p\.id/, "a person whose account was never created is erased too");
  assert.match(sql, /ua\.id IS NULL OR/, "a missing account passes the account guards");
  assert.equal(welcomeErasureSql([]), null, "a run that created no account erases nothing");
  assert.throws(() => welcomeErasureSql(["1'; DROP TABLE person; --"]), /not a person id/);
});

test("given the member personas, when the waitlist erasure is written, then it removes only their closed entries in one transaction", () => {
  // given
  const usernames = ["acceptance.member-a", "acceptance.member-b"];
  // when
  const sql = waitlistErasureSql(usernames);
  // then
  assert.match(sql, /^BEGIN;[\s\S]*COMMIT;\s*$/, "the erasure is one transaction");
  assert.ok(sql.includes("ua.username IN ('acceptance.member-a', 'acceptance.member-b')"), "the erasure names exactly the personas");
  assert.ok(sql.includes("w.state NOT IN ('WAITING', 'OFFERED')"), "an open entry stays, so a queue is never cut");
  assert.match(sql, /DELETE FROM waitlist_entry WHERE id IN \(SELECT id FROM erased\)/);
  assert.equal(erasedCount("erased 7\n"), 7, "the count line has the shape the postflight reads");
  assert.throws(() => waitlistErasureSql(["x'); DELETE FROM booking; --"]), /not a username/);
  assert.equal(waitlistErasureSql([]), null, "no persona, no statement");
});

test("given the disposable member, when a started booking is seeded, then it is one confirmed night-time booking of theirs marked as the seed", () => {
  // when
  const sql = startedBookingSql("acceptance.disposable-1", 42);
  // then
  assert.match(sql, /^BEGIN;[\s\S]*COMMIT;\s*$/, "the seed is one transaction");
  assert.ok(sql.includes("ua.username IN ('acceptance.disposable-1')"), "the seed belongs to exactly the persona");
  assert.ok(sql.includes("time '02:00' + interval '42 minutes'"), "the seed lies at night, two days back");
  assert.ok(sql.includes(`'${NO_SHOW_SEED_NOTE}'`), "the seed carries the note the erasure removes it by");
  assert.equal(seededBookingId("seeded 3f2b1c4d-0000-4000-8000-000000000001\n"), "3f2b1c4d-0000-4000-8000-000000000001", "the id line has the shape the journey reads");
  assert.equal(seededBookingId("ERROR"), null);
  assert.throws(() => startedBookingSql("x'); DELETE FROM booking; --", 0), /not a username/);
  assert.throws(() => startedBookingSql("acceptance.disposable-1", 171), /not a minute offset/);
});

test("given the personas, when the attendance erasure is written, then it removes their recorded attendance and only the bookings the run seeded", () => {
  // when
  const sql = attendanceErasureSql(["acceptance.member-a", "acceptance.disposable-1"]);
  // then
  assert.match(sql, /^BEGIN;[\s\S]*COMMIT;\s*$/, "the erasure is one transaction");
  assert.ok(sql.includes("ua.username IN ('acceptance.member-a', 'acceptance.disposable-1')"), "the erasure names exactly the personas");
  assert.match(sql, /DELETE FROM booking_attendance WHERE booking_id IN/);
  assert.match(sql, /DELETE FROM booking_release WHERE booking_id IN/);
  assert.ok(sql.includes(`DELETE FROM booking WHERE id IN (SELECT id FROM held) AND note = '${NO_SHOW_SEED_NOTE}'`), "a persona's own booking stays");
  assert.equal(erasedCount(sql.includes("SELECT 'erased ' || count(*) FROM erased") ? "erased 1" : ""), 1, "the count line has the shape the postflight reads");
  assert.equal(attendanceErasureSql([]), null, "no persona, no statement");
  assert.throws(() => attendanceErasureSql(["x'); DELETE FROM booking; --"]), /not a username/);
});

test("given the personas and the run start, when the residue erasure is written, then it removes what the run left them and reports what is left after the commit", () => {
  // when
  const sql = personaResidueSql(["acceptance.member-a", "acceptance.trainer"], "2026-10-23T05:04:21.541Z");
  // then
  assert.match(sql, /^BEGIN;[\s\S]*COMMIT;\n[^\n]*'left '[^\n]*\n$/, "the erasure is one transaction and the leftover is read after it");
  assert.ok(sql.includes("username IN ('acceptance.member-a', 'acceptance.trainer')"), "the erasure names exactly the personas");
  assert.equal(sql.match(/timestamptz '2026-10-23T05:04:21.541Z'/g)?.length, 8, "every deletion and every leftover count is bounded by the run start");
  for (const table of ["notification", "message_record", "booking_attendance", "booking_release", "partner_invitation", "booking", "booking_series"]) {
    assert.match(sql, new RegExp(`DELETE FROM ${table} `), `the erasure removes the run's ${table} rows`);
  }
  assert.match(sql, /CREATE TEMP TABLE run_booking[^;]*status = 'CANCELLED'[^;]*;/, "a booking that still holds a court stays");
  assert.match(sql, /DELETE FROM booking_series s[^;]*NOT EXISTS \(SELECT 1 FROM booking b WHERE b\.series_id = s\.id\)[^;]*;/, "a series keeps any occurrence the run did not erase");
  assert.throws(() => personaResidueSql(["x'); DELETE FROM booking; --"], "2026-10-23T05:04:21.541Z"), /not a username/);
  assert.throws(() => personaResidueSql(["acceptance.member-a"], "yesterday'; --"), /not a run start/);
  assert.equal(personaResidueSql([], "2026-10-23T05:04:21.541Z"), null, "no persona, no statement");
});

test("given the output of the residue erasure, when it is read, then each erased count and the leftover come back as numbers", () => {
  // when
  const read = residueOf("BEGIN\nnotifications 336\nmessages 336\nbookings 107\nseries 10\nCOMMIT\nleft 0\n");
  // then
  assert.deepEqual(read, { notifications: 336, messages: 336, bookings: 107, series: 10, left: 0 });
  assert.equal(residueOf("ERROR:  relation \"notification\" does not exist\n").left, null, "a failed erasure reports no leftover rather than zero");
});

test("given the residue the postflight erased, when the cleanup is reported, then it names each count and what is left", () => {
  // when
  const sentence = residueSentence({ notifications: 336, messages: 336, bookings: 107, series: 10, left: 0 });
  // then
  assert.equal(sentence, "Removed from the personas: 336 notifications, 336 logged messages, 107 cancelled bookings and 10 series; left: 0.");
  assert.match(residueSentence({ notifications: null, messages: null, bookings: null, series: null, left: null }), /left: not read\.$/, "an unread leftover is not reported as none");
  assert.equal(residueSentence(undefined), "", "a run without the erasure reports nothing");
});

test("given the run start, when the pending publications are counted, then only events of this run that no listener completed count", () => {
  // when
  const sql = pendingPublicationsSql("2026-10-23T05:04:21.541Z");
  // then
  assert.ok(sql.includes("completion_date IS NULL"), "a completed publication is done");
  assert.ok(sql.includes("publication_date >= timestamptz '2026-10-23T05:04:21.541Z'"), "an older stuck publication does not hold this run");
  assert.throws(() => pendingPublicationsSql("now()"), /not a run start/);
  assert.equal(pendingOf("pending 3\n"), 3, "the count line has the shape the postflight polls");
  assert.equal(pendingOf("ERROR:  permission denied\n"), null, "a failed count is not read as none pending");
});

test("given a rule set, when its no-show limit is read, then only NO_SHOW_LIMIT answers", () => {
  // when / then
  assert.deepEqual(noShowLimitOf([{ ruleType: "ADVANCE_WINDOW", params: { maxDays: 7 } }, { ruleType: "NO_SHOW_LIMIT", params: { maxNoShows: 1, windowDays: 30 } }]),
    { maxNoShows: 1, windowDays: 30 });
  assert.equal(noShowLimitOf([{ ruleType: "ADVANCE_WINDOW", params: { maxDays: 7 } }]), null);
  assert.equal(noShowLimitOf(undefined), null);
  assert.deepEqual(violationCodes({ violations: [{ code: "booking.rule.startsInPast" }] }), ["booking.rule.startsInPast"]);
  assert.deepEqual(violationCodes({}), []);
});

test("given an erasure target, when the command is built, then ssh runs psql in the named container and the statement travels on standard input", () => {
  // when
  const [program, args] = erasureCommand({ ssh: "ops-host", container: "club-db-1" });
  // then
  assert.equal(program, "ssh");
  assert.deepEqual(args, ["-o", "BatchMode=yes", "--", "ops-host",
    `docker exec -i club-db-1 sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At'`],
    "the remote shell receives one quoted command, so the container's shell expands its own variables");
  assert.equal(erasedCount("erased 2\n"), 2);
  assert.equal(erasedCount("ERROR: relation"), null);
});

test("given the deactivation answers, when the postflight judges them, then only a refusal for an existing account is left over", () => {
  // given
  const answers = [
    { personId: "a", status: 200 },
    { personId: "b", status: 404, type: "urn:courtside:error:account-not-found" },
    { personId: "c", status: 404, type: "urn:courtside:error:person-not-found" },
    { personId: "d", status: 403, type: "urn:courtside:error:recent-authentication-required" }
  ];
  // when
  const leftover = deactivationLeftover(answers);
  // then
  assert.deepEqual(leftover.map((answer) => answer.personId), ["c", "d"],
    "a person the run recorded before its account existed has nothing to deactivate, anything else is a leftover");
});

import { personaIdentities, usagePeriod } from "../acceptance/lib/core.mjs";
import { adminLinks } from "../acceptance/lib/surfaces.mjs";
import { readFileSync as readSource } from "node:fs";

test("given the administration navigation, when its links are read, then every page link is walked and nothing else", () => {
  // given
  const source = readSource(new URL("../frontend/src/components/AdminNavigation.tsx", import.meta.url), "utf8");
  const declared = [...source.matchAll(/testId: "(admin-[a-z-]+-link)"/g)].map((match) => match[1]);
  // when
  const walked = adminLinks(["court-plan-link", ...declared, null, declared[0]]);
  // then
  assert.deepEqual(walked, [...new Set(declared)], "the walk follows the navigation the product declares, the court plan aside");
  assert.ok(walked.includes("admin-usage-link"), "a page added to the navigation is walked without editing the harness");
  assert.throws(() => adminLinks(["court-plan-link"]), /offers no page/);
});

test("given today and the lane days, when the usage period is drawn, then it reaches back past the seeded no-show and forward to the last lane day", () => {
  // when
  const period = usagePeriod("2026-10-16", ["2026-10-24", "2026-10-18", "2026-10-25"]);
  // then
  assert.deepEqual(period, { from: "2026-10-13", to: "2026-10-25" }, "the no-show is seeded two days back, the lanes end on their latest day");
  assert.deepEqual(usagePeriod("2026-03-02", ["2026-02-27"]), { from: "2026-02-27", to: "2026-03-02" }, "a window already past ends today");
  assert.throws(() => usagePeriod("2026-10-16", []), /no usage period/);
});

test("given the roster and persona addresses, when identities are drawn, then only the personas' full names and addresses are named", () => {
  // given
  const roster = [
    { username: "acceptance.member-a", firstName: "Jane", lastName: "Doe" },
    { username: "someone.else", firstName: "John", lastName: "Roe" },
    { username: null, firstName: "Mary", lastName: "Major" }
  ];
  // when
  const identities = personaIdentities(roster, ["acceptance.member-a"], ["jane@example.org", null, ""]);
  // then
  assert.deepEqual(identities, ["Jane Doe", "jane@example.org"], "a member outside the run and a missing address name nobody");
});

import { backupReadingProblems } from "../acceptance/lib/core.mjs";

test("given an instance without backup evidence, when the overview reads it, then only an unavailable backup is accepted", () => {
  // given
  const checkedAt = "2026-10-17T08:00:00.400Z";
  // when / then
  assert.deepEqual(backupReadingProblems({ state: "UNAVAILABLE", reason: "NOT_CONFIGURED" }, checkedAt), [],
    "an instance nobody configured a record for says so");
  assert.deepEqual(backupReadingProblems({ state: "UNAVAILABLE", reason: "NOT_RECORDED" }, checkedAt), [],
    "a configured file nobody wrote yet is not evidence either");
  assert.ok(backupReadingProblems({ state: "OK", reason: "NOT_CONFIGURED" }, checkedAt).length > 0,
    "missing evidence read as ok is refused");
  assert.ok(backupReadingProblems({ state: "FAILING", reason: "NOT_CONFIGURED" }, checkedAt).length > 0,
    "missing evidence is unavailable, not failing");
});

test("given an instance with backup evidence, when the overview reads it, then the age has to follow from the completion time", () => {
  // given
  const checkedAt = "2026-10-17T08:00:00.400Z";
  const completedAt = "2026-10-17T02:00:00Z";
  // when / then
  assert.deepEqual(backupReadingProblems({ state: "OK", completedAt, ageSeconds: 21_600 }, checkedAt), [],
    "six hours between completion and check is six hours of age");
  assert.ok(backupReadingProblems({ state: "OK", completedAt, ageSeconds: 3_600 }, checkedAt).length > 0,
    "an age that contradicts the completion time is refused");
  assert.ok(backupReadingProblems({ state: "OK", completedAt: "2026-10-17T09:00:00Z", ageSeconds: 0 }, checkedAt).length > 0,
    "a completion after the check is not plausible");
  assert.ok(backupReadingProblems({ state: "OK" }, checkedAt).length > 0,
    "an ok backup without completion time and age is refused");
  assert.deepEqual(backupReadingProblems({ state: "FAILING", reason: "UNREADABLE", location: "/run/evidence.json" }, checkedAt), [],
    "an unreadable record fails and names the file");
  assert.ok(backupReadingProblems({ state: "UNAVAILABLE", reason: "UNREADABLE" }, checkedAt).length > 0,
    "an unreadable record is a failure, not missing evidence");
});

import { differentPeriod, periodsOf, retentionRestorations } from "../acceptance/lib/core.mjs";

test("given a run that changed both retention periods twice, when restored, then each category gets the period its first entry recorded", () => {
  // given
  const entries = [
    { kind: "retention-policy", id: "BOOKINGS", before: 24 },
    { kind: "booking", id: "b-1" },
    { kind: "retention-policy", id: "FORMER_MEMBERS", before: null },
    { kind: "retention-policy", id: "BOOKINGS", before: 1 },
    { kind: "retention-policy", id: "FORMER_MEMBERS", before: 1 }
  ];
  // when
  const restorations = retentionRestorations(entries);
  // then
  assert.deepEqual(restorations, [
    { category: "BOOKINGS", before: 24, method: "PUT", path: "/api/admin/retention/policies/BOOKINGS", body: { retainMonths: 24 } },
    { category: "FORMER_MEMBERS", before: null, method: "DELETE", path: "/api/admin/retention/policies/FORMER_MEMBERS" }
  ], "a period the club never set is removed again, a set one is written back");
});

test("given a ledger entry for an unknown retention category, when restored, then the restoration refuses it by name", () => {
  // when / then
  assert.throws(() => retentionRestorations([{ kind: "retention-policy", id: "MESSAGES", before: 3 }]), /MESSAGES/);
});

test("given the policies the instance lists, when read as periods, then an unset category is null and the run picks a period that differs", () => {
  // when
  const periods = periodsOf([{ category: "BOOKINGS", retainMonths: 1 }, { category: "FORMER_MEMBERS", retainMonths: null }]);
  // then
  assert.deepEqual(periods, { BOOKINGS: 1, FORMER_MEMBERS: null });
  assert.notEqual(differentPeriod(periods.BOOKINGS), periods.BOOKINGS, "a set period is changed to another");
  assert.notEqual(differentPeriod(periods.FORMER_MEMBERS), periods.FORMER_MEMBERS, "an unset period becomes a set one");
});

test("given the retention journey, when its source is read, then it lets no run reach the instance and never presses the run button", () => {
  // given
  const source = readFileSync(new URL("../acceptance/journeys/57-retention.spec.ts", import.meta.url), "utf8");
  // then
  assert.match(source, /page\.route\("\*\*\/api\/admin\/retention\/previews\/\*\/run", async \(route\) => \{ runsAsked\+\+; await route\.abort\(\); \}\)/,
    "the journey aborts every run the page asks for");
  assert.doesNotMatch(source, /getByTestId\("retention-(run|acknowledge)"\)\.(click|check|tap)/, "the journey never confirms a run");
  assert.doesNotMatch(source, /previews\/\$\{preview\.previewId\}\/run/, "the journey never runs the preview it took");
});

import { comparablePeriods, holdsMembership, membershipPeriodProblems, periodRestorations, periodSnapshots } from "../acceptance/lib/core.mjs";

const period = (id, startedOn, endedOn, state, membershipTypeId = "type-a") => ({ id, membershipTypeId, startedOn, endedOn, state });

test("given a period the run moved and one it added, when restored, then the added one is removed first and the moved one written back whole", () => {
  // given
  const before = [period("p-1", "2020-01-01", null, "RUNNING")];
  const now = [period("p-1", "2026-10-18", null, "SCHEDULED"), period("p-2", "2026-10-19", "2026-11-01", "SCHEDULED")];
  // when
  const restorations = periodRestorations("person-1", before, now);
  // then
  assert.deepEqual(restorations, [
    { method: "DELETE", path: "/api/admin/roster/person-1/membership-periods/p-2" },
    { method: "PUT", path: "/api/admin/roster/person-1/membership-periods/p-1", body: { membershipTypeId: "type-a", startedOn: "2020-01-01", endedOn: null } }
  ], "a removal precedes the write so the restored period overlaps nothing");
});

test("given periods as they were, when restored, then nothing is written, and a period the run removed is added again", () => {
  // given
  const before = [period("p-1", "2020-01-01", "2021-01-01", "ENDED"), period("p-2", "2021-01-01", null, "RUNNING")];
  // when
  const unchanged = periodRestorations("person-1", before, [...before].reverse());
  const removed = periodRestorations("person-1", before, [before[1]]);
  // then
  assert.deepEqual(unchanged, [], "an unchanged period is not written");
  assert.deepEqual(removed, [{ method: "POST", path: "/api/admin/roster/person-1/membership-periods", body: { membershipTypeId: "type-a", startedOn: "2020-01-01", endedOn: "2021-01-01" } }]);
});

test("given two ledger entries for one person, when snapshots are read, then the first entry wins", () => {
  // given
  const entries = [
    { kind: "membership-period", id: "person-1", periods: [period("p-1", "2020-01-01", null, "RUNNING")] },
    { kind: "booking", id: "b-1" },
    { kind: "membership-period", id: "person-1", periods: [period("p-1", "2026-10-18", null, "SCHEDULED")] }
  ];
  // when
  const snapshots = periodSnapshots(entries);
  // then
  assert.deepEqual(snapshots, [{ personId: "person-1", periods: [period("p-1", "2020-01-01", null, "RUNNING")] }]);
  assert.deepEqual(comparablePeriods(snapshots[0].periods), [{ membershipTypeId: "type-a", startedOn: "2020-01-01", endedOn: null }],
    "the comparison ignores the state, which follows from the club's day");
});

test("given a period put back under a new id, when compared with the snapshot, then it counts as restored", () => {
  // given
  const before = [period("p-2", "2021-01-01", null, "RUNNING"), period("p-1", "2020-01-01", "2021-01-01", "ENDED")];
  const now = [period("p-1", "2020-01-01", "2021-01-01", "ENDED"), period("p-9", "2021-01-01", null, "RUNNING")];
  // then
  assert.deepEqual(comparablePeriods(now), comparablePeriods(before),
    "a period removed during the run comes back by POST with a new id, and only its content is compared");
});

test("given one period to shrink and its neighbour to grow into the room, when restored, then the shrinking write comes first", () => {
  // given
  const before = [period("p-1", "2020-01-01", "2024-01-01", "ENDED"), period("p-2", "2024-01-01", null, "RUNNING")];
  const now = [period("p-1", "2020-01-01", "2025-01-01", "ENDED"), period("p-2", "2025-01-01", null, "RUNNING")];
  // when
  const restorations = periodRestorations("person-1", before, now);
  // then
  assert.deepEqual(restorations.map((write) => write.path.split("/").pop()), ["p-1", "p-2"],
    "the period giving up days is written before the one taking them, so no write overlaps another");
  const reversed = periodRestorations("person-1", [...before].reverse(), [...now].reverse());
  assert.deepEqual(reversed.map((write) => write.path.split("/").pop()), ["p-1", "p-2"], "the order follows the change, not the listing");
});

test("given the walker's periods, when checked before a run, then a scheduled period, none running and one ending too early are named", () => {
  // when
  const fine = membershipPeriodProblems([period("p-1", "2020-01-01", "2021-01-01", "ENDED"), period("p-2", "2021-01-01", null, "RUNNING")], "2026-11-02");
  const interrupted = membershipPeriodProblems([period("p-1", "2026-10-18", null, "SCHEDULED")], "2026-11-02");
  const ending = membershipPeriodProblems([period("p-1", "2020-01-01", "2026-11-02", "RUNNING")], "2026-11-02");
  // then
  assert.deepEqual(fine, []);
  assert.equal(interrupted.length, 2, "a scheduled period and the missing running one are both named");
  assert.match(interrupted[0], /2026-10-18.*interrupted run/);
  assert.match(interrupted[0], /start on or before today/, "the message says how the walker is unblocked");
  assert.match(interrupted[1], /no membership period running today/);
  assert.deepEqual(ending, ["holds a running period that ends on 2026-11-02, not after 2026-11-02"], "the period has to hold on the booking day");
});

test("given a roster entry with and without the membership flag, when read, then the flag wins and an older instance falls back to the end date", () => {
  // then
  assert.equal(holdsMembership({ membershipTypeId: "type-a", membershipEndedOn: "2026-12-01", membershipCurrent: true }), true, "an end ahead still holds");
  assert.equal(holdsMembership({ membershipTypeId: "type-a", membershipEndedOn: null, membershipCurrent: false }), false, "a scheduled period holds nothing yet");
  assert.equal(holdsMembership({ membershipTypeId: "type-a", membershipEndedOn: null }), true);
  assert.equal(holdsMembership({ membershipTypeId: "type-a", membershipEndedOn: "2020-01-01" }), false);
  assert.equal(holdsMembership({ membershipTypeId: null }), false);
});

test("given the membership period journey, when its source is read, then it puts the periods back in a finally block", () => {
  // given
  const source = readFileSync(new URL("../acceptance/journeys/58-membership-periods.spec.ts", import.meta.url), "utf8");
  // then
  assert.match(source, /recordCreated\(\{ kind: "membership-period"/, "the periods are recorded before anything changes");
  assert.match(source, /finally \{[\s\S]*restoreMembershipPeriods\(admin\)/, "the periods are put back however the journey ends");
});

import { confirmationsOf, relationshipsBetween, removalPath } from "../acceptance/lib/core.mjs";

test("given a guardian relationship in the ledger, when it is removed, then the path names the person it was recorded on", () => {
  // when / then
  assert.equal(removalPath({ kind: "guardianship", id: "rel-1", personId: "person-1" }), "/api/admin/roster/person-1/guardianships/rel-1");
});

test("given relationships of a person, when the pair is looked for, then a running one in either direction counts and an ended or foreign one does not", () => {
  // given
  const relationship = (id, guardian, dependant, state = "RUNNING") => ({ id, guardian: { personId: guardian }, dependant: { personId: dependant }, state });
  const relationships = [relationship("a", "g", "d"), relationship("b", "d", "g"), relationship("c", "g", "d", "ENDED"), relationship("e", "g", "x")];
  // when / then
  assert.deepEqual(relationshipsBetween(relationships, "g", "d"), ["a", "b"]);
});

test("given notifications, when the confirmation of a slot is looked for, then only a confirmation of that start counts", () => {
  // given
  const startsAt = new Date(Date.UTC(2030, 2, 11, 8));
  const items = [
    { id: "1", kind: "BOOKING_CONFIRMED", booking: { startsAt: startsAt.toISOString() } },
    { id: "2", kind: "BOOKING_CANCELLED", booking: { startsAt: startsAt.toISOString() } },
    { id: "3", kind: "BOOKING_CONFIRMED", booking: { startsAt: new Date(startsAt.getTime() + 3_600_000).toISOString() } },
    { id: "4", kind: "BOOKING_CONFIRMED" }
  ];
  // when / then
  assert.deepEqual(confirmationsOf(items, startsAt).map((item) => item.id), ["1"]);
});

test("given the guardian journey, when its source is read, then it records the relationship and removes it in a finally block", () => {
  // given
  const source = readFileSync(new URL("../acceptance/journeys/59-guardian.spec.ts", import.meta.url), "utf8");
  // then
  assert.match(source, /recordCreated\(\{ kind: "guardianship"/, "the relationship is recorded as soon as it exists");
  assert.match(source, /finally \{[\s\S]*removeGuardianships\(admin\)/, "the relationship is removed however the journey ends");
});

import { leaksIn, readZip, redactRun, secureRun, writeZip } from "../acceptance/lib/redaction.mjs";

const SECRET = "Sh4red!pass&\"word<9>";
const INTERIM = "acceptance-temporary-0123456789abcdef01";

function leakyRun() {
  const run = mkdtempSync(join(tmpdir(), "acceptance-redaction-"));
  const failure = join(run, "test-results", "59-guardian-desktop-chrome");
  mkdirSync(failure, { recursive: true });
  writeFileSync(join(failure, "error-context.md"),
    `- textbox "Passwort" [active] [ref=f1e68]: ${SECRET}\n- textbox "Neues Passwort" [ref=f1e70]: typed-elsewhere\n- textbox "Vorname" [ref=f1e78]: Deniz\n`);
  writeFileSync(join(run, "results.json"), JSON.stringify({ error: `filled ${SECRET} then ${INTERIM}` }));
  writeFileSync(join(failure, "test-failed-1.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
  writeFileSync(join(failure, "trace.zip"), writeZip([
    { name: "trace.trace", data: Buffer.from(`{"method":"fill","params":{"value":${JSON.stringify(SECRET)}}}\n`) },
    { name: "resources/page@1.html", data: Buffer.from(`<input value="${SECRET.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}">`) },
    { name: "resources/shot.jpeg", data: Buffer.from([0xff, 0xd8, 9, 9]) }
  ]));
  return { run, failure };
}

test("given a run whose failure artefacts hold the password, when the leaks are listed, then each file and trace entry is named without the password", () => {
  // given
  const { run } = leakyRun();
  try {
    // when
    const leaks = leaksIn(run, SECRET);
    // then
    assert.deepEqual(leaks.sort(), [
      "results.json",
      "test-results/59-guardian-desktop-chrome/error-context.md",
      "test-results/59-guardian-desktop-chrome/trace.zip!resources/page@1.html",
      "test-results/59-guardian-desktop-chrome/trace.zip!trace.trace"
    ], "every artefact that carries the password, raw, JSON-escaped or HTML-escaped, is named");
    assert.ok(leaks.every((leak) => !leak.includes(SECRET)), "the listing never repeats the password");
  } finally { rmSync(run, { recursive: true, force: true }); }
});

test("given a run whose failure artefacts hold passwords, when redacted, then no artefact holds one and the rest is unchanged", () => {
  // given
  const { run, failure } = leakyRun();
  try {
    // when
    redactRun(run, SECRET);
    // then
    const context = readFileSync(join(failure, "error-context.md"), "utf8");
    assert.equal(context, `- textbox "Passwort" [active] [ref=f1e68]: <redacted>\n- textbox "Neues Passwort" [ref=f1e70]: <redacted>\n- textbox "Vorname" [ref=f1e78]: Deniz\n`,
      "a password textbox keeps its line without its value, whatever was typed, and other fields stay");
    assert.ok(!readFileSync(join(run, "results.json"), "utf8").includes(INTERIM), "an interim password is redacted too");
    assert.deepEqual([...readFileSync(join(failure, "test-failed-1.png"))], [0x89, 0x50, 0x4e, 0x47, 1, 2, 3], "an image is left alone");
    const entries = readZip(readFileSync(join(failure, "trace.zip")));
    assert.deepEqual(entries.map((entry) => entry.name), ["trace.trace", "resources/page@1.html", "resources/shot.jpeg"], "the trace keeps every entry in order");
    assert.match(entries[0].data.toString(), /"value":"<redacted>"/, "the fill action no longer carries the password");
    assert.deepEqual([...entries[2].data], [0xff, 0xd8, 9, 9], "a trace image is left alone");
    assert.deepEqual(leaksIn(run, SECRET), [], "nothing in the run directory holds the password");
  } finally { rmSync(run, { recursive: true, force: true }); }
});

test("given a trace the harness cannot read, when the run is secured, then it fails and names the file", () => {
  // given
  const { run, failure } = leakyRun();
  writeFileSync(join(failure, "trace.zip"), Buffer.from("not a zip"));
  try {
    // when / then
    assert.throws(() => secureRun(run, SECRET), /trace\.zip/, "an artefact that cannot be checked fails the run instead of passing unseen");
  } finally { rmSync(run, { recursive: true, force: true }); }
});

test("given a run with leaking artefacts, when secured, then it passes once nothing holds the password", () => {
  // given
  const { run } = leakyRun();
  try {
    // when / then
    assert.doesNotThrow(() => secureRun(run, SECRET));
    assert.deepEqual(leaksIn(run, SECRET), []);
  } finally { rmSync(run, { recursive: true, force: true }); }
});

test("given the runner, when its phases are read, then the matrix only masks and the postflight and report fail on a leak", () => {
  // given
  const source = readFileSync(new URL("../acceptance/run.mjs", import.meta.url), "utf8");
  // then
  assert.match(source, /exit = playwright\(run, projects\);\n\s*for \(const secret of secretsOf\(config\)\) redactRun\(run, secret\);/, "the matrix masks its artefacts and still lets the postflight clean up");
  assert.match(source, /exit = playwright\(run, \["postflight"\]\) \|\| exit;\n\s*for \(const secret of secretsOf\(config\)\) secureRun\(run, secret\);/, "the postflight fails the run on a leak");
  assert.match(source, /phase === "report"\) \{\n\s*for \(const secret of secretsOf\(config\)\) secureRun\(run, secret\)/, "the report phase secures a run before it reads it");
});

test("given a configuration with a PayPal buyer, when its secrets are listed, then the shared and the buyer's password are both masked", () => {
  // then
  assert.deepEqual(secretsOf({ password: "shared-secret" }), ["shared-secret"]);
  assert.deepEqual(secretsOf({ password: "shared-secret", paypal: { buyer: "buyer@example.org", password: "buyer-secret" } }), ["shared-secret", "buyer-secret"]);
});

const encodedForms = (secret) => {
  const body = `username=jane.doe&password=${secret}`;
  return {
    "form-urlencoded": new URLSearchParams({ username: "jane.doe", password: secret }).toString(),
    "JSON unicode escapes": `{"password":"${[...secret].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`).join("")}"}`,
    "base64 of a form body": Buffer.from(body).toString("base64"),
    "base64url of a form body": Buffer.from(`x${body}`).toString("base64url"),
    "base64 of the bare secret": Buffer.from(`ab${secret}`).toString("base64")
  };
};

for (const [form, text] of Object.entries(encodedForms(SECRET))) {
  test(`given the password as ${form} in a trace resource, when the run is secured, then nothing holds it afterwards`, () => {
    // given
    const run = mkdtempSync(join(tmpdir(), "acceptance-redaction-"));
    writeFileSync(join(run, "trace.zip"), writeZip([{ name: "resources/body.dat", data: Buffer.from(text) }]));
    try {
      // when
      const before = leaksIn(run, SECRET);
      secureRun(run, SECRET);
      // then
      assert.deepEqual(before, ["trace.zip!resources/body.dat"], `the check finds the password as ${form}`);
      assert.deepEqual(leaksIn(run, SECRET), [], `the masking removes the password as ${form}`);
    } finally { rmSync(run, { recursive: true, force: true }); }
  });
}

test("given the password in a form the masking does not know, when the run is secured, then the independent check fails the run", () => {
  // given
  const run = mkdtempSync(join(tmpdir(), "acceptance-redaction-"));
  writeFileSync(join(run, "report.html"), `<p>${[...SECRET].map((c) => `&#${c.charCodeAt(0)};`).join("")}</p>`);
  try {
    // when / then
    assert.throws(() => secureRun(run, SECRET), /report\.html/, "an entity-encoded password the masking leaves still fails the run");
  } finally { rmSync(run, { recursive: true, force: true }); }
});

test("given an aria snapshot with a typed and a masked password box, when checked, then only the typed one is a leak until the run is secured", () => {
  // given
  const run = mkdtempSync(join(tmpdir(), "acceptance-redaction-"));
  writeFileSync(join(run, "error-context.md"), `- textbox "Neues Passwort" [ref=e1]: <redacted>\n- textbox "Passwort wiederholen" [ref=e2]: typed-by-hand\n`);
  writeFileSync(join(run, "masked.md"), `- textbox "Passwort" [ref=e1]: <redacted>\n`);
  try {
    // when
    const before = leaksIn(run, SECRET);
    secureRun(run, SECRET);
    // then
    assert.deepEqual(before, ["error-context.md"], "a password box with any typed value is a leak, a masked one is not");
    assert.deepEqual(leaksIn(run, SECRET), []);
  } finally { rmSync(run, { recursive: true, force: true }); }
});

import { applySetCookies, cookieHeader } from "../acceptance/lib/cookie-jar.mjs";

test("given a jar and an answer's Set-Cookie lines, when applied, then new cookies are kept, replaced ones updated and expired ones removed", () => {
  // given
  const url = new URL("https://club.example.org/api/session");
  const jar = [
    { name: "XSRF-TOKEN", value: "old", domain: "club.example.org", path: "/", expires: -1, httpOnly: false, secure: true, sameSite: "Lax" },
    { name: "__Host-SESSION", value: "anonymous", domain: "club.example.org", path: "/", expires: -1, httpOnly: true, secure: true, sameSite: "Lax" }
  ];
  // when
  const next = applySetCookies(jar, [
    "__Host-SESSION=signed-in; Path=/; Secure; HttpOnly; SameSite=Lax",
    "XSRF-TOKEN=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "LANG=de; Path=/api; Max-Age=3600; SameSite=Strict"
  ], url, 1_000);
  // then
  assert.deepEqual(next.map(({ name, value, path, httpOnly, secure, sameSite }) => ({ name, value, path, httpOnly, secure, sameSite })), [
    { name: "__Host-SESSION", value: "signed-in", path: "/", httpOnly: true, secure: true, sameSite: "Lax" },
    { name: "LANG", value: "de", path: "/api", httpOnly: false, secure: false, sameSite: "Strict" }
  ], "the session is replaced, the cleared token removed and the new cookie added");
  assert.equal(next.find((cookie) => cookie.name === "LANG").expires, 1_000 + 3600, "Max-Age becomes an absolute expiry");
});

test("given a jar, when the cookie header for a request is built, then only cookies of its host, path and scheme are sent", () => {
  // given
  const jar = [
    { name: "a", value: "1", domain: "club.example.org", path: "/", expires: -1, httpOnly: true, secure: true, sameSite: "Lax" },
    { name: "b", value: "2", domain: "club.example.org", path: "/admin", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" },
    { name: "c", value: "3", domain: "other.example.org", path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" },
    { name: "d", value: "4", domain: "club.example.org", path: "/", expires: 10, httpOnly: false, secure: false, sameSite: "Lax" }
  ];
  // when / then
  assert.equal(cookieHeader(jar, new URL("https://club.example.org/api/session"), 100), "a=1", "a foreign host, another path and an expired cookie stay home");
  assert.equal(cookieHeader(jar, new URL("http://club.example.org/admin/x"), 5), "b=2; d=4", "a secure cookie never goes over plain http");
});

const traceLines = (...events) => Buffer.from(events.map((event) => JSON.stringify(event)).join("\n") + "\n");

test("given a trace with a password request body and a typed password field, when redacted, then both are gone by structure whatever the password was", () => {
  // given
  const run = mkdtempSync(join(tmpdir(), "acceptance-redaction-"));
  const network = traceLines(
    { type: "resource-snapshot", snapshot: { request: { url: "https://club.example.org/api/session", method: "POST",
      postData: { mimeType: "application/x-www-form-urlencoded", text: "username=jane.doe&password=typed-elsewhere", params: [{ name: "username", value: "jane.doe" }, { name: "password", value: "typed-elsewhere" }], _file: "resources/body.dat" } } } },
    { type: "resource-snapshot", snapshot: { request: { url: "https://club.example.org/api/bookings", method: "POST", postData: { mimeType: "application/json", text: "{\"court\":1}", params: [], _file: "resources/booking.dat" } } } },
    { type: "resource-snapshot", snapshot: { request: { url: "https://club.example.org/api/session/reauthentication", method: "POST", postData: { mimeType: "application/json", text: "", params: [], _file: "resources/reauth.json" } } } });
  const page = traceLines({ type: "frame-snapshot", snapshot: { html: ["HTML", {}, ["BODY", {}, ["INPUT", { __playwright_value_: "typed-elsewhere", type: "password", name: "password" }], ["INPUT", { __playwright_value_: "jane.doe", name: "username" }]]] } });
  writeFileSync(join(run, "trace.zip"), writeZip([
    { name: "1-trace.network", data: network }, { name: "1-trace.trace", data: page },
    { name: "resources/body.dat", data: Buffer.from("username=jane.doe&password=typed-elsewhere") },
    { name: "resources/booking.dat", data: Buffer.from("{\"court\":1}") },
    { name: "resources/reauth.json", data: Buffer.from("{\"password\":\"typed-elsewhere\"}") }]));
  try {
    // when
    redactRun(run, SECRET);
    // then
    const entries = Object.fromEntries(readZip(readFileSync(join(run, "trace.zip"))).map((entry) => [entry.name, entry.data.toString("utf8")]));
    assert.ok(!Object.values(entries).some((text) => text.includes("typed-elsewhere")), "no entry keeps a password the harness did not even know");
    assert.equal(entries["resources/booking.dat"], "{\"court\":1}", "a body without a password field stays");
    assert.equal(entries["resources/body.dat"], undefined, "the sign-in body is dropped");
    assert.equal(entries["resources/reauth.json"], undefined, "a body kept only in its resource file is read and dropped");
    assert.match(entries["1-trace.trace"], /"__playwright_value_":"jane.doe"/, "a text field keeps its snapshot value");
  } finally { rmSync(run, { recursive: true, force: true }); }
});

test("given the password inside a base64 token, when redacted, then the whole token is masked and no edge of it is left", () => {
  // given
  const run = mkdtempSync(join(tmpdir(), "acceptance-redaction-"));
  const token = Buffer.from(`xy${SECRET}z`).toString("base64");
  writeFileSync(join(run, "body.txt"), `Authorization: Basic ${token}\n`);
  try {
    // when
    redactRun(run, SECRET);
    // then
    assert.equal(readFileSync(join(run, "body.txt"), "utf8"), "Authorization: Basic <redacted>\n", "the token goes as a whole");
  } finally { rmSync(run, { recursive: true, force: true }); }
});

const maskedLayers = (secret) => ({
  "base64 of the form-encoded body": Buffer.from(`password=${new URLSearchParams({ p: secret }).toString().slice(2)}`).toString("base64"),
  "base64 of a JSON body": Buffer.from(JSON.stringify({ username: "jane.doe", password: secret })).toString("base64url")
});

for (const [form, text] of Object.entries(maskedLayers(SECRET))) {
  test(`given the password as ${form}, when the run is secured, then the masking removes it`, () => {
    // given
    const run = mkdtempSync(join(tmpdir(), "acceptance-redaction-"));
    writeFileSync(join(run, "body.txt"), text);
    try {
      // when
      const before = leaksIn(run, SECRET);
      secureRun(run, SECRET);
      // then
      assert.deepEqual(before, ["body.txt"], `the check decodes ${form}`);
      assert.deepEqual(leaksIn(run, SECRET), [], `the masking knows ${form}`);
    } finally { rmSync(run, { recursive: true, force: true }); }
  });
}

const deeperLayers = (secret) => ({
  "percent-encoded base64": encodeURIComponent(Buffer.from(`k=${secret}`).toString("base64")),
  "base64 of partly escaped JSON": Buffer.from(JSON.stringify({ password: secret }).replace(/[!&<>]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)).toString("base64")
});

for (const [form, text] of Object.entries(deeperLayers(SECRET))) {
  test(`given the password as ${form}, when the run is secured, then the check finds it and the run is masked or fails`, () => {
    // given
    const run = mkdtempSync(join(tmpdir(), "acceptance-redaction-"));
    writeFileSync(join(run, "body.txt"), text);
    try {
      // when
      const before = leaksIn(run, SECRET);
      let failed = false;
      try { secureRun(run, SECRET); } catch { failed = true; }
      // then
      assert.deepEqual(before, ["body.txt"], `the check decodes ${form} through every layer`);
      assert.ok(failed || leaksIn(run, SECRET).length === 0, `${form} is either masked or fails the run`);
    } finally { rmSync(run, { recursive: true, force: true }); }
  });
}

test("given wrapped base64 or half of the password, when checked, then each is a leak", () => {
  // given
  const run = mkdtempSync(join(tmpdir(), "acceptance-redaction-"));
  writeFileSync(join(run, "wrapped.txt"), Buffer.from(`password=${SECRET}&more=1`).toString("base64").replace(/(.{12})/g, "$1\r\n"));
  writeFileSync(join(run, "half.txt"), `typed ${SECRET.slice(0, Math.ceil(SECRET.length * 0.6))} then stopped`);
  writeFileSync(join(run, "clean.txt"), "nothing to see");
  try {
    // when / then
    assert.deepEqual(leaksIn(run, SECRET).sort(), ["half.txt", "wrapped.txt"], "a line-wrapped base64 body and a substantial part of the password are found");
  } finally { rmSync(run, { recursive: true, force: true }); }
});

test("given the build workflow, when the harness self-test runs, then it drives its own release's browsers inside the pinned image", () => {
  // given
  const build = yaml.load(readFileSync(new URL("../.github/workflows/build.yml", import.meta.url), "utf8"));
  const steps = build.jobs.tooling.steps;
  // when
  const prepare = steps.findIndex((step) => step.name === "Prepare the acceptance harness");
  const cache = steps.findIndex((step) => step.uses === "./.github/actions/browser-cache"
    && step.with?.modules === "acceptance/node_modules");
  const verify = steps.findIndex((step) => step.name === "Verify the acceptance harness");
  const run = steps[verify].run;
  const lines = run.split("\n").map((line) => line.trim());
  // then
  assert.ok(prepare >= 0 && prepare < cache && cache < verify, "the image is pulled and the browsers cached before the self-test");
  assert.match(steps[prepare].run, /node \.\.\/tools\/pull-images\.mjs "\$\(node \.\.\/frontend\/e2e\/container-images\.ts --browser\)"/,
    "the image comes from its single source and is pulled with retries");
  assert.doesNotMatch(run, /playwright install/, "no browser or system package download in the step itself");
  assert.ok(lines.includes('browsers="$(node ../tools/browser-cache.mjs --ensure node_modules)"'),
    "the browsers are those of the harness's own Playwright release");
  assert.ok(lines.includes('--volume "$browsers:/ms-playwright:ro" \\'), "the image's own browsers are hidden");
  assert.match(run, /"\$image" npm test\s*$/, "the self-test runs inside the pinned image");
});

import { showSubject } from "../acceptance/lib/subject.mjs";

const fakeSubject = (top, height = 40) => {
  let y = top;
  return { scrolled: false,
    async evaluate() { this.scrolled = true; if (y >= 900 || y < 0) y = 430; },
    async boundingBox() { return { x: 0, y, width: 300, height }; } };
};

test("given a capture subject below the fold, when it is shown, then it is scrolled into the viewport first", async () => {
  // given
  const subject = fakeSubject(2400);
  // when
  const shown = await showSubject(subject, { width: 390, height: 900 });
  // then
  assert.equal(subject.scrolled, true, "the subject is scrolled before the shot");
  assert.equal(shown, true, "the subject's top edge is inside the viewport");
});

test("given a capture subject that renders nothing, when it is shown, then the capture is told it is not visible", async () => {
  // given
  const subject = { async evaluate() {}, async boundingBox() { return null; } };
  // when / then
  assert.equal(await showSubject(subject, { width: 390, height: 900 }), false, "a subject without a box is not shown");
});

test("given a subject that stays below the fold after scrolling, when it is shown, then it is not visible", async () => {
  // given
  const subject = { async evaluate() {}, async boundingBox() { return { x: 0, y: 1500, width: 300, height: 40 }; } };
  // when / then
  assert.equal(await showSubject(subject, { width: 390, height: 900 }), false, "a box under the viewport is not shown");
});

test("given the captures whose state sits below the top of the page, when the journeys take them, then each names its subject", () => {
  // given
  const journeys = readdirSync(new URL("../acceptance/journeys/", import.meta.url)).filter((name) => name.endsWith(".spec.ts"))
    .map((name) => readFileSync(new URL(`../acceptance/journeys/${name}`, import.meta.url), "utf8")).join("\n");
  // when / then
  for (const label of ["series-preview", "closure-over-booking-preview", "person-no-shows", "booking-more", "my-bookings-with-new", "booking-outside-hours", "booking-weekly-and-minimum", "notification-offer", "my-bookings", "plan-signed-out", "my-messages", "account-recovery", "correction-dialog"]) {
    assert.match(journeys, new RegExp(`capture\\(\\w+, "${label}", \\{[^}]*subject: `), `the ${label} capture names its subject`);
  }
  assert.match(journeys, /getByTestId\("guest-name"\)\.fill\("[^"]+"\);\s*\}, \{ filledSubject: /, "the guest booking's filled dialog names the guest as its subject");
});

import { creditRestoration, holdersWithEmail } from "../acceptance/lib/core.mjs";

test("given holders whose names or addresses contain the username, when the external player's account is resolved, then only the exact address matches", () => {
  // given
  const holders = [
    { accountId: "a", email: "jane.external.parent@example.org" },
    { accountId: "b", email: "Jane.External@example.org" }
  ];
  // when / then
  assert.deepEqual(holdersWithEmail(holders, "jane.external@example.org").map((holder) => holder.accountId), ["b"]);
  assert.deepEqual(holdersWithEmail(holders, null), [], "a player without an address matches nobody");
});

test("given the external player's balance before and after a run, when it is restored, then the difference is paid out or credited and an equal balance needs nothing", () => {
  // then
  assert.deepEqual(creditRestoration(0, 1500, "run-a"), { kind: "PAYOUT", amountMinor: 1500, note: "acceptance run run-a: restores the balance it found" });
  assert.deepEqual(creditRestoration(1500, 750, "run-a"), { kind: "CREDIT", amountMinor: 750, note: "acceptance run run-a: restores the balance it found" });
  assert.equal(creditRestoration(750, 750, "run-a"), null);
});
