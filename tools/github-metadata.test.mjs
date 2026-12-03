import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { parse } = require("yaml");

const OUTSIDE_THE_PRODUCT = ["github-actions:/", "npm:/lighthouse", "npm:/site"];

export function validateDependabot(candidate) {
  assert.deepEqual(Object.keys(candidate).sort(), ["updates", "version"]);
  assert.equal(candidate.version, 2);
  assert.ok(Array.isArray(candidate.updates));
  const locations = candidate.updates.map((update) => {
    assert.deepEqual(Object.keys(update).sort(), Object.keys(update).filter((key) =>
      ["commit-message", "directory", "groups", "ignore", "open-pull-requests-limit", "package-ecosystem", "schedule"]
        .includes(key)).sort());
    assert.equal(typeof update["package-ecosystem"], "string");
    assert.equal(typeof update.directory, "string");
    assert.deepEqual(update.schedule, { interval: "weekly" });
    if (update["open-pull-requests-limit"] !== undefined) {
      assert.ok(Number.isInteger(update["open-pull-requests-limit"]));
      assert.ok(update["open-pull-requests-limit"] >= 1 && update["open-pull-requests-limit"] <= 100);
    }
    if (update["commit-message"] !== undefined) {
      assert.deepEqual(Object.keys(update["commit-message"]), ["prefix"]);
      assert.equal(update["commit-message"].prefix, "ci", "a prefix override is ci, which the club changelog hides");
    }
    if (update.groups !== undefined) {
      assert.equal(typeof update.groups, "object");
      assert.ok(update.groups !== null && !Array.isArray(update.groups) && Object.keys(update.groups).length > 0);
      for (const [name, group] of Object.entries(update.groups)) {
        assert.match(name, /^[a-z0-9-]+$/);
        assert.deepEqual(Object.keys(group).sort(), Object.keys(group).filter((key) =>
          ["applies-to", "patterns", "update-types"].includes(key)).sort());
        assert.ok(Array.isArray(group.patterns) && group.patterns.length > 0);
        assert.ok(group.patterns.every((pattern) => typeof pattern === "string" && pattern.length > 0));
        if (group["applies-to"] !== undefined) {
          assert.ok(["security-updates", "version-updates"].includes(group["applies-to"]));
        }
        if (group["update-types"] !== undefined) {
          assert.ok(Array.isArray(group["update-types"]) && group["update-types"].length > 0);
          assert.ok(group["update-types"].every((type) => ["major", "minor", "patch"].includes(type)));
        }
      }
    }
    if (update.ignore !== undefined) {
      assert.ok(Array.isArray(update.ignore) && update.ignore.length > 0);
      for (const ignored of update.ignore) {
        assert.deepEqual(Object.keys(ignored).sort(), ["dependency-name", "update-types"]);
        assert.equal(typeof ignored["dependency-name"], "string");
        assert.ok(ignored["dependency-name"].length > 0);
        assert.ok(Array.isArray(ignored["update-types"]) && ignored["update-types"].length > 0);
        assert.ok(ignored["update-types"].every((type) =>
          ["version-update:semver-major", "version-update:semver-minor", "version-update:semver-patch"].includes(type)));
      }
    }
    const location = `${update["package-ecosystem"]}:${update.directory}`;
    if (OUTSIDE_THE_PRODUCT.includes(location)) {
      assert.deepEqual(update["commit-message"], { prefix: "ci" },
        `${location} changes nothing a club runs and stays out of the club changelog`);
    } else {
      assert.equal(update["commit-message"], undefined, `${location} ships to clubs and keeps a changelog entry`);
    }
    return location;
  });
  assert.deepEqual(locations.sort(), ["docker-compose:/deploy", "docker:/", "github-actions:/", "maven:/", "npm:/frontend", "npm:/lighthouse", "npm:/site"]);
  const frontend = candidate.updates.find((update) => update["package-ecosystem"] === "npm" && update.directory === "/frontend");
  assert.deepEqual(frontend.groups, {
    "frontend-minor-and-patch": { "applies-to": "version-updates", patterns: ["*"], "update-types": ["minor", "patch"] }
  }, "Frontend dependency updates need one compatible version-only catch-all group; security fixes remain ungrouped");
  assert.equal(frontend.ignore, undefined, "Frontend dependency updates must not silently ignore available fixes");
  const lighthouse = candidate.updates.find((update) => update["package-ecosystem"] === "npm" && update.directory === "/lighthouse");
  assert.deepEqual(lighthouse.groups, { "lighthouse-runner": { "applies-to": "version-updates", patterns: ["*"] } },
    "Lighthouse runner version updates arrive as one pull request");
}

