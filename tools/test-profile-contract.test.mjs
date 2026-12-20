import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { ciJobsForProfiles, loadProfileContract, localTasksForProfiles,
  validateContract } from "./test-profile-contract.mjs";

test("given the leading Node release, when Maven builds the frontend, then it checks the Node on PATH instead of pinning one", () => {
  // given
  const pom = readFileSync(new URL("../pom.xml", import.meta.url), "utf8");

  // when / then
  assert.doesNotMatch(pom, /<node\.version>|<npm\.version>|frontend-maven-plugin/, "the pom carries no Node copy of its own");
  assert.match(pom,
    /<id>node-release<\/id>[\s\S]{0,300}<executable>node<\/executable>\s*<arguments><argument>\.\.\/tools\/node-toolchain\.mjs<\/argument><argument>--check<\/argument>/,
    "the build stops on a Node of another major before npm runs");
});

test("given every workflow and action, when they install Node, then the version comes from the leading release", () => {
  // given
  const directories = [".github/workflows", ...readdirSync(new URL("../.github/actions/", import.meta.url))
    .map((name) => `.github/actions/${name}`)];
  const files = directories.flatMap((directory) => readdirSync(new URL(`../${directory}/`, import.meta.url))
    .filter((name) => /\.ya?ml$/.test(name)).map((name) => `${directory}/${name}`));

  // when
  const literal = files.flatMap((file) => [...readFileSync(new URL(`../${file}`, import.meta.url), "utf8")
    .matchAll(/node-version:\s*(.+)/g)].map((match) => [file, match[1].trim()]))
    .filter(([, value]) => value !== "${{ steps.release.outputs.node }}");

  // then
  assert.ok(files.includes(".github/actions/leading-node/action.yml"), "the actions are scanned");
  assert.deepEqual(literal, [], "a Node version written anywhere else is a copy Dependabot leaves behind");
});

test("given combined reduced profiles, when resolving coverage, then jobs and tasks form stable unions", () => {
  // given
  const contract = loadProfileContract();

  // when
  const jobs = ciJobsForProfiles(contract, ["backend", "frontend"]);
  const tasks = localTasksForProfiles(contract, ["backend", "frontend"]);

  // then
  assert.deepEqual(jobs, ["backend", "frontend", "browser_visual", "browser", "tooling", "security", "gates"]);
  assert.equal(tasks[0].label, "backend");
  assert.equal(tasks.at(-1).label, "tooling-test");
  assert.equal(new Set(tasks.map((task) => task.label)).size, tasks.length);
});

test("given the tooling task, when resolving its npm script, then it runs the repository tool tests", () => {
  // given
  const contract = loadProfileContract();
  const frontendPackage = JSON.parse(readFileSync(
    new URL("../frontend/package.json", import.meta.url), "utf8"));

  // when
  const toolingTask = contract.localTaskDefinitions["tooling-test"];

  // then
  assert.equal(toolingTask.workingDirectory, "frontend");
  assert.equal(toolingTask.executable, "npm");
  assert.deepEqual(toolingTask.arguments, ["run", "test:tools"]);
  assert.equal(frontendPackage.scripts["test:tools"], "node ../tools/tool-tests.mjs");
});

test("given a tree the tool policies read, when its profile is selected, then the tooling job runs", () => {
  // given — tests under tools/ read docs/, src/ and frontend/, and a path selects exactly one
  // reduced profile, so the profile has to carry the job or the policy never runs for the change
  const contract = loadProfileContract();

  // when / then
  for (const profile of ["docs", "backend", "frontend"]) {
    assert.ok(ciJobsForProfiles(contract, [profile]).includes("tooling"),
      `${profile} does not run the tooling job`);
    assert.ok(localTasksForProfiles(contract, [profile]).some((task) => task.label === "tooling-test"),
      `${profile} does not run the tooling tests locally`);
  }
});

