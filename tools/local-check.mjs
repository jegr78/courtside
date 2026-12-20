import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync,
  writeFileSync
} from "node:fs";
import { arch, platform, release, tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkNodeRelease, repositoryNodeRelease } from "./node-toolchain.mjs";
import { remoteRefOf, targetBranch } from "./release-line.mjs";
import { loadProfileContract, localTasksForProfiles } from "./test-profile-contract.mjs";

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const resultFile = join(repository, "build", "local-check", "result.json");
const verificationOwnerFile = ".courtside-verification-owner.json";
// Read from here rather than from the contract, so a weakened definition there cannot reduce what a
// full verification runs — which is also why the documentation gate is repeated instead of resolved.
const protectedFullTasks = [
  {
    label: "workflow-lint",
    workingDirectory: "repository",
    executable: "node",
    arguments: ["tools/workflow-lint.mjs", "--check"]
  },
  {
    label: "docs-check",
    workingDirectory: "repository",
    executable: "node",
    arguments: ["tools/docs-check.mjs", "--check"]
  },
  {
    label: "full-without-browser",
    workingDirectory: "repository",
    executable: "maven",
    arguments: ["clean", "verify", "-Dfrontend.e2e.skip=true",
      "-Dmaven.test.redirectTestOutputToFile=true"]
  },
  {
    label: "compose-wait-smoke",
    workingDirectory: "repository",
    executable: "node",
    arguments: ["tools/compose-wait-smoke.mjs"]
  },
  {
    label: "frontend-e2e",
    workingDirectory: "frontend",
    executable: "npm",
    arguments: ["run", "test:e2e"]
  },
  {
    label: "webkit-reliability",
    workingDirectory: "frontend",
    executable: "npm",
    arguments: ["run", "reliability:webkit", "--", "--order", "configured"]
  },
  ...["uat", "mail", "restore", "upgrade", "active-security"].map((gate) => ({
    label: `gate-${gate}`,
    workingDirectory: "repository",
    executable: "node",
    arguments: ["tools/local-release-gates.mjs", gate]
  }))
];

export function planTasks(classified) {
  const tasks = classified.localTasks
    ?? classified.tasks
    ?? (classified.profiles.includes("full") ? protectedFullTasks
      : localTasksForProfiles(loadProfileContract(), classified.profiles));
  return { ...classified, tasks: structuredClone(tasks) };
}

export function collectLocalChanges(git = runGit, base = "main") {
  const baseRef = remoteRefOf(base);
  let baseCommit;
  let fallbackReason = null;
  try {
    git(["fetch", "--quiet", "--no-tags", "origin", `+refs/heads/${targetBranch(base)}:${baseRef}`]);
    baseCommit = git(["merge-base", baseRef, "HEAD"]).trim();
  } catch {
    baseCommit = null;
    fallbackReason = "base-refresh-failed";
  }
  return { baseBranch: base, ...collectLocalState(git, baseCommit, fallbackReason, base) };
}

function collectLocalState(git, baseCommit, fallbackReason, base) {
  const headCommit = git(["rev-parse", "HEAD"]).trim();
  if ((baseCommit !== null && !/^[a-f0-9]{40}$/.test(baseCommit))
      || !/^[a-f0-9]{40}$/.test(headCommit)) {
    throw new Error("Git did not return trustworthy commit identities");
  }
  if (git(["status", "--porcelain=v1", "-z", "--untracked-files=all"]).length > 0) {
    throw new Error("Commit all changes before running the final local verification");
  }
  const comparison = baseCommit ?? "HEAD";
  git(["diff", "--check", comparison, headCommit, "--"]);
  const changeEvidence = git(["diff", "--name-status", "-z", "--find-renames",
    comparison, headCommit, "--"]);
  if (changeEvidence.length === 0 && fallbackReason === null) {
    throw new Error(`No local changes exist relative to origin/${base}`);
  }
  const fingerprint = createHash("sha256")
    .update(baseCommit ?? "")
    .update("\0")
    .update(headCommit)
    .update("\0")
    .update(changeEvidence)
    .update("\0")
    .update(git(["diff", "--binary", "--full-index", comparison, headCommit, "--"]));
  return {
    baseCommit,
    headCommit,
    fallbackReason,
    changeEvidence,
    changeFingerprint: fingerprint.digest("hex")
  };
}

