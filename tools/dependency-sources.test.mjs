import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("..", import.meta.url));
const packages = ["frontend", "acceptance", "lighthouse", "site"];
const manifest = (name) => JSON.parse(readFileSync(new URL(`../${name}/package.json`, import.meta.url), "utf8"));

function literalOverrides(overrides, path = []) {
  return Object.entries(overrides ?? {}).flatMap(([name, value]) => typeof value === "object"
    ? literalOverrides(value, [...path, name])
    : value.startsWith("$") ? [] : [[...path, name].join(" > ") + ` = ${value}`]);
}

test("given every npm package, when its overrides are read, then each names a direct dependency Dependabot moves", () => {
  // given / when
  const literals = packages.flatMap((name) => literalOverrides(manifest(name).overrides).map((entry) => `${name}: ${entry}`));

  // then
  assert.deepEqual(literals, [], "Dependabot never moves an override, so it references a direct dependency with $name");
});

test("given every npm package, when a $ override is read, then the dependency it names is declared directly", () => {
  // given
  const references = packages.flatMap((name) => {
    const pkg = manifest(name);
    const direct = { ...pkg.dependencies, ...pkg.devDependencies };
    const names = (overrides) => Object.values(overrides ?? {}).flatMap((value) =>
      typeof value === "object" ? names(value) : value.startsWith("$") ? [value.slice(1)] : []);
    return names(pkg.overrides).map((reference) => [name, reference, direct[reference]]);
  });

  // when / then
  for (const [name, reference, version] of references) {
    assert.ok(version, `${name} overrides with $${reference}, which it does not declare`);
  }
});

const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: repository, encoding: "utf8" }).split("\0").filter(Boolean);
const pinSources = (path) => path.startsWith("deploy/") || /^Dockerfile/.test(path);
// The mail store transition names the release it migrates from, which no update moves.
const fixedOrigins = new Set(["c429b311c93db5606598abc1c68225a85a6953183848ae01bee9c6a98885836c"]);

test("given the images deploy/ and the Dockerfiles pin, when every other tracked file is read, then none repeats a digest", () => {
  // given
  const read = (path) => readFileSync(join(repository, path), "utf8");
  const digests = new Set(tracked.filter(pinSources).flatMap((path) =>
    [...read(path).matchAll(/sha256:([a-f0-9]{64})/g)].map(([, digest]) => digest)).filter((digest) => !fixedOrigins.has(digest)));

  // when
  const copies = tracked.filter((path) => !pinSources(path) && path !== "CHANGELOG.md" && !path.endsWith("package-lock.json"))
    .flatMap((path) => [...digests].filter((digest) => read(path).includes(digest)).map((digest) => `${path}: ${digest.slice(0, 12)}`));

  // then
  assert.deepEqual(copies, [], "Dependabot moves only the pin in deploy/ or the Dockerfile, so every other file reads it from there");
});

const workflowDirectory = new URL("../.github/workflows/", import.meta.url);
const workflowYaml = createRequire(new URL("../frontend/package.json", import.meta.url))("js-yaml");

function javaSetups() {
  return readdirSync(workflowDirectory).filter((file) => file.endsWith(".yml")).flatMap((file) => {
    const workflow = workflowYaml.load(readFileSync(new URL(file, workflowDirectory), "utf8"));
    return Object.entries(workflow.jobs ?? {}).flatMap(([job, { steps = [] }]) => steps
      .map((step, index) => ({ at: `${file} ${job} step ${index}`, step, before: steps.slice(0, index) }))
      .filter(({ step }) => step.uses?.startsWith("actions/setup-java@")));
  });
}

test("given every workflow that sets up Java, when its version is read, then it comes from .java-version in the checkout", () => {
  // given
  const setups = javaSetups();

  // when
  const literal = setups.filter(({ step }) => step.with?.["java-version"] !== undefined
    || step.with?.["java-version-file"] !== ".java-version").map(({ at }) => at);
  const unreadable = setups.filter(({ before }) => !before.some((step) =>
    step.uses?.startsWith("actions/checkout@") && step.with?.path === undefined)).map(({ at }) => at);

  // then
  assert.ok(setups.length > 1, "the workflows set up Java");
  assert.deepEqual(literal, [], "a workflow names the Java release only through java-version-file: .java-version");
  assert.deepEqual(unreadable, [], "a job checks the repository out at its root before setup-java reads .java-version");
});

