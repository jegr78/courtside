import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { localeKeys } from "./i18n-bundle.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// The rendered heading of a rule card is composed at runtime from the rule type, so a type the
// bundles do not name reaches a board as the raw key rather than as a word.
const ruleTypes = () => (readFileSync(join(root, "src/main/resources/api/openapi.yaml"), "utf8")
  .match(/\n {4}RuleType:\n {6}type: string\n {6}enum: \[([^\]]+)\]/)?.[1] ?? "")
  .split(",").map((value) => value.trim()).filter(Boolean);

// A parameter's label is looked up by its name, so a parameter the bundles do not name reaches a
// board as the raw key above the input it is supposed to describe.
const ruleParameters = () => [...readFileSync(
  join(root, "src/main/java/org/courtside/rules/internal/RuleParameters.java"), "utf8")
  .matchAll(/new Parameter\("(\w+)"/g)].map((match) => match[1]);

const javaSources = (directory) => readdirSync(directory, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".java"))
  .map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8"));

const CODE = String.raw`"([a-z][A-Za-z]*(?:\.[A-Za-z][A-Za-z0-9]*)+)"`;

function failuresBelow(ancestor, sources) {
  const coded = new Set([ancestor]);
  for (let known = 0; known !== coded.size;) {
    known = coded.size;
    sources.flatMap((source) => [...source.matchAll(/class (\w+)(?:<[^>]*>)?\s+extends (\w+)/g)])
      .filter(([, , parent]) => coded.has(parent)).forEach(([, name]) => coded.add(name));
  }
  coded.delete(ancestor);
  return coded;
}

// A code stands in the failure's own source, at the call that creates it, or, where that call passes a
// variable, somewhere else in the file that makes the call.
function emittedCodes(sources) {
  const coded = [...failuresBelow("CodedDomainFailure", sources)].join("|");
  const failures = [...failuresBelow("DomainFailure", sources)].join("|");
  const declares = new RegExp(String.raw`class (?:${failures})\b`);
  const creates = new RegExp(String.raw`new (?:${coded})\(\s*(?!${CODE})[^)\s]`);
  const literals = new RegExp(String.raw`(?:new (?:${failures}|RuleViolation)|oneViolation|\w+\.RowError|"code")\(?(?:\s*[\w.()]+\s*(?=,\s*"))?[\s,]*${CODE}`, "g");
  return new Set(sources.flatMap((source) => [
    ...(declares.test(source) || creates.test(source) ? source.matchAll(new RegExp(CODE, "g")) : []),
    ...source.matchAll(literals),
    ...source.matchAll(new RegExp(String.raw`Optional\.of\(\s*${CODE}`, "g")),
    ...source.matchAll(new RegExp(String.raw`RowError\([^;]*?\?\s*${CODE}\s*:\s*${CODE}`, "g"))
  ].flatMap((match) => match.slice(1).filter(Boolean))));
}

test("given every code the backend refuses with, when checking each locale of the web client bundle, then every code is translated there", () => {
  // given
  const { de, en } = localeKeys();
  const sources = javaSources(join(root, "src/main/java"));
  const codes = [...emittedCodes(sources)].sort();

  // when
  const missingDe = codes.filter((code) => !de.has(code));
  const missingEn = codes.filter((code) => !en.has(code));

  // then
  for (const code of ["operationalLogs.range.invalid", "court.inactive", "import.source.columnCount.outOfRange",
    "import.snapshot.row.cellsMissing", "booking.rule.startsInPast", "config.icon.unsupported",
    "config.slotMinutes.openingHoursConflict", "import.snapshot.row.columnsMissing", "import.snapshot.row.columnsUnexpected",
    "openingWindow.closesBeforeItOpens", "membershipPeriod.startRequired", "booking.series.moveConflict"]) {
    assert.ok(codes.includes(code), `the backend's codes must be read whole, ${code} is missing`);
  }
  assert.deepEqual(missingDe, [], `de renders these codes as error.unknownViolation: ${missingDe.join(", ")}`);
  assert.deepEqual(missingEn, [], `en renders these codes as error.unknownViolation: ${missingEn.join(", ")}`);
  assert.deepEqual(de, en, "the de and en client bundles must define the same keys");
});

test("given every rule type the contract names, when checking both client bundles, then each has a title", () => {
  // given
  const { de, en } = localeKeys();
  const types = ruleTypes();

  // when
  const missing = types.flatMap((type) => [
    ...(de.has(`admin.rules.type.${type}`) ? [] : [`de:${type}`]),
    ...(en.has(`admin.rules.type.${type}`) ? [] : [`en:${type}`])
  ]);

  // then
  assert.ok(types.includes("OPENING_HOURS") && types.includes("BOOKING_HOURS"), `the contract's rule types must be read whole, got ${types.join(", ")}`);
  assert.deepEqual(missing, [], `these rule cards would show their key as a heading: ${missing.join(", ")}`);
});

test("given every rule parameter the contract names, when checking both client bundles, then each has a label", () => {
  // given
  const { de, en } = localeKeys();
  const parameters = ruleParameters();

  // when
  const missing = parameters.flatMap((name) => [
    ...(de.has(`admin.rules.parameter.${name}`) ? [] : [`de:${name}`]),
    ...(en.has(`admin.rules.parameter.${name}`) ? [] : [`en:${name}`])
  ]);

  // then
  assert.ok(parameters.length > 0, "the contract must name at least one rule parameter");
  assert.deepEqual(missing, [], `these inputs would be labelled with their key: ${missing.join(", ")}`);
});

test("given every rule violation code the backend emits, when checking both client bundles, then the usage page has a label for it", () => {
  // given
  const { de, en } = localeKeys();
  const codes = [...new Set(javaSources(join(root, "src/main/java"))
    .flatMap((source) => [...source.matchAll(/"(booking\.rule\.[A-Za-z.]+)"|new RuleViolation\(\s*"([A-Za-z.]+)"/g)]
      .map((match) => match[1] ?? match[2])))];

  // when
  const missing = codes.flatMap((code) => [
    ...(de.has(`admin.usage.reason.${code}`) ? [] : [`de:${code}`]),
    ...(en.has(`admin.usage.reason.${code}`) ? [] : [`en:${code}`])
  ]);

  // then
  assert.ok(codes.includes("booking.rule.openingHours.outside") && codes.includes("booking.rule.startsInPast"), `the backend's rule codes must be read whole, got ${codes.join(", ")}`);
  assert.deepEqual(missing, [], `the usage page would show these refusals as raw codes: ${missing.join(", ")}`);
});
