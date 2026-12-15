import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { parse } = require("yaml");

const GROUP = "dependencies";
const LOCATIONS = ["docker-compose:/deploy", "docker:/", "github-actions:/", "maven:/", "npm:/acceptance", "npm:/frontend",
  "npm:/lighthouse", "npm:/site"];

export function validateDependabot(candidate) {
  assert.deepEqual(Object.keys(candidate).sort(), ["multi-ecosystem-groups", "updates", "version"]);
  assert.equal(candidate.version, 2);
  assert.deepEqual(candidate["multi-ecosystem-groups"], {
    [GROUP]: {
      schedule: { interval: "weekly", day: "monday", time: "05:00", timezone: "Europe/Berlin" },
      "commit-message": { prefix: "fix" },
      "update-types": ["minor", "patch"]
    }
  }, "one pull request every Monday morning carries every minor and patch update; a breaking major must not hold the rest back");
  assert.ok(Array.isArray(candidate.updates));
  const locations = candidate.updates.map((update) => {
    assert.deepEqual(Object.keys(update).sort(), Object.keys(update).filter((key) =>
      ["directory", "multi-ecosystem-group", "package-ecosystem", "patterns"].includes(key)).sort(),
      "Dependabot refuses the whole file when a group-only option such as a schedule, prefix or pull request limit sits on an entry");
    assert.equal(typeof update["package-ecosystem"], "string");
    assert.equal(typeof update.directory, "string");
    assert.equal(update["multi-ecosystem-group"], GROUP, `${update["package-ecosystem"]}:${update.directory} joins the weekly group`);
    assert.deepEqual(update.patterns, ["*"], `${update["package-ecosystem"]}:${update.directory} brings every dependency`);
    return `${update["package-ecosystem"]}:${update.directory}`;
  });
  assert.deepEqual(locations.sort(), LOCATIONS);
}

const STRICT = "github.event.pull_request.user.login != 'dependabot[bot]'";
const DEPENDABOT = "github.event.pull_request.user.login == 'dependabot[bot]'";

export function validatePullRequestTitleWorkflow(candidate) {
  assert.deepEqual(Object.keys(candidate).sort(), ["jobs", "name", "on", "permissions"]);
  assert.deepEqual(candidate.on, { pull_request: { types: ["opened", "edited", "reopened", "synchronize"] } },
    "GitHub refuses pull_request_target on public repositories by default, so the required check would never start");
  assert.deepEqual(candidate.permissions, { "pull-requests": "read" });
  assert.deepEqual(Object.keys(candidate.jobs), ["title"]);
  const title = candidate.jobs.title;
  assert.deepEqual(Object.keys(title).sort(), ["name", "runs-on", "steps"]);
  assert.equal(title["runs-on"], "ubuntu-latest");
  assert.equal(title.steps.length, 2);
  for (const step of title.steps) {
    assert.match(step.uses, /^amannn\/action-semantic-pull-request@[a-f0-9]{40}$/);
    assert.deepEqual(Object.keys(step).sort(), ["env", "if", "uses", "with"]);
    assert.deepEqual(step.env, { GITHUB_TOKEN: "${{ secrets.GITHUB_TOKEN }}" });
  }
  const [strict, dependabot] = title.steps;
  assert.equal(strict.if, STRICT);
  assert.deepEqual(strict.with, { validateSingleCommit: true, validateSingleCommitMatchesPrTitle: true },
    "a single commit whose subject differs from the title lands in the squash body and release-please lists it a second time");
  assert.equal(dependabot.if, DEPENDABOT);
  assert.deepEqual(dependabot.with, { validateSingleCommit: false },
    "Dependabot's grouped commit holds one header per ecosystem, so only its title is checked");
}

test("given Dependabot metadata, when validating it, then every ecosystem joins one weekly group", () => {
  // given
  const candidate = parse(readFileSync(new URL("../.github/dependabot.yml", import.meta.url), "utf8"));

  // when / then
  validateDependabot(candidate);
});

test("given Dependabot metadata loses an ecosystem or gains an unknown root field, when validating, then it fails closed", () => {
  // given
  const source = parse(readFileSync(new URL("../.github/dependabot.yml", import.meta.url), "utf8"));
  const missing = structuredClone(source);
  missing.updates = missing.updates.filter((update) => update.directory !== "/acceptance");
  const open = { ...structuredClone(source), command: "ignored" };

  // when / then
  assert.throws(() => validateDependabot(missing));
  assert.throws(() => validateDependabot(open));
});

test("given the weekly group drifts, when validating, then every minor and patch update stays in it", () => {
  // given
  const source = parse(readFileSync(new URL("../.github/dependabot.yml", import.meta.url), "utf8"));
  const groupMutations = [
    (group) => { group["update-types"].push("major"); },
    (group) => { delete group["update-types"]; },
    (group) => { group["commit-message"] = { prefix: "ci" }; },
    (group) => { group.schedule = { interval: "daily" }; },
    (group) => { group.labels = ["dependencies"]; }
  ];
  const updateMutations = [
    (update) => { delete update["multi-ecosystem-group"]; },
    (update) => { update["multi-ecosystem-group"] = "tooling"; },
    (update) => { update.patterns = ["vite"]; },
    (update) => { update.schedule = { interval: "weekly" }; },
    (update) => { update["commit-message"] = { prefix: "ci" }; },
    (update) => { update.groups = { routine: { patterns: ["*"] } }; },
    (update) => { update.ignore = [{ "dependency-name": "*", "update-types": ["version-update:semver-patch"] }]; },
    (update) => { update["open-pull-requests-limit"] = 5; }
  ];

  // when / then
  for (const mutate of groupMutations) {
    const candidate = structuredClone(source);
    mutate(candidate["multi-ecosystem-groups"].dependencies);
    assert.throws(() => validateDependabot(candidate), /one pull request every Monday morning/);
  }
  for (const mutate of updateMutations) {
    const candidate = structuredClone(source);
    mutate(candidate.updates.find((update) => update.directory === "/frontend"));
    assert.throws(() => validateDependabot(candidate));
  }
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
  floating.jobs.title.steps[1].uses = "amannn/action-semantic-pull-request@v6";
  const everyoneExempt = structuredClone(source);
  everyoneExempt.jobs.title.steps[0].if = "false";
  const exemptionWidened = structuredClone(source);
  exemptionWidened.jobs.title.steps[1].if = "always()";
  const strictStepLoosened = structuredClone(source);
  strictStepLoosened.jobs.title.steps[0].with = { validateSingleCommit: true };
  const dependabotMatched = structuredClone(source);
  dependabotMatched.jobs.title.steps[1].with = { validateSingleCommit: true, validateSingleCommitMatchesPrTitle: true };
  const baseAuthority = structuredClone(source);
  baseAuthority.on = { pull_request_target: source.on.pull_request };

  // when / then
  assert.throws(() => validatePullRequestTitleWorkflow(executable));
  assert.throws(() => validatePullRequestTitleWorkflow(floating));
  assert.throws(() => validatePullRequestTitleWorkflow(baseAuthority));
  assert.throws(() => validatePullRequestTitleWorkflow(everyoneExempt));
  assert.throws(() => validatePullRequestTitleWorkflow(exemptionWidened));
  assert.throws(() => validatePullRequestTitleWorkflow(strictStepLoosened), /release-please lists it a second time/);
  assert.throws(() => validatePullRequestTitleWorkflow(dependabotMatched), /only its title is checked/);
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
