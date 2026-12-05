import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { artifactNameOf, candidateJobs, verifyCandidateEvidence } from "./release-candidate-evidence.mjs";
import { temporaryDirectory } from "./temporary-directory.mjs";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const yaml = require("js-yaml");

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");
const source = read(".github/workflows/release-candidate.yml");
const candidate = yaml.load(source);
const jobs = candidate.jobs;
const gates = yaml.load(read(".github/workflows/release-gates.yml")).jobs;

function jobText(name) {
  return yaml.dump(jobs[name], { lineWidth: -1 });
}

function step(job, name) {
  const found = jobs[job].steps.find((entry) => entry.name === name || entry.id === name);
  assert.ok(found, `${job} has no step ${name}`);
  return found;
}

test("given a candidate, when it qualifies, then the archive names the release identity that will attest it", () => {
  // when / then
  assert.match(source, /--workflow release\.yml --ref "refs\/tags\/\$TAG"/);
  assert.match(source, /archive-workflow: release\.yml/);
  assert.match(source, /archive-ref: refs\/tags\/\$\{\{ needs\.select\.outputs\.tag \}\}/);
});

test("given a candidate, when evidence is recorded, then it waits for every gate and the security record", () => {
  // when / then
  assert.deepEqual(jobs.evidence.needs, ["select", ...candidateJobs]);
  assert.equal(jobs.evidence.if, "${{ always() && needs.select.outputs.release == 'true' }}",
    "a failed gate must reach the evidence job so that its refusal is recorded as a red run");
});

test("given a candidate, when it builds, then it neither stamps a version nor reruns the exact-sha build", () => {
  // when / then
  assert.doesNotMatch(source, /versions:set/);
  assert.doesNotMatch(source, /mvnw -B verify/);
  assert.doesNotMatch(source, /run test:e2e/);
  assert.match(step("release-build", "Package the selected commit").run, /^\.\/mvnw -B package -DskipTests$/);
});

const controlJobs = ["security-record", "evidence", "anchor"];

test("given a job that judges the candidate, when it runs, then its tools come from the dispatched workflow's commit", () => {
  // when
  const checkouts = controlJobs.map((name) => jobs[name].steps
    .find((entry) => String(entry.uses).startsWith("actions/checkout")).with);

  // then
  for (const [index, checkout] of checkouts.entries()) {
    assert.equal(checkout.ref, "${{ github.workflow_sha }}",
      `${controlJobs[index]} would let an older candidate commit supply its own judge`);
  }
  assert.equal(checkouts[0]["fetch-depth"], 0, "the nightly ancestry check needs the candidate commit's history");
  assert.match(step("evidence", "Record the candidate").run, /^node tools\/release-candidate-evidence\.mjs --write/);
});

test("given every job that checks out source, when the candidate runs, then it checks out the selected commit", () => {
  // when
  const checkouts = Object.entries(jobs).filter(([name]) => !["select", "gates", "lighthouse", ...controlJobs].includes(name))
    .flatMap(([name, job]) => job.steps.filter((entry) => String(entry.uses).startsWith("actions/checkout"))
      .map((entry) => [name, entry.with?.ref]));

  // then
  assert.ok(checkouts.length >= 4, "the candidate jobs check out source");
  for (const [name, ref] of checkouts) {
    assert.equal(ref, "${{ needs.select.outputs.commit }}", `${name} would build the dispatch ref`);
  }
  assert.equal(jobs.lighthouse.with["source-commit"], "${{ needs.select.outputs.commit }}",
    "Lighthouse runs the candidate's own runner");
});

test("given a dispatch on any ref, when the candidate runs, then nothing reads the dispatch commit or ref", () => {
  // when / then
  for (const forbidden of [/github\.sha/, /GITHUB_SHA/, /github\.ref\b/, /GITHUB_REF\b/, /GITHUB_REF_NAME/,
    /github\.ref_name/]) {
    assert.doesNotMatch(source, forbidden, `the selected commit, version and tag replace ${forbidden}`);
  }
});