test("given the Java release, when the pom, .java-version and the image base are read, then all name the same major", () => {
  // given
  const file = readFileSync(join(repository, ".java-version"), "utf8").trim();
  const pom = readFileSync(join(repository, "pom.xml"), "utf8").match(/<java\.version>([^<]+)<\/java\.version>/)?.[1];
  const image = readFileSync(join(repository, "Dockerfile"), "utf8").match(/^FROM eclipse-temurin:(\d+)[-@]/m)?.[1];

  // when
  const majors = { ".java-version": file, "pom.xml": pom?.split(".")[0], Dockerfile: image };

  // then
  assert.match(file, /^\d+$/, ".java-version holds a bare major, so setup-java resolves its newest patch");
  assert.deepEqual(majors, { ".java-version": file, "pom.xml": file, Dockerfile: file },
    "the pom compiles for, and the image runs, the release the workflows build with");
});

const lockedPlaywright = (name) => JSON.parse(readFileSync(new URL(`../${name}/package-lock.json`, import.meta.url), "utf8"))
  .packages["node_modules/playwright-core"]?.version;

test("given every package that drives a browser, when their lockfiles are read, then all resolve one Playwright release", () => {
  // given
  const drivers = ["frontend", "acceptance", "lighthouse"];

  // when
  const releases = Object.fromEntries(drivers.map((name) => [name, lockedPlaywright(name)]));

  // then
  assert.ok(releases.frontend, "frontend locks a playwright-core");
  assert.deepEqual(releases, Object.fromEntries(drivers.map((name) => [name, releases.frontend])),
    "the browsers are cached per release, so a package on another release would drive browsers it never installed");
});

const ownRelease = /(?:@playwright\/test|playwright(?:-core)?)@(?:\d+\.\d+|latest|next)|PLAYWRIGHT_VERSION|mcr\.microsoft\.com\/playwright:v[\d.]+-[a-z]+(?![a-z@])/;

test("given a source naming a Playwright release, when it is scanned, then the release is found", () => {
  // given
  const named = ["npx -y playwright@1.66.1 install", "npm i @playwright/test@latest", "container: mcr.microsoft.com/playwright:v1.66.0-noble",
    "ENV PLAYWRIGHT_VERSION=1.66.0"];
  const derived = ["node tools/browser-cache.mjs --ensure node_modules", "\"@playwright/test\": \"1.66.0\"",
    "mcr.microsoft.com/playwright:v1.66.0-noble@sha256:" + "a".repeat(64)];

  // when / then
  assert.deepEqual(named.filter((line) => !ownRelease.test(line)), [], "every literal release is caught");
  assert.deepEqual(derived.filter((line) => ownRelease.test(line)), [], "a lockfile entry and the digest-pinned base pass");
});

test("given the tracked sources, when they install browsers, then none names a Playwright release of its own", () => {
  // given
  const scanned = tracked.filter((path) => (/\.(ya?ml|m?js|cjs|ts|sh|json)$/.test(path) || /(^|\/)Dockerfile/.test(path))
    && !/(^|\/)package(-lock)?\.json$/.test(path) && !path.startsWith("docs/") && path !== "tools/dependency-sources.test.mjs");

  // when
  const literal = scanned.filter((path) => ownRelease.test(readFileSync(join(repository, path), "utf8")));

  // then
  for (const expected of [".github/workflows/build.yml", "deploy/compose.browser.yaml", "frontend/playwright.config.ts", "Dockerfile"]) {
    assert.ok(scanned.includes(expected), `${expected} is scanned`);
  }
  assert.deepEqual(literal, [], "the release is read from the lockfiles, which Dependabot moves");
});