export function validatePullRequestTitleWorkflow(candidate) {
  assert.deepEqual(Object.keys(candidate).sort(), ["jobs", "name", "on", "permissions"]);
  assert.deepEqual(candidate.on, { pull_request: { types: ["opened", "edited", "reopened", "synchronize"] } },
    "GitHub refuses pull_request_target on public repositories by default, so the required check would never start");
  assert.deepEqual(candidate.permissions, { "pull-requests": "read" });
  assert.deepEqual(Object.keys(candidate.jobs), ["title"]);
  const title = candidate.jobs.title;
  assert.deepEqual(Object.keys(title).sort(), ["name", "runs-on", "steps"]);
  assert.equal(title["runs-on"], "ubuntu-latest");
  assert.equal(title.steps.length, 1);
  assert.match(title.steps[0].uses, /^amannn\/action-semantic-pull-request@[a-f0-9]{40}$/);
  assert.deepEqual(Object.keys(title.steps[0]).sort(), ["env", "uses", "with"]);
  assert.deepEqual(title.steps[0].env, { GITHUB_TOKEN: "${{ secrets.GITHUB_TOKEN }}" });
  assert.deepEqual(title.steps[0].with, { validateSingleCommit: true, validateSingleCommitMatchesPrTitle: true },
    "a single commit whose subject differs from the title lands in the squash body and release-please lists it a second time");
}

test("given Dependabot metadata, when validating it, then every supported ecosystem and weekly schedule is explicit", () => {
  // given
  const candidate = parse(readFileSync(new URL("../.github/dependabot.yml", import.meta.url), "utf8"));

  // when / then
  validateDependabot(candidate);
});

test("given Dependabot metadata loses an ecosystem or gains an unknown root field, when validating, then it fails closed", () => {
  // given
  const source = parse(readFileSync(new URL("../.github/dependabot.yml", import.meta.url), "utf8"));
  const missing = structuredClone(source);
  missing.updates.pop();
  const open = { ...structuredClone(source), command: "ignored" };

  // when / then
  assert.throws(() => validateDependabot(missing));
  assert.throws(() => validateDependabot(open));
});

test("given frontend dependency grouping drifts, when validating, then routine updates cannot split or absorb security fixes", () => {
  // given
  const source = parse(readFileSync(new URL("../.github/dependabot.yml", import.meta.url), "utf8"));
  const mutations = [
    (frontend) => { delete frontend.groups; },
    (frontend) => { frontend.groups["frontend-minor-and-patch"].patterns = ["vitest"]; },
    (frontend) => { frontend.groups["frontend-minor-and-patch"]["applies-to"] = "security-updates"; },
    (frontend) => { delete frontend.groups["frontend-minor-and-patch"]["applies-to"]; },
    (frontend) => { frontend.groups.security = { "applies-to": "security-updates", patterns: ["*"] }; },
    (frontend) => { frontend.groups["frontend-minor-and-patch"]["update-types"] = ["minor"]; },
    (frontend) => { frontend.groups["frontend-minor-and-patch"]["update-types"].push("major"); },
    (frontend) => { frontend.ignore = [{ "dependency-name": "*", "update-types": ["version-update:semver-patch"] }]; }
  ];

  // when / then
  for (const mutate of mutations) {
    const candidate = structuredClone(source);
    mutate(candidate.updates.find((update) => update["package-ecosystem"] === "npm" && update.directory === "/frontend"));
    assert.throws(() => validateDependabot(candidate), /Frontend dependency updates/,
      "frontend minor and patch versions share one explicit version-only catch-all group without ignored updates");
  }
});