test("given the candidate pipeline, when it runs, then no job but the tag job writes a tag or release", () => {
  // given
  const qualifying = Object.fromEntries(Object.entries(jobs).filter(([name]) => !["tag", "anchor"].includes(name)));
  const qualifyingSource = yaml.dump(qualifying, { lineWidth: -1 });

  // when / then
  assert.deepEqual(Object.keys(candidate.on), ["workflow_run", "workflow_dispatch"]);
  assert.equal(candidate.on.workflow_dispatch.inputs.commit.required, true);
  assert.equal(candidate.on.workflow_dispatch.inputs.rehearsal.default, true,
    "a dispatch is a rehearsal unless someone says otherwise");
  assert.deepEqual(candidate.permissions, {});
  for (const forbidden of [/RELEASE_PLEASE_TOKEN/, /release-please-action/, /git\/refs/, /action-gh-release/,
    /gh release/, /contents: write/, /imagetools create/]) {
    assert.doesNotMatch(qualifyingSource, forbidden, `a qualifying job must not ${forbidden}`);
  }
  for (const forbidden of [/refs\/tags/, /gh release/, /contents: write/, /-X DELETE/]) {
    assert.doesNotMatch(jobText("anchor"), forbidden, `the anchor job only names the release commit, it must not ${forbidden}`);
  }
});

test("given a dispatch, when the candidate selects, then the selection tool decides for every later job", () => {
  // given
  const selection = step("select", "selection");

  // when / then
  assert.match(selection.run, /node tools\/release-candidate-selection\.mjs/);
  assert.match(selection.run, /--event "\$EVENT" --commit "\$REQUESTED_COMMIT" --rehearsal "\$REHEARSAL"/);
  assert.match(selection.run, /--github-output "\$GITHUB_OUTPUT"/);
  assert.deepEqual(selection.env, { GH_TOKEN: "${{ github.token }}", EVENT: "${{ github.event_name }}",
    REQUESTED_COMMIT: "${{ github.event_name == 'workflow_run' && github.event.workflow_run.head_sha || inputs.commit }}",
    REHEARSAL: "${{ inputs.rehearsal }}" });
  assert.equal(jobs.select.if, "github.event_name == 'workflow_dispatch' || (github.event.workflow_run.event == 'push' && "
    + "github.event.workflow_run.conclusion == 'success')", "a red or scheduled build costs no candidate runner");
  for (const output of ["release", "commit", "version", "tag", "rehearsal", "build-run-id", "build-run-attempt"]) {
    assert.equal(jobs.select.outputs[output], `\${{ steps.selection.outputs.${output} }}`);
  }
  assert.equal(jobs.select.steps[0].with["fetch-depth"], 0, "ancestry checks need the whole history");
  assert.deepEqual(jobs.select.permissions, { actions: "read", contents: "read", issues: "read", "pull-requests": "read" },
    "the selection lists labelled release pull requests through the issues endpoint");
  for (const job of ["release-build"]) {
    assert.equal(jobs[job].if, "${{ !cancelled() && needs.select.outputs.release == 'true' && needs.anchor.result != 'failure' }}",
      `${job} runs without a selected candidate`);
  }
});

test("given a release commit, when its candidate runs, then neither a nightly on that commit nor an open nightly issue holds it", () => {
  // when / then
  assert.equal(jobs.preconditions, undefined, "the push build of the parent already verified the code");
  assert.doesNotMatch(source, /labels=nightly/, "a nightly failure is work for the board, not a release lock");
  assert.equal(jobs.gates.with["active-security"], false, "the published digest is not actively assessed again");
});

test("given a candidate, when its security record is assembled, then it binds the newest nightly assessment of an ancestor", () => {
  // given
  const record = jobs["security-record"];
  const nightly = step("security-record", "nightly");
  const assemble = step("security-record", "Assemble the release security record");

  // when / then
  assert.deepEqual(record.needs, ["select", "release-build", "image", "qualify"]);
  assert.deepEqual(record.permissions, { actions: "read", contents: "read" });
  assert.match(nightly.run, /node tools\/nightly-release-evidence\.mjs --find --branch "\$BRANCH" --commit "\$COMMIT"/);
  assert.equal(record.steps.find((entry) => entry.with?.name === "release-active-security").with["run-id"],
    "${{ steps.nightly.outputs.run-id }}", "the assessment comes from the nightly run that rehearsed the gates");
  assert.match(assemble.run, /--subject "\$IMAGE_DIGEST"/);
  assert.match(assemble.run, /--source-subject "\$COMMIT"/);
  assert.match(assemble.run, /--assessment-source "\$ASSESSMENT_SOURCE"/);
  assert.equal(assemble.env.ASSESSMENT_SOURCE, "${{ steps.nightly.outputs.commit }}");
  assert.equal(record.steps.find((entry) => String(entry.uses).startsWith("actions/upload-artifact")).with.name,
    "release-security-record-input", "the promotion reads the record under this name");
});

