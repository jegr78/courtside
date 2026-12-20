import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  classifyProtectedChanges, collectLocalChanges, createVerificationWorktree, executeLocalCheck,
  hostNpmCli, localCheckPrerequisites, localVerificationPlans, planTasks, recoverVerificationWorktrees,
  registerVerificationSignalCleanup, renderLocalCheckPlan, reusableLocalCheckResult
} from "./local-check.mjs";
import { classifyChanges } from "./test-profile-classifier.mjs";
import { loadProfileContract, localTasksForProfiles } from "./test-profile-contract.mjs";

test("when loading the production runner, then no changed-worktree classifier executes eagerly", () => {
  // when
  const source = readFileSync(new URL("./local-check.mjs", import.meta.url), "utf8");

  // then
  assert.doesNotMatch(source, /from\s+["']\.\/test-profile-classifier\.mjs["']/);
});

test("given documentation changes, when planning the local check, then the bounded documentation check runs", () => {
  // given
  const changes = [{ status: "M", path: "docs/quality-strategy.md" }];

  // when
  const plan = localCheckPlan(changes);

  // then
  assert.deepEqual(plan.profiles, ["docs"]);
  assert.deepEqual(plan.tasks.map((task) => task.label),
    ["docs-check", "frontend-toolchain", "site-install", "site-build", "tooling-test"]);
});

test("given backend changes, when planning the local check, then Java verification matches CI", () => {
  // given
  const changes = [{ status: "M", path: "src/main/java/org/courtside/CourtsideApplication.java" }];

  // when
  const plan = localCheckPlan(changes);

  // then
  assert.deepEqual(plan.profiles, ["backend"]);
  assert.deepEqual(plan.tasks[0], {
    label: "backend",
    workingDirectory: "repository",
    executable: "maven",
    arguments: ["clean", "verify", "-Pjava-only", "-Dmaven.test.redirectTestOutputToFile=true"]
  });
  assert.deepEqual(plan.tasks.map((task) => task.label),
    ["backend", "frontend-toolchain", "tooling-test"]);
});

test("given frontend changes, when planning the local check, then its tasks match the CI job", () => {
  // given
  const changes = [{ status: "M", path: "frontend/src/App.tsx" }];

  // when
  const plan = localCheckPlan(changes);

  // then
  assert.deepEqual(plan.profiles, ["frontend"]);
  assert.deepEqual(plan.tasks.map((task) => [task.label, task.executable, task.arguments]), [
    ["frontend-toolchain", "npm", ["ci", "--no-audit"]],
    ["frontend-lint", "npm", ["run", "lint"]],
    ["frontend-test", "npm", ["run", "test:frontend"]],
    ["frontend-build", "npm", ["run", "build"]],
    ["frontend-package", "maven", ["package", "-DskipTests", "-Pjava-only"]],
    ["frontend-e2e", "npm", ["run", "test:e2e"]],
    ["tooling-test", "npm", ["run", "test:tools"]]
  ]);
});

test("given a tooling test changes, when planning locally, then only locked tooling verification runs", () => {
  // when
  const plan = localCheckPlan([{ status: "M", path: "tools/mail-check.test.mjs" }]);

  // then
  assert.deepEqual(plan.profiles, ["tooling"]);
  assert.deepEqual(plan.tasks.map((task) => task.label), ["frontend-toolchain", "tooling-test"]);
});

test("given reviewed GitHub metadata changes, when planning locally, then the declared validators run", () => {
  // when
  const template = localCheckPlan([{ status: "M", path: ".github/ISSUE_TEMPLATE/bug.md" }]);
  const dependabot = localCheckPlan([{ status: "M", path: ".github/dependabot.yml" }]);

  // then
  assert.deepEqual(template.profiles, ["docs"]);
  assert.deepEqual(template.tasks.map((task) => task.label),
    ["docs-check", "frontend-toolchain", "site-install", "site-build", "tooling-test"]);
  assert.deepEqual(dependabot.profiles, ["tooling"]);
  assert.deepEqual(dependabot.tasks.map((task) => task.label), ["frontend-toolchain", "tooling-test"]);
});

test("given backend and frontend changes, when planning the local check, then both profiles run", () => {
  // given
  const changes = [
    { status: "M", path: "src/main/java/org/courtside/CourtsideApplication.java" },
    { status: "M", path: "frontend/src/App.tsx" }
  ];

  // when
  const plan = localCheckPlan(changes);

  // then
  assert.deepEqual(plan.profiles, ["backend", "frontend"]);
  assert.equal(plan.tasks[0].label, "backend");
  assert.equal(plan.tasks.at(-1).label, "tooling-test");
});

test("given added documentation, when planning the local check, then it uses the bounded docs task", () => {
  // when
  const added = localCheckPlan([{ status: "A", path: "docs/new.md" }]);

  // then
  assert.deepEqual(added.profiles, ["docs"]);
  assert.deepEqual(added.tasks.map((task) => task.label),
    ["docs-check", "frontend-toolchain", "site-install", "site-build", "tooling-test"]);
});

test("given an added e2e specification, when planning locally, then the complete frontend path runs", () => {
  // when
  const plan = localCheckPlan([{ status: "A", path: "frontend/e2e/new-journey.spec.ts" }]);

  // then
  assert.deepEqual(plan.profiles, ["frontend"]);
  assert.deepEqual(plan.tasks.map((task) => task.label), [
    "frontend-toolchain", "frontend-lint", "frontend-test", "frontend-build",
    "frontend-package", "frontend-e2e", "tooling-test"
  ]);
  assert.deepEqual(localCheckPlan([
    { status: "A", path: "frontend/e2e/global-setup.ts" }
  ]).profiles, ["full"]);
});

test("given destructive or unknown changes, when planning the local check, then it fails closed to full", () => {
  // when
  const deleted = localCheckPlan([{ status: "D", path: "docs/old.md" }]);
  const unknown = localCheckPlan([{ status: "M", path: "unclassified.txt" }]);

  // then
  assert.deepEqual(deleted.profiles, ["full"]);
  assert.deepEqual(unknown.profiles, ["full"]);
  assert.deepEqual(deleted.tasks.map((task) => task.label), [
    "workflow-lint", "docs-check", "full-without-browser", "compose-wait-smoke",
    "frontend-e2e", "webkit-reliability", "gate-uat", "gate-mail", "gate-restore", "gate-upgrade",
    "gate-active-security"
  ]);
});

// A documentation change selects the full profile through one path only — a file the classifier
// lists as deciding what the site depends on — and that is exactly when the gate has to run.
test("given a full plan, when its tasks are planned, then the documentation gate runs beside the build",
  () => {
    // when
    const plan = localCheckPlan([{ status: "M", path: "site/.vitepress/config.mts" }]);

    // then
    assert.deepEqual(plan.profiles, ["full"]);
    assert.deepEqual(plan.tasks.map((task) => task.label), [
      "workflow-lint", "docs-check", "full-without-browser", "compose-wait-smoke",
      "frontend-e2e", "webkit-reliability", "gate-uat", "gate-mail", "gate-restore", "gate-upgrade",
      "gate-active-security"
    ]);
    assert.deepEqual(plan.tasks.at(2), {
      label: "full-without-browser", workingDirectory: "repository", executable: "maven",
      arguments: ["clean", "verify", "-Dfrontend.e2e.skip=true",
        "-Dmaven.test.redirectTestOutputToFile=true"]
    });
    assert.deepEqual(plan.tasks.at(5), {
      label: "webkit-reliability", workingDirectory: "frontend", executable: "npm",
      arguments: ["run", "reliability:webkit", "--", "--order", "configured"]
    });
  });

// Compared whole rather than by label: a runner that kept the labels and ran something else would
// read as agreement, and the contract is the only other place these commands are written down.
test("given the profile contract, when full is planned, then both declare the same local tasks", () => {
  // given
  const declared = localTasksForProfiles(loadProfileContract(), ["full"]);

  // when
  const planned = planTasks({ profiles: ["full"] }).tasks;

  // then
  assert.deepEqual(planned, declared);
});

test("given no base commit, when the protected classification fails closed, then it plans the same tasks",
  async () => {
    // when
    const classified = await classifyProtectedChanges(
      { baseCommit: null, headCommit: null, changeEvidence: "", fallbackReason: "base-refresh-failed" },
      false);

    // then
    assert.deepEqual(classified.profiles, ["full"]);
    assert.deepEqual(classified.localTasks, [
      {
        label: "workflow-lint", workingDirectory: "repository", executable: "node",
        arguments: ["tools/workflow-lint.mjs", "--check"]
      },
      {
        label: "docs-check", workingDirectory: "repository", executable: "node",
        arguments: ["tools/docs-check.mjs", "--check"]
      },
      {
        label: "full-without-browser", workingDirectory: "repository", executable: "maven",
        arguments: ["clean", "verify", "-Dfrontend.e2e.skip=true",
          "-Dmaven.test.redirectTestOutputToFile=true"]
      },
      {
        label: "compose-wait-smoke", workingDirectory: "repository", executable: "node",
        arguments: ["tools/compose-wait-smoke.mjs"]
      },
      {
        label: "frontend-e2e", workingDirectory: "frontend", executable: "npm",
        arguments: ["run", "test:e2e"]
      },
      {
        label: "webkit-reliability", workingDirectory: "frontend", executable: "npm",
        arguments: ["run", "reliability:webkit", "--", "--order", "configured"]
      },
      ...["uat", "mail", "restore", "upgrade", "active-security"].map((gate) => ({
        label: `gate-${gate}`, workingDirectory: "repository", executable: "node",
        arguments: ["tools/local-release-gates.mjs", gate]
      }))
    ]);
  });

test("given a reduced change, when full is requested, then the local plan only escalates", () => {
  // given
  const changes = [{ status: "M", path: "docs/quality-strategy.md" }];

  // when
  const plan = localCheckPlan(changes, { forceFull: true });

  // then
  assert.deepEqual(plan.profiles, ["full"]);
  assert.equal(plan.reasons[0].code, "manual-full");
});

test("given committed changes, when collecting evidence, then the pinned commit diff is classified", () => {
  // given
  const calls = [];
  const git = (arguments_) => {
    calls.push(arguments_);
    if (arguments_[0] === "fetch") return "";
    if (arguments_[0] === "merge-base") return `${"a".repeat(40)}\n`;
    if (arguments_[0] === "rev-parse") return `${"b".repeat(40)}\n`;
    if (arguments_[0] === "status") return "";
    if (arguments_[0] === "diff" && arguments_.includes("--check")) return "";
    if (arguments_[0] === "diff" && arguments_.includes("--name-status")) {
      return "M\0src/main/java/org/courtside/CourtsideApplication.java\0";
    }
    if (arguments_[0] === "diff") return "tracked-content";
    throw new Error(`Unexpected git call: ${arguments_.join(" ")}`);
  };

  // when
  const evidence = collectLocalChanges(git);

  // then
  assert.equal(evidence.baseCommit, "a".repeat(40));
  assert.equal(evidence.headCommit, "b".repeat(40));
  assert.match(evidence.changeFingerprint, /^[a-f0-9]{64}$/);
  assert.equal(evidence.changeEvidence,
    "M\0src/main/java/org/courtside/CourtsideApplication.java\0");
  assert.ok(calls.some((arguments_) => arguments_[0] === "diff" && arguments_.includes("--check")));
});

test("given an uncommitted working tree, when collecting evidence, then verification refuses an unstable source", () => {
  // given
  const git = (arguments_) => {
    if (arguments_[0] === "fetch") return "";
    if (arguments_[0] === "merge-base") return `${"a".repeat(40)}\n`;
    if (arguments_[0] === "rev-parse") return `${"b".repeat(40)}\n`;
    if (arguments_[0] === "status") return " M CLAUDE.md\0";
    throw new Error(`Unexpected git call: ${arguments_.join(" ")}`);
  };

  // when / then
  assert.throws(() => collectLocalChanges(git), /commit all changes/i);
});

test("given origin cannot be refreshed, when collecting evidence, then the caller receives a full fallback", () => {
  // given
  const git = (arguments_) => {
    if (arguments_[0] === "fetch") throw new Error("offline");
    if (arguments_[0] === "rev-parse") return `${"b".repeat(40)}\n`;
    if (arguments_[0] === "status") return "";
    if (arguments_[0] === "diff") return "";
    if (arguments_[0] === "ls-files") return "";
    throw new Error(`Unexpected git call: ${arguments_.join(" ")}`);
  };

  // when
  const evidence = collectLocalChanges(git);

  // then
  assert.equal(evidence.fallbackReason, "base-refresh-failed");
  assert.equal(evidence.baseCommit, null);
  assert.equal(evidence.changeEvidence, "");
  assert.match(evidence.changeFingerprint, /^[a-f0-9]{64}$/);
});

test("given a recorded head, when creating its verification worktree, then checkout and cleanup use that commit", () => {
  // given
  const calls = [];
  const git = (arguments_) => {
    calls.push(arguments_);
    return "";
  };

  // when
  const pinned = createVerificationWorktree({ headCommit: "b".repeat(40) }, git, "r".repeat(64));
  const path = pinned.path;
  pinned.release();

  // then
  assert.equal(pinned.path, path);
  assert.deepEqual(calls[0], ["worktree", "list", "--porcelain"]);
  assert.deepEqual(calls[1], ["worktree", "add", "--detach", path, "b".repeat(40)]);
  assert.deepEqual(calls[2], ["worktree", "remove", "--force", path]);
});

test("given registered and unregistered worktrees, when recovering, then only dead owned candidates are removed", () => {
  // given
  const stale = mkdtempSync(join(tmpdir(), "courtside-verification-"));
  const live = mkdtempSync(join(tmpdir(), "courtside-verification-"));
  const foreign = mkdtempSync(join(tmpdir(), "courtside-verification-"));
  const unregistered = mkdtempSync(join(tmpdir(), "courtside-verification-"));
  const wrongRepository = mkdtempSync(join(tmpdir(), "courtside-verification-"));
  const stalePath = realpathSync(stale);
  const livePath = realpathSync(live);
  const foreignPath = realpathSync(foreign);
  const unregisteredPath = realpathSync(unregistered);
  const wrongRepositoryPath = realpathSync(wrongRepository);
  const staleOwner = `${stalePath}.courtside-verification-owner.json`;
  const liveOwner = `${livePath}.courtside-verification-owner.json`;
  const unregisteredOwner = `${unregisteredPath}.courtside-verification-owner.json`;
  const wrongRepositoryOwner = `${wrongRepositoryPath}.courtside-verification-owner.json`;
  const repositoryId = "r".repeat(64);
  writeFileSync(staleOwner,
    `${JSON.stringify({ schemaVersion: 2, repositoryId, pid: 101 })}\n`);
  writeFileSync(liveOwner,
    `${JSON.stringify({ schemaVersion: 2, repositoryId, pid: 202 })}\n`);
  writeFileSync(unregisteredOwner,
    `${JSON.stringify({ schemaVersion: 2, repositoryId, pid: 303 })}\n`);
  writeFileSync(wrongRepositoryOwner,
    `${JSON.stringify({ schemaVersion: 2, repositoryId: "x".repeat(64), pid: 404 })}\n`);
  const calls = [];
  const git = (arguments_) => {
    calls.push(arguments_);
    if (arguments_[1] === "list") {
      return `worktree ${stalePath}\nHEAD a\n\nworktree ${livePath}\nHEAD b\n\nworktree ${foreignPath}\nHEAD c\n`;
    }
    return "";
  };

  try {
    // when
    recoverVerificationWorktrees(git, (pid) => pid === 202, repositoryId);

    // then
    assert.deepEqual(calls.filter((call) => call[1] === "remove"), [
      ["worktree", "remove", "--force", stalePath]
    ]);
    assert.equal(existsSync(stalePath), false);
    assert.equal(existsSync(staleOwner), false);
    assert.equal(existsSync(unregisteredPath), false);
    assert.equal(existsSync(unregisteredOwner), false);
    assert.doesNotThrow(() => readFileSync(liveOwner));
    assert.equal(existsSync(foreignPath), true);
    assert.equal(existsSync(wrongRepositoryPath), true);
    assert.equal(existsSync(wrongRepositoryOwner), true);
  } finally {
    rmSync(stale, { recursive: true, force: true });
    rmSync(live, { recursive: true, force: true });
    rmSync(foreign, { recursive: true, force: true });
    rmSync(unregistered, { recursive: true, force: true });
    rmSync(wrongRepository, { recursive: true, force: true });
    rmSync(staleOwner, { force: true });
    rmSync(liveOwner, { force: true });
    rmSync(unregisteredOwner, { force: true });
    rmSync(wrongRepositoryOwner, { force: true });
  }
});

test("given a verification signal, when handling it, then cleanup is idempotent and the signal is preserved", () => {
  // given
  const process_ = new EventEmitter();
  process_.pid = 303;
  const signals = [];
  process_.kill = (pid, signal) => signals.push([pid, signal]);
  let releases = 0;
  const unregister = registerVerificationSignalCleanup(() => releases++, process_);

  // when
  process_.emit("SIGINT");
  process_.emit("SIGINT");
  unregister();

  // then
  assert.equal(releases, 1);
  assert.deepEqual(signals, [[303, "SIGINT"]]);
  assert.equal(process_.listenerCount("SIGINT"), 0);
  assert.equal(process_.listenerCount("SIGTERM"), 0);
});

test("given supported platforms, when resolving tasks, then commands remain shell-free or fixed", () => {
  // given
  const tasks = localCheckPlan([{ status: "M", path: "frontend/src/App.tsx" }]).tasks;

  // when
  const posix = localVerificationPlans(tasks, "linux", "/repo", "/usr/bin/node", "/usr/lib/node_modules/npm/bin/npm-cli.js");
  const windows = localVerificationPlans(tasks, "win32", "C:/repo", "C:/node/node.exe", "C:/node/node_modules/npm/bin/npm-cli.js");

  // then
  assert.equal(posix[0].command, "/usr/bin/node", "npm runs on the host's Node, never one Maven unpacked");
  assert.deepEqual(posix[0].arguments, ["/usr/lib/node_modules/npm/bin/npm-cli.js", "ci", "--no-audit"]);
  assert.equal(posix[0].shell, false);
  assert.equal(windows[0].command, "C:/node/node.exe");
  assert.equal(windows[0].shell, false);
  const maven = windows.find((plan) => plan.label === "frontend-package");
  assert.equal(maven.command, "cmd.exe");
  assert.match(maven.arguments.at(-1), /^"C:\/repo\/mvnw\.cmd" /);

  const docs = localVerificationPlans(localCheckPlan([
    { status: "M", path: "docs/quality-strategy.md" }
  ]).tasks, "win32", "C:/repo", "C:/node/node.exe", "C:/node/node_modules/npm/bin/npm-cli.js");
  assert.equal(docs[0].command, "C:/node/node.exe");
  assert.deepEqual(docs[0].arguments, ["tools/docs-check.mjs", "--check"]);
});

test("given npm beside the running Node, when locating it, then that copy is used", () => {
  // given
  const exists = (path) => path === "/usr/lib/node_modules/npm/bin/npm-cli.js";

  // when
  const cli = hostNpmCli("/usr/bin/node", "linux", { exists, environment: {} });

  // then
  assert.equal(cli, "/usr/lib/node_modules/npm/bin/npm-cli.js");
});

test("given npm only on PATH, as Homebrew links it, when locating it, then its script is followed", () => {
  // given
  const exists = (path) => path === "/opt/homebrew/bin/npm";
  const realpath = (path) => path === "/opt/homebrew/bin/npm" ? "/opt/homebrew/lib/node_modules/npm/bin/npm-cli.js" : path;

  // when
  const cli = hostNpmCli("/opt/homebrew/Cellar/node/26.15.1/bin/node", "darwin",
    { exists, realpath, environment: { PATH: "/usr/bin:/opt/homebrew/bin" } });

  // then
  assert.equal(cli, "/opt/homebrew/lib/node_modules/npm/bin/npm-cli.js");
});

test("given no npm anywhere, when locating it, then the failure names the Node it looked beside", () => {
  // when / then
  assert.throws(() => hostNpmCli("/usr/bin/node", "linux", { exists: () => false, environment: { PATH: "/usr/bin" } }),
    /npm[\s\S]*\/usr\/bin\/node/);
});

test("given selected tasks, when checking prerequisites, then docs avoid Java and Docker", () => {
  // when / then
  assert.deepEqual(localCheckPrerequisites(["docs-check"]), { java: false, docker: false });
  assert.deepEqual(localCheckPrerequisites(["frontend-toolchain", "tooling-test"]),
    { java: true, docker: false });
  assert.deepEqual(localCheckPrerequisites(["backend"]), { java: true, docker: true });
  assert.deepEqual(localCheckPrerequisites(["frontend-e2e"]), { java: true, docker: true });
  assert.deepEqual(localCheckPrerequisites(["full-without-browser"]), { java: true, docker: true });
  assert.deepEqual(localCheckPrerequisites(["compose-wait-smoke"]), { java: true, docker: true });
});

test("given a plan-only check, when executing it, then prerequisites and tasks do not run", async () => {
  // given
  const events = [];
  const git = gitFor([{ status: "M", path: "src/main/java/org/courtside/CourtsideApplication.java" }]);

  // when
  const record = await executeLocalCheck({ planOnly: true, forceFull: false }, {
    git,
    classify: async () => backendPlan(),
    output: { write: () => {} },
    beforeRun: () => events.push("before"),
    execute: () => events.push("execute"),
    writeResult: (candidate) => events.push(candidate.outcome)
  });

  // then
  assert.equal(record.outcome, "planned");
  assert.deepEqual(events, ["planned"]);
});

test("given a selected check, when every task passes, then the retained result is passed", async () => {
  // given
  const events = [];
  const records = [];
  const git = gitFor([{ status: "M", path: "src/main/java/org/courtside/CourtsideApplication.java" }]);

  // when
  const record = await executeLocalCheck({ planOnly: false, forceFull: false }, {
    git,
    runtimeFingerprint: "d".repeat(64),
    readResult: () => null,
    classify: async () => backendPlan(),
    output: { write: () => {} },
    beforeRun: () => events.push("before"),
    createWorktree: () => ({ path: "/pinned", release: () => events.push("release") }),
    execute: (plan) => {
      assert.ok(plan.workingDirectory === "/pinned" || plan.workingDirectory.startsWith("/pinned/"),
        plan.workingDirectory);
      events.push(plan.label);
    },
    writeResult: (candidate) => records.push(structuredClone(candidate))
  });

  // then
  assert.equal(record.outcome, "passed");
  assert.deepEqual(events, ["before", "backend", "frontend-toolchain", "tooling-test", "release"]);
  assert.deepEqual(records.map((candidate) => candidate.outcome), ["running", "passed"]);
});

test("given a failing selected task, when executing it, then the retained result fails closed", async () => {
  // given
  const records = [];
  const git = gitFor([{ status: "M", path: "src/main/java/org/courtside/CourtsideApplication.java" }]);

  // when / then
  await assert.rejects(() => executeLocalCheck({ planOnly: false, forceFull: false }, {
    git,
    runtimeFingerprint: "d".repeat(64),
    readResult: () => null,
    classify: async () => backendPlan(),
    output: { write: () => {} },
    createWorktree: () => ({ path: "/pinned", release: () => records.push({ outcome: "released" }) }),
    execute: () => { throw new Error("backend failed"); },
    writeResult: (candidate) => records.push(structuredClone(candidate))
  }), /backend failed/);
  assert.deepEqual(records.map((candidate) => candidate.outcome), ["running", "released", "failed"]);
  assert.equal(records.at(-1).failure, "backend failed");
});

test("given a protected base, when classifying, then its classifier runs from an isolated worktree", async () => {
  // given
  const calls = [];
  const evidence = {
    baseCommit: "a".repeat(40),
    headCommit: "b".repeat(40),
    fallbackReason: null,
    changeEvidence: "M\0docs/quality-strategy.md\0",
    changeFingerprint: "c".repeat(64)
  };
  const git = (arguments_) => calls.push(arguments_);
  const loadClassifier = async (url) => {
    calls.push(["load", url]);
    if (url.includes("local-check.mjs")) {
      return { planTasks: (classified) => ({ ...classified, tasks: [] }) };
    }
    return {
      parseNameStatus: (value) => {
        calls.push(["parse", value]);
        return [{ status: "M", path: "docs/quality-strategy.md" }];
      },
      classifyChangesAtCommits: (changes, labels, commits) => {
        calls.push(["classify", commits.baseCommit, commits.headCommit, commits.git]);
        return localCheckPlan(changes, { forceFull: labels.includes("ci:full") });
      }
    };
  };

  // when
  const plan = await classifyProtectedChanges(evidence, true, git, loadClassifier);

  // then
  assert.deepEqual(plan.profiles, ["full"]);
  assert.deepEqual(calls[0].slice(0, 3), ["worktree", "add", "--detach"]);
  assert.equal(calls[0][4], "a".repeat(40));
  assert.equal(calls[1][0], "load");
  assert.match(calls[1][1], /tools\/test-profile-classifier\.mjs\?base=a{40}$/);
  assert.deepEqual(calls[2], ["parse", evidence.changeEvidence]);
  assert.deepEqual(calls[3].slice(0, 3), ["classify", "a".repeat(40), "b".repeat(40)]);
  assert.equal(calls[3][3], git);
  assert.equal(calls[4][0], "load");
  assert.match(calls[4][1], /tools\/local-check\.mjs\?base=a{40}$/);
  assert.deepEqual(calls[5].slice(0, 3), ["worktree", "remove", "--force"]);
});

test("given a planned local check, when rendering it, then the profiles tasks and evidence are all named", () => {
  // given
  const planned = {
    baseCommit: "a".repeat(40),
    headCommit: "b".repeat(40),
    fallbackReason: null,
    profiles: ["docs", "tooling"],
    tasks: ["docs-check", "tooling-test"]
  };
  const fallback = { ...planned, fallbackReason: "base-refresh-failed", profiles: ["full"], tasks: [] };

  // when
  const rendered = renderLocalCheckPlan(planned);
  const renderedFallback = renderLocalCheckPlan(fallback);

  // then
  assert.match(rendered, /^Local profiles: docs \+ tooling$/m);
  assert.match(rendered, /^Change evidence: a{40}\.\.b{40}$/m);
  assert.match(rendered, /^Tasks: docs-check, tooling-test$/m);
  assert.match(rendered, /^Result: .*build\/local-check\/result\.json$/m);
  assert.match(renderedFallback, /^Change evidence: full fallback: base-refresh-failed$/m);
  assert.match(renderedFallback, /^Tasks: diff-check only$/m);
});

test("given a protected base classifier, when classifying locally, then its answer decides the run", async () => {
  // given
  const evidence = {
    baseCommit: "a".repeat(40),
    headCommit: "b".repeat(40),
    fallbackReason: null,
    changeEvidence: "M\0docs/quality-strategy.md\0",
    changeFingerprint: "c".repeat(64)
  };
  const git = () => {};
  const loadClassifier = async (url) => url.includes("local-check.mjs")
    ? await import("./local-check.mjs")
    : {
      parseNameStatus: () => [{ status: "M", path: "docs/quality-strategy.md" }],
      classifyChangesAtCommits: () => ({ schemaVersion: 1, profiles: ["tooling"], isFull: false, reasons: [] })
    };

  // when
  const plan = await classifyProtectedChanges(evidence, false, git, loadClassifier);

  // then
  assert.deepEqual(plan.profiles, ["tooling"]);
  assert.deepEqual(plan.tasks.map((task) => task.label), ["frontend-toolchain", "tooling-test"]);
});

test("given protected classification fails, when planning locally, then candidate full tasks cannot weaken fallback", async () => {
  // given
  const git = gitFor([{ status: "M", path: "docs/quality-strategy.md" }]);

  // when
  const record = await executeLocalCheck({ planOnly: true, forceFull: false }, {
    git,
    classify: async () => { throw new Error("protected classifier unavailable"); },
    output: { write: () => {} },
    writeResult: () => {}
  });

  // then
  assert.deepEqual(record.profiles, ["full"]);
  assert.deepEqual(record.tasks, [
    "workflow-lint", "docs-check", "full-without-browser", "compose-wait-smoke",
    "frontend-e2e", "webkit-reliability", "gate-uat", "gate-mail", "gate-restore", "gate-upgrade",
    "gate-active-security"
  ]);
  const execution = localVerificationPlans(planTasks({ profiles: ["full"] }).tasks, "linux", "/repo");
  assert.deepEqual(execution.slice(0, 3).map((plan) => plan.arguments), [
    ["tools/workflow-lint.mjs", "--check"],
    ["tools/docs-check.mjs", "--check"],
    ["clean", "verify", "-Dfrontend.e2e.skip=true",
      "-Dmaven.test.redirectTestOutputToFile=true"]
  ]);
  // npm runs through the pinned node, so the CLI path leads the arguments the task itself declares.
  assert.deepEqual(execution.at(5).arguments.slice(-5),
    ["run", "reliability:webkit", "--", "--order", "configured"]);
});

test("given the live tree changes after pinning, when finishing, then the verified commit remains valid", async () => {
  // given
  const records = [];
  const events = [];
  const git = gitFor([{ status: "M", path: "src/main/java/org/courtside/CourtsideApplication.java" }]);

  // when
  const record = await executeLocalCheck({ planOnly: false, forceFull: false }, {
    git,
    runtimeFingerprint: "d".repeat(64),
    readResult: () => null,
    classify: async () => localCheckPlan([
      { status: "M", path: "src/main/java/org/courtside/CourtsideApplication.java" }
    ]),
    output: { write: () => {} },
    createWorktree: () => ({ path: "/pinned", release: () => events.push("release") }),
    execute: (plan) => events.push(plan.label),
    writeResult: (candidate) => records.push(structuredClone(candidate))
  });

  // then
  assert.equal(record.outcome, "passed");
  assert.deepEqual(events, ["backend", "frontend-toolchain", "tooling-test", "release"]);
  assert.deepEqual(records.map((candidate) => candidate.outcome), ["running", "passed"]);
});

test("given an exact passing receipt, when verification is requested again, then expensive tasks are reused", async () => {
  // given
  const git = gitFor([{ status: "M", path: "src/main/java/org/courtside/CourtsideApplication.java" }]);
  const evidence = collectLocalChanges(git);
  const plan = backendPlan();
  const receipt = {
    schemaVersion: 2,
    ...evidence,
    runtimeFingerprint: "d".repeat(64),
    profiles: plan.profiles,
    reasons: plan.reasons,
    tasks: plan.tasks.map((task) => task.label),
    outcome: "passed"
  };
  const events = [];

  // when
  const result = await executeLocalCheck({ planOnly: false, forceFull: false, rerun: false }, {
    git,
    runtimeFingerprint: "d".repeat(64),
    readResult: () => receipt,
    classify: async () => plan,
    output: { write: (value) => events.push(value) },
    createWorktree: () => { throw new Error("a reused receipt must not create a worktree"); },
    execute: () => { throw new Error("a reused receipt must not execute a task"); },
    writeResult: () => { throw new Error("a reused receipt must not overwrite its evidence"); }
  });

  // then
  assert.equal(result, receipt);
  assert.match(events.join(""), /Reusing passed local check/);
});

test("given a changed commit runtime or task plan, when checking a receipt, then verification runs again", () => {
  // given
  const expected = {
    schemaVersion: 2,
    baseCommit: "a".repeat(40),
    headCommit: "b".repeat(40),
    changeFingerprint: "c".repeat(64),
    runtimeFingerprint: "d".repeat(64),
    profiles: ["full"],
    tasks: ["full-without-browser"],
    outcome: "running"
  };

  // when / then
  for (const changed of [
    { ...expected, outcome: "failed" },
    { ...expected, outcome: "passed", headCommit: "e".repeat(40) },
    { ...expected, outcome: "passed", runtimeFingerprint: "e".repeat(64) },
    { ...expected, outcome: "passed", tasks: ["full-without-browser", "frontend-e2e"] }
  ]) assert.equal(reusableLocalCheckResult(changed, expected), false);
});

function gitFor(changes, fingerprint = () => "c".repeat(64)) {
  return (arguments_) => {
    if (arguments_[0] === "fetch") return "";
    if (arguments_[0] === "merge-base") return `${"a".repeat(40)}\n`;
    if (arguments_[0] === "rev-parse") return `${"b".repeat(40)}\n`;
    if (arguments_[0] === "status") return "";
    if (arguments_[0] === "diff" && arguments_.includes("--check")) return "";
    if (arguments_[0] === "diff" && arguments_.includes("--name-status")) {
      return `${changes.flatMap((change) => [change.status, change.path]).join("\0")}\0`;
    }
    if (arguments_[0] === "diff") return fingerprint();
    if (arguments_[0] === "ls-files") return "";
    throw new Error(`Unexpected git call: ${arguments_.join(" ")}`);
  };
}

function backendPlan() {
  return localCheckPlan([
    { status: "M", path: "src/main/java/org/courtside/CourtsideApplication.java" }
  ]);
}

function localCheckPlan(changes, { forceFull = false } = {}) {
  return planTasks(classifyChanges(changes, forceFull ? ["ci:full"] : []));
}

test("given every task the contract declares, when planning commands, then each runs where it says it does",
  () => {
    // given
    const contract = loadProfileContract();
    const declared = Object.entries(contract.localTaskDefinitions)
      .map(([label, definition]) => ({ label, ...definition }));

    // when
    const plans = localVerificationPlans(declared, "linux", "/repo");

    // then
    const expected = { repository: "/repo", frontend: join("/repo", "frontend") };
    assert.deepEqual(
      plans.map(({ label, workingDirectory }) => [label, workingDirectory]),
      declared.map(({ label, workingDirectory }) => [label, expected[workingDirectory]]));
  });

test("given a site task the contract runs from the repository, when planning it, then --prefix resolves the real site",
  () => {
    // given
    const contract = loadProfileContract();
    const siteInstall = { label: "site-install", ...contract.localTaskDefinitions["site-install"] };

    // when
    const [plan] = localVerificationPlans([siteInstall], "linux", "/repo");

    // then
    assert.equal(plan.workingDirectory, "/repo");
    assert.equal(join(plan.workingDirectory, plan.arguments.at(-2)), "/repo/site");
  });

test("given a task naming a directory the runner does not know, when planning it, then the plan is refused",
  () => {
    // given
    const task = {
      label: "site-install",
      workingDirectory: "site",
      executable: "npm",
      arguments: ["--prefix", "site", "ci"]
    };

    // when / then
    assert.throws(() => localVerificationPlans([task], "linux", "/repo"),
      /site-install names no known working directory: site/);
  });

test("given a task naming an inherited property, when planning it, then the plan is refused too", () => {
  // given
  const task = {
    label: "site-install",
    workingDirectory: "constructor",
    executable: "npm",
    arguments: ["--prefix", "site", "ci"]
  };

  // when / then
  assert.throws(() => localVerificationPlans([task], "linux", "/repo"),
    /site-install names no known working directory: constructor/);
});

test("given the Windows maven wrapper, when planning a task, then PATH cannot decide which one runs",
  () => {
    // given
    const task = {
      label: "backend",
      workingDirectory: "repository",
      executable: "maven",
      arguments: ["clean", "verify"]
    };

    // when
    const [plan] = localVerificationPlans([task], "win32", "/repo");

    // then
    assert.equal(plan.command, "cmd.exe");
    assert.equal(plan.arguments.at(-1), `"${join("/repo", "mvnw.cmd")}" clean verify`);
  });

test("given a full classification, when tasks are planned, then the Docker release gates follow the browsers", () => {
  // when
  const labels = planTasks({ profiles: ["full"], reasons: [] }).tasks.map((task) => task.label);

  // then
  assert.deepEqual(labels.slice(-5), ["gate-uat", "gate-mail", "gate-restore", "gate-upgrade", "gate-active-security"]);
  assert.deepEqual(localCheckPrerequisites(labels), { java: true, docker: true });
  for (const gate of labels.slice(-5)) {
    assert.deepEqual(localCheckPrerequisites([gate]), { java: true, docker: true }, `${gate} needs Docker`);
  }
});

test("given a fix for a release line, when collecting evidence, then the change is compared against that branch", () => {
  // given
  const calls = [];
  const changes = gitFor([{ status: "M", path: "site/index.md" }]);
  const git = (arguments_) => {
    calls.push(arguments_);
    return changes(arguments_);
  };

  // when
  const evidence = collectLocalChanges(git, "release/0.1");
  collectLocalChanges(git);

  // then
  assert.deepEqual(calls.filter((arguments_) => ["fetch", "merge-base"].includes(arguments_[0])), [
    ["fetch", "--quiet", "--no-tags", "origin", "+refs/heads/release/0.1:refs/remotes/origin/release/0.1"],
    ["merge-base", "refs/remotes/origin/release/0.1", "HEAD"],
    ["fetch", "--quiet", "--no-tags", "origin", "+refs/heads/main:refs/remotes/origin/main"],
    ["merge-base", "refs/remotes/origin/main", "HEAD"]
  ], "a branch for release/0.1 is verified against release/0.1, and main stays the default");
  assert.equal(evidence.baseBranch, "release/0.1");
});

test("given a base that is no release target, when collecting evidence, then git is never asked", () => {
  // given
  const calls = [];

  // when / then
  for (const base of ["feat/booking", "origin/main", "release/0.1.1", "--upload-pack=x"]) {
    assert.throws(() => collectLocalChanges((arguments_) => calls.push(arguments_), base), /not a release target/);
  }
  assert.deepEqual(calls, []);
});

test("given no change against a release branch, when collecting evidence, then the message names that branch", () => {
  // when / then
  const unchanged = gitFor([]);
  const git = (arguments_) => arguments_.includes("--name-status") ? "" : unchanged(arguments_);
  assert.throws(() => collectLocalChanges(git, "release/0.1"), /No local changes exist relative to origin\/release\/0\.1/);
});

test("given a receipt verified against another base branch, when checking it, then verification runs again", () => {
  // given
  const expected = { schemaVersion: 2, baseBranch: "release/0.1", baseCommit: "a".repeat(40),
    headCommit: "b".repeat(40), changeFingerprint: "c".repeat(64), runtimeFingerprint: "d".repeat(64),
    profiles: ["full"], tasks: ["full-without-browser"], outcome: "running" };

  // when / then
  assert.equal(reusableLocalCheckResult({ ...expected, outcome: "passed", baseBranch: "main" }, expected), false,
    "a run against main does not verify the branch's pairing with release/0.1");
  assert.equal(reusableLocalCheckResult({ ...expected, outcome: "passed" }, expected), true);
});

test("given a check with a base branch, when executing it, then the record names the branch it was verified against",
  async () => {
    // when
    const record = await executeLocalCheck({ planOnly: true, forceFull: false, base: "release/0.1" }, {
      git: gitFor([{ status: "M", path: "src/main/java/org/courtside/CourtsideApplication.java" }]),
      classify: async () => backendPlan(),
      output: { write: () => {} },
      writeResult: () => {}
    });

    // then
    assert.equal(record.baseBranch, "release/0.1");
  });