// A Node that was installed by a package manager links npm on PATH rather than beside its binary.
export function hostNpmCli(node, platform = process.platform, { exists = existsSync, realpath = realpathSync,
  environment = process.env } = {}) {
  const beside = platform === "win32"
    ? join(dirname(node), "node_modules", "npm", "bin", "npm-cli.js")
    : join(dirname(dirname(node)), "lib", "node_modules", "npm", "bin", "npm-cli.js");
  if (exists(beside)) return beside;
  const separator = platform === "win32" ? ";" : ":";
  for (const directory of (environment.PATH ?? environment.Path ?? "").split(separator).filter((entry) => isAbsolute(entry))) {
    if (platform === "win32") {
      const cli = join(directory, "node_modules", "npm", "bin", "npm-cli.js");
      if (exists(join(directory, "npm.cmd")) && exists(cli)) return cli;
    } else if (exists(join(directory, "npm"))) {
      const cli = realpath(join(directory, "npm"));
      if (cli.endsWith("npm-cli.js")) return cli;
    }
  }
  throw new Error(`npm is installed neither beside ${node} nor on PATH`);
}

export function localVerificationPlans(tasks, platform = process.platform, root = repository,
    hostNode = process.execPath, npmCli = undefined) {
  const directories = { repository: root, frontend: join(root, "frontend") };
  let npm = npmCli;
  return tasks.map((task) => {
    if (!Object.hasOwn(directories, task.workingDirectory)) {
      throw new Error(`${task.label} names no known working directory: ${task.workingDirectory}`);
    }
    const workingDirectory = directories[task.workingDirectory];
    if (task.executable === "node") {
      return {
        label: task.label,
        command: hostNode,
        arguments: task.arguments,
        workingDirectory,
        shell: false
      };
    }
    if (task.executable === "npm") {
      return {
        label: task.label,
        command: hostNode,
        arguments: [npm ??= hostNpmCli(hostNode, platform), ...task.arguments],
        workingDirectory,
        shell: false
      };
    }
    if (platform === "win32") {
      return {
        label: task.label,
        command: "cmd.exe",
        arguments: ["/d", "/s", "/c",
          [`"${join(root, "mvnw.cmd")}"`, ...task.arguments].join(" ")],
        workingDirectory,
        shell: false
      };
    }
    return {
      label: task.label,
      command: join(root, "mvnw"),
      arguments: task.arguments,
      workingDirectory,
      shell: false
    };
  });
}

export function localCheckPrerequisites(tasks) {
  const java = tasks.some((task) => task !== "docs-check");
  const docker = tasks.some((task) =>
    ["backend", "frontend-e2e", "full-without-browser", "compose-wait-smoke",
      "webkit-reliability"].includes(task) || task.startsWith("gate-"));
  return { java, docker };
}

export async function executeLocalCheck(options, runtime = {}) {
  const evidence = collectLocalChanges(runtime.git ?? runGit, options.base ?? "main");
  let classified;
  try {
    const classify = runtime.classify ?? classifyProtectedChanges;
    classified = await classify(evidence, options.forceFull, runtime.git ?? runGit);
  } catch {
    evidence.fallbackReason ??= "protected-classifier-failed";
    classified = fullClassification(evidence.fallbackReason);
  }
  const plan = planTasks(classified);
  const persist = runtime.writeResult ?? writeResult;
  const runtimeFingerprint = options.planOnly
    ? null
    : (runtime.runtimeFingerprint ?? verificationRuntimeFingerprint(plan.tasks, runtime.executeVersion));
  const record = {
    schemaVersion: 2,
    baseBranch: evidence.baseBranch,
    baseCommit: evidence.baseCommit,
    headCommit: evidence.headCommit,
    fallbackReason: evidence.fallbackReason,
    changeFingerprint: evidence.changeFingerprint,
    runtimeFingerprint,
    profiles: plan.profiles,
    reasons: plan.reasons,
    tasks: plan.tasks.map((task) => task.label),
    outcome: options.planOnly ? "planned" : "running"
  };
  const output = runtime.output ?? process.stdout;
  output.write(`${renderLocalCheckPlan(record)}\n`);
  if (options.planOnly) {
    persist(record);
    return record;
  }
  const previous = (runtime.readResult ?? readResult)();
  if (!options.rerun && reusableLocalCheckResult(previous, record)) {
    output.write(`Reusing passed local check for ${record.headCommit}.\n`);
    return previous;
  }
  persist(record);
  const execute = runtime.execute ?? runProcess;
  try {
    runtime.beforeRun?.(record);
    const createWorktree = runtime.createWorktree ?? ((candidate) =>
      createVerificationWorktree(candidate, runtime.git ?? runGit));
    const pinned = createWorktree(evidence);
    const unregisterSignalCleanup = (runtime.registerSignalCleanup
      ?? registerVerificationSignalCleanup)(pinned.release);
    let taskFailure;
    try {
      checkNodeRelease(runtime.nodeVersion ?? process.version, repositoryNodeRelease(), { exact: false });
      for (const processPlan of localVerificationPlans(plan.tasks, runtime.platform, pinned.path,
        runtime.hostNode ?? process.execPath, runtime.npmCli)) {
        output.write(`Running local check: ${processPlan.label}\n`);
        execute(processPlan);
      }
    } catch (failure) {
      taskFailure = failure;
    }
    try {
      pinned.release();
    } catch (cleanupFailure) {
      if (taskFailure !== undefined) {
        throw new AggregateError([taskFailure, cleanupFailure],
          `${taskFailure.message}; verification worktree cleanup failed: ${cleanupFailure.message}`);
      }
      throw cleanupFailure;
    } finally {
      unregisterSignalCleanup();
    }
    if (taskFailure !== undefined) throw taskFailure;
    record.outcome = "passed";
    persist(record);
    return record;
  } catch (failure) {
    record.outcome = "failed";
    record.failure = failure.message;
    persist(record);
    throw failure;
  }
}