test("given a candidate build, when security and dependency policy run, then they bind the selected commit", () => {
  // given
  const build = jobText("release-build");

  // when / then
  assert.deepEqual(jobs["release-build"].permissions, { actions: "read", contents: "read",
    "security-events": "write", "vulnerability-alerts": "read" });
  assert.match(build, /npm-cli\.js run audit:security --[\s\\]+--output \.\.\/build\/security\/npm\.json/);
  assert.match(build, /github\/codeql-action\/init@[a-f0-9]{40}/);
  assert.match(build, /github\/codeql-action\/analyze@[a-f0-9]{40}/);
  assert.match(build, /--scope release-build/);
  assert.match(build, /--subject "\$COMMIT"[\s\S]+node tools\/dependency-remediation\.mjs/);
  assert.match(build, /--current-summary build\/security\/release-build\.json/);
  assert.match(build, /id: release-security[\s\S]+continue-on-error: true[\s\S]+Require completed release security gates/);
  assert.match(build, /actions\/artifacts\?per_page=100[\s\S]+gh run download[\s\S]+--previous-evidence/);
  assert.equal(step("release-build", "release-security")["continue-on-error"], true);
  assert.equal(step("release-build", "Require completed release security gates").if, "always()");
  assert.ok(jobs["release-build"]["timeout-minutes"] <= 45);
});

test("given a candidate build, when its notes and origins are collected, then they start at the selected tag and commit", () => {
  // given
  const build = jobText("release-build");
  const collect = step("release-build", "Collect the upgrade notes").run;

  // when / then
  assert.match(build, /node tools\/release-notes\.mjs[\s\S]+--tag "\$TAG"[\s\S]+--output build\/release-body\.md/);
  assert.match(collect, /--previous-release[\s\\]+"\$TAG"/);
  assert.match(collect, /"\$previous\.\.\$COMMIT"/);
  assert.match(collect, /if \[ -z "\$previous" \]; then[\s\S]+First public release; no prior supported version to upgrade from\./);
  assert.match(step("release-build", "upgrade-origins").run, /--origins "\$TAG"/);
  assert.equal(jobs["release-build"].outputs["upgrade-origins"], "${{ steps.upgrade-origins.outputs.origins }}");
  const notes = jobs["release-build"].steps.find((entry) => entry.with?.name === "release-notes");
  assert.equal(notes?.with.path, "build/release-body.md", "the promotion publishes the notes the candidate wrote");
  assert.match(build, /name: assessment-fixtures\n\s+path: target\/fixtures-classes/);
  assert.match(build, /cp -R target\/fixtures-classes build\/fixtures\/classes/);
  assert.equal(jobs["release-build"].env.VERSION, "${{ needs.select.outputs.version }}");
  assert.match(step("release-build", "Extract the layers").run, /target\/courtside-\$VERSION\.jar/);
});

test("given a candidate image, when it is built, then it carries the selected revision", () => {
  // given
  const image = jobText("image");

  // when / then
  assert.match(image, /tags: ghcr\.io\/\$\{\{ github\.repository \}\}:release-candidate-\$\{\{ needs\.select\.outputs\.commit \}\}-\$\{\{ github\.run_id \}\}\n/);
  assert.match(image, /tags: ghcr\.io\/\$\{\{ github\.repository \}\}:booking-seed-release-candidate-\$\{\{ needs\.select\.outputs\.commit \}\}-\$\{\{ github\.run_id \}\}\n/);
  assert.doesNotMatch(image, /metadata-action/, "the metadata action labels the dispatch commit, not the selected one");
  assert.match(image, /file: Dockerfile\.fixtures/);
  assert.match(image, /build-args: BASE_IMAGE=ghcr\.io\/\$\{\{ github\.repository \}\}@\$\{\{ steps\.push\.outputs\.digest \}\}/);
  assert.equal(jobs.image.outputs["booking-seed-digest"], "${{ steps.booking-seed-push.outputs.digest }}");
});

