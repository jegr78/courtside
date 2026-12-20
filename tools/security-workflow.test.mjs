import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { temporaryDirectory } from "./temporary-directory.mjs";

const repository = join(dirname(fileURLToPath(import.meta.url)), "..");
const build = readFileSync(join(repository, ".github/workflows/build.yml"), "utf8");
const codeql = readFileSync(join(repository, ".github/codeql/codeql-config.yml"), "utf8");
const release = readFileSync(join(repository, ".github/workflows/release.yml"), "utf8");
const candidate = readFileSync(join(repository, ".github/workflows/release-candidate.yml"), "utf8");
const gates = readFileSync(join(repository, ".github/workflows/release-gates.yml"), "utf8");
const scheduled = readFileSync(join(repository, ".github/workflows/security-assessment.yml"), "utf8");
const policy = readFileSync(join(repository, "docs/security-scanning.md"), "utf8");
const assessment = readFileSync(join(repository, "docs/security-assessment.md"), "utf8");
const dependabot = readFileSync(join(repository, ".github/dependabot.yml"), "utf8");
const npmAudit = readFileSync(join(repository, ".github/workflows/npm-audit.yml"), "utf8");
const runContract = JSON.parse(readFileSync(join(repository, "security/run-contract.json"), "utf8"));
const frontendPackage = JSON.parse(readFileSync(join(repository, "frontend/package.json"), "utf8"));
const frontendLock = JSON.parse(readFileSync(join(repository, "frontend/package-lock.json"), "utf8"));
const yaml = createRequire(new URL("../frontend/package.json", import.meta.url))("js-yaml");

test("given a verified revision is assessed again, when its security image is prepared, then it is packaged without repeating the complete test suite", () => {
  // when / then
  assert.doesNotMatch(scheduled, /\.\/mvnw -B (?:clean )?(?:package|verify)/);
  assert.match(scheduled, /courtside\.uat-smoke\.mjs --confirm courtside-uat/);
});

function jobsStartingASecurityTarget() {
  const directory = join(repository, ".github/workflows");
  return readdirSync(directory).filter((file) => file.endsWith(".yml")).flatMap((file) =>
    Object.entries(yaml.load(readFileSync(join(directory, file), "utf8")).jobs ?? {})
      .filter(([, job]) => (job.steps ?? []).some((step) => /courtside\.mjs security\s/.test(step.run ?? "")))
      .map(([name, job]) => ({ file, name, job })));
}

test("given Courtside and Redocly need different js-yaml majors, when npm resolves them, then neither receives an incompatible override", () => {
  // given
  const directRelease = frontendLock.packages["node_modules/js-yaml"].version;
  const redoclyRelease = frontendLock.packages["node_modules/@redocly/openapi-core/node_modules/js-yaml"]?.version;

  // when / then
  assert.equal(frontendPackage.overrides?.["js-yaml"], undefined);
  assert.equal(directRelease, frontendPackage.devDependencies["js-yaml"]);
  assert.match(directRelease, /^5\./);
  assert.equal(redoclyRelease?.split(".")[0], "4");
  assert.ok(redoclyRelease.localeCompare("4.3.2", undefined, { numeric: true }) >= 0);
});

// The seeder image adds the compiled fixture classes, which only a Maven build produces, whether the
// job runs one itself, reaches one through courtside.uat-smoke.mjs, or is handed the artifact.
test("given every job that starts a security target, when it runs, then the fixture classes are there", () => {
  // given
  const starters = jobsStartingASecurityTarget();

  const workflows = allWorkflows();
  const fixtureUploads = new Set(workflows.flatMap(({ jobs }) => Object.values(jobs).flatMap((job) =>
    (job.steps ?? []).filter((step) => (step.uses ?? "").startsWith("actions/upload-artifact@")
      && String(step.with?.path).trim() === "target/fixtures-classes").map((step) => step.with.name))));
  const callersOf = (file) => workflows.flatMap(({ jobs }) => Object.values(jobs)
    .filter((job) => job.uses === `./.github/workflows/${file}`));

  // when
  const unsupplied = starters.filter(({ file, job }) => !(buildsWithMaven(job)
    || commandLines(job).some((line) => line.includes("courtside.uat-smoke.mjs"))
    || (job.steps ?? []).some((step) =>
      (step.uses ?? "").startsWith("actions/download-artifact@") && step.with?.name === "assessment-fixtures")
    || ((job.steps ?? []).some((step) => (step.uses ?? "").startsWith("actions/download-artifact@")
      && step.with?.name === "${{ inputs.fixtures-artifact }}" && step.with?.path === "target/fixtures-classes")
      && callersOf(file).length > 0
      && callersOf(file).every((caller) => fixtureUploads.has(caller.with?.["fixtures-artifact"])))));

  // then
  assert.ok(starters.length >= 2, "no workflow starts a security target");
  assert.deepEqual(unsupplied.map(({ file, name }) => `${file}:${name}`), []);
  assert.match(candidate, /name: assessment-fixtures\n\s+path: target\/fixtures-classes/);
});

function allWorkflows() {
  const directory = join(repository, ".github/workflows");
  return readdirSync(directory).filter((file) => file.endsWith(".yml"))
    .map((file) => ({ file, jobs: yaml.load(readFileSync(join(directory, file), "utf8")).jobs ?? {} }));
}

const LIFECYCLE_GOALS = ["prepare-package", "package", "verify", "install"];