test("given Dependabot nested fields are malformed, when validating, then each fails closed", () => {
  // given
  const source = parse(readFileSync(new URL("../.github/dependabot.yml", import.meta.url), "utf8"));
  const cases = [];
  for (const [field, value] of [["open-pull-requests-limit", "five"], ["groups", "bad"], ["ignore", "bad"]]) {
    const candidate = structuredClone(source);
    candidate.updates[0][field] = value;
    cases.push(candidate);
  }
  const emptyPatterns = structuredClone(source);
  emptyPatterns.updates[0].groups.spring.patterns = [];
  cases.push(emptyPatterns);
  const unknownGroupField = structuredClone(source);
  unknownGroupField.updates[0].groups.spring.command = "ignored";
  cases.push(unknownGroupField);
  const invalidGroupUpdateType = structuredClone(source);
  invalidGroupUpdateType.updates[2].groups["frontend-minor-and-patch"]["update-types"] = ["all"];
  cases.push(invalidGroupUpdateType);
  const invalidGroupApplication = structuredClone(source);
  invalidGroupApplication.updates[2].groups["frontend-minor-and-patch"]["applies-to"] = "all-updates";
  cases.push(invalidGroupApplication);
  const invalidUpdateType = structuredClone(source);
  invalidUpdateType.updates.at(-1).ignore = [{ "dependency-name": "example", "update-types": ["all"] }];
  cases.push(invalidUpdateType);
  const unknownCommitMessageField = structuredClone(source);
  unknownCommitMessageField.updates[1]["commit-message"] = { prefix: "ci", include: "scope" };
  cases.push(unknownCommitMessageField);
  const visiblePrefix = structuredClone(source);
  visiblePrefix.updates[1]["commit-message"] = { prefix: "fix" };

  // when / then
  for (const candidate of cases) assert.throws(() => validateDependabot(candidate));
  assert.throws(() => validateDependabot(visiblePrefix), /changelog hides/);
  const chorePrefix = structuredClone(source);
  chorePrefix.updates[1]["commit-message"] = { prefix: "chore" };
  assert.throws(() => validateDependabot(chorePrefix), /a prefix override is ci/);
  const hiddenProduct = structuredClone(source);
  hiddenProduct.updates[0]["commit-message"] = { prefix: "ci" };
  assert.throws(() => validateDependabot(hiddenProduct), /maven:\/ ships to clubs/);
  const listedTooling = structuredClone(source);
  delete listedTooling.updates.find((update) => update.directory === "/site")["commit-message"];
  assert.throws(() => validateDependabot(listedTooling), /npm:\/site changes nothing a club runs/);
});

test("given the PR title workflow, when validating it, then its event permissions and pinned action are closed", () => {
  // given
  const candidate = parse(readFileSync(new URL("../.github/workflows/pr-title-lint.yml", import.meta.url), "utf8"));

  // when / then
  validatePullRequestTitleWorkflow(candidate);
});

test("given the PR title workflow gains code execution or a floating action, when validating, then it fails closed", () => {
  // given
  const source = parse(readFileSync(new URL("../.github/workflows/pr-title-lint.yml", import.meta.url), "utf8"));
  const executable = structuredClone(source);
  executable.jobs.title.steps.push({ run: "echo unsafe" });
  const floating = structuredClone(source);
  floating.jobs.title.steps[0].uses = "amannn/action-semantic-pull-request@v6";
  const baseAuthority = structuredClone(source);
  baseAuthority.on = { pull_request_target: source.on.pull_request };

  // when / then
  assert.throws(() => validatePullRequestTitleWorkflow(executable));
  assert.throws(() => validatePullRequestTitleWorkflow(floating));
  assert.throws(() => validatePullRequestTitleWorkflow(baseAuthority));
});

export function validateCodeOwners(source) {
  const rules = source.split("\n").map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"))
    .map((line) => line.split(/\s+/));
  assert.ok(rules.every(([, ...owners]) => owners.length > 0 && owners.every((o) => o.startsWith("@"))),
    "every CODEOWNERS rule names at least one owner");
  const owned = (path) => rules.some(([pattern]) => path.startsWith(pattern));
  assert.ok(owned("security/"), "security/ has no code owner");
  assert.ok(owned(".github/workflows/"), ".github/workflows/ has no code owner");
}

test("given the code owners, when validating them, then the security record and the workflows are owned", () => {
  // given
  const source = readFileSync(new URL("../.github/CODEOWNERS", import.meta.url), "utf8");

  // when / then
  validateCodeOwners(source);
});

test("given code owners that leave the security record unowned, when validating them, then it fails closed", () => {
  // given
  const withoutSecurity = ".github/workflows/ @someone\n";
  const withoutOwner = "security/\n.github/workflows/ @someone\n";

  // when / then
  assert.throws(() => validateCodeOwners(withoutSecurity), /security\/ has no code owner/);
  assert.throws(() => validateCodeOwners(withoutOwner), /at least one owner/);
});