export function reusableLocalCheckResult(previous, expected) {
  if (previous === null || typeof previous !== "object" || Array.isArray(previous)
      || previous.schemaVersion !== 2 || previous.outcome !== "passed") return false;
  return ["baseBranch", "baseCommit", "headCommit", "changeFingerprint", "runtimeFingerprint"]
    .every((field) => previous[field] === expected[field])
    && JSON.stringify(previous.profiles) === JSON.stringify(expected.profiles)
    && JSON.stringify(previous.tasks) === JSON.stringify(expected.tasks);
}

export function verificationRuntimeFingerprint(tasks, execute = spawnSync) {
  const prerequisites = localCheckPrerequisites(tasks.map((task) => task.label));
  const evidence = [process.version, platform(), arch(), release()];
  if (prerequisites.java) {
    const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin", "java") : "java";
    evidence.push(versionEvidence(execute(java, ["-version"], { encoding: "utf8", shell: false })));
  }
  if (prerequisites.docker) {
    evidence.push(versionEvidence(execute("docker", ["version", "--format", "{{.Server.Version}}"],
      { encoding: "utf8", shell: false })));
    evidence.push(versionEvidence(execute("docker", ["compose", "version", "--short"],
      { encoding: "utf8", shell: false })));
  }
  return createHash("sha256").update(evidence.join("\0")).digest("hex");
}