function assessedWorktrees(job) {
  return (job.steps ?? []).flatMap((step) =>
    [...(step.run ?? "").matchAll(/git worktree add[^\n]*?"([^"\n]+)"/g)].map(([, path]) => path));
}

function commandLines(job) {
  return (job.steps ?? []).flatMap((step) => (step.run ?? "").replace(/\\\n\s*/g, " ").split("\n"));
}

// A plugin goal compiles nothing, so the goal decides, not the command.
function buildsWithMaven(job, pom = null) {
  return commandLines(job).some((line) => /mvnw/.test(line)
    && (pom === null || line.includes(pom))
    && line.split(/\s+/).some((token) => LIFECYCLE_GOALS.includes(token)));
}

// The second worktree runs its own tooling, and that tooling now stages fixture classes out of the
// build output, so the worktree needs a build of its own rather than only a Node installation.
test("given a job that assesses from a second worktree, when it starts that target, then the worktree is packaged", () => {
  // given
  const starters = jobsStartingASecurityTarget();

  // when
  const unpackaged = starters.flatMap(({ file, name, job }) => assessedWorktrees(job)
    .filter((path) => !buildsWithMaven(job, `${path}/pom.xml`))
    .map((path) => `${file}:${name}:${path}`));

  // then
  assert.ok(starters.some(({ job }) => assessedWorktrees(job).length > 0),
    "no job assesses a target from a second worktree");
  assert.deepEqual(unpackaged, []);
});

// The candidate image stopped carrying the seeders, so a toolchain that predates that change cannot
// bring the synthetic dataset with it and has to be handed one.
test("given a job that assesses from a second worktree, when it starts that target, then the candidate seeds it", () => {
  // given
  const starters = jobsStartingASecurityTarget();

  // when
  const unseeded = starters.filter(({ job }) => assessedWorktrees(job).length > 0
    && !(job.steps ?? []).some((step) => /courtside\.mjs security-seed\s/.test(step.run ?? "")));

  // then
  assert.ok(starters.some(({ job }) => assessedWorktrees(job).length > 0),
    "no job assesses a target from a second worktree");
  assert.deepEqual(unseeded.map(({ file, name }) => `${file}:${name}`), []);
});

test("given dependency findings, when scheduled and release gates run, then overdue evidence is enforced without hard update pins", () => {
  // when / then
  assert.doesNotMatch(dependabot, /\n\s+ignore:/);
  assert.match(build, /actions\/dependency-review-action@[a-f0-9]{40}/);
  assert.match(candidate, /security-events: read|security-events: write/);
  assert.match(candidate, /vulnerability-alerts: read/);
  assert.match(candidate, /--subject "\$COMMIT"[\s\S]+node tools\/dependency-remediation\.mjs/);
  assert.match(candidate, /--current-summary build\/security\/release-build\.json/);
  assert.match(candidate, /id: release-security[\s\S]+continue-on-error: true[\s\S]+Require completed release security gates/);
  assert.match(candidate, /dependency-remediation[\s\S]+if: always\(\)[\s\S]+build\/security\/dependency-remediation\.json/);
  assert.match(candidate, /actions\/artifacts\?per_page=100[\s\S]+gh run download[\s\S]+--previous-evidence/);
  assert.match(npmAudit, /vulnerability-alerts: read/);
  assert.doesNotMatch(npmAudit, /security-events:/);
  assert.match(npmAudit, /node tools\/dependency-remediation\.mjs/);
  assert.match(npmAudit, /--current-summary build\/security\/npm-audit-summary\.json[\s\S]+--current-summary build\/security\/npm-audit-site-summary\.json/);
  assert.match(npmAudit, /dependency-remediation-completed-/);
  assert.match(npmAudit, /id: frontend-security[\s\S]+continue-on-error: true[\s\S]+id: site-security[\s\S]+continue-on-error: true/);
  assert.match(npmAudit, /id: dependency-remediation[\s\S]+if: always\(\)[\s\S]+DEPENDENCY_REMEDIATION_OUTCOME/);
});

test("given dependency remediation policy, when maintainers apply it, then clock, deadlines and outage semantics are explicit", () => {
  // when / then
  assert.match(policy, /first reliable Dependabot alert/i);
  assert.match(policy, /24 hours/i);
  assert.match(policy, /72 hours/i);
  assert.match(policy, /High[\s\S]+7 days[\s\S]+Medium[\s\S]+30 days[\s\S]+Low[\s\S]+90 days/i);
  assert.match(policy, /single maintainer/i);
  assert.match(policy, /unavailable[\s\S]+not[^.]+success/i);
  assert.match(assessment, /ASVS 15\.1\.1[\s\S]+ASVS 15\.2\.1[\s\S]+immutable/i);
});

test("given the CodeQL configuration, when its queries are filtered, then only the network-to-file rule is left out and the policy names it", () => {
  // given
  const yaml = createRequire(import.meta.url)("../frontend/node_modules/js-yaml");

  // when
  const filters = yaml.load(codeql)["query-filters"];

  // then
  assert.deepEqual(filters, [{ exclude: { id: "js/http-to-file-access" } }],
    "every other security-extended rule keeps running, js/file-access-to-http included");
  assert.match(policy, /`js\/http-to-file-access`[^.]+not run/, "the one excluded rule is a documented policy, not a silent filter");
});

test("given a pull request, when the required build runs, then dependency, source and built Java surfaces are scanned", () => {
  // when / then
  assert.match(build, /actions\/dependency-review-action@[a-f0-9]{40}/);
  assert.match(build, /github\/codeql-action\/init@[a-f0-9]{40}/);
  assert.match(build, /queries: security-extended/);
  assert.match(build, /config-file: \.\/\.github\/codeql\/codeql-config\.yml/);
  assert.match(codeql, /frontend\/coverage\/\*\*\/\*/);
  assert.match(build, /extract --layers --launcher --destination build\/security\/runtime/);
  assert.match(build, /aquasecurity\/trivy-action@[a-f0-9]{40}/);
  assert.match(build, /scan-type: rootfs/);
  assert.match(build, /scanners: vuln/);
  assert.match(build, /scanners: secret,misconfig/);
  assert.match(build, /--trivy build\/security\/trivy-runtime\.json[\s\S]*--trivy build\/security\/trivy-source\.json/);
  assert.match(build, /node tools\/security-findings\.mjs/);
  assert.match(build, /--assessment-policy not-applicable/);
  assert.match(build, /--scope required-build/);
});

test("given stable assessment suites, when scheduling them, then safe traffic is bounded and evidence fails closed", () => {
  // when / then
  assert.match(scheduled, /schedule:[\s\S]+cron:/);
  assert.match(scheduled, /timeout-minutes:[^\n]+45/);
  assert.match(scheduled, /security-run "\$RUN_ID" safe/);
  assert.match(scheduled, /github\.event_name == 'workflow_dispatch' && inputs\.profile \|\| 'safe'/);
  assert.match(scheduled,
    /set -o pipefail[\s\S]+security-image-inventory\.mjs "\$ASSESSMENT_PROFILE" \| xargs -n1 docker pull/);
  assert.match(scheduled, /security-assessment-gate\.mjs/);
  assert.match(scheduled, /--subject "\$IMAGE_DIGEST"/);
  assert.match(scheduled, /security-cleanup "\$RUN_ID"/);
  assert.match(scheduled, /retention-days: 14/);
  assert.match(build, /security-update-report\.mjs[\s\S]+github\.event\.pull_request\.base\.sha/);
});

test("given a manual baseline run, when selecting active, then the isolated workflow executes the complete active profile", () => {
  // when / then
  assert.match(scheduled, /workflow_dispatch:[\s\S]+profile:[\s\S]+options:[\s\S]+- safe[\s\S]+- active/);
  assert.match(scheduled, /github\.event_name == 'workflow_dispatch' && inputs\.profile \|\| 'safe'/);
  assert.match(scheduled,
    /set -o pipefail[\s\S]+security-image-inventory\.mjs "\$ASSESSMENT_PROFILE" \| xargs -n1 docker pull/);
  assert.match(scheduled, /if: env\.PROFILE != 'safe'[\s\S]+security-run "\$RUN_ID" active[\s\S]+--authorize "authorize-active-\$RUN_ID"/);
  assert.match(scheduled, /--profile "\$PROFILE"/);
});

test("given a manual baseline run, when selecting baseline, then safe and active assess one immutable target", () => {
  // when / then
  assert.match(scheduled, /options:[\s\S]+- safe[\s\S]+- active[\s\S]+- baseline/);
  assert.match(scheduled, /security-run "\$RUN_ID" safe/);
  assert.match(scheduled, /security-baseline-continuation\.mjs[\s\S]+manifest-safe\.json/);
  assert.match(scheduled, /security-run "\$RUN_ID" active[\s\S]+--authorize "authorize-active-\$RUN_ID"/);
  assert.match(scheduled, /security-report "\$RUN_ID" --attempt 1 > build\/security-gate\/manifest-safe\.json/);
  assert.match(scheduled, /security-report "\$RUN_ID" --attempt 2 > build\/security-gate\/manifest-active\.json/);
  assert.match(scheduled, /security-baseline-pair\.mjs[\s\S]+manifest-safe\.json[\s\S]+manifest-active\.json/);
  assert.match(scheduled, /- id: pair[\s\S]+if: env\.PROFILE == 'baseline'/);
  assert.equal((scheduled.match(/Start the disposable security target/g) ?? []).length, 1);
  assert.equal((scheduled.match(/Resolve the immutable local image digest/g) ?? []).length, 1);
  assert.match(scheduled, /--manifest build\/security-gate\/manifest-safe\.json[\s\S]+--profile safe/);
  assert.match(scheduled, /--manifest build\/security-gate\/manifest-active\.json[\s\S]+--profile active/);
});

test("given evidence nobody can open, when the hosted run finishes, then it is not sealed at all", () => {
  // given
  const workflowPermissions = scheduled.match(/^permissions:\n(?<block>(?:  [^\n]+\n)+)/m)?.groups.block ?? "";

  // when / then — sealing to a certificate whose private key was never created writes an archive
  // that nobody, including its stated custodian, can ever read
  assert.equal(existsSync(join(repository, ".github/security-evidence-recipient.pem")), false);
  assert.equal(existsSync(join(repository, ".github/security-evidence-key.json")), false);
  for (const trace of [/openssl cms/, /protected-evidence/, /security-evidence-recipient/,
    /canaryVerifiedOn/, /COURTSIDE_SECURITY_EVIDENCE_CERTIFICATE_SHA256/, /evidence-sealed/]) {
    assert.doesNotMatch(scheduled, trace, `the workflow still carries ${trace}`);
    assert.doesNotMatch(assessment, trace, `the assessment document still describes ${trace}`);
  }
  assert.match(scheduled, /path:[\s\S]+build\/security-gate\/manifest\*\.json[\s\S]+build\/security-gate\/summary\*\.json/);
  assert.match(scheduled, /build\/security-gate\/passive-deployment\.json/);
  assert.doesNotMatch(scheduled, /evidence\/(?:\*|zap|raw|authenticated)/);
  assert.match(scheduled, /outputs:\s+evidence-artifact: \$\{\{ steps\.records\.outputs\.artifact-id \}\}/);
  assert.match(scheduled, /- id: records\n\s+uses: actions\/upload-artifact@/);
  assert.match(scheduled, /attest-evidence:[\s\S]+needs: assessment[\s\S]+if: always\(\) && github\.event_name != 'pull_request' && needs\.assessment\.outputs\.evidence-artifact != ''/);
  assert.match(scheduled, /subject-path: build\/security-gate\/manifest\*\.json/);
  assert.match(scheduled, /attest-evidence:[\s\S]+permissions:[\s\S]+attestations: write[\s\S]+id-token: write/);
  assert.doesNotMatch(workflowPermissions, /attestations: write|id-token: write/);
});

test("given normalized passive evidence, when uploading the assessment artifact, then its manifests retain the attested root", () => {
  // given
  const workflow = yaml.load(scheduled);
  const records = workflow.jobs.assessment.steps.find((step) => step.id === "records");

  // when / then
  for (const path of records.with.path.trim().split(/\n\s*/)) {
    assert.match(path, /^build\/security-gate\/[^/]+$/);
  }
  assert.match(records.with.path, /build\/security-gate\/passive-deployment\.json/);
  assert.match(scheduled, /cp -- "build\/security\/\$RUN_ID\/assessment\/attempt-1\/evidence\/passive-deployment\.json" build\/security-gate\/passive-deployment\.json/);
});

for (const present of [true, false]) {
  test(`given a passive assessment ${present ? "that wrote" : "that stopped before"} its normalized record, when the workflow captures it, then the record is ${present ? "retained" : "named as missing"}`, () => {
    // given
    const directory = temporaryDirectory("passive-record-");
    const runId = "run-0003";
    const evidence = join(directory, "build/security", runId, "assessment/attempt-1/evidence");
    mkdirSync(evidence, { recursive: true });
    mkdirSync(join(directory, "build/security-gate"), { recursive: true });
    if (present) writeFileSync(join(evidence, "passive-deployment.json"), JSON.stringify({ source: "passive" }));
    const step = yaml.load(scheduled).jobs.assessment.steps.find((entry) => entry.name === "Capture the normalized passive record");

    // when
    const result = spawnSync("bash", ["-e", "-c", step.run], {
      cwd: directory, encoding: "utf8", env: { PATH: process.env.PATH, RUN_ID: runId }
    });

    // then
    assert.equal(result.status, 0, result.stderr);
    if (present) {
      assert.deepEqual(JSON.parse(readFileSync(join(directory, "build/security-gate/passive-deployment.json"), "utf8")), { source: "passive" });
      assert.equal(result.stdout, "", "a retained record needs no notice");
    } else {
      assert.match(result.stdout, /^::warning::.*passive-deployment\.json/m, "the absent record is named in the run");
    }
  });
}
test("given normalized active evidence, when an active or baseline workflow retains it, then the matching attempt stays beside its attested manifests", () => {
  // given
  const workflow = yaml.load(scheduled);
  const steps = workflow.jobs.assessment.steps;
  const capture = steps.find((step) => step.name === "Retain normalized active evidence");
  const records = steps.find((step) => step.id === "records");
  assert.ok(capture, "the normalized fuzzer record must survive target cleanup");
  assert.equal(capture.if, "always() && env.PROFILE != 'safe'");
  assert.match(records.with.path, /^\s*build\/security-gate\/openapi-fuzz\.json$/m);
  assert.ok(steps.indexOf(capture) < steps.findIndex((step) => step.name === "Remove the disposable security target"));
  for (const [profile, attempt] of [["active", 1], ["baseline", 2]]) {
    const directory = temporaryDirectory("courtside-fuzz-evidence-");
    try {
      for (const index of [1, 2]) {
        const source = join(directory, "build/security/example-run/assessment", `attempt-${index}`, "evidence");
        mkdirSync(source, { recursive: true });
        writeFileSync(join(source, "openapi-fuzz.json"), `attempt-${index}\n`);
      }
      // when
      const result = spawnSync("bash", ["-eu", "-c", capture.run], {
        cwd: directory, env: { ...process.env, PROFILE: profile, RUN_ID: "example-run" }, encoding: "utf8"
      });
      // then
      assert.equal(result.status, 0, result.stderr);
      assert.equal(readFileSync(join(directory, "build/security-gate/openapi-fuzz.json"), "utf8"), `attempt-${attempt}\n`);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

test("given the active duration contract, when the workflow chooses its job budget, then active retains the safe cleanup reserve", () => {
  // given
  const safeMinutes = runContract.profiles.safe.durationSeconds / 60;
  const activeMinutes = runContract.profiles.active.durationSeconds / 60;
  const safeJobMinutes = 45;
  const activeJobMinutes = safeJobMinutes + activeMinutes - safeMinutes;

  // when / then
  assert.match(scheduled, new RegExp(`timeout-minutes:.*${activeJobMinutes}.*${safeJobMinutes}`));
});

test("given paired profile budgets, when the baseline runs both, then its job budget adds their declared durations once", () => {
  // given
  const safeMinutes = runContract.profiles.safe.durationSeconds / 60;
  const activeMinutes = runContract.profiles.active.durationSeconds / 60;
  const safeJobMinutes = 45;
  const fixedJobMinutes = safeJobMinutes - safeMinutes;
  const baselineJobMinutes = fixedJobMinutes + safeMinutes + activeMinutes;

  // when / then
  assert.match(scheduled, new RegExp(`timeout-minutes:.*${baselineJobMinutes}.*${safeJobMinutes}`));
});

test("given changed assessment bytes, when the required build runs, then paired immutable evidence is compared", () => {
  // when / then
  assert.match(build, /tool-update-comparison:/);
  assert.doesNotMatch(build, /git cat-file -e "\$BASE_REF:tools\/security-tool-comparison\.mjs"/);
  assert.match(build, /ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  assert.match(build, /git worktree add --detach/);
  assert.match(build, /tool-update-comparison:[\s\S]+?uses: \.\/\.github\/actions\/leading-node\n\s+- name: Install protected-base assessment dependencies/);
  assert.match(build, /working-directory: \$\{\{ runner\.temp \}\}\/courtside-security-base\/frontend/);
  assert.match(build, /run: npm ci --ignore-scripts/);
  assert.doesNotMatch(build, /courtside-security-base\/frontend\/node_modules/);
  assert.match(build, /security-run "\$BASE_RUN_ID" active/);
  assert.match(build, /security-run "\$CANDIDATE_RUN_ID" active/);
  assert.match(build, /security-tool-comparison\.mjs/);
  assert.match(build, /COMPARATOR_ROOT="\$BASE_ROOT"/);
  assert.match(build, /cmp -s "\$COMPARATOR_ROOT\/tools\/security-tool-comparison\.mjs" tools\/security-tool-comparison\.mjs/);
  assert.match(build, /COMPARATOR_ROOT="\$GITHUB_WORKSPACE"/);
  assert.match(build, /--base-contract "\$BASE_ROOT\/security\/run-contract\.json"/);
  assert.match(build, /--candidate-contract security\/run-contract\.json/);
  assert.match(build, /security-cleanup "\$BASE_RUN_ID"[\s\S]+\) \|\| BASE_CLEANUP=\$\?/);
  assert.match(build, /security-cleanup "\$CANDIDATE_RUN_ID" \|\| CANDIDATE_CLEANUP=\$\?/);
  assert.match(build,
    /needs: \[docs, backend, backend-coverage, frontend, browser_visual, browser, deployment, tooling, security, gates-image, gates, clock-shift, assessment-runtime, tool-update-comparison, test-profile-plan\]/);
  assert.match(build, /candidate-ref "\$HEAD_REF"/);
});

test("given candidate qualification fails before comparison, when artifacts are retained, then the sanitized failure and container diagnostics survive cleanup", () => {
  // given
  const comparison = yaml.load(build).jobs["tool-update-comparison"];
  const upload = comparison.steps.find((step) => step.with?.name === "security-tool-update-${{ github.run_id }}");

  // when
  const paths = upload.with.path.trim().split(/\n\s*/);

  // then
  assert.equal(upload.if, "always()");
  assert.ok(paths.includes("build/uat-smoke/qualification.json"));
  assert.ok(paths.includes("build/uat-smoke/container-logs.txt"));
  assert.ok(!paths.includes("build/uat-smoke"), "only the sanitized diagnostic files may be uploaded");
});

test("given a scanner update, when the comparison runs, then the credential hook and the report format are proven against the pinned image first", () => {
  // given
  const comparison = jobIn(build, "tool-update-comparison");

  // when
  const adapters = comparison.slice(comparison.indexOf("Verify the Schemathesis credential hook"),
    comparison.indexOf("Run paired active assessments"));

  // then
  assert.match(adapters, /IMAGE=\$\(node tools\/security-tool-images\.mjs schemathesis\)/);
  assert.match(adapters, /schemathesis_report_probe\.py[\s\S]*SCHEMATHESIS_REPORT=/,
    "the normalizer reads a report the pinned image has just written");
  assert.match(adapters, /schemathesis_credentials_integration\.py:\/projection\/credentials_integration\.py:ro[\s\S]*\/projection\/credentials_integration\.py/,
    "the credential hook decides whether a negated credential is really left out");
});

test("given a paired comparison, when both sides run, then they assess the candidate revision's target", () => {
  // given
  const comparison = jobIn(build, "tool-update-comparison");

  // when / then
  assert.match(comparison, /TARGET_IMAGE=\$\(docker image inspect courtside:uat-local/);
  assert.match(comparison, /security "\$BASE_RUN_ID" "\$TARGET_IMAGE"/);
  assert.match(comparison, /security "\$CANDIDATE_RUN_ID" "\$TARGET_IMAGE"/);
  const target = comparison.slice(comparison.indexOf("Build and qualify the target both runs assess"),
    comparison.indexOf("Pull pinned assessment images"));
  assert.doesNotMatch(target, /courtside-security-base/,
    "a tool that detects what a branch repairs cannot pass against the application it repairs, so "
    + "the one target both toolchains share is built from the candidate, not from the base.");
  assert.equal(comparison.match(/--qualification "\$QUALIFICATION"/g)?.length, 2);
  assert.match(comparison, /--compose-root "\$BASE_ROOT"/);
  assert.match(comparison, /QUALIFICATION="\$GITHUB_WORKSPACE\/build\/uat-smoke/);
  assert.doesNotMatch(comparison, /cp deploy\/compose\.security\.yaml/,
    "the base run reads its own compose file. It declares the mounts that supply the assessment "
    + "code and the bounds the scanners keep, so a copy from the candidate hands a pull request "
    + "the run that exists to be independent of it.");
});

// The base worktree comes out of the workspace's own .git, so anything the candidate has already
// run could have left something behind for its checkout to pick up.
test("given a protected base, when it is prepared, then no candidate code has run yet", () => {
  // given
  const comparison = jobIn(build, "tool-update-comparison");

  // when
  const prepared = comparison.indexOf("Install protected-base assessment dependencies");
  const candidateRan = comparison.indexOf("Install candidate assessment dependencies");

  // then
  assert.ok(prepared > 0 && candidateRan > prepared,
    "npm ci runs the candidate's lifecycle scripts and mvnw runs its wrapper. Both come after the "
    + "base worktree exists, so the checkout that supplies the previous toolchain predates them.");
});

function stepIn(job, name) {
  const start = job.indexOf(`- name: ${name}\n`);
  assert.ok(start > 0, `the job has no step named ${name}`);
  const rest = job.slice(start);
  const next = rest.indexOf("\n      - ");
  return next < 0 ? rest : rest.slice(0, next);
}

function jobIn(workflow, name) {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  assert.ok(start > 0, `the workflow has no job named ${name}`);
  const rest = workflow.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z][a-z-]*:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

// The update under comparison can be one of these pins itself, and then the base names an image
// the candidate no longer does. Pulling one inventory leaves the base leg with no image to start.
test("given a pinned image is what changed, when the pull step runs, then both inventories are pulled", () => {
  // given
  const comparison = jobIn(build, "tool-update-comparison");
  const pull = stepIn(comparison, "Pull pinned assessment images");

  // when / then
  assert.match(pull, /\{ node tools\/security-image-inventory\.mjs active\n/);
  assert.match(pull,
    /\n\s+node "\$RUNNER_TEMP\/courtside-security-base\/tools\/security-image-inventory\.mjs" active\n/,
    "the base leg's own pins have to be pulled, or a bumped image leaves it nothing to run");
  assert.match(pull, /set -o pipefail/,
    "an inventory that fails at the head of the pipeline is otherwise reported by xargs alone");
});

// A job that runs and skips every step reports success, which reads in a pull request exactly like
// a comparison that ran. Only a job GitHub never starts is shown as skipped.
test("given nothing the assessment runtime varies, when the required build runs, then the comparison is not started at all", () => {
  // given
  const identity = jobIn(build, "assessment-runtime");
  const comparison = jobIn(build, "tool-update-comparison");

  // when / then
  assert.match(identity, /outputs:\n\s+changed: \$\{\{ steps\.runtime\.outputs\.changed \}\}/);
  assert.match(comparison, /needs: assessment-runtime/);
  assert.match(comparison, /\n {4}if: needs\.assessment-runtime\.outputs\.changed == 'true'\n/,
    "four spaces, so this is the job's own condition. A step carrying the same expression would "
    + "satisfy a looser check while the job still starts and still reports success.");
  assert.equal((comparison.match(/assessment-runtime\.outputs\.changed/g) ?? []).length, 1,
    "once, on the job. Every step carrying the decision itself is what made a skipped comparison "
    + "indistinguishable from one that ran.");
  assert.doesNotMatch(comparison, /steps\.runtime\.outputs\.changed/);
  assert.match(jobIn(build, "build"),
    /needs: \[docs, backend, backend-coverage, frontend, browser_visual, browser, deployment, tooling, security, gates-image, gates, clock-shift, assessment-runtime, tool-update-comparison, test-profile-plan\]/,
    "a runtime identification that fails must not leave the comparison silently unstarted");
  assert.match(identity, /- uses: actions\/upload-artifact@[a-f0-9]{40}\n\s+if: always\(\)/,
    "the report naming what changed is the only account of why no comparison was needed, and a"
    + " decision that came out invalid is exactly when somebody reads it");
});

// Naming the result of a job and requiring something of it are different things. A check that only
// reads the assignment stays green while the line that judges it is deleted.
test("given the results the required build depends on, when it enforces them, then each one is judged", () => {
  // given
  const gate = jobIn(build, "build");

  // when / then
  for (const result of ["IDENTITY_RESULT", "COMPARISON_RESULT"]) {
    assert.match(gate, new RegExp(`${result}: \\$\\{\\{ needs\\.[a-z-]+\\.result \\}\\}`));
    assert.match(gate, new RegExp(`\\[\\[ "\\$${result}" = success \\|\\| "\\$${result}" = skipped \\]\\]`),
      `${result} is assigned and never judged, which is a gate that reports whatever it is given`);
  }
  for (const result of ["DOCS_RESULT", "BACKEND_RESULT", "FRONTEND_RESULT", "BROWSER_VISUAL_RESULT",
    "BROWSER_RESULT", "DEPLOYMENT_RESULT", "TOOLING_RESULT", "SECURITY_RESULT"]) {
    assert.match(gate, new RegExp(`test "\\$${result}" = success`),
      `${result} has no state in which it may be absent, so it is required to have passed`);
  }
});

// The report already decides this from the digest of what a paired run varies. A second path list in
// the workflow is a second definition, and the one that stood here started two stacks for a compose
// line and for every dependency bump.
test("given one definition of the assessment runtime, when the job decides whether to run, then it asks for that decision", () => {
  // given
  const identity = jobIn(build, "assessment-runtime");

  // when / then
  assert.match(identity, /--identity-output build\/security-update\/identity\.json/);
  assert.match(identity, /comparisonRequired/);
  assert.match(identity, /case "\$REQUIRED" in[\s\S]*?true\|false\)[\s\S]*?exit 1/,
    "a value that is neither would otherwise become an output nothing starts the comparison on");
  assert.doesNotMatch(identity, /git diff --quiet/,
    "the decision belongs to runtimeComparisonRequired in security-update-report.mjs, which the "
    + "report already prints. Deriving it a second time here lets the two drift apart.");
});

// Ninety minutes of paired assessment used to end in an artifact nobody had to open: no step read
// newFindings, and the job blocked a merge on whether the comparison could be produced at all.
test("given a produced comparison, when the job ends, then its difference is read and has to be acknowledged", () => {
  // given
  const comparison = jobIn(build, "tool-update-comparison");

  // when / then
  assert.match(comparison, /security-tool-acknowledgement\.mjs/);
  assert.match(comparison, /--acknowledgement security\/tool-update-acknowledgement\.json/);
  assert.match(comparison, /GITHUB_STEP_SUMMARY/,
    "the difference belongs where a reviewer already looks, not in an artifact they have to fetch");
});

// Building an environment and judging what it answers are different failures. The first means the
// pair cannot be compared at all, so only the second is allowed to end without stopping the job.
test("given a base environment that cannot start, when the pair runs, then the job stops before judging", () => {
  // given
  const comparison = jobIn(build, "tool-update-comparison");
  const paired = comparison.slice(comparison.indexOf("Run paired active assessments"),
    comparison.indexOf("Compare immutable run evidence"));

  // when
  const environments = paired.match(/courtside\.mjs security "\$(?:BASE|CANDIDATE)_RUN_ID"[^\n]*/g) ?? [];

  // then
  assert.equal(environments.length, 2, "both legs create their environment in this step");
  for (const environment of environments) {
    assert.doesNotMatch(environment, /\|\| true/,
      "an environment that refuses the target leaves nothing to compare, so it must not be swallowed."
      + " Tolerating it would let a branch suppress the difference it is being measured by.");
  }
  assert.equal((paired.match(/--authorize "authorize-active-\$[A-Z_]+_RUN_ID" \|\| true/g) ?? []).length, 2,
    "a run that finishes and does not pass is judged by the comparator, so only that is tolerated");
  assert.equal((paired.match(/\|\| true/g) ?? []).length, 2, "and nothing else in the step is");
});

// Both runs assess one application, so both read that application's document; a second spelling
// turns an API change into a finding blamed on whichever toolchain read the older one.
test("given a paired assessment, when both runs start, then they are driven by the assessed revision's document", () => {
  // given
  const comparison = jobIn(build, "tool-update-comparison");
  const paired = comparison.slice(comparison.indexOf("Run paired active assessments"),
    comparison.indexOf("Compare immutable run evidence"));

  // when / then
  assert.match(paired,
    /COURTSIDE_SECURITY_API_DOCUMENT: \$\{\{ github\.workspace \}\}\/src\/main\/resources\/api\/openapi\.yaml/);
  assert.equal((paired.match(/COURTSIDE_SECURITY_API_DOCUMENT/g) ?? []).length, 1,
    "one setting on the step, not one per command — a second spelling is how the legs drift apart");
  assert.equal((paired.match(/courtside\.mjs security /g) ?? []).length, 2,
    "both legs create their environment inside the step that setting covers");
});

// A fingerprint is a hash of the finding, not a description of it. Asking somebody to record one
// they cannot read is the rubber stamp the acknowledgement exists to prevent.
test("given a difference to acknowledge, when the job reports it, then both runs' findings are there to name it", () => {
  // given
  const comparison = jobIn(build, "tool-update-comparison");

  // when / then
  assert.match(comparison, /--candidate-evidence "build\/security\/\$CANDIDATE_RUN_ID\/assessment\/attempt-1\/evidence"/);
  assert.match(comparison, /--base-evidence "\$BASE_ROOT\/build\/security\/\$BASE_RUN_ID\/assessment\/attempt-1\/evidence"/);
  assert.ok(comparison.indexOf("security-tool-acknowledgement.mjs") < comparison.indexOf("Remove comparison environments"),
    "the evidence is read while it still exists, not after the cleanup step has removed it");
});

// The runner's own Node is older than courtside.mjs requires, and the failure would surface minutes into a job.
test("given a workflow step reaching the CLI, when it runs node, then the job installed the leading release first", () => {
  // given
  const workflows = readdirSync(join(repository, ".github/workflows")).filter((name) => name.endsWith(".yml"));

  // when
  const unprepared = workflows.flatMap((file) => Object.entries(yaml.load(readFileSync(join(repository, ".github/workflows", file),
    "utf8")).jobs).flatMap(([name, job]) => {
    const steps = job.steps ?? [];
    const prepared = steps.findIndex((step) => ["./.github/actions/leading-node", "./.github/actions/tool-dependencies"]
      .includes(step.uses));
    const first = steps.findIndex((step) => /(?:^|[|(\s])node\s+(?:"?\$\w+"?\/)?tools\/courtside(?:\.|-)/m.test(step.run ?? ""));
    return first >= 0 && (prepared < 0 || prepared > first) ? [`${file}:${name}`] : [];
  }));

  // then
  assert.deepEqual(unprepared, [], "courtside.mjs refuses a Node older than 24 and the runner ships one");
});

// Packaging is packaging. Whoever needs the artefact — the uat smoke, a security run, a release —
// gets it without the frontend suite running again, and the suite still runs where it belongs.
test("given a job that only needs the artefact, when it builds one, then the suite does not run again", () => {
  // given
  const pom = readFileSync(join(repository, "pom.xml"), "utf8");
  const comparison = jobIn(build, "tool-update-comparison");

  // when / then
  assert.match(pom, /<id>npm-test<\/id>[\s\S]*?<skip>\$\{frontend\.test\.skip}<\/skip>/,
    "mvn package -DskipTests skips surefire and nothing else unless npm-test is told to, so every "
    + "tool that packages the application drags the whole frontend suite along with it");
  assert.doesNotMatch(comparison, /mvnw -B verify/,
    "quality already runs the full suite on the same commit in the same workflow. A second run "
    + "buys nothing and gives every flake a second chance to fail a job about tool comparison.");
  assert.match(comparison,
    /name: Install candidate assessment dependencies\n\s+working-directory: frontend\n\s+run: npm ci --no-audit/,
    "the CLI these steps launch requires ajv and js-yaml at module load, out of the frontend's "
    + "node_modules, so the job installs the leading Node and those modules before it runs one — "
    + "dropping either turns the step into an import error seconds in");
});

test("given a release candidate, when publishing it, then its record binds the nightly's active assessment of an ancestor", () => {
  // when / then
  assert.match(candidate, /\n  evidence:\n    needs: \[[^\]]*\bsecurity-record\b[^\]]*\]/);
  assert.match(candidate, /--assessment-source "\$ASSESSMENT_SOURCE"/);
  assert.match(release, /\n  publish:\n    needs: \[candidate\]/);
  assert.match(gates,
    /active-security:[\s\S]+?- id: image\n\s+uses: \.\/\.github\/actions\/gate-image\n[\s\S]+?digest: \$\{\{ inputs\.image-digest \}\}/);
  assert.match(gates, /IMAGE: \$\{\{ steps\.image\.outputs\.reference \}\}/);
  assert.match(gates, /security-run "\$RUN_ID" active/);
  assert.match(gates,
    /set -o pipefail[\s\S]{0,120}?node tools\/security-image-inventory\.mjs active \| xargs -n1 docker pull/);
  assert.match(gates, /--authorize "authorize-active-\$RUN_ID"/);
  assert.match(gates, /--subject "\$\{IMAGE##\*@\}"/);
  assert.match(gates, /--assessment-gate build\/security-input\/active-security-summary\.json/);
  assert.match(gates, /security-record:\n    needs: active-security/);
  assert.match(candidate, /upgrade-origins: \$\{\{ needs\.release-build\.outputs\.upgrade-origins \}\}\n      active-security: false/,
    "the candidate keeps every other gate on its digest");
});

test("given the release-build policy, when a night rehearses it, then it runs the release's exact command", () => {
  // given
  const policyStep = (source, job) => yaml.load(source).jobs[job].steps
    .find((step) => /--scope release-build/.test(step.run ?? ""));
  const argumentsOf = (step) => step.run.replace(/^node /, "")
    .replace(/\s+/g, " ").replace("--subject ${{ github.sha }}", "--subject <commit>")
    .replace('--subject "$COMMIT"', "--subject <commit>").trim();
  const nightly = policyStep(build, "security");
  const released = policyStep(candidate, "release-build");

  // when / then
  assert.ok(nightly && released, "a release-build policy step is missing");
  assert.equal(argumentsOf(nightly), argumentsOf(released),
    "the night rehearses a release-build policy the release does not run");
  assert.equal(String(nightly.if), "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'");
});

test("given destructive assessment capability, when exposing it manually, then only the local CLI and exact confirmation can execute it", () => {
  // when / then
  assert.equal(existsSync(join(repository, ".github/workflows/security-destructive.yml")), false);
  assert.match(assessment, /Destructive assessments use the local CLI only/);
  assert.match(assessment, /authorize-destructive-<run-id>/);
});

test("given security evidence, when workflows retain it, then only normalized reports become artifacts", () => {
  // when / then
  assert.match(scheduled, /umask 077/);
  assert.match(gates, /umask 077/);
  assert.match(build, /build\/security\/summary\.json/);
  assert.doesNotMatch(build, /path: build\/security\s*$/m);
  assert.match(build, /rm -rf build\/security\/trivy-runtime\.json build\/security\/trivy-source\.json build\/security\/codeql/);
  assert.match(candidate, /build\/uat-smoke\/security-summary-/);
  assert.match(candidate, /rm -f build\/uat-smoke\/trivy-/);
  assert.match(candidate, /npm run audit:security/);
  assert.match(gates, /release-security-record/);
  assert.match(release, /name: release-security-record-input/);
  assert.match(gates, /--summary build\/security-input\/release-build\.json/);
  assert.match(candidate, /--assessment-policy not-applicable/g);
  assert.match(candidate, /--trivy build\/security\/trivy-source\.json/);
  assert.match(candidate, /--codeql build\/security\/codeql/);
  assert.match(candidate, /--npm-version/);
  assert.match(candidate, /--trivy-version[\s\S]+trivy --version/);
  assert.match(release, /node tools\/security-supply-chain\.mjs/);
  assert.match(release, /cosign verify[\s\S]+gh attestation verify[\s\S]+security-supply-chain\.mjs/);
});

test("given a scanner finding, when it is triaged, then exceptions are precise, expiring and single-maintainer compatible", () => {
  // when / then
  assert.match(policy, /High and Critical/);
  assert.match(policy, /scanner, finding id and target/);
  assert.match(policy, /expiry/);
  assert.match(policy, /independentReview.*false/);
  assert.match(policy, /scanner outage/i);
  assert.match(candidate, /node tools\/security-findings\.mjs/);
  assert.match(policy, /scan scope/);
});

test("given the release's supply-chain verification, when the nightly publishes, then it runs the same "
  + "verifications with the same output options", () => {
  // given
  const nightly = yaml.load(readFileSync(join(repository, ".github/workflows/nightly-image.yml"), "utf8"));
  const releaseWorkflow = yaml.load(release);
  const step = (job, name) => job.steps.find((candidate) => candidate.name === name).run;
  const verifications = (run) => run.split(/\n(?=\s*(?:cosign|gh|node|jq|docker) )/)
    .filter((command) => /^\s*(?:cosign verify|gh attestation verify "oci:)/.test(command))
    .filter((command) => !command.includes("--bundle-from-oci"))
    .map((command) => [command.match(/^\s*(cosign verify|gh attestation verify)/)[1],
      command.includes("BOOKING_SEED_IMAGE") ? "booking seed" : "image",
      (command.match(/--predicate-type \S+/) ?? [""])[0], (command.match(/--output json|--format json/) ?? ["none"])[0]]);

  // when
  const releaseChecks = verifications(step(releaseWorkflow.jobs.publish, "Verify release supply-chain evidence"));
  const nightlyChecks = verifications(step(nightly.jobs.publish, "Verify nightly supply-chain evidence"));

  // then
  assert.equal(releaseChecks.length, 6, "the release verifies a signature, a provenance and an SBOM attestation per image");
  assert.deepEqual(nightlyChecks, releaseChecks, "the release would run a verification the night never ran");
});

test("given the release trusts the verifiers' exit codes, when it verifies, then every call pins identity, "
  + "source and digest", () => {
  // given
  const verify = yaml.load(release).jobs.publish.steps.find((step) => step.name === "Verify release supply-chain evidence");
  const commands = verify.run.split(/\n(?=\s*(?:cosign|gh|node) )/);
  const cosign = commands.filter((command) => command.startsWith("cosign verify"));
  const attestations = commands.filter((command) => command.startsWith("gh attestation verify"));

  // when / then
  assert.equal(cosign.length, 2, "both images carry a signature");
  assert.equal(attestations.length, 5, "provenance and SBOM for both images, and the archive's provenance");
  for (const command of cosign) {
    assert.match(command, /--certificate-identity "https:\/\/github\.com\/\$GITHUB_REPOSITORY\/\.github\/workflows\/release\.yml@\$GITHUB_REF"/,
      "without the identity any repository's signature would pass");
    assert.match(command, /--certificate-oidc-issuer https:\/\/token\.actions\.githubusercontent\.com/);
  }
  for (const command of attestations) {
    for (const flag of [/--repo "\$GITHUB_REPOSITORY"/, /--signer-workflow "\$GITHUB_REPOSITORY\/\.github\/workflows\/release\.yml"/,
      /--source-ref "\$GITHUB_REF"/, /--source-digest "\$GITHUB_SHA"/]) {
      assert.match(command, flag, `an attestation verified without ${flag} proves less than the release records`);
    }
    if (command.includes("oci://")) assert.match(command, /--predicate-type https:\/\/\S+/);
  }
  for (const image of ["IMAGE", "BOOKING_SEED_IMAGE"]) {
    assert.match(verify.env[image], /@\$\{\{ needs\.candidate\.outputs\.(?:booking-seed|image)-digest \}\}$/,
      "a tag instead of a digest would verify whatever the tag points to now");
  }
});

test("given the password breach runtime smoke, when the assessment starts, then pinned images precede the explicit smoke and disposable target", () => {
  // given
  const steps = yaml.load(scheduled).jobs.assessment.steps;
  // when
  const prepare = steps.findIndex(step => step.name === "Prepare pinned assessment images");
  const smoke = steps.findIndex(step => /node --test tools\/security-password-breach-smoke\.mjs/.test(step.run ?? ""));
  const start = steps.findIndex(step => step.name === "Start the disposable security target");
  // then
  assert.ok(prepare >= 0 && smoke > prepare && start > smoke,
    "the native bridge smoke needs preloaded images and must pass before the target starts");
  assert.equal(steps[smoke].run, "node --test tools/security-password-breach-smoke.mjs");
  assert.equal(steps[smoke].if, undefined);
  assert.equal(steps[smoke]["continue-on-error"], undefined);
});

test("given the security job, when CodeQL brackets the build, then only the traced build runs inside the bracket", () => {
  // given
  const steps = yaml.load(build).jobs.security.steps;
  const init = steps.findIndex((step) => String(step.uses ?? "").startsWith("github/codeql-action/init"));
  const analyze = steps.findIndex((step) => String(step.uses ?? "").startsWith("github/codeql-action/analyze"));

  // when
  const bracketed = steps.slice(init + 1, analyze).map((step) => step.name ?? String(step.uses).replace(/@.*/, ""));

  // then
  assert.deepEqual(bracketed, [
    "actions/setup-java", "./.github/actions/npm-network", "./.github/actions/leading-node",
    "Install security toolchain", "Build security candidate"
  ], "a failure inside the bracket uploads an unsuccessful CodeQL execution and blames CodeQL for another step");
});

test("given the security job, when CodeQL has analyzed, then its extraction problems reach the run and the evidence", () => {
  // given
  const steps = yaml.load(build).jobs.security.steps;
  const analyze = steps.findIndex((step) => String(step.uses ?? "").startsWith("github/codeql-action/analyze"));
  const report = steps.findIndex((step) => /tools\/codeql-diagnostics\.mjs/.test(step.run ?? ""));
  const removal = steps.findIndex((step) => step.name === "Remove raw security reports");
  const upload = steps.find((step) => step.name === "Upload security evidence");

  // when / then
  assert.ok(report > analyze && report < removal, "the diagnostics are read before the raw SARIF is removed");
  assert.match(steps[report].run, /--sarif build\/security\/codeql/);
  assert.match(steps[report].run, /--repository \./, "the hosted SARIF lists only extracted files, so git supplies the expected ones");
  assert.match(steps[report].run, /--config \.github\/codeql\/codeql-config\.yml/, "a path CodeQL is told to ignore is not expected");
  assert.match(String(steps[report].if), /always\(\)/, "a failed analysis still reports what it saw");
  assert.match(upload.with.path, /build\/security\/codeql-diagnostics\.json/);
});