test("given a candidate archive, when it is built, then deploy/ is the selected commit's own", () => {
  // when / then
  assert.match(step("archive", "Build the deployment archive").run, /git status --porcelain --ignored -- deploy\//);
  assert.match(source, /archive-artifact: deployment-archive\n/);
});

test("given a candidate image, when it is qualified, then the same digest passes on every architecture", () => {
  // given
  const qualify = jobText("qualify");

  // when / then
  assert.deepEqual(jobs.qualify.needs, ["select", "archive", "image"]);
  assert.deepEqual(jobs.qualify.strategy.matrix.include, [
    { architecture: "amd64", "runs-on": "ubuntu-latest" },
    { architecture: "arm64", "runs-on": "ubuntu-24.04-arm" }
  ]);
  assert.equal(jobs.qualify.env.COURTSIDE_UAT_VERSION,
    "release-candidate-${{ needs.select.outputs.commit }}-${{ github.run_id }}@${{ needs.image.outputs.digest }}",
    "a run-unique tag cannot be moved by another candidate of the same commit or by release.yml");
  assert.match(qualify, /node tools\/courtside\.uat-smoke\.mjs --confirm courtside-uat/);
  assert.match(qualify, /deployment-qualification\.mjs --inspect-archive/);
  assert.match(qualify, /--recipes standard,full-self-hosted,existing-infrastructure,funnel/);
  assert.match(qualify, /name: Upgrade installed PostgreSQL 17 and 18 releases through the shipped launcher/);
  assert.match(qualify, /node tools\/installed-upgrade-smoke\.mjs[\s\S]+--confirm installed-postgresql-upgrade/);
  assert.equal(step("qualify", "Upgrade installed PostgreSQL 17 and 18 releases through the shipped launcher").if,
    "matrix.architecture == 'amd64'");
  assert.match(qualify, /docker compose[\s\S]+config --quiet/);
  assert.match(qualify, /aquasecurity\/trivy-action@[a-f0-9]{40}/);
  assert.match(qualify, /security\/exceptions\.json/);
  assert.match(qualify, /security-summary-\$\{\{ matrix\.architecture \}\}\.json/);
  assert.match(qualify, /trivy-booking-seed-\$\{\{ matrix\.architecture \}\}\.json/);
  assert.match(qualify, /--subject \$\{\{ needs\.image\.outputs\.booking-seed-digest \}\}/);
  assert.match(qualify, /COURTSIDE_UAT_BOOKING_SEED_IMAGE: ghcr\.io\/\$\{\{ github\.repository \}\}@\$\{\{ needs\.image\.outputs\.booking-seed-digest \}\}/);
  assert.match(qualify, /if \[\[ ! -s build\/uat-smoke\/container-logs\.txt \]\]/);
  assert.equal(jobs.qualify.steps[0].with["fetch-depth"], 0);
});

test("given a qualified candidate, when the gates run, then they bind its exact digests, archive and origins without a second active assessment", () => {
  // given
  const call = jobs.gates;

  // when / then
  assert.equal(call.uses, "./.github/workflows/release-gates.yml");
  assert.deepEqual(call.needs, ["select", "release-build", "image", "archive", "qualify"]);
  assert.deepEqual(call.with, {
    "image-digest": "${{ needs.image.outputs.digest }}",
    "booking-seed-digest": "${{ needs.image.outputs.booking-seed-digest }}",
    "source-commit": "${{ needs.select.outputs.commit }}",
    "run-label": "release",
    "archive-artifact": "deployment-archive",
    "archive-version": "${{ needs.select.outputs.version }}",
    "archive-ref": "refs/tags/${{ needs.select.outputs.tag }}",
    "archive-workflow": "release.yml",
    "qualification-artifact-prefix": "image-qualification-",
    "fixtures-artifact": "assessment-fixtures",
    "security-base-artifact": "release-security-base",
    "upgrade-origins": "${{ needs.release-build.outputs.upgrade-origins }}",
    "active-security": false
  });
  assert.deepEqual(call.permissions, { actions: "read", contents: "read", packages: "read" });
  const download = gates["active-security"].steps.find((entry) =>
    entry.with?.name === "${{ inputs.qualification-artifact-prefix }}amd64");
  assert.equal(download.with.path, "build/uat-smoke");
  const assessment = gates["active-security"].steps.find((entry) => String(entry.run).includes("security-run"));
  assert.match(assessment.run, /--qualification build\/uat-smoke\/qualification\.json/,
    "the active assessment reads the qualification where the download puts it");
  assert.equal(jobs.qualify.steps.find((entry) => entry.with?.name === "image-qualification-${{ matrix.architecture }}")
    .with.path.trim(), "build/uat-smoke", "the qualification artifact is rooted where the active assessment reads it");
});

test("given a candidate archive, when any candidate job inspects it, then the booking-seed digest is bound as well", () => {
  // given
  const inspections = Object.entries(jobs).flatMap(([job, { steps = [] }]) => steps
    .filter((entry) => entry.run?.includes("--inspect-archive")).map((entry) => ({ job, entry })));

  // when / then
  assert.ok(inspections.length > 0);
  for (const { job, entry } of inspections) {
    assert.match(entry.run, /--booking-seed-image "\$BOOKING_SEED_IMAGE"/, `${job} passes the booking-seed image`);
    assert.equal(entry.env?.BOOKING_SEED_IMAGE,
      "ghcr.io/${{ github.repository }}@${{ needs.image.outputs.booking-seed-digest }}", `${job} binds the digest`);
  }
});

function matcher(glob) {
  const literal = glob.split("*").map((part) => part.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${literal.join(".*")}$`);
}

test("given an artifact another candidate job downloads, when it is uploaded, then it has one root directory", () => {
  // given
  const stepsOf = (job) => jobs[job].steps ?? [];
  const uploads = new Map(Object.keys(jobs).flatMap((job) => stepsOf(job)
    .filter((entry) => entry.uses?.startsWith("actions/upload-artifact@"))
    .map((entry) => [entry.with.name, entry.with.path])));
  const downloaded = Object.keys(jobs).flatMap((job) => stepsOf(job)
    .filter((entry) => entry.uses?.startsWith("actions/download-artifact@"))
    .map((entry) => entry.with.name ?? entry.with.pattern));

  // then
  for (const [name, path] of uploads) {
    const uploaded = matcher(name.replaceAll(/\$\{\{[^}]+\}\}/g, "*"));
    if (!downloaded.some((pattern) => uploaded.test(pattern) || matcher(pattern).test(name))) continue;
    const roots = new Set(String(path).split("\n").map((line) => line.trim())
      .filter((line) => line && !line.startsWith("!"))
      .map((line) => (/\.[a-z]+$/.test(line) ? dirname(line) : line)));
    assert.equal(roots.size, 1, `${name} keeps the layout its consumers read`);
  }
});

test("given a green candidate, when its evidence job runs, then the record it writes is one the promotion accepts", () => {
  // given
  const record = step("evidence", "Record the candidate");
  const upload = jobs.evidence.steps.find((entry) => String(entry.uses).startsWith("actions/upload-artifact"));
  const commit = "d".repeat(40);
  const directory = temporaryDirectory("courtside-candidate-workflow-");
  mkdirSync(join(directory, "tools"));
  copyFileSync(fileURLToPath(new URL("./release-candidate-evidence.mjs", import.meta.url)),
    join(directory, "tools/release-candidate-evidence.mjs"));
  mkdirSync(join(directory, "build/archive"), { recursive: true });
  writeFileSync(join(directory, "build/archive/courtside-deployment-0.1.0.zip"), "archive");
  const needs = Object.fromEntries(jobs.evidence.needs.map((job) => [job, { result: "success", outputs: {} }]));

  // when
  execFileSync("bash", ["-c", record.run], {
    cwd: directory,
    env: { ...process.env, COMMIT: commit, VERSION: "0.1.0", REHEARSAL: "true",
      IMAGE_DIGEST: `sha256:${"e".repeat(64)}`, BOOKING_SEED_DIGEST: `sha256:${"f".repeat(64)}`,
      BUILD_RUN_ID: "", BUILD_RUN_ATTEMPT: "",
      RESULTS: JSON.stringify(needs), GITHUB_REPOSITORY: "jegr78/courtside", GITHUB_RUN_ID: "7",
      GITHUB_RUN_ATTEMPT: "1", GITHUB_REF: "refs/heads/ci/release-candidate-rehearsal",
      GITHUB_WORKFLOW_REF: "jegr78/courtside/.github/workflows/release-candidate.yml@refs/heads/ci/release-candidate-rehearsal" },
    stdio: "pipe"
  });

  // then
  const written = JSON.parse(readFileSync(join(directory, upload.with.path), "utf8"));
  assert.equal(verifyCandidateEvidence(written, { repository: "jegr78/courtside", commit, version: "", runId: 7,
    mode: "rehearsal" }).version, "0.1.0");
  assert.equal(upload.with.name.replace("${{ needs.select.outputs.commit }}", commit), artifactNameOf(commit),
    "the promotion looks the record up by this name");
  assert.deepEqual(Object.keys(record.env).sort(), ["BOOKING_SEED_DIGEST", "BUILD_RUN_ATTEMPT", "BUILD_RUN_ID",
    "COMMIT", "IMAGE_DIGEST", "REHEARSAL", "RESULTS", "VERSION"]);
  assert.equal(record.env.BUILD_RUN_ATTEMPT, "${{ needs.select.outputs.build-run-attempt }}");
  assert.equal(record.env.RESULTS, "${{ toJSON(needs) }}");
  assert.throws(() => execFileSync("bash", ["-c", record.run], {
    cwd: directory,
    env: { ...process.env, COMMIT: commit, VERSION: "0.1.0", REHEARSAL: "true",
      IMAGE_DIGEST: `sha256:${"e".repeat(64)}`, BOOKING_SEED_DIGEST: `sha256:${"f".repeat(64)}`,
      BUILD_RUN_ID: "37211926309", BUILD_RUN_ATTEMPT: "2",
      RESULTS: JSON.stringify({ ...needs, "security-record": { result: "failure" } }), GITHUB_REPOSITORY: "jegr78/courtside",
      GITHUB_RUN_ID: "7", GITHUB_RUN_ATTEMPT: "1", GITHUB_REF: "refs/heads/main",
      GITHUB_WORKFLOW_REF: "jegr78/courtside/.github/workflows/release-candidate.yml@refs/heads/main" },
    stdio: "pipe"
  }), /security-record is failure/, "a missing security record leaves no passed record");
});

test("given a pending release candidate, when any other run queues, then nothing can cancel it", () => {
  // when
  const groups = [["workflow", candidate.concurrency],
    ...Object.entries(jobs).map(([name, job]) => [name, job.concurrency])].filter(([, group]) => group !== undefined);

  // then
  assert.deepEqual(groups, [],
    "a concurrency group keeps one pending run and cancels it when the next one queues, whatever cancel-in-progress says");
});

test("given a rehearsal, when it uploads, then nothing another workflow reads as previous evidence comes from it", () => {
  // given
  const directory = fileURLToPath(new URL("../.github/workflows/", import.meta.url));
  const prefixes = readdirSync(directory).filter((file) => file.endsWith(".yml") && file !== "release-candidate.yml")
    .flatMap((file) => [...readFileSync(join(directory, file), "utf8")
      .matchAll(/select\(\.name \| startswith\("([^"]+)"\)\)/g)].map((match) => match[1]));
  const uploads = Object.values(jobs).flatMap(({ steps = [] }) => steps)
    .filter((entry) => String(entry.uses).startsWith("actions/upload-artifact"));

  // when
  const consumed = uploads.filter((entry) => {
    const literal = entry.with.name.split("${{")[0];
    return prefixes.some((prefix) => literal.startsWith(prefix) || prefix.startsWith(literal));
  });

  // then
  assert.ok(prefixes.includes("dependency-remediation-completed-"), "the cross-run lookups are read");
  assert.ok(consumed.length > 0, "the candidate uploads dependency evidence other workflows consume");
  for (const entry of consumed) {
    assert.match(String(entry.if), /needs\.select\.outputs\.rehearsal != 'true'/,
      `${entry.with.name} would let a rehearsal stand in as previous evidence`);
  }
});

const releasedLabels = {
  "org.opencontainers.image.created": "2026-10-04T11:57:38.909Z",
  "org.opencontainers.image.description":
    "Court booking system for sports clubs — one single-tenant instance per club. AGPL-3.0.",
  "org.opencontainers.image.licenses": "AGPL-3.0",
  "org.opencontainers.image.revision": "e59fe4f638c93e9186377e0c8c507299fac0f19b",
  "org.opencontainers.image.source": "https://github.com/jegr78/courtside",
  "org.opencontainers.image.title": "courtside",
  "org.opencontainers.image.url": "https://github.com/jegr78/courtside",
  "org.opencontainers.image.version": "release-candidate-e59fe4f638c93e9186377e0c8c507299fac0f19b"
};

function candidateLabels(labelStep, commit) {
  const directory = temporaryDirectory("courtside-candidate-labels-");
  const output = join(directory, "github-output");
  writeFileSync(output, "");
  execFileSync("bash", ["-c", labelStep.run], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    env: { ...process.env, GITHUB_OUTPUT: output, COMMIT: commit,
      DESCRIPTION: releasedLabels["org.opencontainers.image.description"], LICENSES: "AGPL-3.0",
      SOURCE: "https://github.com/jegr78/courtside", TITLE: "courtside",
      CANDIDATE_TAG: `release-candidate-${commit}-7` },
    stdio: "pipe"
  });
  const [, body] = /^labels<<(\S+)\n([\s\S]*?)\n\1\n$/.exec(readFileSync(output, "utf8"))?.slice(1) ?? [];
  return Object.fromEntries(body.split("\n").map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
}

test("given a candidate image, when it is labelled, then it carries every label the released images carry", () => {
  // given
  const labelStep = step("image", "labels");
  const commit = execFileSync("git", ["rev-parse", "b1cd6c3a^{commit}"],
    { cwd: fileURLToPath(new URL("../", import.meta.url)), encoding: "utf8" }).trim();

  // when
  const labels = candidateLabels(labelStep, commit);

  // then
  assert.deepEqual(Object.keys(labels).sort(), Object.keys(releasedLabels).sort(),
    "the candidate images carry the label set release.yml's metadata action wrote on v0.1.0-rc.11");
  assert.equal(labels["org.opencontainers.image.revision"], commit);
  assert.equal(labels["org.opencontainers.image.version"], `release-candidate-${commit}-7`);
  assert.equal(labels["org.opencontainers.image.description"], releasedLabels["org.opencontainers.image.description"]);
  assert.equal(labels["org.opencontainers.image.created"], "2026-10-04T15:09:05.000Z",
    "created is the selected commit's committer time, so a re-run labels the same instant");
  assert.deepEqual(candidateLabels(labelStep, commit), labels);
  assert.deepEqual(labelStep.env, {
    COMMIT: "${{ needs.select.outputs.commit }}",
    DESCRIPTION: "${{ github.event.repository.description }}",
    LICENSES: "${{ github.event.repository.license.spdx_id }}",
    SOURCE: "${{ github.server_url }}/${{ github.repository }}",
    TITLE: "${{ github.event.repository.name }}",
    CANDIDATE_TAG: "release-candidate-${{ needs.select.outputs.commit }}-${{ github.run_id }}"
  });
  for (const push of ["push", "booking-seed-push"]) {
    assert.equal(step("image", push).with.labels, "${{ steps.labels.outputs.labels }}", `${push} uses the shared labels`);
  }
});

test("given a rehearsal whose anchor job is skipped, when the candidate runs, then every later job decides on its direct needs", () => {
  // given
  const carriers = { image: "release-build", archive: "image", qualify: "archive", gates: "qualify",
    "security-record": "qualify", lighthouse: "image" };

  // when / then
  for (const [name, carrier] of Object.entries(carriers)) {
    assert.ok(jobs[name].needs.includes(carrier), `${name} needs ${carrier}`);
    assert.equal(jobs[name].if, `\${{ !cancelled() && needs.${carrier}.result == 'success' }}`,
      `${name} would inherit the skipped anchor through its ancestors and never run in a rehearsal`);
  }
});