test("given incomplete full coverage, when validating the contract, then no plan can use it", () => {
  // given
  const partialJobs = structuredClone(loadProfileContract());
  partialJobs.profiles.full.ciJobs = ["backend"];
  const reducedTopology = structuredClone(loadProfileContract());
  reducedTopology.ciJobOrder = ["backend"];
  reducedTopology.profiles.full.ciJobs = ["backend"];
  const emptyTasks = structuredClone(loadProfileContract());
  emptyTasks.profiles.full.localTasks = [];
  const weakenedCommand = structuredClone(loadProfileContract());
  weakenedCommand.localTaskDefinitions["full-without-browser"].arguments = ["verify"];
  const openDifference = structuredClone(loadProfileContract());
  openDifference.coverageDifferences[0].unknown = "value";

  // when / then
  assert.throws(() => validateContract(partialJobs), /full test profile coverage is incomplete/i);
  assert.throws(() => validateContract(reducedTopology), /contract is invalid/i);
  assert.throws(() => validateContract(emptyTasks), /coverage is invalid/i);
  assert.throws(() => validateContract(weakenedCommand), /full local verification task is invalid/i);
  assert.throws(() => validateContract(openDifference), /coverage difference is invalid/i);
});

test("given a profile that runs nothing, when validating the contract, then the empty coverage is refused", () => {
  // given
  const contract = loadProfileContract();
  const withoutJobs = structuredClone(contract);
  const withoutTasks = structuredClone(contract);
  withoutJobs.profiles.docs.ciJobs = [];
  withoutTasks.profiles.docs.localTasks = [];

  // when / then
  assert.throws(() => validateContract(withoutJobs), /coverage is invalid/i);
  assert.throws(() => validateContract(withoutTasks), /coverage is invalid/i);
});

test("given any full profile, when resolving coverage, then only full coverage remains", () => {
  // given
  const contract = loadProfileContract();

  // when
  const jobs = ciJobsForProfiles(contract, ["backend", "full"]);
  const tasks = localTasksForProfiles(contract, ["frontend", "full"]);

  // then
  assert.deepEqual(jobs, ["docs", "backend", "frontend", "browser_visual", "browser", "deployment", "tooling",
    "security", "gates", "clock_shift"]);
  assert.deepEqual(tasks.map((task) => task.label),
    ["workflow-lint", "docs-check", "full-without-browser", "compose-wait-smoke",
      "frontend-e2e", "webkit-reliability", "gate-uat", "gate-mail", "gate-restore", "gate-upgrade",
      "gate-active-security"]);
});

test("given the contract, when its jobs are read, then image-changing profiles select the release gates", () => {
  // given
  const contract = loadProfileContract();

  // when
  const jobsOf = (profile) => ciJobsForProfiles(contract, [profile]);

  // then
  assert.ok(jobsOf("backend").includes("gates"), "a backend change alters the image");
  assert.ok(jobsOf("frontend").includes("gates"), "a frontend change alters the image");
  assert.ok(jobsOf("full").includes("gates"), "a full change runs every gate");
  assert.ok(!jobsOf("docs").includes("gates"), "documentation cannot change the image");
  assert.ok(!jobsOf("tooling").includes("gates"), "gate tools themselves classify as full");
  assert.ok(jobsOf("tooling").includes("clock_shift"), "tool changes run under the shifted clock");
  assert.ok(jobsOf("full").includes("clock_shift"), "a full change runs under the shifted clock");
  assert.ok(!jobsOf("docs").includes("clock_shift"), "documentation runs no tool under a shifted clock");
});

test("given the security environment's tools, when their profile is resolved, then the active gate assesses a qualified package of the change", () => {
  // given
  const contract = loadProfileContract();

  // when
  const tasks = localTasksForProfiles(contract, ["security-tooling"]).map((task) => task.label);

  // then
  assert.deepEqual(tasks, ["frontend-toolchain", "frontend-build", "frontend-package", "tooling-test", "gate-uat",
    "gate-active-security"], "the assessment accepts only an image the uat gate qualified from this package");
  assert.ok(!tasks.includes("full-without-browser") && !tasks.includes("frontend-e2e"),
    "nothing that never loads these tools runs for them");
  assert.deepEqual(ciJobsForProfiles(contract, ["security-tooling"]), ["tooling", "security", "gates", "clock_shift"]);
});