function versionEvidence(result) {
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(String(result.stderr || result.stdout || "Version command failed"));
  return `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim();
}

export function createVerificationWorktree(evidence, git = runGit,
    repositoryId = verificationRepositoryId(git)) {
  recoverVerificationWorktrees(git, processIsAlive, repositoryId);
  const worktree = mkdtempSync(join(tmpdir(), "courtside-verification-"));
  const ownerFile = `${realpathSync(worktree)}${verificationOwnerFile}`;
  let attached = false;
  let released = false;
  try {
    writeFileSync(ownerFile, `${JSON.stringify({ schemaVersion: 2, repositoryId, pid: process.pid })}\n`,
      { mode: 0o600 });
    git(["worktree", "add", "--detach", worktree, evidence.headCommit]);
    attached = true;
  } catch (failure) {
    let retained = false;
    if (attached) {
      try {
        git(["worktree", "remove", "--force", worktree]);
      } catch {
        retained = true;
      }
    }
    if (!retained) {
      rmSync(worktree, { recursive: true, force: true });
      rmSync(ownerFile, { force: true });
    }
    throw failure;
  }
  return {
    path: worktree,
    release: () => {
      if (released) return;
      released = true;
      let cleanupFailure;
      try {
        if (attached) git(["worktree", "remove", "--force", worktree]);
      } catch (failure) {
        cleanupFailure = failure;
      } finally {
        if (cleanupFailure === undefined) {
          rmSync(worktree, { recursive: true, force: true });
          rmSync(ownerFile, { force: true });
        }
      }
      if (cleanupFailure !== undefined) throw cleanupFailure;
    }
  };
}

export function recoverVerificationWorktrees(git = runGit, isProcessAlive = processIsAlive,
    repositoryId = verificationRepositoryId(git)) {
  const temporaryRoot = realpathSync(tmpdir());
  const listing = git(["worktree", "list", "--porcelain"]);
  const registered = new Set(String(listing ?? "")
    .split(/\r?\n/)
    .filter((line) => line.startsWith("worktree "))
    .map((line) => resolve(line.slice("worktree ".length))));
  const ownerFiles = readdirSync(temporaryRoot, { withFileTypes: true })
    .filter((entry) => entry.isFile()
      && entry.name.startsWith("courtside-verification-")
      && entry.name.endsWith(verificationOwnerFile));
  for (const ownerEntry of ownerFiles) {
    const ownerPath = join(temporaryRoot, ownerEntry.name);
    const candidatePath = ownerPath.slice(0, -verificationOwnerFile.length);
    if (dirname(candidatePath) !== temporaryRoot
        || !/^courtside-verification-[A-Za-z0-9_-]+$/.test(ownerEntry.name
          .slice(0, -verificationOwnerFile.length))) continue;
    let owner;
    try {
      owner = JSON.parse(readFileSync(ownerPath, "utf8"));
    } catch {
      continue;
    }
    if (owner.schemaVersion !== 2 || owner.repositoryId !== repositoryId
        || !Number.isSafeInteger(owner.pid) || owner.pid <= 0 || isProcessAlive(owner.pid)) continue;
    let candidateExists = false;
    try {
      const candidate = lstatSync(candidatePath);
      if (!candidate.isDirectory() || candidate.isSymbolicLink()) continue;
      candidateExists = true;
    } catch {
      candidateExists = false;
    }
    if (registered.has(candidatePath)) git(["worktree", "remove", "--force", candidatePath]);
    if (candidateExists) rmSync(candidatePath, { recursive: true, force: true });
    rmSync(ownerPath, { force: true });
  }
}

function verificationRepositoryId(git) {
  const commonDirectory = git(["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim();
  if (commonDirectory.length === 0) throw new Error("Git did not identify its common directory");
  return createHash("sha256").update(realpathSync(commonDirectory)).digest("hex");
}

export function registerVerificationSignalCleanup(release, process_ = process) {
  let handling = false;
  const handlers = new Map();
  const unregister = () => {
    for (const [signal, handler] of handlers) process_.removeListener(signal, handler);
    handlers.clear();
  };
  for (const signal of ["SIGINT", "SIGTERM"]) {
    const handler = () => {
      if (handling) return;
      handling = true;
      try {
        release();
      } finally {
        unregister();
        process_.kill(process_.pid, signal);
      }
    };
    handlers.set(signal, handler);
    process_.once(signal, handler);
  }
  return unregister;
}

function processIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (failure) {
    return failure.code === "EPERM";
  }
}

export async function classifyProtectedChanges(evidence, forceFull, git = runGit,
    loadClassifier = (url) => import(url)) {
  if (evidence.baseCommit === null) {
    return fullClassification(evidence.fallbackReason ?? "missing-base-commit");
  }
  const worktree = mkdtempSync(join(tmpdir(), "courtside-local-check-"));
  let attached = false;
  try {
    git(["worktree", "add", "--detach", worktree, evidence.baseCommit]);
    attached = true;
    const classifierUrl = pathToFileURL(join(worktree, "tools", "test-profile-classifier.mjs"));
    const protectedClassifier = await loadClassifier(`${classifierUrl.href}?base=${evidence.baseCommit}`);
    const changes = protectedClassifier.parseNameStatus(evidence.changeEvidence);
    const classified = protectedClassifier.classifyChangesAtCommits(
      changes,
      forceFull ? ["ci:full"] : [],
      { baseCommit: evidence.baseCommit, headCommit: evidence.headCommit, git }
    );
    const protectedLocalCheckUrl = pathToFileURL(join(worktree, "tools", "local-check.mjs"));
    const protectedLocalCheck = await loadClassifier(
      `${protectedLocalCheckUrl.href}?base=${evidence.baseCommit}`);
    return protectedLocalCheck.planTasks(classified);
  } finally {
    let cleanupFailure;
    try {
      if (attached) git(["worktree", "remove", "--force", worktree]);
    } catch (failure) {
      cleanupFailure = failure;
    } finally {
      rmSync(worktree, { recursive: true, force: true });
    }
    if (cleanupFailure) throw cleanupFailure;
  }
}

function fullClassification(reason) {
  return {
    schemaVersion: 1,
    profiles: ["full"],
    localTasks: structuredClone(protectedFullTasks),
    isFull: true,
    reasons: [{ code: reason, path: null, profile: "full", status: null }]
  };
}

export function renderLocalCheckPlan(record) {
  const source = record.fallbackReason === null
    ? `${record.baseCommit}..${record.headCommit}`
    : `full fallback: ${record.fallbackReason}`;
  return [
    `Local profiles: ${record.profiles.join(" + ")}`,
    `Change evidence: ${source}`,
    `Tasks: ${record.tasks.length === 0 ? "diff-check only" : record.tasks.join(", ")}`,
    `Result: ${resultFile}`
  ].join("\n");
}

function runGit(arguments_) {
  return execFileSync("git", arguments_, {
    cwd: repository,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    shell: false
  });
}

function runProcess(plan) {
  execFileSync(plan.command, plan.arguments, {
    cwd: plan.workingDirectory,
    env: process.env,
    shell: false,
    stdio: "inherit"
  });
}

function writeResult(record) {
  mkdirSync(dirname(resultFile), { recursive: true });
  writeFileSync(resultFile, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
}

function readResult() {
  if (!existsSync(resultFile)) return null;
  try {
    return JSON.parse(readFileSync(resultFile, "utf8"));
  } catch {
    return null;
  }
}
